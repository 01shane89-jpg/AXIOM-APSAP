// GDELT article links for the long-term news archive (rules newsarc-v1, collection "gdelt"; Shane 2026-12-13, "add links to the
// older files and go back as far as we can").
// Source: the GDELT Project's event files (https://www.gdeltproject.org/data.html). Terms: "available for unlimited and
// unrestricted use for any academic, commercial, or governmental use of any kind without fee", with a citation and a link to
// the GDELT Project (shown with every GDELT row). The event files carry each article's link from 1 Apr 2013 (GDELT 1.0 daily
// files) and every 15 minutes from 18 Feb 2015 (GDELT 2.0). Earlier GDELT records have no link, so the archive starts there.
// What is kept per article: its link, the outlet's domain, the time GDELT first saw it, the countries its events name, and the
// event root codes. No article text, and no headline: the event files have none, so the row's headline is read from the link's
// own words and flagged "u" (headline from the link), and the app says so.
// Only articles with at least one conflict event (CAMEO quad class 3, verbal conflict, or 4, material conflict) are kept: the
// archive serves security reporting, like the index's relevance check, and this keeps a day near 1 MB.
// Pure functions only (no network): tools/gdelt_archive.mjs fetches, tests/gdelt_archive.test.mjs checks.

export const GDELT_START = "2013-04-01";        // first day whose events carry the article link
export const GDELT2_START = "2015-02-19";       // first whole day of 15-minute GDELT 2.0 files (they begin 18 Feb 23:00Z)
export const CITE = { name: "The GDELT Project", url: "https://www.gdeltproject.org/" };
const KEEP_QUAD = new Set(["3", "4"]);

/** The files that hold a day's events. */
export function dayFiles(day) {
  const ymd = day.replace(/-/g, "");
  if (day < GDELT2_START) return ["https://data.gdeltproject.org/events/" + ymd + ".export.CSV.zip"];
  const out = [];
  for (let m = 0; m < 1440; m += 15) out.push("https://data.gdeltproject.org/gdeltv2/" + ymd + String(Math.floor(m / 60)).padStart(2, "0") + String(m % 60).padStart(2, "0") + "00.export.CSV.zip");
  return out;
}
// column numbers (0-based) in each format: 1.0 has 58 columns, 2.0 has 61 (each geo block gained ADM2Code)
const COLS = {
  1: { a1: 5, a1cc: 7, a2: 15, a2cc: 17, root: 28, quad: 29, added: 56, url: 57, n: 58 },
  2: { a1: 5, a1cc: 7, a2: 15, a2cc: 17, root: 28, quad: 29, added: 59, url: 60, n: 61 },
};
/** CAMEO actor country (3 letters, ISO 3166 alpha-3 for countries) to OSAP's two-letter id, from data/basemap/world-countries.js. */
export function a3Map(world) { const m = new Map(); for (const w of world || []) if (w && w.a3 && w.id) m.set(String(w.a3).toUpperCase(), w.id); return m; }

