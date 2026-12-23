// The OSAP help chat (tools/help_lib.mjs has the rules; assets/osap-help.js is the panel).
//   GET              { on, model, label }: whether AI answers are switched on (ANTHROPIC_API_KEY set). Help works without it.
//   POST {q}         signed in or not: an answer on how to use OSAP from the user guide extracts the asker's plan includes, with up
//                    to 3 buttons that open a guide section, ring a toolbar button, walk a feature or open the plans sheet.
//                    Never saved. Signed out counts as the Free plan.
// The plan is decided here from the account (tools/owner.mjs planOf), never from the page. Retrieval is cut to that plan before
// any extract is read. Locked features are never in the extracts and an answer that names one is dropped.
// Cost: OSAP_HELP_DAILY_USD (default tools/help_lib.mjs HELP_DAILY_USD) caps the site's spend a day; past it, or with no key,
// or when the model fails, the answer is the matching guide extracts with no AI (mode "guide").
// Logs carry counts and timings only: never the question, the extracts or the answer, never the key, never an IP address.
import Anthropic from "@anthropic-ai/sdk";
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";
import { planOf, earlyAccess } from "../../tools/owner.mjs";
import { tierOfRoles } from "../../tools/tiers.mjs";
import { HELP_MODEL, PROMPT_V, LABEL_AI, HELP_DAILY_USD, SYSTEM, SCHEMA, cleanQuestion, retrieve, actionsFor, userMessage, checkReply,
  guideOnly, takeQuota, spendOk, addSpend, costOf } from "../../tools/help_lib.mjs";
import { KB } from "../../tools/help_kb.mjs";

const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });

// stand-ins for tests: the Blobs store, the model client and the sign-in check
let deps = {
  store: () => getStore({ name: "osap-help", consistency: "strong" }),
  client: (key) => new Anthropic({ apiKey: key, maxRetries: 1, timeout: 15000 }),
  who: async (req) => {
    const auth = req.headers.get("authorization");
    if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
    const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
    return r && r.ok ? await r.json().catch(() => null) : null;
  },
  kb: KB,
};
/** tests only */
export function useDeps(d) { deps = { ...deps, ...d }; }

// an anonymous visitor is counted by a hash of the address and the day, so no address is ever stored
function anonKey(req, now) {
  const ip = req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "unknown";
  return "a:" + createHash("sha256").update(String(ip).split(",")[0].trim() + "|" + new Date(now).toISOString().slice(0, 10) + "|osap-help").digest("hex").slice(0, 32);
}

export default async (req) => {
  const key = String(env("ANTHROPIC_API_KEY") || "").trim();
  if (req.method === "GET") return json({ on: !!key, model: HELP_MODEL, label: LABEL_AI });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const raw = await req.text();
  if (raw.length > 2048) return json({ error: "too large" }, 413);
  let b; try { b = JSON.parse(raw) || {}; } catch (e) { return json({ error: "bad json" }, 400); }
  const q = cleanQuestion(b.q);
  if (!q) return json({ error: "Ask a question of 3 to 300 characters." }, 400);

  const now = Date.now();
  const me = await deps.who(req);
  // the plan from the account on the server; signed out = Free. The owner gets Full, and still no locked features.
  const plan = me ? planOf(me, env("OSAP_OWNERS"), tierOfRoles, earlyAccess(env)) : "free";
  const store = deps.store();
  const quota = await takeQuota(store, me ? "u:" + (me.id || me.sub || me.email) : anonKey(req, now), now);
  if (!quota.ok) return json({ error: quota.why }, 429);

  const r = retrieve(deps.kb, q, plan);
  const actions = actionsFor(r, plan, q);
  const base = { plan, left: quota.left, prompt: PROMPT_V };
  if (!r.hits.length && !r.above.length) return json({ ...base, ...guideOnly(r, actions, "nothing") });
  if (!key) return json({ ...base, ...guideOnly(r, actions, "off") });
  const cap = Math.max(0, +(env("OSAP_HELP_DAILY_USD") || HELP_DAILY_USD));
  const spend = await spendOk(store, now, cap);
  if (!spend.ok) { console.log("osap help", "cap reached", spend.n); return json({ ...base, ...guideOnly(r, actions, "cap") }); }

  const t0 = Date.now();
  let res;
  try {
    res = await deps.client(key).messages.create({
      model: HELP_MODEL, max_tokens: 1500, system: SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: userMessage(q, r, actions, plan) }],
    });
  } catch (e) {
    console.log("osap help", "model error", e instanceof Anthropic.APIError ? e.status : "network", Date.now() - t0 + " ms");
    return json({ ...base, ...guideOnly(r, actions, "error") });
  }
  await addSpend(store, costOf(res.usage), now).catch(() => {});
  if (res.stop_reason === "refusal") return json({ ...base, ...guideOnly(r, actions, "refusal") });
  const text = (res.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
  let o = null; try { o = JSON.parse(text); } catch (e) {}
  const a = checkReply(o, actions);
  console.log("osap help", plan, "extracts", r.hits.length, "above", r.above.length, "answered", a.answered, "buttons", a.buttons.length,
    a.locked ? "locked-dropped" : a.claims ? "claim-dropped" : "", Date.now() - t0 + " ms", res.usage ? "tokens " + res.usage.input_tokens + "/" + res.usage.output_tokens : "");
  if (a.locked || !a.text) return json({ ...base, ...guideOnly(r, actions, a.locked || a.claims ? "dropped" : "empty") });
  return json({ ...base, answered: a.answered, mode: "ai", label: LABEL_AI, text: a.text, buttons: a.buttons,
    model: res.model || HELP_MODEL });
};

export const config = { path: "/api/osap-help" };
