// Issue data sets: the rule in tools/issue_sets.json, shared by tools/refresh_layerfeed.mjs (every news refresh) and
// tools/issue_backfill.mjs (once, from the news archive). Pure functions: no files, no network. docs/LAYER-FEED.md.
const LATIN = /[a-z]/i;
const quote = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// one of these words, at the start of a word (Thai is written without spaces, so there it matches anywhere)
function words(list) {
  if (!list || !list.length) return null;
  return new RegExp(list.map((w) => (LATIN.test(w) ? "(?<![\\p{L}\\p{N}])" : "") + quote(w)).join("|"), "iu");
}
// text, and whether the headline is filed under the set's own country. A neighbor's headline must name a place in the set's country
// ("place"); the country's own press is taken to mean home unless the headline names somewhere else ("elsewhere") and no home place.
export function compile(s) {
  const strong = words(s.strong), subject = words(s.subject), action = words(s.action), exclude = words(s.exclude), place = words(s.place), elsewhere = words(s.elsewhere);
  const here = (text, own) => !place || place.test(text) || (own && !(elsewhere && elsewhere.test(text)));
  return (text, own = true) => !(exclude && exclude.test(text)) && !!((strong && strong.test(text)) || (subject && action && subject.test(text) && action.test(text))) && here(text, own);
}
// a news row belongs to the set's own country when the pool filed it there
export const isOwn = (s, ccs) => String(ccs).split(",").includes(s.cc);
// the set's own planted headlines -> the ones its rule gets wrong ([] = sound). A set with no "yes" headline cannot prove it can fire.
export function selfCheck(s) {
  const c = s.check || {}, yes = c.yes || [], no = c.no || [];
  let rule; try { rule = compile(s); } catch (e) { return ["the rule does not compile: " + e.message]; }
  if (!yes.length) return ["no headline to prove the rule can match"];
  const n = c.neighbor || {}, nYes = n.yes || [], nNo = n.no || [];   // the same, for headlines filed under a neighbor
  if (s.place && !(nYes.length && nNo.length)) return ["no headline to prove how the rule treats a neighbor's news"];
  return yes.filter((t) => !rule(t)).concat(nYes.filter((t) => !rule(t, false))).map((t) => "missed: " + t)
    .concat(no.filter((t) => rule(t)).concat(nNo.filter((t) => rule(t, false))).map((t) => "wrongly matched: " + t));
}
const titleKey = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// rows (news pool) and old items (last file) -> the set's items, newest first, one per link and per identical headline
export function pick(s, rows, old, geoOf, now) {
  const rule = compile(s), from = new Date(now - s.days * 864e5).toISOString().slice(0, 16), to = new Date(now + 36e5).toISOString().slice(0, 16);
  const all = rows.map((r) => {
    const c = String(r[0]).split(","), it = { l: s.layer, q: 1, d: r[1], t: r[2], s: r[4], u: r[5] };
    if (r[3]) it.o = r[3];
    if (r[7]) it.f = r[7];
    if (!c.includes(s.cc)) it.c = c.find((x) => s.from.includes(x));   // a neighbor's headline names its country
    const g = geoOf(r[5]); if (g) it.g = [g.n, g.la, g.lo, g.p];
    return it;
  }).concat(old).filter((i) => i.d >= from && i.d <= to && rule(i.t + " \n " + (i.o || ""), !i.c));
  // newest first; on the same headline an outlet's own link comes before a search engine's copy
  const via = (i) => (/\(via /.test(i.s) ? 1 : 0);
  const link = new Set(), title = new Set();
  return all.sort((a, b) => via(a) - via(b) || (a.d < b.d ? 1 : a.d > b.d ? -1 : 0))
    .filter((i) => { const k = titleKey(i.t); if (link.has(i.u) || title.has(k)) return false; link.add(i.u); title.add(k); return true; })
    .sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.u < b.u ? -1 : 1)).slice(0, s.max);
}
