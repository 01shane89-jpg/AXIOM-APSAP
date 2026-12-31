// RETIRED ON THE PAGE 30 Dec 2026: every trail is on the Free plan now. The file is still written for pages kept on a device from
// before that, and this job can go once those are gone.
// One full reporting trail a day for the Free plan (owner 21 Dec 2026: "give Free one full trail a day"). Go deeper's story
// threads (data/live/threads/<cc>.js) needed a paid plan then; this picks one thread a UTC day and tools/news_stories.mjs writes a copy of it
// alone to data/live/trail-day.js (window.OSAP_TRAIL_DAY), the only trail file tools/tiers.mjs opens to Free. The edge gate still
// refuses every threads file, so a Free account never receives a second trail. A copy, never a record: rebuilt from the threads.
// The day's story: the most-covered World story (tools/world_lib.mjs worldStories, sport and show business already out) that has
// a trail worth following: MIN_OUTLETS or more outlets, a timeline, and at least one outlet that is not state media. The pick
// stays the same until 00:00Z. While its thread is still in the 72-hour window each run brings the copy up to date; if the
// thread is gone or no longer matches, the last copy stays as it was with its own time. A story shown in the last days is not
// shown again while another one qualifies.
export const DSCHEMA = "osap-trail-day/1", MIN_OUTLETS = 4, KEEP_PAST = 5;

const links = (t) => new Set((t.rows || []).map((r) => r[5]).filter(Boolean));
const overlap = (t, L) => { let n = 0; for (const u of links(t)) if (L.has(u)) n++; return n; };
/** the thread of a country that shares the most report links with L, or null */
function match(threads, L) {
  let best = null, n = 0;
  for (const t of threads || []) { const k = overlap(t, L); if (k > n) { best = t; n = k; } }
  return best;
}
const worth = (t) => !!t && (t.n || 0) >= MIN_OUTLETS && (t.dev || []).length >= 2 && (t.parts || []).length >= 1 && ((t.k || {}).state || 0) < t.n;

/**
 * prev: the file's last body or null; world: worldStories(...).stories; threadsOf(cc): that country's threads; now: ms;
 * meta: { asof, method, hours }. Returns the new body, or null when no story qualifies and there is nothing to keep.
 */
export function dayTrail(prev, world, threadsOf, now, meta = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  const had = prev && prev.schema === DSCHEMA && /^[a-z]{2,3}$/.test(prev.cc || "") && Array.isArray(prev.threads) && prev.threads.length === 1 ? prev : null;
  const past = had && Array.isArray(had.past) ? had.past : [];
  if (had && had.day === day) {
    const t = match(threadsOf(had.cc), links(had.threads[0]));
    return worth(t) ? { ...had, asof: meta.asof, method: meta.method, hours: meta.hours, threads: [t] } : had;
  }
  // each past day keeps its lead link and thread id: enough to know the story again while it is in the window
  const seen = had ? [[had.day, had.cc, had.threads[0].id, had.threads[0].u], ...past].slice(0, KEEP_PAST) : past;
  let again = null;
  for (const s of world || []) {
    const t = match(threadsOf(s.cc), new Set([s.u, ...(s.src || []).map((r) => r[5])].filter(Boolean)));
    if (!worth(t)) continue;
    const L = links(t), pick = { schema: DSCHEMA, day, asof: meta.asof, method: meta.method, hours: meta.hours, cc: s.cc, threads: [t], past: seen };
    if (!seen.some(([, cc, id, u]) => (cc === s.cc && id === t.id) || L.has(u))) return pick;
    again = again || pick;
  }
  return again || had;
}
