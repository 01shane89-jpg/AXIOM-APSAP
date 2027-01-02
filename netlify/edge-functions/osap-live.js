// The public live layers on OSAP's own address: aircraft, drones, radiation, ground shaking, airfield weather and picture prints
// (tools/live_files.mjs lists the files). Until 28 Dec 2026 the page read them straight from GitHub, so the store could not move
// without a new app version, and every reader's address reached GitHub.
//   GET /live/<branch>/<file>   200 the file, 304 not changed, 401 signed out, 404 not a public live file, 502 the store failed
// Signed-in pages only, like all other data (osap-data.js), so this is not an open relay for the 20 MB print files. Nothing about
// the user is passed on. All but the picture prints are kept for 45 seconds, so many open maps ask the store once; if the store then fails, the
// kept copy is served for up to 10 minutes (each file carries its own build time, which the page shows).
import { embargoed, embargoResponse } from "../../tools/embargo.mjs";
import { liveFile, liveOrigin } from "../../tools/live_files.mjs";

const KEEP = 45e3, STALE = 600e3, WAIT = 20000, MAX_KEPT = 200;
const TYPES = { json: "application/json; charset=utf-8", bin: "application/octet-stream" };
let kept = new Map(), seen = new Map();
export function _reset() { kept = new Map(); seen = new Map(); } // for tests/live_files.test.mjs

// a verified sign-in is kept for a minute per token, as the other relays do; Identity itself checks the token
async function signedIn(req) {
  const m = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(req.headers.get("cookie") || "");
  if (!m) return false;
  const hit = seen.get(m[1]);
  if (hit && hit.until > Date.now()) return hit.v;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: "Bearer " + decodeURIComponent(m[1]) } }).catch(() => null);
  const v = !!(r && r.ok);
  if (seen.size > 500) seen.clear();
  seen.set(m[1], { until: Date.now() + 60000, v });
  return v;
}
const say = (text, status) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export default async (req, context) => {
  if (req.method !== "GET" && req.method !== "HEAD") return say("method", 405);
  const banned = embargoed(context && context.geo);
  if (banned) return embargoResponse(banned, "data");
  const f = liveFile(new URL(req.url).pathname);
  if (!f) return say("not found", 404);
  if (!(await signedIn(req))) return say("sign in to use OSAP", 401);
  const key = f.branch + "/" + f.file, want = req.headers.get("if-none-match");
  const headers = (etag) => ({ "content-type": TYPES[f.file.split(".").pop()], "cache-control": "private, no-cache", "x-content-type-options": "nosniff", ...(etag ? { etag } : {}) });
  const bare = (t) => String(t || "").replace(/^W\//, "");
  const give = (c) => (want && c.etag && bare(want) === bare(c.etag) ? new Response(null, { status: 304, headers: headers(c.etag) }) : new Response(c.body, { headers: headers(c.etag) }));
  const had = kept.get(key), age = had ? Date.now() - had.at : Infinity;
  if (age < KEEP) return give(had);
  // the wait covers the answer's start only: a large file may take longer to pass through on a slow line
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), WAIT);
  const up = await fetch(liveOrigin(Netlify.env.get("OSAP_LIVE_ORIGIN")) + "/" + key, { signal: ctl.signal, headers: want && !had ? { "if-none-match": want } : {} }).catch(() => null);
  clearTimeout(t);
  if (up && up.status === 304) return new Response(null, { status: 304, headers: headers(up.headers.get("etag") || want) });
  if (up && up.status === 404) { kept.delete(key); return say("not found", 404); }
  if (!up || !up.ok) return age < STALE ? give(had) : say("upstream " + (up ? up.status : "unreachable"), 502);
  const etag = up.headers.get("etag");
  if (f.branch.startsWith("live-prints")) return new Response(up.body, { headers: headers(etag) });
  const body = await up.arrayBuffer().catch(() => null);
  if (!body) return age < STALE ? give(had) : say("upstream cut short", 502);
  if (kept.size >= MAX_KEPT) kept.clear();
  const c = { at: Date.now(), body, etag };
  kept.set(key, c);
  return give(c);
};

export const config = { path: "/live/*", onError: "fail" };
