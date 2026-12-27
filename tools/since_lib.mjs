// Since when? (rules since-v1), the pure parts (no files, no network), shared by tools/since.mjs and tests/since.test.mjs.
// Weekly firsts 28 Dec 2026, idea 1.
// "The first in 65 years", "the worst since 2006", "a 31-year high": news leans on these lines to say how big something is, and
// nobody lines them up. This reads them out of the headlines OSAP already holds, works out the year each one points back to, and
// puts together the outlets that make the same claim. When two outlets point to clearly different years for what looks like the
// same event, it says so: they may be counting different things ("first execution" against "first by firing squad"), one may be
// repeating an old line, or one may be wrong. OSAP never says which. Every line is the outlet's claim, never OSAP's.
// Fixed rules, no AI:
//   claim   a ranking word (first, worst, highest, deadliest ...) with a year to look back to: "since 2006", "since World War II",
//           "in 65 years", "in more than four decades", "31-year high". Months, "in history", "on record" and "ever" give no year
//           to check and are left out;
//   years   the claim's look-back as a range [from, to], as loose as the words are: "since 2006" is that year; "in 14 years" is a
//           year either way; "in 150 years" is a round number, 5% either way; "nearly" and "more than" open one side;
//   group   the same kind of ranking word, at least WORDS shared words of the headline, half or more of the shorter one's, within
//           GAP_D days of a report already in the group; two groups that point to the same year need only TWIN words in common;
//   differ  two outlets' ranges are at least APART years from touching (smaller gaps are rounding, not disagreement), a headline
//           on each side ranks the same thing (rivals()), and at least DIFFER_N outlets are in the group. Headlines that fail this
//           are not shown as differing: two universities or two countries each having a "first in years" is not a disagreement.
import crypto from "node:crypto";
import { stem } from "./threads_lib.mjs";
import { outletName } from "./stories_lib.mjs";

export const SSCHEMA = "osap-since/1", RULES = "since-v1";
// days of headlines read, shared words a pair needs, their share of the shorter headline, days between a group's reports, years
// between two ranges before they "differ", words two same-year groups share, outlets a difference needs, words looked at each side of
// the ranking words, claims kept a file, reports shown a claim
export const DAYS = 14, WORDS = 3, SHARE = 0.5, GAP_D = 3, APART = 2, TWIN = 2, DIFFER_N = 3, NEAR = 3, MAX = 120, MAX_ROWS = 12;

const NUM = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
// the ranking words by what they rank; two headlines are only put together within one kind
const KIND = [
  ["first", /\bfirst\b/i],
  ["low", /\b(lowest|fewest|smallest|weakest|coldest|shortest|slowest|\d+-year low)\b/i],
  ["high", /\b(highest|largest|biggest|strongest|hottest|warmest|longest|heaviest|fastest|most|\d+-year high)\b/i],
  ["worst", /\b(worst|deadliest|driest|wettest|bloodiest)\b/i],
];
const RANK = /\b(first|lowest|fewest|smallest|weakest|coldest|shortest|slowest|highest|largest|biggest|strongest|hottest|warmest|longest|heaviest|fastest|most|worst|deadliest|driest|wettest|bloodiest)\b/i;
const Q = "(nearly|almost|over|more than|at least|about|around|some)?";
const N = "(\\d{1,3}|" + Object.keys(NUM).join("|") + ")";
const R_SINCE = /\bsince\s+(?:[a-z]+\s+){0,2}?((?:1[6-9]|20)\d\d)\b(?!\s*(?:people|dead|homes|troops))/i;
const R_WAR = /\bsince\s+(?:the\s+)?(?:end\s+of\s+|start\s+of\s+)?(?:the\s+)?(?:World War (?:II|Two|2)|WWII|WW2|second world war)\b/i;
const R_IN = new RegExp("\\bin\\s+(?:the\\s+(?:last|past)\\s+)?" + Q + "\\s*" + N + "\\s+(years?|decades?|century|centuries)\\b(?!['’]?\\s*(?:time|jail|prison|old))", "i");
const R_HIGH = /\b(\d{1,3})-year[- ](high|low)\b/i;

/** The look-back of one headline: { kind, lo, hi, say } or null. lo and hi are the years the claim can point back to, as loose as
 *  its words; say is the outlet's own wording. year: the year of the report. */
