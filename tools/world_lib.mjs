// World view (owner 2026-11-15 "start new users in a global view"): the stories and headlines for the "World" area ("ww"),
// the area a first open of the app starts on. Pure parts (no files, no network), used by tools/news_stories.mjs and
// tests/world.test.mjs.
// Nothing new is gathered or judged here. World is a projection of what every country's Story coverage already holds
// (data/live/stories/<cc>.js, built from the news pool, which the analyst filter has already cleared of sport, celebrity
// and lifestyle): the stories carried by the most outlets, worldwide, each kept with its country. Rebuildable at any time.
//   worldStories(built)  -> the World Story coverage file's body (data/live/stories/ww.js)
//   worldNews(stories, newsOf, asof) -> the World news file's body (data/live/news/ww.js, window.ASAP_NEWS, items.ww)
import { relevance } from "./topics_lib.mjs";
import { stateOf } from "./voices_lib.mjs";
// daily_lib imports this file too; words is only called inside functions, so the order they load in does not matter
import { words } from "./daily_lib.mjs";
import { breakingFirst, live, BR_WORLD } from "./breaking_lib.mjs";

export const WW = "ww", MAX_WORLD = 40, PER_COUNTRY = 4, MAX_SRC = 10, FRESH_H = 24;
// sport and show business that can still reach a country's most-covered list through a word the filter keeps
const SOFT = /\b(football|soccer|cricket|tennis|golf|basketball|baseball|rugby|olympic\w*|world cup|premier league|champions league|fifa|nba|nfl|messi|ronaldo|striker|goalkeeper|coach|squad|qualifiers?|friendly|derby|formula (one|1)|f1|grand prix|motogp|ufc|boxing|marathon|celebrit\w*|actors?|actress|singers?|k-?pop|concerts?|album|box office|movies?|films?|oscars?|grammys?|fashion|horoscope|lottery)\b/i;

const ms = (d) => Date.parse(String(d || "").slice(0, 16) + "Z");

// Which blindspots (tools/stories_lib.mjs) World leaves out:
//   state-only    left out: only state media carried it, an official line no other outlet matched
//   outside-only  left out: no outlet of that country carried it, often because the story was filed under the wrong country (an
//                 Ebola toll in the Democratic Republic of the Congo filed under the Republic of the Congo, 27 Dec 2026)
//   state-silent  KEPT: three or more other outlets carried it and only that country's state media did not. That says nothing
//                 against the story. Until 28 Dec 2026 it was left out too, so World missed a US warship off Cuba (125 outlets),
//                 Finland intercepting a Russian missile (98) and the US chip export bill (61)
// (wk: it burst in the last day under headlines that name the country, so it is that country's news: the strike on Havana, 28 Dec 2026)
export const skipInWorld = (s) => s.b === "state-only" || (s.b === "outside-only" && !s.wk);

