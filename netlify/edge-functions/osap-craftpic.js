// A picture of a ship or an aircraft for its map info box (assets/osap-traffic.js), when Wikimedia Commons has one under the
// craft's own identifier (owner, 12 Dec 2026: "I want a picture of the craft if it is available").
// Only identifiers that name one hull or one airframe are looked up, never a name (names repeat and change):
//   a ship by its IMO number (7 digits with a valid check digit): Commons category "IMO <n>", or the ship category inside it;
//   an aircraft by its registration: Commons category "<registration> (aircraft)".
// An aircraft type (owner, 1 Jan 2027: "can we get pictures of the aircraft in the info boxes?") is asked for by its ICAO type
// code when there is no picture of that airframe: one Commons file per type, chosen and looked at by hand, with its author and
// licence kept beside it (tools/craft_types.mjs), so Commons is not asked at all. The answer says basis "type", and the page says
// it is the same type, not this aircraft.
// Only files whose licence allows reuse are passed on: public domain, CC0, CC BY and CC BY-SA. Anything marked non-free or carrying
// a restriction (personality rights, trademark) is skipped. The answer carries the author, licence and file page, and the page
// shows them with the picture. Nothing found, or Commons unreachable: the page shows no picture.
// Asked through OSAP's server, so Commons never sees who is looking at which craft; signed-in pages only (as /api/ships), no
// key needed, nothing about the user is passed on, nothing logged; each answer is kept a day so one craft is asked once.
//   GET /api/craft-photo?imo=9321483    GET /api/craft-photo?reg=G-EUPT    GET /api/craft-photo?type=B748
import { clientFor } from "../../tools/client_name.mjs";
import { CRAFT_TYPES } from "../../tools/craft_types.mjs";
const API = "https://commons.wikimedia.org/w/api.php";
const KEEP = 864e5, KEEP_MISS = 6 * 36e5, WAIT = 12000, WIDTH = 640;
const cache = new Map();