/** Adds one event file's lines to the day's articles (Map url -> article). Returns how many lines it read and how many it skipped. */
export function addEvents(text, arts, a3, day) {
  let read = 0, bad = 0;
  for (const line of String(text).split("\n")) {
    if (!line) continue;
    const f = line.split("\t"), c = f.length === 61 ? COLS[2] : f.length === 58 ? COLS[1] : null;
    if (!c) { bad++; continue; }
    read++;
    const url = f[c.url].trim();
    if (!/^https?:\/\/[^\s"<>]+$/i.test(url) || url.length > 1000) continue;   // a source name ("BBC Monitoring") instead of a link
    let a = arts.get(url);
    if (!a) { a = { url, seen: "", cc: new Set(), roots: new Set(), conflict: false }; arts.set(url, a); }
    const t = seenAt(f[c.added], day);
    if (t && (!a.seen || t < a.seen)) a.seen = t;
    // the actor's country, else the country its CAMEO actor code opens with ("ZWEGOV": Zimbabwe's government)
    for (const [k, code] of [[c.a1cc, c.a1], [c.a2cc, c.a2]]) { const id = a3.get(String(f[k] || "").toUpperCase()) || a3.get(String(f[code] || "").slice(0, 3).toUpperCase()); if (id) a.cc.add(id); }
    if (f[c.root]) a.roots.add(String(Number(f[c.root])).padStart(2, "0"));
    if (KEEP_QUAD.has(f[c.quad])) a.conflict = true;
  }
  return { read, bad };
}
// DATEADDED: YYYYMMDDHHMMSS (2.0) or YYYYMMDD (1.0, the day only) -> "YYYY-MM-DDTHH:MM"; never outside the day the file is for
function seenAt(v, day) {
  const s = String(v || "").trim();
  const d = s.length >= 8 ? s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8) : "";
  if (d !== day) return day + "T00:00";
  return s.length >= 12 ? d + "T" + s.slice(8, 10) + ":" + s.slice(10, 12) : d + "T00:00";
}
/** A readable headline from the link's own words, or "" when the link has none (ids only). */
export function titleFromUrl(url) {
  let u; try { u = new URL(url); } catch (e) { return ""; }
  let path = u.pathname; try { path = decodeURIComponent(path); } catch (e) { /* a malformed escape: the raw path */ }
  const parts = path.split("/").filter(Boolean).map((p) => p.replace(/\.(s?html?|php|aspx?|cms|ece)$/i, ""));
  let best = "";
  for (const p of parts) {
    const words = p.split(/[-_+]+/).filter((w) => /[a-zÀ-￿]/i.test(w) && !/^\d+$/.test(w) && !/^[0-9a-f]{8,}$/i.test(w) && w.length < 40);
    if (words.length >= 3 && words.join(" ").length > best.length) best = words.join(" ");
  }
  if (!best) return "";
  best = best.replace(/\s+/g, " ").trim().slice(0, 200);
  return best.charAt(0).toUpperCase() + best.slice(1);
}
export const domainOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
/** The day's archive rows, in the news index's 10 fields, newest first. flags: "x" from an outside list (GDELT), "u" headline
    read from the link. summary: the GDELT event root codes it carries. */
export function rowsOf(arts) {
  const out = [];
  for (const a of arts.values()) {
    if (!a.conflict) continue;
    const t = titleFromUrl(a.url), dom = domainOf(a.url);
    if (!dom) continue;
    out.push([[...a.cc].sort().join(","), a.seen, t || dom + " report", "", dom, a.url, "GDELT event codes " + [...a.roots].sort().join(","), "xu", "", ""]);
  }
  return out.sort((x, y) => (x[1] > y[1] ? -1 : x[1] < y[1] ? 1 : x[5] < y[5] ? -1 : 1));
}
/** The days still to fetch, newest first: from `last` back to GDELT_START, skipping days sealed already. */
export function daysTodo(sealed, last, max) {
  const have = new Set(sealed || []), out = [];
  for (let t = Date.parse(last + "T00:00:00Z"); out.length < max; t -= 864e5) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d < GDELT_START) break;
    if (!have.has(d)) out.push(d);
  }
  return out;
}

/** The first file in a zip archive (GDELT's files hold one CSV each), read through the central directory, so sizes are right
    even when the local header leaves them out. Stored and deflated entries only; anything else is refused. */
import zlib from "node:zlib";
export function unzipFirst(buf) {
  const b = Buffer.from(buf);
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (b.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error("not a zip file");
  const cd = b.readUInt32LE(e + 16);
  if (b.readUInt32LE(cd) !== 0x02014b50) throw new Error("zip directory not found");
  const method = b.readUInt16LE(cd + 10), csize = b.readUInt32LE(cd + 20), usize = b.readUInt32LE(cd + 24), off = b.readUInt32LE(cd + 42);
  if (usize > 512 * 1024 * 1024) throw new Error("zip entry too large");
  if (b.readUInt32LE(off) !== 0x04034b50) throw new Error("zip entry not found");
  const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28), data = b.subarray(start, start + csize);
  if (method === 0) return data;
  if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: 512 * 1024 * 1024 });
  throw new Error("zip method " + method + " not supported");
}
