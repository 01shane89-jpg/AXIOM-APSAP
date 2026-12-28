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
export const skipInWorld = (s) => s.b === "state-only" || s.b === "outside-only";

/** rows ([outlet, kind, home, outlet's country, ...]) counted as sources: state media of one government count once between them */
export function sources(rows) {
  const st = new Set(); let n = 0;
  for (const r of rows || []) { const g = stateOf(r[1], r[3]); if (g && st.has(g)) continue; if (g) st.add(g); n++; }
  return n;
}
// built: Map or [[cc, { stories, reports, outlets }]]; R: compiled relevance rules (tools/relevance.json), optional.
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
  cand.sort((a, b) => b.rank - a.rank || b.t - a.t || (a.cc < b.cc ? -1 : 1));
  const seenLink = new Set(), byCc = new Map(), out = [];
  for (const x of cand) {
    if (out.length >= max) break;
    const links = [x.s.u, ...(x.s.src || []).map((r) => r[5])].filter(Boolean);
    if (links.some((l) => seenLink.has(l))) continue;
    if ((byCc.get(x.cc) || 0) >= per) continue;
    links.forEach((l) => seenLink.add(l));
    byCc.set(x.cc, (byCc.get(x.cc) || 0) + 1);
    // where each outlet is based is told against the story's own country (o.dom = based there). "Who carried it" keeps the
    // lead and the first outlets (srcMore: how many more the country's own Story coverage lists), so World stays light to load
    const lead = (x.s.src || []).filter((r) => r[5] === x.s.u), rest = (x.s.src || []).filter((r) => r[5] !== x.s.u);
    const src = lead.concat(rest).slice(0, MAX_SRC), more = (x.s.src || []).length - src.length;
    // the blindspot mark is about one country's state media and the page lists marked stories only under Blindspots, which World
    // does not have, so it stays on the country's own Story coverage
    const { b, ...story } = x.s;
    out.push({ ...story, src, ...(more > 0 ? { srcMore: more } : {}), cc: x.cc });
  }
  return { cc: WW, hours, reports, outlets, countries: byCc.size, stories: out };
}

// The World news list: the lead headline of each world story, as the country's own news file holds it (its English
// translation, language, outlet and map place), so the timeline, the map and Today's Top stories read World like any
// other area. newsOf(cc) returns that country's news items (data/live/news/<cc>.js items[cc]) or []. picOf(link), when given,
// returns the outlet's picture for a story whose news item is gone or has none (tools/news_pics.mjs cache, the history), or "".
export function worldNews(world, newsOf, asof, picOf) {
  const items = [], seen = new Set();
  for (const s of world.stories || []) {
    if (seen.has(s.u)) continue; seen.add(s.u);
    const i = (newsOf(s.cc) || []).find((x) => x && x.link === s.u);
    const lead = (s.src || []).find((r) => r[5] === s.u) || [];
    const base = i ? { ...i } : { title: s.t, date: String(lead[4] || s.d0 || s.d || "").slice(0, 16), link: s.u, outlet: s.s || lead[0] || "", via: "Story coverage", state: lead[1] === "state", geo: null };
    // the news pool's English headline wins over the story's; "n" (outlets on the story) and "cc" are added for World
    const img = base.img || (picOf && picOf(s.u)) || "";
    items.push({ ...base, ...(img ? { img } : {}), cc: s.cc, n: s.n });
  }
  return { asof, sources: [], coverage: { countries: world.countries || 0, world: true }, items: { [WW]: items } };
}