/** rows ([outlet, kind, home, outlet's country, ...]) counted as sources: state media of one government count once between them */
export function sources(rows) {
  const st = new Set(); let n = 0;
  for (const r of rows || []) { const g = stateOf(r[1], r[3]); if (g && st.has(g)) continue; if (g) st.add(g); n++; }
  return n;
}
// built: Map or [[cc, { stories, reports, outlets }]]; R: compiled relevance rules (tools/relevance.json), optional.
// Up to BR_WORLD stories breaking now come first, one a country (tools/breaking_lib.mjs), then the rest by rank.
// A story's rank: outlets that carried it (state media of one government count once), those in the last 24 hours counted twice, +3 when its headline is strong analyst
// news (security, disaster, crisis words).
// Two kinds of blindspot are left out (skipInWorld below). The same story filed under two countries (it names
// both) is kept once, under the country with more outlets on it; at most PER_COUNTRY stories per country, so one country's
// busy news day does not fill the world list.
export function worldStories(built, opt = {}) {
  const R = opt.R || null, max = opt.max || MAX_WORLD, per = opt.per || PER_COUNTRY, now = opt.end || Date.now(), hours = opt.hours || 72;
  const cand = [];
  let reports = 0, outlets = 0;
  for (const [cc, c] of built instanceof Map ? built : new Map(built)) {
    if (!c || cc === WW) continue;
    reports += c.reports || 0; outlets += c.outlets || 0;
    for (const s of c.stories || []) {
      if (!s || skipInWorld(s) || !s.t || !s.u || (s.n || 0) < 2) continue;
      const text = s.t + " " + (s.src || []).map((r) => r[6] || "").join(" ");
      if (SOFT.test(s.t)) continue;
      const rel = R ? relevance(R, text) : "keep";
      if (rel === "drop") continue;
      const t = ms(s.d);
      if (!isFinite(t) || now - t > hours * 36e5) continue;
      // outlets that filed in the last 24 hours count twice, so a story breaking now (the CIA breach, 24 Nov 2026: 26 outlets in
      // three hours) is not buried under three-day-old stories with more outlets in total
      const fresh = sources((s.src || []).filter((r) => { const d = ms(r[4]); return isFinite(d) && now - d <= FRESH_H * 36e5; }));
      const n = Math.max(1, (s.n || 0) - ((s.src || []).length - sources(s.src)));
      cand.push({ s, cc, rank: n + Math.min(fresh, n) + (rel === "strong" ? 3 : 0), t });
    }
  }
  moveOn(cand, now);
  cand.sort((a, b) => b.rank - a.rank || b.t - a.t || (a.cc < b.cc ? -1 : 1));
  // a story breaking now leads, whatever the older ones have gathered over three days (tools/breaking_lib.mjs)
  const first = breakingFirst(cand, (x) => (x.s.br && x.s.br.from ? null : live(x.s, now)), BR_WORLD, true), leads = new Set(first.lead);
  const seenLink = new Set(), byCc = new Map(), out = [];
  for (const x of first.list) {
    if (out.length >= max) break;
    const links = [x.s.u, ...(x.s.src || []).map((r) => r[5])].filter(Boolean);
    if (links.some((l) => seenLink.has(l))) continue;
    if ((byCc.get(x.cc) || 0) >= per) continue;
    links.forEach((l) => seenLink.add(l));
    byCc.set(x.cc, (byCc.get(x.cc) || 0) + 1);
    // where each outlet is based is told against the story's own country (o.dom = based there). "Who carried it" keeps the
    // lead and the first outlets (srcMore: how many more the country's own Story coverage lists), so World stays light to load
    const head = headNow(x.s, now), u = head.u || x.s.u;
    const lead = (x.s.src || []).filter((r) => r[5] === u), rest = (x.s.src || []).filter((r) => r[5] !== u);
    const src = lead.concat(rest).slice(0, MAX_SRC), more = (x.s.src || []).length - src.length;
    // the blindspot mark is about one country's state media and the page lists marked stories only under Blindspots, which World
    // does not have, so it stays on the country's own Story coverage
    const { b, br, ...story } = x.s;
    out.push({ ...story, ...head, src, ...(more > 0 ? { srcMore: more } : {}), ...(leads.has(x) ? { br } : {}), cc: x.cc });
  }
  return { cc: WW, hours, reports, outlets, countries: byCc.size, stories: out };
}

