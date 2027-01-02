// Breaking stories (rules breaking-v2): which of a country's stories many outlets have only just started to carry. Pure (no
// files, no network); used by tools/stories_lib.mjs, tools/world_lib.mjs and tools/news_stories.mjs, tests/breaking.test.mjs.
// Owner, 28 Dec 2026, on the US strike on Havana: "How do we get big stories like that at the top of our feed right away??"
// Story coverage ranks by the outlets of three days, so 40 minutes after the first report the strike (40 outlets) sat under a story
// about lawmakers warning against it (152 over three days), and Cuba's own outlets had not filed yet, so it was marked a blindspot
// and left out of World.
// A story is breaking when, in the last BR_HOURS hours,
//   - BR_MIN or more outlets reported it (state media of one government count once between them), and
//   - that is at least BR_TIMES as many as in its busiest 3 hours of the BR_BACK hours before, so a story that has simply been big
//     all day is not breaking, and
//   - (it keeps the mark for BR_HOLD hours after that, while BR_MIN outlets still report it) and
//   - at least BR_ABOUT of those reports name the country or come from an outlet there, so a story filed under the wrong country is not.
// It says how fast a story is spreading, never that it is true: the page shows it as reports, with its outlets.
// Replayed on 23 moments of 15 to 28 Dec 2026 (tests/breaking.test.mjs holds planted cases): one or two stories at a time, among them
// a North Korean missile launch, a prisoner swap, a helicopter crash in Nepal and a building collapse in Germany.
import { stateOf } from "./voices_lib.mjs";
import { words } from "./daily_lib.mjs";

export const BRULES = "breaking-v2", BR_HOURS = 3, BR_BACK = 21, BR_MIN = 10, BR_TIMES = 2, BR_ABOUT = 0.5, BR_WORLD = 3, BR_LINKS = 60, BR_NEAR = 1, BR_HOLD = 6, BR_KEEP = 24, BR_SHARE = 3, BR_SHARE_BIG = 5;
const H = 36e5;

/** outlets among reports ({ outlet, kind, occ }); state media of one government count once between them */
function outletsOf(l) {
  const s = new Set();
  for (const r of l) { const g = stateOf(r.kind, r.occ); s.add(g ? "state:" + g : String(r.outlet).toLowerCase()); }
  return s.size;
}
// a feed that gives only a day reads as 00:00, which says nothing about the hour
const timed = (r) => Number.isFinite(r.ms) && !/T00:00/.test(String(r.date || ""));

// the reports of the BR_HOURS up to t when they are a burst at t, else null
function burst(L, t0) {
  const now = L.filter((r) => r.ms > t0 - BR_HOURS * H && r.ms <= t0), n = outletsOf(now);
  if (n < BR_MIN) return null;
  for (let t = t0 - BR_HOURS * H; t > t0 - (BR_HOURS + BR_BACK) * H; t -= BR_HOURS * H)
    if (outletsOf(L.filter((r) => r.ms > t - BR_HOURS * H && r.ms <= t)) * BR_TIMES > n) return null;
  return now.filter((r) => r.about || r.home === "dom").length < now.length * BR_ABOUT ? null : now;
}
/** Did the story burst at any half hour of the last `hours`? World keeps such a story even when no outlet at home has filed. */
export function burstWithin(items, end, hours) {
  const L = (items || []).filter(timed);
  for (let h = 0; h <= hours; h += 0.5) if (burst(L, end - h * H)) return true;
  return false;
}

/** items: every report of one story ({ ms, date, outlet, kind, occ, home, about, link, title, orig }).
 *  A story stays breaking for BR_HOLD hours after its burst while BR_MIN or more outlets still report it: the burst itself becomes the
 *  "busiest 3 hours before" once it is 3 hours old, and on 28 Dec 2026 the strike would have lost its place at 10:50Z.
 *  Returns null, or { n: outlets in the last BR_HOURS hours, d0: the earliest of those reports, items: them, oldest first }. */
