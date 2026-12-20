// How first numbers move (rules figmove-v1), the pure parts (no files, no network), shared by tools/figmove.mjs and
// tests/figmove.test.mjs. Weekly firsts 21 Dec 2026, idea 1.
// A breaking story's first death toll, injured or arrest count is often not its last. This keeps OSAP's own record of how the
// first figure in each story compared with the latest one OSAP holds, so a ledger can say, beside a figure: "in the last N days,
// of M stories that gave a death toll in two or more reports, the latest toll was higher than the first in X, lower in Y and the
// same in Z". It is a base rate from OSAP's own record, never a forecast for one story and never a judgment of any outlet or
// government: a toll that rises can be new information, a correction or another event wrongly joined.
// Which stories count: every Go deeper thread (tools/threads_lib.mjs) with at least MIN_OUTLETS outlets, so stories whose figure
// never moved count too (a ledger alone holds only disputed stories, which would inflate the rate). The figures are Check it's
// figure rules (tools/factcheck_lib.mjs figures, opt.all): a headline counts only when it carries two of the event's own words.
// A thread's id changes as reports join, so a story is recognised across runs by its report links (LINKS short hashes).
import crypto from "node:crypto";
import { figures } from "./factcheck_lib.mjs";

export const FSCHEMA = "osap-figmove/1";
export const RULES = "figmove-v1";
// stories kept (days since last seen), the window the rates cover, the fewest stories before a kind shows, outlets a story needs,
// link hashes kept a story
export const KEEP_DAYS = 90, DAYS = 90, MIN_STORIES = 20, MIN_OUTLETS = 3, LINKS = 12;
const h8 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 8);
const ms = (d) => Date.parse(String(d || "").slice(0, 16) + "Z");

/** One thread -> { kind: [first value, first date, latest value, latest date, reports] } for each kind of figure two or more of its
 *  reports give (the same number or not). Thread rows: [outlet, kind, home, occ, date, link, headline, ...]. */
export function storyFigs(t) {
  const rows = (t && Array.isArray(t.rows) ? t.rows : []).filter((r) => Array.isArray(r) && isFinite(ms(r[4])));
  const out = {};
  if (!rows.length || (t.n || 0) < MIN_OUTLETS || !Array.isArray(t.w) || t.w.length < 2) return out;
  for (const [kind, , l] of figures(rows, t.w, t.names || [], { all: true })) {
    const a = l[0], b = l[l.length - 1];
    out[kind] = [a[0], String(rows[a[1]][4]).slice(0, 16), b[0], String(rows[b[1]][4]).slice(0, 16), l.length];
  }
  return out;
}

/** Fold this run's threads into the kept stories. state: { stories: [{ cc, l: [hash8], seen, f: { kind: [...] } }] }.
 *  threads: [{ cc, t }]. A thread continues a kept story of the same country when they share a report link. The first figure is
 *  the earliest either holds, the latest the newest; reports is the most either counted (a thread's window is 72 hours, so a
 *  story's count can drop as old reports leave it). Returns the new state; stories not seen in KEEP_DAYS are dropped. */
export function fold(state, threads, now) {
  const S = (state && Array.isArray(state.stories) ? state.stories : []).filter((s) => s && s.cc && Array.isArray(s.l) && isFinite(ms(s.seen)) && ms(s.seen) >= now - KEEP_DAYS * 864e5);
  const byLink = new Map();
  S.forEach((s) => s.l.forEach((x) => byLink.set(s.cc + ":" + x, s)));
  let nNew = 0;
  for (const { cc, t } of threads || []) {
    const f = storyFigs(t);
    if (!Object.keys(f).length) continue;
    const links = (t.rows || []).slice().sort((a, b) => (a[4] < b[4] ? -1 : a[4] > b[4] ? 1 : 0)).map((r) => h8(r[5]));
    let s = null;
    for (const x of links) { s = byLink.get(cc + ":" + x); if (s) break; }
    if (!s) { s = { cc, l: [], seen: "", f: {} }; S.push(s); nNew++; }
    for (const x of links) if (s.l.length < LINKS && !s.l.includes(x)) { s.l.push(x); byLink.set(cc + ":" + x, s); }
    const last = t.d || (t.rows.length ? t.rows[t.rows.length - 1][4] : "");
    if (String(last).slice(0, 16) > s.seen) s.seen = String(last).slice(0, 16);
    for (const [k, v] of Object.entries(f)) {
      const o = s.f[k];
      if (!o) { s.f[k] = v.slice(); continue; }
      if (v[1] < o[1]) { o[0] = v[0]; o[1] = v[1]; }
      if (v[3] > o[3]) { o[2] = v[2]; o[3] = v[3]; }
      o[4] = Math.max(o[4], v[4]);
    }
  }
  return { stories: S, nNew };
}

/** The rates: per kind of figure, over stories last seen within DAYS of now:
 *  [stories, latest higher than first, lower, the same, latest at least double the first]. */
export function rates(state, now, days = DAYS) {
  const k = {};
  for (const s of (state && state.stories) || []) {
    if (!isFinite(ms(s.seen)) || ms(s.seen) < now - days * 864e5) continue;
    for (const [kind, v] of Object.entries(s.f || {})) {
      const r = k[kind] || (k[kind] = [0, 0, 0, 0, 0]);
      r[0]++;
      if (v[2] > v[0]) r[1]++; else if (v[2] < v[0]) r[2]++; else r[3]++;
      if (v[2] >= 2 * v[0]) r[4]++;
    }
  }
  return k;
}

/** How far back the record reaches, in words: "Since 20 Dec 2026" until the record is DAYS old, then "In the last 90 days".
 *  since: the state's first run ("2026-12-20 21:18Z"). */
export function span(since, now, days = DAYS) {
  const t = ms(String(since || "").replace(" ", "T"));
  if (!isFinite(t) || t <= now - days * 864e5) return "In the last " + days + " days";
  const d = new Date(t);
  return "Since " + d.getUTCDate() + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()] + " " + d.getUTCFullYear();
}

/** The plain sentence a page shows for one kind, or "" below MIN_STORIES. r: a rates row; label: "death toll" ...; when: span() */
export function sentence(r, label, when, min = MIN_STORIES) {
  if (!r || r[0] < min) return "";
  return when + ", of " + r[0] + " stories OSAP followed that gave a " + label + " in two or more reports, the latest " +
    label + " OSAP holds was higher than the first in " + r[1] + ", lower in " + r[2] + " and the same in " + r[3] +
    (r[4] ? "; in " + r[4] + " it was at least double" : "") + ".";
}