// A country's most reported stories, for Today's Top stories on every plan (owner 1 Jan 2027: a state commission's report carried by 28
// outlets was not in Top stories, while a one-outlet headline about party snacks was, because the page picks headlines by topic words
// and time before it looks at outlets). Up to MOST_KEEP stories, those with the most outlets in the last 24 hours first (state media of
// one government count once, MOST_MIN at least), whatever their subject; the same stories are left out as on World (skipInWorld, sport
// and show business). The page shows the first MOST_SHOW that are about the country. Returns [{ t, u, s, mt, st, n, d, o, l }]: headline,
// link, outlet, machine translated, state media, outlets over the whole window, newest report, the first outlets' names, report links.
export const MOST_KEEP = 6, MOST_MIN = 3, MOST_LINKS = 40;
export function mostReported(c, opt = {}) {
  const now = opt.end || Date.now(), R = opt.R || null, cand = [];
  for (const s of (c && c.stories) || []) {
    if (!s || !s.t || !s.u || skipInWorld(s) || SOFT.test(s.t)) continue;
    const src = s.src || [], fresh = sources(src.filter((r) => { const d = ms(r[4]); return isFinite(d) && now - d <= FRESH_H * 36e5; }));
    if (fresh < MOST_MIN || (R && relevance(R, s.t + " " + src.map((r) => r[6] || "").join(" ")) === "drop")) continue;
    cand.push({ s, fresh, n: sources(src) });
  }
  cand.sort((a, b) => b.fresh - a.fresh || b.n - a.n || (a.s.u < b.s.u ? -1 : 1));
  return cand.slice(0, MOST_KEEP).map(({ s }) => {
    const h = { t: s.t, u: s.u, s: s.s, ...headNow(s, now) }, src = s.src || [], r = src.find((q) => q[5] === h.u) || [];
    return { ...h, mt: r[7] ? 1 : 0, st: r[1] === "state" ? 1 : 0, n: s.n, d: s.d, o: [...new Set([h.s, ...src.map((q) => q[0])])].slice(0, 3), l: src.map((q) => q[5]).slice(-MOST_LINKS) };
  });
}

// The headline World shows. A country's story leads with its earliest headline at home, which can be days old: on 28 Dec 2026 the
// chip bill story led with a report from before Trump refused to sign it. When the lead is more than 24 hours old and NEW_FRESH or
// more outlets joined since, World leads with the headline, of those outlets', that shares the most words with the others' (the
// newest on a tie). It is still one outlet's own headline and link. Returns the
// fields to replace, or {} to keep the lead.
export const HEAD_WORDS = 2;
export function headNow(s, now) {
  const src = s.src || [], at = (r) => ms(r[4]), isNew = (r) => now - at(r) <= FRESH_H * 36e5;
  const old = src.find((r) => r[5] === s.u);
  if (!old || !isFinite(at(old)) || isNew(old)) return {};
  const fresh = src.filter((r) => isNew(r) && r[5] && r[6]);
  if (fresh.length < NEW_FRESH) return {};
  const W = new Map(fresh.map((r) => [r, new Set(words(r[6]))]));
  // never a machine translation (on 28 Dec 2026 one read "US withdraws forces from Cuba", the opposite of the reports), and about
  // the same thing as the lead (HEAD_WORDS shared words), so a side story in the group never takes over. Never state
  // media either: its line is a claim
  const was = new Set(words(s.t || "")), pick = fresh.filter((r) => !r[7] && r[1] !== "state" && [...W.get(r)].filter((w) => was.has(w)).length >= HEAD_WORDS);
  if (!pick.length) return {};
  const score = (r) => { let n = 0; for (const o of fresh) if (o !== r) for (const w of W.get(o)) if (W.get(r).has(w)) n++; return n / Math.sqrt(W.get(r).size || 1); };
  const best = pick.map((r) => [r, score(r)]).sort((a, b) => b[1] - a[1] || at(b[0]) - at(a[0]))[0][0];
  return { t: best[6], u: best[5], s: best[0] };
}