export function breaking(items, end) {
  const L = (items || []).filter(timed), now = L.filter((r) => r.ms > end - BR_HOURS * H && r.ms <= end), n = outletsOf(now);
  if (n < BR_MIN || now.filter((r) => r.about || r.home === "dom").length < now.length * BR_ABOUT || !burstWithin(L, end, BR_HOLD)) return null;
  now.sort((a, b) => a.ms - b.ms);
  return { n, d0: now[0].date, items: now };
}

/** The headline that stands for the new reports: the one sharing the most words with the others', in the outlet's own words
 *  (never a machine translation) and not from state media while there is another. One outlet's own headline and link, as ever. */
export function newLead(items) {
  const W = new Map(items.map((r) => [r, new Set(words(r.title))]));
  const own = items.filter((r) => !r.orig && r.kind !== "state"), pick = own.length ? own : items.filter((r) => r.kind !== "state");
  const c = new Map(); for (const w of W.values()) for (const x of w) c.set(x, (c.get(x) || 0) + 1);
  const score = (r) => { let n = 0; for (const x of W.get(r)) n += c.get(x) - 1; return n / Math.sqrt(W.get(r).size || 1); };
  let best = null, top = -1;
  for (const r of pick.length ? pick : items) { const s = score(r); if (s > top) { best = r; top = s; } }
  return best;
}

/** the words a third or more of a breaking story's new headlines use */
export function core(items) {
  const c = new Map();
  for (const r of items) for (const x of new Set(words(r.title))) c.set(x, (c.get(x) || 0) + 1);
  return [...c].filter(([, n]) => n >= items.length / 3).map(([x]) => x).sort();
}
/** Two breaking stories are one event filed twice when they share three main words (the Havana strike under Cuba and the United
 *  States), or, in one country, two main words with their first new reports within BR_NEAR hours: in the build of 07:40Z the strike was
 *  still two stories, "precision strike against Cuba" (17 outlets) and "attacks Havana shipyard" (15). a, b: marks (br). */
export function sameEvent(a, b, sameCountry) {
  const B = new Set(b.w || []), n = (a.w || []).filter((x) => B.has(x)).length;
  return n >= 3 || (!!sameCountry && n >= 2 && Math.abs(Date.parse(a.d0 + "Z") - Date.parse(b.d0 + "Z")) <= BR_NEAR * H);
}

/** Breaking stories first, the event with the most new outlets first; then the rest in the order given. Of one event filed twice
 *  only the bigger story leads, with its own count; the other keeps its ordinary place, and its outlets count only toward the order.
 *  onePerCountry (World): only a country's biggest leads. On 28 Dec 2026 at 10:50Z World's first three were the Havana strike, Cuba's
 *  protest and the Kremlin's reaction to it.
 *  brOf(x) gives a story's mark (its br) or null; x.cc, where the list holds several countries, its country. */
export function breakingFirst(list, brOf, max = Infinity, onePerCountry = false) {
  const ev = [];
  for (const x of list.filter(brOf).sort((a, b) => brOf(b).n - brOf(a).n)) {
    const e = ev.find((y) => sameEvent(brOf(y.x), brOf(x), y.x.cc === x.cc));
    // the same outlets file under two countries, so only a country's own second story adds to the size
    if (!e) ev.push({ x, size: brOf(x).n }); else if (e.x.cc === x.cc) e.size += brOf(x).n;
  }
  ev.sort((a, b) => b.size - a.size);
  const top = onePerCountry ? ev.filter((e, i) => ev.findIndex((y) => y.x.cc === e.x.cc) === i) : ev;
  const lead = top.slice(0, max).map((e) => e.x), S = new Set(lead);
  return { list: lead.concat(list.filter((x) => !S.has(x))), lead };
}

