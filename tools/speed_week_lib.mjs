// Weekly speed run (rules speedweek-v1, Shane 18 Dec 2026 "Do it" to a weekly run that makes OSAP snappier): what is measured,
// the targets, and the week-over-week verdict. tools/speed_week.mjs does the measuring; this file has no browser in it, so
// tests/speed_week.test.mjs can check the verdict on planted numbers.
//
// What would make it lie:
// - Both builds are measured on the same machine in the same run, turn about, so the machine's own speed cancels out; a
//   noisy machine can still move one median. The verdict needs a change of 15 % AND a floor in milliseconds before it calls
//   anything slower, and the planted slowdown (PLANT in tools/speed_week.mjs) must turn the run red every week.
// - Outside hosts (map pictures, news sites, weather) are answered locally or blocked, so their speed is not in these numbers:
//   this measures OSAP's own downloads and work, not the internet.
// - Owner-only files are left out (served as not found), so the numbers are what a public or paying account gets.
// - A headless phone profile (Pixel 7 size, 4x slower processor, 4G of 150 ms and 9 Mbit/s) is not a real phone; use the
//   numbers to compare builds, not as a promise of a time on any one phone. Sales and app copy never say "fastest".

export const RULES = "speedweek-v1";

/* Each measure: what it is, its unit, the target that counts as snappy, and the floor below which a change is noise.
   Tap targets follow the common "good" mark for a response to a tap (200 ms to the next picture on screen). */
export const MEASURES = {
  load_map: { label: "Open on the map: first map picture", kind: "load", target: 3500, floor: 250 },
  load_today: { label: "Open on Today: Today on screen", kind: "load", target: 5500, floor: 250 },
  blocking: { label: "Frozen time in the first 10 s after opening (long tasks)", kind: "busy", target: 1500, floor: 400 },
  tap_country: { label: "Tap the country box: list shown", kind: "tap", target: 200, floor: 50 },
  tap_today: { label: "Tap Today: Today shown", kind: "tap", target: 200, floor: 50 },
  tap_search: { label: "Tap Search: search box shown", kind: "tap", target: 200, floor: 50 },
  tap_datasets: { label: "Tap Data sets: list shown", kind: "tap", target: 200, floor: 50 },
  tap_weather: { label: "Tap Weather: weather panel shown", kind: "tap", target: 200, floor: 50 },
  tap_basemap: { label: "Tap Base map: choices shown", kind: "tap", target: 200, floor: 50 },
  tap_settings: { label: "Tap Settings: settings shown", kind: "tap", target: 200, floor: 50 },
  switch_country: { label: "Switch country (Thailand to Japan): new country on screen", kind: "load", target: 3000, floor: 250 },
};
export const SLOWER = 0.15;

export function median(a) {
  const b = (a || []).filter((x) => typeof x === "number" && isFinite(x)).sort((x, y) => x - y);
  if (!b.length) return null;
  const m = Math.floor(b.length / 2);
  return b.length % 2 ? b[m] : Math.round((b[m - 1] + b[m]) / 2);
}

/* runs: { site: { measure: [numbers] } } -> one row per measure: medians, change, verdict.
   A measure that never finished on "now" (null) is a failure in its own right, never a quiet zero. */
export function verdict(runs, before = "last", now = "now") {
  const rows = [];
  for (const [id, m] of Object.entries(MEASURES)) {
    const b = median(runs[before] && runs[before][id]), n = median(runs[now] && runs[now][id]);
    const nRuns = ((runs[now] && runs[now][id]) || []).length;
    let state = "same";
    if (n == null) state = nRuns ? "did not finish" : "not measured";
    else if (b != null && n > b * (1 + SLOWER) && n - b > m.floor) state = "SLOWER";
    else if (b != null && n < b * (1 - SLOWER) && b - n > m.floor) state = "faster";
    else if (b == null) state = "new";
    rows.push({ id, ...m, before: b, now: n, change: b != null && n != null ? Math.round(((n - b) / b) * 100) : null, over: n != null ? +(n / m.target).toFixed(2) : null, state });
  }
  const red = rows.filter((r) => r.state === "SLOWER" || r.state === "did not finish" || r.state === "not measured");
  /* the slowest thing: furthest over its target this week (the weekly fix goes here unless something got slower) */
  const slowest = rows.filter((r) => r.over != null).sort((x, y) => y.over - x.over)[0] || null;
  return { rows, red: red.map((r) => r.id), slowest: slowest && slowest.id };
}

export function markdown(v, meta = {}) {
  const f = (x, kind) => (x == null ? "-" : kind === "tap" || x < 1000 ? `${x} ms` : `${(x / 1000).toFixed(2)} s`);
  const out = [`## OSAP weekly speed run (${RULES})`, ""];
  if (meta.before || meta.now) out.push(`Last week: ${meta.before || "?"}. This week: ${meta.now || "?"}. ${meta.runs || "?"} runs each, turn about, phone profile.`, "");
  out.push("| Measure | Last week | This week | Change | Target | Verdict |", "|---|---|---|---|---|---|");
  for (const r of v.rows) out.push(`| ${r.label} | ${f(r.before, r.kind)} | ${f(r.now, r.kind)} | ${r.change == null ? "-" : (r.change > 0 ? "+" : "") + r.change + " %"} | ${f(r.target, r.kind)} | ${r.state}${r.over > 1 ? ", over target" : ""} |`);
  out.push("");
  out.push(v.red.length ? `RED: ${v.red.map((id) => MEASURES[id].label).join("; ")}.` : "Nothing got slower than last week.");
  if (v.slowest) { const r = v.rows.find((x) => x.id === v.slowest); out.push(`Slowest against its target: ${r.label}, ${f(r.now, r.kind)} (target ${f(r.target, r.kind)}).`); }
  if (meta.planted) out.push(`Planted slowdown check: ${meta.planted}.`);
  return out.join("\n");
}