// A story can turn while the outlets are still counted on its old telling: 27 Dec 2026, "Trump to sign bill" on chip exports (46
// outlets, one of them new that day) stood above "Trump says he won't sign" (27, four new that day), because the two are worded
// differently and so are two stories. When a country's story has stopped spreading (at most OLD_FRESH outlets joined it in the
// last 24 hours) and another story of that country about the same thing is still spreading (NEW_FRESH or more joined), World shows
// the newer one, in the older one's place. The same thing: the words found in many of each story's headlines, weighted by how rare
// they are among the country's stories, overlap (cosine) by at least SAME_SIM, with SAME_WORDS or more shared. On the 28 Dec 2026
// 00:10Z build the chip bill scored about 0.6 and the next pair, two different events, 0.3. No count or headline is changed, and
// the country's own Story coverage keeps both stories.
export const OLD_FRESH = 1, NEW_FRESH = 3, SAME_SIM = 0.45, SAME_WORDS = 4;
function moveOn(cand, now) {
  const by = new Map();
  for (const x of cand) { if (!by.has(x.cc)) by.set(x.cc, []); by.get(x.cc).push(x); }
  const gone = new Set();
  for (const list of by.values()) {
    const S = list.map((x) => {
      const src = x.s.src || [], c = new Map(), t = src.map((r) => ms(r[4])).filter(isFinite);
      for (const r of src) for (const w of new Set(words(r[6] || ""))) c.set(w, (c.get(w) || 0) + 1);
      const need = Math.max(2, src.length * 0.2);
      return { x, w: new Set([...c].filter(([, n]) => n >= need).map(([w]) => w)), last: Math.max(...t), fresh: sources(src.filter((r) => { const d = ms(r[4]); return isFinite(d) && now - d <= FRESH_H * 36e5; })) };
    });
    const df = new Map(); for (const a of S) for (const w of a.w) df.set(w, (df.get(w) || 0) + 1);
    const wt = (w) => Math.log((S.length + 1) / df.get(w)) ** 2, sum = (l) => l.reduce((n, w) => n + wt(w), 0);
    const fresh = S.filter((b) => b.fresh >= NEW_FRESH);
    for (const a of S) {
      if (a.fresh > OLD_FRESH) continue;
      let best = null, top = SAME_SIM;
      for (const b of fresh) {
        if (!(b.last > a.last)) continue;
        const both = [...a.w].filter((w) => b.w.has(w));
        if (both.length < SAME_WORDS) continue;
        const sim = sum(both) / (Math.sqrt(sum([...a.w]) * sum([...b.w])) || 1);
        if (sim >= top) { best = b; top = sim; }
      }
      if (best) { gone.add(a.x); best.x.rank = Math.max(best.x.rank, a.x.rank); }
    }
  }
  if (gone.size) cand.splice(0, cand.length, ...cand.filter((x) => !gone.has(x)));
  return gone;
}

// The World news list: the lead headline of each world story, as the country's own news file holds it (its English
// translation, language, outlet and map place), so the timeline, the map and Today's Top stories read World like any
// other area. newsOf(cc) returns that country's news items (data/live/news/<cc>.js items[cc]) or []. picOf(link), when given,
// returns the outlet's picture for a story whose news item is gone or has none (tools/news_pics.mjs cache, the history), or "".
// placeOf(story), when given, returns the place of a story whose news item is gone or names none (tools/story_place.mjs), or null.
export function worldNews(world, newsOf, asof, picOf, placeOf) {
  const items = [], seen = new Set();
  for (const s of world.stories || []) {
    if (seen.has(s.u)) continue; seen.add(s.u);
    const i = (newsOf(s.cc) || []).find((x) => x && x.link === s.u);
    const lead = (s.src || []).find((r) => r[5] === s.u) || [];
    const base = i ? { ...i } : { title: s.t, date: String(lead[4] || s.d0 || s.d || "").slice(0, 16), link: s.u, outlet: s.s || lead[0] || "", via: "Story coverage", state: lead[1] === "state", geo: null };
    // the news pool's English headline wins over the story's; "n" (outlets on the story) and "cc" are added for World
    const img = base.img || (picOf && picOf(s.u)) || "";
    if (!base.geo && placeOf) base.geo = placeOf(s) || null;
    items.push({ ...base, ...(img ? { img } : {}), cc: s.cc, n: s.n });
  }
  return { asof, sources: [], coverage: { countries: world.countries || 0, world: true }, items: { [WW]: items } };
}