/** A story breaking in one country is breaking on another country's page too, when half or more of its reports there (BR_SHARE at least)
 *  are reports of that same story. On 28 Dec 2026 at 12:18Z the US strike on Havana led Cuba and World, but the United States page did not
 *  mark it: 10 of its 14 US reports were in Cuba's story, and only 3 were filed there in the last 3 hours. The mark keeps the count of the
 *  country it comes from (from), so World, which already has that country's story, leaves it alone.
 *  A country's own outlets often file only there, so BR_SHARE_BIG shared reports are enough when they are a quarter or more: at 13:35Z
 *  the strike's US story had grown to 20 reports, 8 of them in Cuba's.
 *  Only reports of the hours a mark can cover count (BR_HOLD and the burst before it): at 14:47Z Cuba's story had taken in the reports of
 *  a US warship seen two days before, and that story would have led the page. For the same reason a story whose headline is older takes
 *  one of its new reports': at 14:54Z "Cuba breaks relations with the United States" stood under "35th anniversary of relations between
 *  Kazakhstan and the United States", a report of 26 Dec that had joined it.
 *  A page marks one story an event, for the event with the most new outlets, and a further event only with BR_SHARE_BIG reports there: at
 *  13:35Z Russia's protest (3 US reports) led the United States page over the strike it was about.
 *  built: Map of cc to { stories }, changed in place; returns how many stories were marked. */
export function spreadBreaking(built) {
  const at = new Map(); let n = 0;
  for (const [cc, c] of built) for (const s of c.stories || []) if (s.br && !s.br.from) for (const r of s.src || [])
    if (!at.has(r[5]) || at.get(r[5]).s.br.n < s.br.n) at.set(r[5], { cc, s });
  if (!at.size) return 0;
  for (const [cc, c] of built) {
    const best = new Map();   // the breaking story -> { s: this page's story of it, cc, l: the new reports they share }
    for (const s of c.stories || []) {
      if (s.br || s.b === "state-only") continue;
      const src = s.src || [], c2 = new Map();
      for (const r of src) {
        const x = at.get(r[5]);
        if (!x || x.cc === cc || !(Date.parse(r[4].slice(0, 16) + "Z") > Date.parse(x.s.br.at + "Z") - (BR_HOLD + BR_HOURS) * H)) continue;
        if (!c2.has(x.s)) c2.set(x.s, { s, cc: x.cc, l: [] });
        c2.get(x.s).l.push(r);
      }
      const [b, m] = [...c2].sort((p, q) => q[1].l.length - p[1].l.length)[0] || [], k = m ? m.l.length : 0;
      if (k < BR_SHARE || k * (k < BR_SHARE_BIG ? 2 : 4) < src.length) continue;
      if (!best.has(b) || best.get(b).l.length < k) best.set(b, m);
    }
    const mark = [...best].sort((p, q) => q[0].br.n - p[0].br.n).filter(([, m], i) => !i || m.l.length >= BR_SHARE_BIG);
    if (!mark.length) continue;
    for (const [b, { s, cc: from, l }] of mark) {
      const lead = s.src.find((r) => r[5] === s.u);
      if (!lead || !(Date.parse(lead[4].slice(0, 16) + "Z") > Date.parse(b.br.at + "Z") - (BR_HOLD + BR_HOURS) * H)) {
        const r = newLead(l.map((x) => ({ title: x[6], kind: x[1], orig: x[7], r: x }))).r;
        s.t = r[6]; s.u = r[5]; s.s = r[0];
      }
      s.br = { ...b.br, from, l: [...new Set(s.src.map((r) => r[5]).concat(b.br.l))].slice(0, BR_LINKS) };
      n++;
    }
    c.stories = breakingFirst(c.stories, (x) => x.br).list;
  }
  return n;
}

/** a mark counts only near the moment it was made: a story file read hours later is not breaking news */
export const live = (s, now) => (s && s.br && Math.abs(now - Date.parse(s.br.at + "Z")) <= BR_HOURS * H ? s.br : null);
