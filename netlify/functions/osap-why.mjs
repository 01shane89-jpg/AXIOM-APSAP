// "What did you come here to do?", asked once of each account outside the company (tools/why_ask.mjs has the rules and words).
//   GET                    signed in: { ask: null } or { ask: { words, max, wait } }. The owner: also { on, approval, asked,
//                          skipped, answers }, every answer with its email
//   POST {shown:true}      the page is about to draw the question: { ok } is true for the first caller only
//   POST {answer:"..."}    saves the answer      POST {skip:true}   no answer; never asked again
//   POST {remove:id}       owner: deletes one answer
// Switched off (OSAP_WHY_ASK), GET asks nobody and {shown} is refused; the owner can still read and delete answers, and
// someone who already has the question open can still answer it. The words and the email are never logged.
import { getStore } from "@netlify/blobs";
import { isOwner } from "../../tools/owner.mjs";
import { STORE, APPROVAL, WhyError, switchedOn, isOutside, offer, claim, reply, listAnswers, removeAnswer } from "../../tools/why_ask.mjs";

const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = () => getStore({ name: STORE, consistency: "strong" });
/** tests only: a stand-in for Netlify Blobs */
export function useStore(f) { storeFor = f; }

async function who(req) {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const u = r && r.ok ? await r.json().catch(() => null) : null;
  return u && u.id ? u : null;
}

export default async (req) => {
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const me = await who(req);
  if (!me) return json({ error: "Sign in first." }, 401);
  const get = (k) => Netlify.env.get(k), owners = get("OSAP_OWNERS"), on = switchedOn(get), outside = isOutside(me, owners);
  try {
    if (req.method === "GET") {
      if (isOwner(me, owners)) return json({ ask: null, on, approval: APPROVAL, ...(await listAnswers(storeFor())) });
      return json({ ask: on && outside ? await offer(storeFor(), me) : null });
    }
    const raw = await req.text();
    if (raw.length > 4096) return json({ error: "too large" }, 413);
    let b;
    try { b = JSON.parse(raw) || {}; } catch (e) { return json({ error: "bad json" }, 400); }
    if (b.remove != null) {
      if (!isOwner(me, owners)) return json({ error: "owner only" }, 403);
      await removeAnswer(storeFor(), b.remove);
      console.log("osap why removed");
      return json({ ok: true });
    }
    if (!outside) return json({ error: "not asked" }, 403);
    if (b.shown === true) return json({ ok: on && (await claim(storeFor(), me)) });
    if (b.skip !== true && b.answer == null) return json({ error: "nothing to do" }, 400);
    const rec = await reply(storeFor(), me, b);
    console.log("osap why", rec.state);
    return json({ ok: true });
  } catch (e) {
    if (e instanceof WhyError) return json({ error: e.message }, e.status);
    console.log("osap why failed");
    return json({ error: "That did not go through. Try again." }, 500);
  }
};

export const config = { path: "/api/osap-why" };
