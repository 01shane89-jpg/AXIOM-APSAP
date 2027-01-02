// Protected mode's relay (assets/osap-protect.js): fetches one outside address for a signed-in page, so that the map tile,
// weather or search service sees OSAP's server instead of the user's address. Only the hosts in tools/px.mjs; the user's
// cookies, referrer and address are never passed on, only what the request is for (Accept, Range, and a POST body for the
// Postpass, Overpass and Wikidata queries). Nothing is logged or kept.
import { pxAllowed, pxReferer } from "../../tools/px.mjs";
import { clientFor } from "../../tools/client_name.mjs";

const MAX_BODY = 64 * 1024, MAX_OUT = 40 * 1024 * 1024, WAIT = 20000;
// OpenStreetMap queries (Postpass, Overpass: assets/osap-osm.js) can take half a minute on a built-up area; Netlify wants the
// first byte of an edge answer within 40 s
const QUERY_WAIT = 38000, QUERY = /^(postpass\.geofabrik\.de|overpass-api\.de|maps\.mail\.ru|overpass\.kumi\.systems|overpass\.private\.coffee)$/;
// a verified sign-in is kept for a minute per token, as the data gate does (a map pan asks for dozens of tiles at once)
const seen = new Map();
async function signedIn(req) {
  const m = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(req.headers.get("cookie") || "");
  if (!m) return false;
  const hit = seen.get(m[1]);
  if (hit && hit.until > Date.now()) return hit.v;
  let token; try { token = decodeURIComponent(m[1]); } catch { return false; }
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: "Bearer " + token } }).catch(() => null);
  const v = !!(r && r.ok);
  if (seen.size > 500) seen.clear();
  seen.set(m[1], { until: Date.now() + 60000, v });
  return v;
}
/* The relay's answers are data for OSAP's own pages (tiles, weather, search), never a page of their own: a request to open one as a
   page, from another site, or as a script is refused, and every answer carries a policy that lets nothing in it run. */
const AS_PAGE = /^(document|iframe|frame|embed|object|script|worker|sharedworker|serviceworker|audioworklet|paintworklet|xslt)$/;
const INERT = { "content-security-policy": "default-src 'none'; sandbox", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin" };
const HOPS = 5;
/** One listed address, each redirect checked against the list before it is followed. null: redirected off the list, or too often. */
async function relay(u, init) {
  for (let hop = 0; hop <= HOPS; hop++) {
    const up = await fetch(u, { ...init, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(up.status)) return up;
    const loc = up.headers.get("location");
    try { await up.body?.cancel(); } catch { /* nothing to drop */ }
    let next; try { next = new URL(loc || "", u).href; } catch { return null; }
    if (!loc || !pxAllowed(next)) return null;
    if (init.method === "POST" && up.status < 307) { const h = { ...init.headers }; delete h["content-type"]; init = { ...init, method: "GET", headers: h, body: undefined }; }
    if (init.headers.referer && !pxReferer(next, init.headers.referer)) { const h = { ...init.headers }; delete h.referer; init = { ...init, headers: h }; }
    u = next;
  }
  return null;
}
const plain = (msg, status) => new Response(msg, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...INERT } });

export default async (req) => {
  if (req.method !== "GET" && req.method !== "POST") return plain("method", 405);
  const site = req.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || AS_PAGE.test(req.headers.get("sec-fetch-dest") || "")) return plain("for OSAP's own pages only", 403);
  const u = new URL(req.url).searchParams.get("u") || "";
  if (!pxAllowed(u)) return plain("not relayed", 403);
  if (!(await signedIn(req))) return plain("sign in", 401);
  const headers = { "user-agent": clientFor(u), accept: req.headers.get("accept") || "*/*" };
  const ref = pxReferer(u, new URL(req.url).origin); if (ref) headers.referer = ref;   /* Esri: the key is tied to OSAP's site */
  const range = req.headers.get("range"); if (range && /^bytes=[\d,\s-]+$/.test(range)) headers.range = range;
  let body;
  if (req.method === "POST") {
    const buf = new Uint8Array(await req.arrayBuffer());
    if (buf.length > MAX_BODY) return plain("too large", 413);
    body = buf; headers["content-type"] = req.headers.get("content-type") || "application/x-www-form-urlencoded";
  }
  let up;
  try { up = await relay(u, { method: req.method, headers, body, signal: AbortSignal.timeout(QUERY.test(new URL(u).hostname) ? QUERY_WAIT : WAIT) }); }
  catch { return plain("upstream unreachable", 502); }
  if (!up) return plain("redirected away", 502);
  if (+(up.headers.get("content-length") || 0) > MAX_OUT) return plain("too large", 502);
  const out = { "cache-control": "private, max-age=" + (/\/\d+\/\d+\/\d+(\.\w+)?(\?|$)/.test(new URL(u).pathname) ? 86400 : 300), ...INERT };
  for (const k of ["content-type", "content-range", "accept-ranges", "content-encoding", "etag", "last-modified"]) { const v = up.headers.get(k); if (v) out[k] = v; }
  return new Response(up.body, { status: up.status, headers: out });
};

export const config = { path: "/px", onError: "bypass" };
