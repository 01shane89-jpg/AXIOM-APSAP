// Road routing relay for the sold version (tools/esri_route.mjs): the app asks /api/route/routed-car/route|table/v1/driving/...
// in OSRM form, this asks Esri's World routing services with the site's routing key (OSAP_ESRI_ROUTE_KEY) and answers in
// OSRM form. Only GET, only for pages of this site (Sec-Fetch-Site), bounded point counts, so the key cannot be borrowed by
// another site. Nothing is logged or kept: no coordinates, no key.
// Every answered request counts against the site's Esri allowance and Esri has no spending cap, so only a signed-in account
// whose plan opens the tool is answered (tools/tiers.mjs TOOLS: Route is Mid, the medical plan's drive-time table is Full),
// at most PER_MIN requests a minute and PER_DAY a day each. The counts live in this edge instance's memory, so they are a
// brake on a runaway page or script, not an exact quota.
import { parseOsrm, routeForm, tableForm, osrmRoute, osrmTable, ROUTE_URL, OD_URL, NOT_SET_UP } from "../../tools/esri_route.mjs";
import { TOOLS, NAMES, tierOfRoles, allows } from "../../tools/tiers.mjs";
import { earlyAccess, planOf } from "../../tools/owner.mjs";
import { ownerStep, stepKey } from "../../tools/stepup.mjs";

const WAIT = 25000;
export const PER_MIN = 30, PER_DAY = 300;
const NEED = { route: TOOLS.route, table: TOOLS.medplan };
const seen = new Map(), used = new Map();
export const _t = { seen, used }; // for tests/esri_route.test.mjs only

// who is asking, from what Identity returns for the sign-in cookie (never the token's own claims): { id, tier }, null when not
// signed in. An accepted plan is kept for a minute; a refused one is not, so a customer back from checkout is let in at once
async function whoIs(req, need) {
  const m = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(req.headers.get("cookie") || "");
  if (!m) return null;
  const kept = m[1] + stepKey(req), hit = seen.get(kept);
  if (hit && hit.until > Date.now() && allows(hit.v.tier, need)) return hit.v;
  let token; try { token = decodeURIComponent(m[1]); } catch (e) { return null; }
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: "Bearer " + token } }).catch(() => null);
  const u = await ownerStep(req, r && r.ok ? await r.json().catch(() => null) : null);
  if (!u || !u.id) return null;
  const v = { id: u.id, tier: planOf(u, Netlify.env.get("OSAP_OWNERS"), tierOfRoles, earlyAccess((k) => Netlify.env.get(k))) };
  if (seen.size > 500) seen.clear();
  if (allows(v.tier, need)) seen.set(kept, { until: Date.now() + 60000, v });
  return v;
}
// counts one request for an account; the reason when it is over a limit, else ""
function over(id, now = Date.now()) {
  const min = Math.floor(now / 60000), day = Math.floor(now / 86400000);
  let c = used.get(id);
  if (!c || c.day !== day) { if (used.size > 2000) used.clear(); used.set(id, c = { day, d: 0, min, m: 0 }); }
  if (c.min !== min) { c.min = min; c.m = 0; }
  if (c.d >= PER_DAY) return "this account has reached today's limit of " + PER_DAY + " road routes; it opens again at 00:00 UTC";
  if (c.m >= PER_MIN) return "too many road routes at once; try again in a minute";
  c.d++; c.m++;
  return "";
}
const json = (o, status, cache) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache || "no-store" } });

export default async (req) => {
  if (req.method !== "GET") return json({ code: "InvalidQuery", message: "method" }, 405);
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return json({ code: "InvalidQuery", message: "not for other sites" }, 403);
  const u = new URL(req.url), q = parseOsrm(u.pathname, u.search);
  if (q.err) return json({ code: q.code || "InvalidUrl", message: q.err }, q.status);
  const key = Netlify.env.get("OSAP_ESRI_ROUTE_KEY") || "";
  if (!/^[A-Za-z0-9._-]{20,600}$/.test(key)) return json({ code: "NotSetUp", message: NOT_SET_UP }, 503);
  const need = NEED[q.op], who = await whoIs(req, need);
  if (!who) return json({ code: "SignIn", message: "sign in to use road routes" }, 401);
  if (!allows(who.tier, need)) return json({ code: "Plan", message: "road routes here need the " + NAMES[need] + " plan" }, 402);
  const stop = over(who.id);
  if (stop) return json({ code: "TooMany", message: stop }, 429);
  const form = q.op === "route" ? routeForm(q.pts, key) : tableForm(q.pts, key);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), WAIT);
  let j;
  try {
    const up = await fetch(q.op === "route" ? ROUTE_URL : OD_URL, { method: "POST", body: form, headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" }, signal: ctl.signal });
    j = await up.json().catch(() => null);
    if (!j) return json({ code: "NoRoute", message: "Esri answered HTTP " + up.status + " without a route" }, 502);
  } catch (e) { return json({ code: "NoRoute", message: "Esri's routing service did not answer" }, 502); }
  finally { clearTimeout(t); }
  const out = q.op === "route" ? osrmRoute(j) : osrmTable(j, q.pts.length);
  /* a found route stays right for a while (no traffic in it), so this browser may keep it ten minutes; never a shared cache,
     which would answer people who are not signed in */
  return out.code === "Ok" ? json(out, 200, "private, max-age=600") : json(out, 502);
};

export const config = { path: "/api/route/*", onError: "bypass" };
