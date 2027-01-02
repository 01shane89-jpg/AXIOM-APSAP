// A claim trail for every story on screen: the pure parts (no files, no network), shared by tools/news_stories.mjs (the last 72 hours),
// tools/trails_past.mjs (older reports still on the page) and tests/trails.test.mjs. Owner, 1 Jan 2027, on a story that said "No trail
// yet": "why doesn't this have a claim trail? If we have it on our app it needs a claim trail".
// Go deeper (tools/threads_lib.mjs) keeps each country's 30 most carried stories and 100 reports of each. The rest was worked out and
// then dropped: the photographed CBS report sat in a story OSAP had filed under Cuba, while the reader was on the United States page.
// This keeps it, in a file of its own that is fetched only when a reader opens a trail it is needed for. For one country, every
// report filed under it or naming it is one of:
//   in a Go deeper story, here or under another country          at[key] = "cc:id", and big["cc:id"] = [outlets, headline, lead link, reports]
//   in a smaller story (two outlets or more)                     at[key] = its place in g
//   alone                                                        its key in one: no other outlet OSAP reads was matched to it
// and for one alone, cite[key] is the outlet its headline gives as its source, "" when it credits sources it does not name
// (tools/lineage_lib.mjs). A report in none of them was not read here, and the page says that instead.
// Same rules as Go deeper and Story coverage: words in headlines, by machine. "Alone" is never "nobody else reported it".
// keyOf is a 41-bit mark of the link, not the link, so the file stays small; the page makes the same one (assets/osap-followtrail.js).
import { lineage, sourceIn } from "./lineage_lib.mjs";
import { UNNAMED } from "./voices_lib.mjs";
import { stems } from "./threads_lib.mjs";

export const TRSCHEMA = "osap-trails/1", KEEP_ROWS = 24;
export function keyOf(u) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < u.length; i++) { const c = u.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (511 & b) + (a >>> 0)).toString(36).padStart(8, "0");
}
// A smaller story is shown as the trail itself, with nobody having looked at it, so its headlines must be alike to one another and not
// only to the group's shared words: read side by side on 1 Jan 2027, pairs under 0.25 were about half wrong and pairs from 0.3 nearly all right.
export const CLOSE = 0.3;
/** how alike two of these reports' headlines are, 0 to 1: the words they share, weighted by how rare each is among R (cosine) */
export function likeness(R) {
  const df = new Map(), ws = new Map();
  for (const r of R) { const w = [...stems(r.title)]; ws.set(r.link, w); for (const x of w) df.set(x, (df.get(x) || 0) + 1); }
  const idf = new Map([...df].map(([x, n]) => [x, Math.log((R.length + 1) / n) ** 2])), sets = new Map(), size = new Map();
  for (const [u, w] of ws) { sets.set(u, new Set(w)); size.set(u, Math.sqrt(w.reduce((s, x) => s + idf.get(x), 0)) || 1); }
  return (a, b) => {
    const A = ws.get(a.link), B = sets.get(b.link); if (!A || !B) return 0;
    let s = 0; for (const x of A) if (B.has(x)) s += idf.get(x);
    return s / (size.get(a.link) * size.get(b.link));
  };
}
/** a group's reports put into the stories whose headlines are alike (each to at least one other): only those of two outlets or more */
export function split(items, like) {
  const L = [...items], out = [];
  while (L.length) {
    const g = [L.pop()];
    for (let i = 0; i < g.length; i++) for (let j = L.length - 1; j >= 0; j--) if (like(g[i], L[j]) >= CLOSE) { g.push(L[j]); L.splice(j, 1); }
    if (outlets(g) > 1) out.push(g);
  }
  return out;
}
const outlets = (l) => new Set(l.map((r) => r.outlet.toLowerCase())).size;

/** A smaller story as the page reads it, in Go deeper's row format. items: its reports ({ outlet, kind, home, occ, date, ms, link, title,
 *  orig, flags, how }). Past KEEP_ROWS the earliest and the newest are kept; n and r always say the whole. */
