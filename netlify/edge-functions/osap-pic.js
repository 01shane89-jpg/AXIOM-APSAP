// An outlet's picture for a news story (the feed thumbnail or the article's og:image that tools/refresh_news.mjs records), fetched
// by OSAP's server so the outlet never sees who is reading (owner 18 Dec 2026, "How are we protecting users from opening dangerous
// web pages like .cn": before this, Top stories, Today, the report view and the review cards loaded each picture straight from the
// outlet, so TASS, RT, CGTN, Press TV and the rest saw the reader's address the moment a list appeared, before any click).
//   GET /api/pic?u=<https address of the picture>
// The page (assets/osap-pic.js) asks for every outlet picture through here, signed in or not, so it is guarded instead:
// - only https on the standard port, a host name (never an IP address, localhost or a local or internal name), no user name or
//   password in the address, at most 2,000 characters; each redirect (3 at most) is checked again the same way;
// - only pictures go back: JPEG, PNG, WebP, GIF or AVIF by their first bytes, whatever the outlet calls them; never SVG (it can carry
//   script) or anything else; at most 3 MB; 12 s to answer;
// - the answer carries OSAP's own picture type, nosniff and a policy that runs nothing, so it can never act as an OSAP page;
// - the request must come from an OSAP page (Sec-Fetch-Site same-origin, which browsers set and other sites cannot), so other
//   sites cannot use OSAP as a free picture relay;
// - nothing from the reader goes on: no cookies, no referrer, no address; one plain user agent. Nothing is logged or kept, apart
//   from the CDN keeping the public picture a day so each one is asked once, filed under its own address (Netlify-Vary: query=u).
const MAX_OUT = 3 * 1024 * 1024, WAIT = 12000, HOPS = 3, MAX_URL = 2000;
const UA = "AXIOM-OSAP picture relay (+https://osap.axiom-intelligence-systems.com)";

/** Whether an address may be fetched: https, standard port, a real outside host name. */
export function picAllowed(u) {
  if (typeof u !== "string" || !u || u.length > MAX_URL) return false;
  let url; try { url = new URL(u); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const h = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!h || !h.includes(".")) return false;                                   // single-label names (intranet hosts)
  if (/^\[|^[\d.]+$|^0x|:/.test(h)) return false;                             // IPv4 / IPv6 literals, hex forms
  if (/^\d+$/.test(h.split(".").pop())) return false;                         // anything ending in a number
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa|in-addr\.arpa|ip6\.arpa|test|example|invalid|onion)$/.test(h)) return false;
  if (/(^|\.)(axiom-intelligence-systems\.com|netlify\.app)$/.test(h)) return false; // never OSAP's own site or its previews
  return true;
}

/** The picture type from a file's first bytes, or "" when it is not one OSAP passes on. */
export function sniff(b) {
  if (!b || b.length < 12) return "";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  const box = String.fromCharCode(b[4], b[5], b[6], b[7]), brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
  if (box === "ftyp" && /^avi[fs]$/.test(brand)) return "image/avif";
  return "";
}

const plain = (msg, status) => new Response(msg, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

async function readCapped(body) {
  const reader = body.getReader(), parts = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > MAX_OUT) { try { await reader.cancel(); } catch { /* gone */ } return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export default async (req) => {
  if (req.method !== "GET") return plain("method", 405);
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return plain("OSAP pages only", 403);
  let u = new URL(req.url).searchParams.get("u") || "";
  if (!picAllowed(u)) return plain("not a picture address OSAP relays", 403);
  const deadline = AbortSignal.timeout(WAIT);
  let up = null;
  for (let hop = 0; hop <= HOPS; hop++) {
    try { up = await fetch(u, { headers: { "user-agent": UA, accept: "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9" }, redirect: "manual", signal: deadline }); }
    catch { return plain("outlet unreachable", 502); }
    if (up.status < 300 || up.status > 399) break;
    const loc = up.headers.get("location");
    try { await up.body?.cancel(); } catch { /* nothing to drop */ }
    if (!loc || hop === HOPS) return plain("too many redirects", 502);
    let next; try { next = new URL(loc, u).href; } catch { return plain("bad redirect", 502); }
    if (!picAllowed(next)) return plain("redirected away", 502);
    u = next; up = null;
  }
  if (!up || !up.ok || !up.body) return plain("no picture", 502);
  if (+(up.headers.get("content-length") || 0) > MAX_OUT) { try { await up.body.cancel(); } catch { /* gone */ } return plain("too large", 502); }
  const bytes = await readCapped(up.body).catch(() => null);
  if (!bytes) return plain("too large", 502);
  const type = sniff(bytes);
  if (!type) return plain("not a picture", 502);
  return new Response(bytes, { status: 200, headers: {
    "content-type": type, "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox", "cross-origin-resource-policy": "same-origin",
    "cache-control": "public, max-age=86400", "netlify-cdn-cache-control": "public, max-age=86400, stale-while-revalidate=3600",
    // the CDN keeps each picture under its own outlet address (u). Without this it kept ONE copy for /api/pic whatever u was,
    // so after the first picture every story on a page showed that same picture (owner 19 Dec 2026, Today news feed).
    "netlify-vary": "query=u",
  } });
};

export const config = { path: "/api/pic", cache: "manual", onError: "fail" };