export function lookback(title, year) {
  const t = String(title || "").replace(/\s+/g, " ");
  const hl = t.match(R_HIGH), rk = t.match(RANK);
  if (hl) { const n = +hl[1]; return n >= 2 ? { kind: hl[2].toLowerCase(), ...round(year, n, 1, ""), say: hl[0] } : null; }
  if (!rk) return null;
  // a colon ends the claim: "India's deadliest mine disasters: major tragedies since 1936" is a list, not a look-back
  const kind = (KIND.find((k) => k[1].test(rk[0])) || [])[0], rest = t.slice(rk.index).split(/:\s/)[0];
  let m;
  if ((m = rest.match(R_SINCE))) { const y = +m[1]; return y < year ? { kind, lo: y, hi: y, say: m[0] } : null; }
  if ((m = rest.match(R_WAR))) return { kind, lo: 1939, hi: 1945, say: m[0] };
  // "for the first time in 65 years" and "in 65 years, the first": only after the ranking word, where the words belong together
  if ((m = rest.match(R_IN))) {
    const n = /^\d/.test(m[2]) ? +m[2] : NUM[m[2].toLowerCase()], unit = /^d/i.test(m[3]) ? 10 : /^c/i.test(m[3]) ? 100 : 1;
    if (!n || n * unit < 2) return null;
    return { kind, ...round(year, n, unit, (m[1] || "").toLowerCase()), say: m[0].trim() };
  }
  return null;
}
// n units back from year: a decade is loose by its own size, a round number of years by 5%, any other by a year
function round(year, n, unit, q) {
  const back = n * unit, tol = unit > 1 ? Math.max(2, Math.round(unit / 4)) : back % 10 ? 1 : Math.max(1, Math.round(back * 0.05));
  const more = Math.max(tol, unit > 1 ? unit : Math.round(back * 0.1));
  if (/^(over|more than|at least)$/.test(q)) return { lo: year - back - Math.max(more, back >= 10 && back % 10 === 0 ? 9 : 0), hi: year - back };
  if (/^(nearly|almost)$/.test(q)) return { lo: year - back - 1, hi: year - back + more };
  return { lo: year - back - tol, hi: year - back + tol };
}

const STOP = new Set(("the and for with from into over more than that this have has had was were will would its their his her who what when after amid says said say year years decade decades century time since first last past nearly almost about around some least " +
  "highest lowest largest biggest strongest worst deadliest most new report reports news level levels record high low war world two three four five six seven eight nine ten all are not but out off one per").split(" ").map(stem));
const PEOPLE = { russian: "russia", chinese: "china", japanese: "japan", ukrainian: "ukraine", iranian: "iran", iraqi: "iraq", israeli: "israel", korean: "korea", indian: "india",
  american: "usa", british: "britain", french: "france", german: "germany", turkish: "turkey", syrian: "syria", spanish: "spain", italian: "italy", polish: "poland", taiwanese: "taiwan",
  australian: "australia", finnish: "finland", brazilian: "brazil", thai: "thailand", vietnamese: "vietnam", filipino: "philippines", philippine: "philippines" };
/** the content words of a headline (stems), without the look-back's own words; names are cut at the outlet's section tag */
export function wordsOf(title, say = "") {
  const t = String(title || "").replace(say, " ").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’]s\b/g, "").replace(/\bu\.?s\.?(?=\W|$)/g, " usa ");
  return new Set((t.match(/[a-z][a-z-]{2,}/g) || []).flatMap((w) => w.split("-")).filter((w) => w.length > 2).map((w) => stem(PEOPLE[w] || w)).filter((w) => !STOP.has(w)));
}

/** Two ranges are clearly apart: at least APART years from touching. */
export const apart = (a, b) => Math.max(a.lo, b.lo) - Math.min(a.hi, b.hi) >= APART;
const ms = (d) => Date.parse(String(d || "").slice(0, 16) + "Z");
const h12 = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 12);

/** Index rows ([cc list, date, English headline, original, outlet, link, summary, flags, ...]) -> claims, one per outlet and link:
 *  { cc, d, t, o, u, mt, orig, kind, lo, hi, say, w }. drop(text) -> true leaves sport and show business out. */
