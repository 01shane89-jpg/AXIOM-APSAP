// Ship positions for the area on screen and one ship's track (assets/osap-traffic.js), asked from Open Waters AIS with OSAP's
// personal token. Open Waters allowed OSAP's use on 20 Nov 2026 while OSAP is free and asked for a personal token; the token
// lives only in the Netlify env OPENWATERS_TOKEN and is sent only to ais.openwaters.io, so it never reaches a browser.
// The answer is passed on as Open Waters sent it, attribution field included, so the page can show each source's credit.
// Signed-in pages only (as /api/air), so the token is not an open relay. Nothing about the user is passed on (no cookies,
// referrer or address) and nothing is logged or kept, apart from a short copy of each answer so pages looking at the same
// area ask once. Without the token (or signed out) the page asks Open Waters itself, anonymously, as it did before.
// Sold version (OSAP_COMMERCIAL=true): refused, except for the owner's own unsold account (tools/owner.mjs isOwner from what
// Identity returns; owner 16 Dec 2026, "Free sources on the owner's account" in docs/LOCKED_FEATURES.md). Staff, team seats
// and named access are never the owner.
//   GET /api/ships?bbox=minLat,minLon,maxLat,maxLon        ->  Open Waters /v1/vessels GeoJSON
//   GET /api/ships?track=MMSI[&from=2026-11-28T00:00:00Z]  ->  Open Waters /v1/vessels/MMSI/track
import { isOwner } from "../../tools/owner.mjs";
import { ownerStep, stepKey } from "../../tools/stepup.mjs";
import { OPENWATERS_OWNER } from "../../tools/ais_sources.mjs";

const API = "https://ais.openwaters.io/v1/vessels";
const UA = "AXIOM-OSAP/1.0 (ship traffic layer; +https://osap.axiom-intelligence-systems.com)";
const KEEP = 20000, WAIT = 20000, MAX_AREA = 400, MAX_BYTES = 8e6;
const cache = new Map();

// a verified sign-in is kept for a minute per token, as the air relay and the data gate do: { owner } or null when not signed in
const seen = new Map();
async function signedIn(req) {
  const m = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(req.headers.get("cookie") || "");
  if (!m) return null;
  const kept = m[1] + stepKey(req);
  const hit = seen.get(kept);
  if (hit && hit.until > Date.now()) return hit.v;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: "Bearer " + decodeURIComponent(m[1]) } }).catch(() => null);
  const u = await ownerStep(req, r && r.ok ? await r.json().catch(() => ({})) : null);
  const v = u ? { owner: isOwner(u, Netlify.env.get("OSAP_OWNERS")) } : null;
  if (seen.size > 500) seen.clear();
  seen.set(kept, { until: Date.now() + 60000, v });
  return v;
}
const reply = (obj, status) => new Response(typeof obj === "string" ? obj : JSON.stringify(obj), { status,
  headers: { "content-type": typeof obj === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

// the Open Waters address for a request, or null when the request is not one this relay passes on
export function target(q) {
  const t = q.get("track");
  if (t != null) {
    if (!/^\d{9}$/.test(t)) return null;
    const f = q.get("from");
    if (f != null && !(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(f) && isFinite(Date.parse(f)))) return null;
    return API + "/" + t + "/track" + (f ? "?from=" + encodeURIComponent(f) : "");
  }
  const b = String(q.get("bbox") || "").split(",").map(Number);
  if (b.length !== 4 || !b.every(isFinite)) return null;
  const [s, w, n, e] = b;
  if (s < -90 || n > 90 || w < -180 || e > 180 || s >= n || w >= e || (n - s) * (e - w) > MAX_AREA) return null;
  return API + "?bbox=" + b.map((x) => +x.toFixed(3)).join(",");
}

export default async (req) => {
  if (req.method !== "GET") return reply("method", 405);
  const url = target(new URL(req.url).searchParams);
  if (!url) return reply("bbox (at most 400 square degrees) or track=MMSI needed", 400);
  const token = (Netlify.env.get("OPENWATERS_TOKEN") || "").trim();
  if (!token) return reply("no token", 503); // the page then asks Open Waters itself
  const who = await signedIn(req);
  // the paid version needs Open Waters' paid plan first. The owner's own account was let through from 16 Dec 2026; since 20 Dec
  // 2026 it is not either, until Open Waters gives a written OK (OPENWATERS_OWNER, tools/ais_sources.mjs)
  if (Netlify.env.get("OSAP_COMMERCIAL") === "true" && !(who && who.owner && OPENWATERS_OWNER)) return reply("not in the sold version", 503);
  if (!who) return reply("sign in", 401);
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < KEEP) return reply(hit.body, 200);
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/json", authorization: "Bearer " + token }, signal: AbortSignal.timeout(WAIT) });
    const body = await r.text();
    if (!r.ok) return reply({ error: "Open Waters AIS HTTP " + r.status + (r.status === 401 ? " (token refused)" : "") }, 502);
    if (body.length > MAX_BYTES) return reply({ error: "answer too large" }, 502);
    JSON.parse(body); // pass on only well-formed JSON
    if (cache.size > 300) cache.clear();
    cache.set(url, { at: Date.now(), body });
    return reply(body, 200);
  } catch (e) {
    return reply({ error: "Open Waters AIS: " + String((e && e.message) || e).slice(0, 80) }, 502);
  }
};

export const config = { path: "/api/ships", onError: "bypass" };
