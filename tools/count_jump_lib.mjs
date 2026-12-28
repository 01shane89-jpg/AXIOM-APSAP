// Count-jump alert: an official body publishes the same count every day (tools/news_adapters.mjs COUNT_SERIES), and a watch that
// already matches that daily report is told when today's number is well above that series' own recent normal. Rules "cjump-v1".
//
// Normal = the median of the days on record in the 28 days before. A jump = at least `times` the normal AND at least `more` above
// it (both, so 1 to 4 is not a jump and neither is a small rise on a high normal). Fewer than MIN_DAYS on record: not judged, and
// the push job says so in its log. Missing days are left out, never counted as 0.
// Replayed on 87 real days (30 Sep to 27 Dec 2026, tests/fixtures/count_jump_days.json): 11 jump days in the 77 that could be
// judged, and 18 days in a row with none.
//
// Doctrine: the count is the publishing body's own claim and is worded as one; the comparison is arithmetic on its own earlier
// claims. A jump is a notice, not a finding: it does not say why the number rose or what follows. Awareness only: it reads
// counts already published as news on OSAP, holds no positions and adds no data file (docs/LOCKED_FEATURES.md does not apply).
//
// What would make it lie: a changed way of counting by the publisher, a misread page (the reader's version is in ADAPTER_V), or
// several high days in a row slowly raising the normal (the median needs about two weeks of them).
// Pure apart from readDays(), which reads the news index files.
import fs from "node:fs";
import path from "node:path";
import { COUNT_SERIES } from "./news_adapters.mjs";

export const RULES = "cjump-v1", BASE_DAYS = 28, MIN_DAYS = 10;
const DAY = 864e5, dayMs = (d) => Date.parse(d + "T00:00:00Z");
const median = (a) => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/** The day and numbers of one report when it is this series' own daily count, else null. */
export function countOf(series, title, url, ts) {
  const day = String(ts || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !series.link.test(String(url || ""))) return null;
  const n = series.read(title);
  return n ? { day, n } : null;
}

/** { day: numbers } for the BASE_DAYS days before `day`, from the news index (one file a day; a day with no file or no count is left out). */
export function readDays(series, day, dir = "data/live/news-index") {
  const out = {};
  for (let i = 1; i <= BASE_DAYS; i++) {
    const d = new Date(dayMs(day) - i * DAY).toISOString().slice(0, 10);
    let rows;
    try { const t = fs.readFileSync(path.join(dir, d + ".js"), "utf8"); rows = JSON.parse(t.slice(t.indexOf("]=[") + 2).trim().replace(/;$/, "")); } catch (e) { continue; }
    for (const r of rows) { const c = Array.isArray(r) && r[0] === series.cc ? countOf(series, r[2], r[5], r[1]) : null; if (c && c.day === d) out[d] = c.n; }
  }
  return out;
}

/** Judges one day against the days before it -> { days, judged, jumps: [{ key, n, normal, name }] } */
export function judge(series, day, n, past) {
  const t = dayMs(day), days = Object.keys(past).filter((d) => { const a = (t - dayMs(d)) / DAY; return a > 0 && a <= BASE_DAYS; });
  if (days.length < MIN_DAYS) return { days: days.length, judged: false, jumps: [] };
  const jumps = [];
  for (const m of series.measures) {
    const normal = median(days.map((d) => past[d][m.key]));
    if (n[m.key] >= normal * m.times && n[m.key] >= normal + m.more) jumps.push({ key: m.key, n: n[m.key], normal, name: n[m.key] === 1 ? m.one : m.many });
  }
  return { days: days.length, judged: true, jumps };
}

/** The newest daily count among a watch's matches, judged. null when the watch matches none.
    -> { id, day, m (the match), days, judged, jumps, who }. `past(series, day)` gives the earlier days. */
export function jumpFor(cc, ms, past = readDays) {
  let best = null;
  for (const series of COUNT_SERIES) {
    if (series.cc !== cc) continue;
    for (const m of ms || []) {
      const c = countOf(series, m.rt, m.url, m.ts);
      if (c && (!best || c.day > best.c.day)) best = { series, m, c };
    }
  }
  if (!best) return null;
  return { id: best.series.id, day: best.c.day, m: best.m, who: best.series.who, ...judge(best.series, best.c.day, best.c.n, past(best.series, best.c.day)) };
}

/** The line a jump alert opens with: "Well above recent normal: 23 aircraft (usually about 3)." */
export function jumpLine(j) {
  return "Well above recent normal: " + j.jumps.map((x) => `${x.n} ${x.name} (usually about ${Math.round(x.normal)})`).join(" and ") + ".";
}