export function small(items) {
  const L = [...items].sort((a, b) => a.ms - b.ms || (a.link < b.link ? -1 : 1));
  const keep = L.length > KEEP_ROWS ? [...L.slice(0, KEEP_ROWS / 2), ...L.slice(-KEEP_ROWS / 2)] : L, at = new Map(keep.map((r, i) => [r, i]));
  const lead = L.find((r) => !r.orig && !/m/.test(r.flags)) || L.find((r) => !r.orig) || L[0];
  return { t: lead.title, n: outlets(L), r: L.length, d0: L[0].date, d: L[L.length - 1].date,
    rows: keep.map((r) => [r.outlet, r.kind, r.home, r.occ || "", r.date, r.link, r.title, /m/.test(r.flags) ? 1 : 0, r.how === "inferred" ? 1 : 0]),
    lin: lineage(L.map((r) => ({ outlet: r.outlet, link: r.link, title: r.title, ms: r.ms, mt: /m/.test(r.flags), approx: /s/.test(r.flags) })), (i) => at.get(L[i])) };
}

/** Every country's trails. built: Map cc -> { R: its reports, copies: [[another link, its report]], threads: [{ id, n, t, u, reps, rows }] (Go deeper's, as listed), rest: [[report]] (every
 *  other group of reports), like: likeness(R) }. need(cc, link): keep this report's entry (default all). -> Map cc -> { n, at, big, g, one, cite } */
export function buildTrails(built, need = () => true) {
  // where each link stands, over all countries: the biggest listed story, and the biggest smaller one
  const big = new Map(), sm = new Map(), own = new Map(), info = {};
  for (const [cc, c] of built) {
    for (const t of c.threads) {
      info[cc + ":" + t.id] = [t.n, t.t, t.u, t.reps.length];
      const shown = new Set(t.rows.map((r) => r[5]));
      for (const r of t.reps) {
        own.set(cc + " " + r.link, shown.has(r.link) ? "" : cc + ":" + t.id);
        // another country's page is sent here only when another outlet's headline in the story is like this one
        const h = big.get(r.link); if (h && h.n >= t.n) continue;
        if (t.reps.some((q) => q.outlet.toLowerCase() !== r.outlet.toLowerCase() && c.like(r, q) >= CLOSE)) big.set(r.link, { n: t.n, v: cc + ":" + t.id });
      }
    }
    for (const l of c.rest.flatMap((x) => (x.length > 1 ? split(x, c.like) : []))) { const n = outlets(l), s = { n, l, cc }; for (const r of l) { const h = sm.get(r.link); if (!h || n > h.n || (n === h.n && cc < h.cc)) sm.set(r.link, s); } }
  }
  const out = new Map();
  for (const [cc, c] of built) {
    const at = {}, one = [], cite = {}, g = [], gi = new Map(), used = {}, to = (k, v) => { at[k] = v; used[v] = info[v]; };
    const put = (k, r, copy) => {
      const mine = own.get(cc + " " + r.link), b = big.get(r.link), s = sm.get(r.link);
      if (mine === "" && !copy) return; // Go deeper's own file for this country shows it
      if (mine != null) to(k, mine || here.get(r.link));
      else if (b && (!s || b.n >= s.n)) to(k, b.v);
      else if (s) { if (!gi.has(s)) { gi.set(s, g.length); g.push(small(s.l)); } at[k] = gi.get(s); }
      else {
        one.push(k);
        const src = sourceIn(r.title, r.outlet); if (src) cite[k] = src; else if (UNNAMED.test(r.title)) cite[k] = "";
      }
    };
    const here = new Map(); for (const t of c.threads) for (const r of t.reps) here.set(r.link, cc + ":" + t.id);
    for (const r of c.R) if (need(cc, r.link)) put(keyOf(r.link), r);
    for (const [u, r] of c.copies || []) if (need(cc, u)) put(keyOf(u), r, true);
    out.set(cc, { n: c.R.length, at, big: used, g, one: one.join(""), cite });
  }
  return out;
}
/** Where one link stands in a country's trails (the page's own copy of this is in assets/osap-followtrail.js) */
export function lookup(f, u) {
  const k = keyOf(u); if (k in f.at) return f.at[k];
  for (let i = 0; i < f.one.length; i += 8) if (f.one.startsWith(k, i)) return "one";
  return null;
}
