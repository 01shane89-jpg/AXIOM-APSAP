// Where a story is, for Story coverage and the World list (29 Dec 2026, an onboarding note: "just about all of them didn't have a
// where"; every one of World's 40 headlines had no place, because a World headline took its place only from its country's current
// news snapshot, which most lead headlines have already left). Rule story-place-v1:
//   ownPlace    the town or region the headline itself names in the story's country (tools/gazetteer.mjs placeIn, unchanged)
//   storyPlace  the place the other outlets' headlines on the same story name, for a lead headline that names none ("2 dead, 11
//               missing after apartment building collapses in Germany": 18 outlets say Leverkusen). Used only when MIN_OUTLETS or
//               more outlets name it, they are at least MIN_SHARE of the outlets whose headline names any place in the country, and
//               at least MIN_OF_ALL of all the outlets on the story. Never the capital: headlines name it for the government or for
//               where the reporter sits (see tools/capital_pin.mjs).
// placeStories runs both in a process of its own: once the gazetteer's very large patterns are compiled, V8 stops optimizing every
// other pattern in that process, and tools/news_stories.mjs took minutes longer.
// When unsure there is no place. A place says what headlines name, never that the event is confirmed there.
import { loadGazetteer, placeIn } from "./gazetteer.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const RULE = "story-place-v1", MIN_OUTLETS = 3, MIN_SHARE = 2 / 3, MIN_OF_ALL = 0.1;
const geoOf = (p) => ({ n: p.name, la: p.lat, lo: p.lon, p: p.prec });

// "Cayetana Álvarez de Toledo" is a person, not Toledo: a town straight after a capitalized word and "de" is left out here
const surname = (t, n) => new RegExp("\\p{Lu}\\p{L}+ de " + n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u").test(t);

/** the place a headline names inside cc: { n, la, lo, p } or null */
export function ownPlace(gz, cc, t) {
  const p = t && placeIn(gz, t, [cc]);
  return p && !surname(t, p.name) ? geoOf(p) : null;
}

/** rows: a story's [outlet, kind, home, country, date, link, headline, ...] -> { n, la, lo, p, o: outlets naming it } or null */
export function storyPlace(gz, cc, rows) {
  if (!gz || !gz[cc]) return null;
  const all = new Set(), named = new Set(), by = new Map(), cap = gz[cc].capital;
  for (const r of rows || []) {
    const o = String(r[0] || "").toLowerCase(); if (!o) continue;
    all.add(o);
    const p = ownPlace(gz, cc, r[6]); if (!p) continue;
    named.add(o);
    if (!by.has(p.n)) by.set(p.n, { p, o: new Set() });
    by.get(p.n).o.add(o);
  }
  const top = [...by.values()].sort((a, b) => b.o.size - a.o.size)[0];
  if (!top || (cap && top.p.n === cap.name)) return null;
  const n = top.o.size;
  return n >= MIN_OUTLETS && n >= MIN_SHARE * named.size && n >= MIN_OF_ALL * all.size ? { ...top.p, o: n } : null;
}

/** jobs: [[cc, rows], ...] -> { pl: [storyPlace of each job], own: { cc: { link: the place its headline names } } } */
export function placeAll(gz, jobs) {
  const own = {};
  const pl = jobs.map(([cc, rows]) => {
    if (gz[cc]) for (const r of rows) { const p = r[5] && ownPlace(gz, cc, r[6]); if (p) (own[cc] = own[cc] || {})[r[5]] = p; }
    return storyPlace(gz, cc, rows);
  });
  return { pl, own };
}
/** placeAll in a process of its own; throws when it fails (GeoNames unreachable) or takes over a minute */
export function placeStories(jobs) {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--jobs"], { input: JSON.stringify(jobs), encoding: "utf8", maxBuffer: 64e6, timeout: 60000 });
  if (r.status !== 0) throw new Error(String((r.error && r.error.message) || r.stderr || "stopped").slice(0, 300));
  return JSON.parse(r.stdout);
}
if (process.argv[2] === "--jobs" && process.argv[1] === fileURLToPath(import.meta.url)) {
  let t = ""; for await (const c of process.stdin.setEncoding("utf8")) t += c;
  process.stdout.write(JSON.stringify(placeAll(await loadGazetteer(), JSON.parse(t))));
}