export function claimsOf(rows, drop = null) {
  const seen = new Set(), out = [];
  for (const r of rows || []) {
    const t = String(r[2] || ""), flags = String(r[7] || ""), d = String(r[1] || "").slice(0, 16), y = +d.slice(0, 4);
    // a headline still in its own language has no English words to read
    if (!isFinite(ms(d)) || !RANK.test(t) && !R_HIGH.test(t)) continue;
    const lb = lookback(t, y);
    if (!lb || (drop && drop(t))) continue;
    const o = outletName(r[4]), key = o + "|" + t.toLowerCase().replace(/\W+/g, " ").trim();
    if (seen.has(key) || seen.has(r[5])) continue;
    seen.add(key); seen.add(r[5]);
    out.push({ cc: String(r[0] || "").split(",").filter(Boolean), d, t, o, u: String(r[5] || ""), mt: flags.includes("m"), orig: flags.includes("m") ? String(r[3] || "") : "", ...lb, w: wordsOf(t, lb.say) });
  }
  return out.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.u < b.u ? -1 : 1));
}

/** do two claims read as the same event? */
export function same(a, b) {
  if (a.kind !== b.kind && !(a.kind === "worst" && b.kind === "high") && !(a.kind === "high" && b.kind === "worst")) return false;
  if (Math.abs(ms(a.d) - ms(b.d)) > GAP_D * 864e5) return false;
  let n = 0; for (const x of a.w) if (b.w.has(x)) n++;
  return n >= WORDS && n >= SHARE * Math.min(a.w.size, b.w.size);
}