const seen = new Map();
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
const reply = (obj, status) => new Response(JSON.stringify(obj), { status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": status === 200 ? "private, max-age=86400" : "no-store", "x-content-type-options": "nosniff" } });

/** IMO ship number check: 7 digits, the last = sum of the first six times 7..2, mod 10. */
export function imoOk(s) {
  if (!/^\d{7}$/.test(String(s))) return false;
  const d = String(s).split("").map(Number);
  return d.slice(0, 6).reduce((a, x, i) => a + x * (7 - i), 0) % 10 === d[6];
}
/** Where on Commons to look for a request (a category, or for a type one file), or null when the request names no craft or type. */
export function categoryOf(q) {
  const imo = q.get("imo"), reg = q.get("reg"), type = q.get("type");
  if (type != null) {
    const t = String(type).trim().toUpperCase();
    if (imo != null || reg != null || !/^[A-Z0-9]{2,4}$/.test(t)) return null;
    return { cat: "", basis: "type", id: t };
  }
  if (imo != null && reg == null) return imoOk(imo) ? { cat: "IMO " + imo, basis: "imo", id: imo } : null;
  if (reg != null && imo == null) {
    const r = String(reg).trim().toUpperCase();
    // a civil mark (N747NA, G-EUPT, JA8089, 9V-SKA): letters and digits, at most one hyphen after a 1 to 3 character prefix, a letter in it
    if (!/^([A-Z0-9]{3,8}|[A-Z0-9]{1,3}-[A-Z0-9]{1,6})$/.test(r) || r.replace("-", "").length < 3 || !/[A-Z]/.test(r)) return null;
    return { cat: r + " (aircraft)", basis: "reg", id: r };
  }
  return null;
}
const strip = (h) => String(h || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const meta = (m, k) => (m && m[k] && m[k].value != null ? String(m[k].value) : "");
/** Whether a file's licence allows OSAP to show it with credit: public domain, CC0, CC BY or CC BY-SA, nothing non-free or restricted. */
export function freeLicence(m) {
  if (/true/i.test(meta(m, "NonFree")) || strip(meta(m, "Restrictions"))) return false;
  const code = meta(m, "License").toLowerCase(), short = strip(meta(m, "LicenseShortName"));
  if (/(^|-)nc(-|$)|(^|-)nd(-|$)/.test(code) || /\bNC\b|\bND\b|non-?commercial|no ?deriv/i.test(short)) return false;
  return /^(cc0|pd($|-)|cc-by-\d|cc-by-sa-\d)/.test(code) || /^(CC0|Public domain|CC BY \d|CC BY-SA \d)/i.test(short);
}
/** The picture to pass on from one Commons file page (query.pages[n]), or null. */
export function pick(page) {
  const ii = page && Array.isArray(page.imageinfo) && page.imageinfo[0];
  if (!ii || !/^image\/(jpeg|png|webp)$/.test(String(ii.mime || "")) || !freeLicence(ii.extmetadata)) return null;
  const thumb = String(ii.thumburl || "").replace(/\?.*$/, ""), pageUrl = String(ii.descriptionurl || "");
  // Commons moved its thumbnails from upload. to thumb.wikimedia.org (seen 1 Jan 2027); both are its own picture servers
  if (!/^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//.test(thumb) || !/^https:\/\/commons\.wikimedia\.org\/wiki\//.test(pageUrl)) return null;
  const m = ii.extmetadata, lurl = meta(m, "LicenseUrl");
  return { thumb, w: +ii.thumbwidth || null, h: +ii.thumbheight || null, page: pageUrl, title: String(page.title || "").replace(/^File:/, "").slice(0, 160),
    author: strip(meta(m, "Artist")).slice(0, 140) || "not named on Commons", licence: strip(meta(m, "LicenseShortName")).slice(0, 40),
    licenceUrl: /^https?:\/\//.test(lurl) ? lurl.replace(/^http:/, "https:") : "", date: strip(meta(m, "DateTimeOriginal")).slice(0, 40) };
}
async function commons(params) {
  const u = API + "?" + new URLSearchParams({ format: "json", formatversion: "2", maxlag: "5", ...params });
  const r = await fetch(u, { headers: { "user-agent": clientFor(u), accept: "application/json" }, signal: AbortSignal.timeout(WAIT) });
  if (!r.ok) throw new Error("Commons HTTP " + r.status);
  return r.json();
}
async function filesIn(cat) {
  const j = await commons({ action: "query", generator: "categorymembers", gcmtitle: "Category:" + cat, gcmtype: "file", gcmlimit: "12",
    prop: "imageinfo", iiprop: "url|mime|extmetadata", iiurlwidth: String(WIDTH),
    iiextmetadatafilter: "License|LicenseShortName|LicenseUrl|Artist|NonFree|Restrictions|DateTimeOriginal" });
  const pages = (j && j.query && j.query.pages) || [];
  pages.sort((a, b) => String(a.title).localeCompare(String(b.title)));
  for (const p of pages) { const x = pick(p); if (x) return x; }
  return null;
}
/** The kept picture of an aircraft type, or found false. */
export function typePicture(id) {
  const row = Object.hasOwn(CRAFT_TYPES, id) ? CRAFT_TYPES[id] : null;
  return row ? { found: true, basis: "type", id, ...row } : { found: false, basis: "type", id };
}
export async function lookup(c) {
  let found = await filesIn(c.cat), from = c.cat;
  if (!found) {
    // Commons often files a ship under its name category, which sits inside "IMO <n>", and an airframe under a livery or
    // operator category inside "<registration> (aircraft)": look in the first two of those
    const j = await commons({ action: "query", list: "categorymembers", cmtitle: "Category:" + c.cat, cmtype: "subcat", cmlimit: "2" });
    for (const s of (j && j.query && j.query.categorymembers) || []) {
      const t = String(s.title || "").replace(/^Category:/, "");
      if (t && (found = await filesIn(t))) { from = t; break; }
    }
  }
  return found ? { found: true, basis: c.basis, id: c.id, category: from, ...found } : { found: false, basis: c.basis, id: c.id };
}

export default async (req) => {
  if (req.method !== "GET") return reply({ error: "method" }, 405);
  const c = categoryOf(new URL(req.url).searchParams);
  if (!c) return reply({ error: "imo (7 digits, valid check digit), reg (an aircraft registration) or type (an ICAO aircraft type code) needed" }, 400);
  if (!(await signedIn(req))) return reply({ error: "sign in" }, 401);
  if (c.basis === "type") return reply(typePicture(c.id), 200);
  const hit = cache.get(c.cat);
  if (hit && Date.now() - hit.at < (hit.body.found ? KEEP : KEEP_MISS)) return reply(hit.body, 200);
  try {
    const body = await lookup(c);
    if (cache.size > 3000) cache.clear();
    cache.set(c.cat, { at: Date.now(), body });
    return reply(body, 200);
  } catch (e) {
    return reply({ error: "Wikimedia Commons: " + String((e && e.message) || e).slice(0, 80) }, 502);
  }
};

export const config = { path: "/api/craft-photo", onError: "bypass" };
