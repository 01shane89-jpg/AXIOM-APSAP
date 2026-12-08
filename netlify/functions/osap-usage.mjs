// Feature use counts (tools/usage.mjs has the rules). POST { c: { "<group>.<id>": [opens, uses] } } from assets/osap-usage.js.
// Signed in only: the sign-in is checked to learn the account's plan and nothing else. One anonymous record { t: plan, c } is
// written under today's UTC date with a random name; no account id, email, IP address or user agent is kept or logged.
// The owner's own use is not counted (answered 204 like any other batch, so the page cannot tell the difference).
import { getStore } from "@netlify/blobs";
import { randomBytes } from "node:crypto";
import { tierOfRoles } from "../../tools/tiers.mjs";
import { isOwner, planOf, seatActive, earlyAccess } from "../../tools/owner.mjs";
import { cleanBatch, bucketOf, STORE, MAX_BODY } from "../../tools/usage.mjs";

async function who(req) {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
}

/** The whole answer, every dependency passed in so tests run it with fakes. */
export async function answer(req, { whoami, store, get, now = Date.now(), rand = () => randomBytes(9).toString("hex") }) {
  const h = { "cache-control": "no-store" };
  if (req.method !== "POST") return new Response(null, { status: 405, headers: h });
  const text = await req.text().catch(() => "");
  if (!text || text.length > MAX_BODY) return new Response(null, { status: 413, headers: h });
  let body; try { body = JSON.parse(text); } catch (e) { return new Response(null, { status: 400, headers: h }); }
  const c = cleanBatch(body);
  if (!c) return new Response(null, { status: 400, headers: h });
  const user = await whoami(req);
  if (!user) return new Response(null, { status: 401, headers: h });
  const owners = get("OSAP_OWNERS"), early = earlyAccess(get);
  const t = bucketOf(user, { isOwner: (u) => isOwner(u, owners), planOf: (u) => planOf(u, owners, tierOfRoles, early), seatActive: (m) => seatActive(m, now) });
  if (!t) return new Response(null, { status: 204, headers: h });
  const day = new Date(now).toISOString().slice(0, 10);
  // a random name only: no time, so a day's records cannot be lined up into one person's session
  await store.setJSON("d/" + day + "/" + rand(), { t, c });
  return new Response(null, { status: 204, headers: h });
}

export default (req) => answer(req, { whoami: who, store: getStore({ name: STORE, consistency: "strong" }), get: (k) => Netlify.env.get(k) })
  .catch(() => new Response(null, { status: 500, headers: { "cache-control": "no-store" } }));

export const config = { path: "/api/osap-usage" };
