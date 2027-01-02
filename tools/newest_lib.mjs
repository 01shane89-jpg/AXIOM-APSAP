// Newest articles worldwide (rules newest-v1): the headlines GDELT read in the last three hours, for a story OSAP's own feeds don't
// carry yet (owner 2027-01-02: "Yes please let's close the gap"). GDELT publishes a file every 15 minutes, one for English and one for
// 65 other languages; each row names the page, its site and its headline. Free, no key. Its own search service is not used: it asks
// heavy users to stay off it, and it turned OSAP's server away.
// It is a pointer to an article and nothing more: no record is made, nothing is rated, and only the headline is searched, in the
// article's own language. A page is listed when GDELT read it, which is not when it was published and never "first".
import { unzipFirst, CITE } from "./gdelt_lib.mjs";
import { CLIENT } from "./client_name.mjs";
import { decode } from "./fulltext_lib.mjs";

export const HOURS = 3, SLOT = 15 * 60e3, FILE_MS = 8000, KEEP_SLOTS = 32, AT_ONCE = 5, MAX_ZIP = 16 * 1024 * 1024;
const ROOT = "https://data.gdeltproject.org/gdeltv2/";
export const stamp = (ms) => new Date(ms).toISOString().replace(/\D/g, "").slice(0, 14);
const ofStamp = (s) => { const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(String(s || "")); return m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`) : NaN; };
const low = (s) => String(s || "").normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** One file's articles: [{ t: headline, k: headline in search form, u, site, seen, pub }]. Rows without a headline or a web address are left out. */
export function rowsOf(csv, seen) {
  const out = [];
  for (const line of csv.split("\n")) {
    const f = line.split("\t", 5); if (f[2] !== "1" || !/^https?:\/\/[^\s"'<>]+$/.test(f[4] || "")) continue;
    const m = /<PAGE_TITLE>([^<]{1,600})<\/PAGE_TITLE>/.exec(line); if (!m) continue;
    const t = decode(m[1]).replace(/[\u0000-\u001f\s]+/g, " ").trim().slice(0, 300); if (t.length < 8) continue;
    const p = ofStamp((/<PAGE_PRECISEPUBTIMESTAMP>(\d{14})</.exec(line) || [])[1]);
    // a page's own time is used only when it is not in the future
    out.push({ t, k: low(t), u: f[4], site: String(f[3] || "").slice(0, 80), seen, pub: isFinite(p) && p <= seen + SLOT ? p : null });
  }
  return out;
}
/** Headlines holding every word, newest first; the same headline on several sites is one line that says so. */
export function match(rows, words) {
  const w = words.map(low).filter(Boolean), by = new Map(), urls = new Set(); if (!w.length) return [];
  for (const r of rows) {
    if (urls.has(r.u) || !w.every((x) => r.k.includes(x))) continue; urls.add(r.u);
    const h = by.get(r.k); if (!h) by.set(r.k, { ...r, sites: new Set([r.site]) }); else { h.sites.add(r.site); if (r.seen < h.seen) Object.assign(h, { u: r.u, site: r.site, seen: r.seen, pub: r.pub }); }
  }
  return [...by.values()].sort((a, b) => (b.pub || b.seen) - (a.pub || a.seen));
}
const kept = new Map();   // files already read by this copy of the function: a file never changes once published
export function forget() { kept.clear(); }
async function file(name, seen, get) {
  if (kept.has(name)) return kept.get(name);
  const r = await get(ROOT + name, { headers: { "user-agent": CLIENT }, signal: AbortSignal.timeout(FILE_MS) });
  if (r.status === 404) return null;
  if (!r.ok || +(r.headers && r.headers.get("content-length")) > MAX_ZIP) throw new Error("not read");
  const rows = rowsOf(unzipFirst(Buffer.from(await r.arrayBuffer())).toString("utf8"), seen);
  kept.set(name, rows); while (kept.size > KEEP_SLOTS) kept.delete(kept.keys().next().value);
  return rows;
}
const z = (ms) => { const s = new Date(ms).toISOString(); return s.slice(8, 10) + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+s.slice(5, 7) - 1] + " " + s.slice(11, 13) + s.slice(14, 16) + "Z"; };
/** The collection's search, in the shape tools/source_docs_lib.mjs expects. Files that could not be read are said, never passed over. */
export async function newest(o, get, now) {
  const top = Math.floor(now / SLOT) * SLOT, jobs = [], rows = []; let bad = 0, last = 0, next = 0;
  for (let k = 0; k <= HOURS * 4; k++) for (const s of ["", ".translation"]) jobs.push({ k, s, at: top - k * SLOT });
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      try { const l = await file(stamp(j.at) + j.s + ".gkg.csv.zip", j.at, get); if (l) { rows.push(l); last = Math.max(last, j.at); } else if (j.k > 2) bad++; /* the newest files may not be out yet */ } catch { bad++; }
    }
  }));
  if (!rows.length) return { fail: true };
  const list = match(rows.flat(), o.words);
  return { total: list.length, items: list.map((r) => ({ title: r.t, kind: "News article", who: r.site, date: new Date(r.pub || r.seen).toISOString().slice(0, 10), u: r.u, read: r.u, at: r.pub || r.seen, own: !!r.pub,
    note: (r.pub ? "Its own time: " + z(r.pub) : "Read by GDELT: " + z(r.seen) + "; the page gives no time of its own") + (r.sites.size > 1 ? ". Same headline on " + r.sites.size + " sites" : "") + "." })),
    partial: "Headlines " + CITE.name + " read from " + z(top - HOURS * 36e5) + " to " + z(last) + ", in each article's own language" + (bad ? ". " + bad + " of " + jobs.length + " files could not be read, so some may be missing" : "") };
}