// the content words within NEAR of the ranking words and the look-back: what the headline says is the first or the worst
function near(c) {
  const at = c.t.indexOf(c.say), rk = c.t.match(RANK), a = Math.min(at < 0 ? 0 : at, rk && rk.index < at ? rk.index : at < 0 ? 0 : at), b = Math.max(at, 0) + c.say.length;
  const pick = (l) => l.filter((w) => c.w.has(w));
  const list = (t) => (t.match(/[\p{L}'’-]+/gu) || []).flatMap((w) => [...wordsOf(w)]);
  return new Set([...pick(list(c.t.slice(0, a))).slice(-NEAR), ...pick(list(c.t.slice(a, at < 0 ? a : at))), ...pick(list(c.t.slice(b))).slice(0, NEAR)]);
}
// "Pusan National University" against "Yonsei University": named bodies of one kind that do not match are two events
const BODY = /([A-Z][\w'’-]+)\s+(?:National\s+)?(University|College|School|Hospital|Province|Prefecture|County|District|Airport|Port)\b/g;
function bodies(t) { const m = {}; for (const x of String(t).matchAll(BODY)) (m[x[2]] = m[x[2]] || new Set()).add(x[1].toLowerCase()); return m; }

/** Can two claims with different years be about the same ranking? They share at least two words around the ranking words, WORDS in
 *  all and a third of the longer headline's, and do not name two different bodies of one kind. */
export function rivals(a, b) {
  const A = near(a), B = near(b); let n = 0, all = 0;
  for (const x of A) if (B.has(x)) n++;
  for (const x of a.w) if (b.w.has(x)) all++;
  if (n < 2 || all < WORDS || all < Math.max(a.w.size, b.w.size) / 3) return false;
  const P = bodies(a.t), Q = bodies(b.t);
  return !Object.keys(P).some((k) => Q[k] && ![...P[k]].some((x) => Q[k].has(x)));
}

/** Claims -> groups. A report joins the group whose reports it matches best, and only when it matches at least half of them, so a
 *  chain of loosely alike headlines does not run two events together. */
export function groupClaims(claims) {
  const G = [];
  for (const c of claims) {
    let best = null, bestN = 0;
    for (const g of G) {
      if (ms(c.d) - ms(g[g.length - 1].d) > GAP_D * 864e5) continue;
      const n = g.filter((x) => same(x, c)).length;
      if (n && n * 2 >= g.length && n > bestN) { best = g; bestN = n; }
    }
    if (best) best.push(c); else G.push([c]);
  }
  // the same event told in other words ("crude output", "oil production"): the same tight year and TWIN common words are enough
  for (let i = 0; i < G.length; i++) for (let j = i + 1; j < G.length; j++) if (twins(G[i], G[j])) { G[i] = G[i].concat(G[j]).sort((a, b) => (a.d < b.d ? -1 : 1)); G.splice(j, 1); j = i; }
  return G;
}
const common = (g) => { const n = {}; g.forEach((c) => c.w.forEach((x) => (n[x] = (n[x] || 0) + 1))); return new Set(Object.keys(n).filter((x) => n[x] * 2 >= g.length)); };
function twins(g, h) {
  if (g[0].kind !== h[0].kind) return false;
  const a = sidesOf(g)[0], b = sidesOf(h)[0];
  if (a.hi - a.lo > 2 || b.hi - b.lo > 2 || Math.max(a.lo, b.lo) - Math.min(a.hi, b.hi) > 1) return false;
  if (Math.max(ms(g[0].d), ms(h[0].d)) - Math.min(ms(g[g.length - 1].d), ms(h[h.length - 1].d)) > GAP_D * 864e5) return false;
  const A = common(g), B = common(h); let n = 0; for (const x of A) if (B.has(x)) n++;
  return n >= TWIN;
}

/** The sides of a group: reports whose ranges touch stand together, the tightest claims first so a loose one joins the year it
 *  fits. Each side: { lo, hi, rows }. Differing sides are apart() from each other. */
export function sidesOf(g) {
  const S = [];
  for (const c of g.slice().sort((a, b) => (a.hi - a.lo) - (b.hi - b.lo) || (a.d < b.d ? -1 : 1))) {
    const s = S.find((x) => !apart(x, c));
    if (s) { s.rows.push(c); } else S.push({ lo: c.lo, hi: c.hi, rows: [c] });
  }
  return S.sort((a, b) => b.rows.length - a.rows.length || (a.rows[0].d < b.rows[0].d ? -1 : 1));
}

/** Words at least half of one side's headlines use and none of any other side's: often the reason the years differ. */
export function onlyHere(S, i) {
  const n = {}, other = new Set(S.flatMap((s, j) => (j === i ? [] : s.rows.flatMap((r) => [...r.w]))));
  for (const r of S[i].rows) for (const x of r.w) if (!other.has(x)) n[x] = (n[x] || 0) + 1;
  // shown as the headline spells it
  const spell = (x) => { for (const r of S[i].rows) for (const w of r.t.match(/[\p{L}][\p{L}'’-]*/gu) || []) if (wordsOf(w).has(x)) return w; return ""; };
  return Object.entries(n).filter(([, k]) => k * 2 >= S[i].rows.length).sort((a, b) => b[1] - a[1]).map(([x]) => spell(x)).filter((w, k, l) => w && l.indexOf(w) === k).slice(0, 4);
}

/** Rows -> the page's claims: [{ id, cc, kind, d0, d, n (outlets), differ, q (archive words), s: [{ lo, hi, only, r: [[outlet, date, headline, link, says, original]] }] }].
 *  A claim is kept when two outlets make it. Differing ones first, then the most carried. */
export function build(rows, drop = null, max = MAX) {
  const out = [];
  for (const g of groupClaims(claimsOf(rows, drop))) {
    const outlets = new Set(g.map((c) => c.o));
    if (outlets.size < 2) continue;
    let S = sidesOf(g);
    // a side stands against the main one only when a headline of another outlet on it ranks the same thing; the rest are other
    // events that share words, and are left out rather than shown as a disagreement
    if (S.length > 1) S = [S[0], ...S.slice(1).filter((b) => outlets.size >= DIFFER_N && S[0].rows.some((x) => b.rows.some((y) => x.o !== y.o && rivals(x, y))))];
    const kept = S.flatMap((s) => s.rows), differ = S.length > 1;
    if (kept.length < g.length) { g.length = 0; g.push(...kept.sort((a, b) => (a.d < b.d ? -1 : 1))); outlets.clear(); g.forEach((c) => outlets.add(c.o)); }
    if (outlets.size < 2) continue;
    const n = {}; g.forEach((c) => c.w.forEach((x) => (n[x] = (n[x] || 0) + 1)));
    const cc = {}; g.forEach((c) => c.cc.forEach((x) => (cc[x] = (cc[x] || 0) + 1)));
    out.push({
      id: "sin-" + h12(g[0].u), cc: Object.entries(cc).sort((a, b) => b[1] - a[1]).map((x) => x[0]).slice(0, 8), kind: g[0].kind, d0: g[0].d, d: g[g.length - 1].d, n: outlets.size, differ,
      q: Object.entries(n).filter(([, k]) => k * 2 >= g.length).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([x]) => x),
      s: S.map((s, i) => ({ lo: s.lo, hi: s.hi, n: new Set(s.rows.map((c) => c.o)).size, only: S.length > 1 ? onlyHere(S, i) : [],
        r: s.rows.slice().sort((a, b) => (a.d < b.d ? -1 : 1)).slice(0, MAX_ROWS).map((c) => [c.o, c.d, c.t, c.u, c.say].concat(c.orig ? [c.orig] : [])) })),
    });
  }
  out.sort((a, b) => b.differ - a.differ || b.n - a.n || (a.d < b.d ? 1 : -1));
  return out.slice(0, max);
}
