// Scorecard for the AI source check (tools/ground.mjs), the first of the measured feature scorecards Shane approved on
// 5 Dec 2026 (daily briefing, part 2): how often the AI lines of the daily summaries trace to their sources, how many were
// flagged or dropped, how many dropped lines a second draft recovered, and how much of the work Claude's judge saw.
// Internal: kept in the private Blobs store "ceo-metrics" (netlify/functions/ceo-scorecards.mjs) and shown only on the
// owner-only /team dashboard. Each card carries at least one number chosen to embarrass us (Shane's rule), with why it matters.
// Pure: reads the daily summary documents it is given (data/live/daily/<cc>.js as published) and the numbers each day already
// recorded when it was made (day.ground, day.retries). It never re-judges or rewrites a line.

export const SCORECARD_V = "scorecard-source-check/1";
export const WINDOW_DAYS = 7;
const MIN_LINES_WORST = 10; // a country needs this many lines in the window before it can be named among the worst

/** One published daily file (`window.OSAP_DAILY = {...}`) as its document, or null when it does not parse. No eval. */
export function parseDailyJs(js) {
  // `window.OSAP_DAILY=window.OSAP_DAILY||{};window.OSAP_DAILY["ua"]={...};`: the document is the object after the last "]="
  const s = String(js || ""), m = s.match(/\]\s*=\s*\{/);
  if (!m) return null;
  let j; try { j = JSON.parse(s.slice(m.index + m[0].length - 1).trim().replace(/;\s*$/, "")); } catch { return null; }
  const doc = j && typeof j === "object" ? j : null;
  return doc && Array.isArray(doc.days) ? doc : null;
}

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const n = (x) => (Number.isFinite(+x) ? +x : 0);
const f = (x) => Number(x).toLocaleString("en-US");

/**
 * The scorecard for the WINDOW_DAYS days ending `today` (UTC date, inclusive), from the daily documents.
 * Only AI-written days count; rule-written days have no AI line to check.
 */
export function sourceCheckScorecard(docs, { today, days = WINDOW_DAYS, at = null } = {}) {
  const end = Date.parse(today + "T00:00:00Z"), from = new Date(end - (days - 1) * 86400e3).toISOString().slice(0, 10);
  const t = { country_days: 0, lines: 0, traced: 0, flagged: 0, dropped: 0, judged_days: 0, kept: 0, traced_on_nothing: 0,
    retry_tried: 0, retry_recovered: 0, kinds: {}, empty_top: 0 };
  const per = {}, byDay = {};
  for (const doc of docs || []) {
    if (!doc || !Array.isArray(doc.days)) continue;
    const cc = String(doc.cc || "").toLowerCase();
    for (const d of doc.days) {
      if (!d || d.method !== "ai" || !(d.date >= from && d.date <= today)) continue;
      const g = d.ground || {};
      t.country_days++;
      const c = n(g.checked), tr = n(g.traced), fl = n(g.flagged), dr = n(g.dropped);
      t.lines += c; t.traced += tr; t.flagged += fl; t.dropped += dr;
      if (g.judged) t.judged_days++;
      for (const [k, v] of Object.entries(g.kinds || {})) t.kinds[k] = (t.kinds[k] || 0) + n(v);
      const kept = [...(d.bluf || []), ...(d.ai_watch || [])];
      t.kept += kept.length;
      // "traced" because nothing in the line could be checked: no number, date, count or name for the check to find
      for (const p of kept) if (p && p.g && p.g.s === "traced" && !((p.g.t || []).length)) t.traced_on_nothing++;
      if (!(d.bluf || []).length) t.empty_top++;
      for (const r of Array.isArray(d.retries) ? d.retries : []) { t.retry_tried++; if (r && r.ok) t.retry_recovered++; }
      const pc = per[cc] || (per[cc] = { cc, name: doc.name || d.name || cc, lines: 0, untraced: 0 });
      pc.lines += c; pc.untraced += fl + dr;
      const bd = byDay[d.date] || (byDay[d.date] = { d: d.date, lines: 0, traced: 0 });
      bd.lines += c; bd.traced += tr;
    }
  }
  const worst = Object.values(per).filter((p) => p.lines >= MIN_LINES_WORST)
    .map((p) => ({ ...p, untraced_pct: pct(p.untraced, p.lines) }))
    .sort((a, b) => b.untraced_pct - a.untraced_pct || b.lines - a.lines || a.cc.localeCompare(b.cc)).slice(0, 5);
  const untraced = t.flagged + t.dropped;
  const embarrass = [
    { key: "untraced", label: "AI lines that were not fully in their sources", value: pct(untraced, t.lines), unit: "%",
      of: `${f(untraced)} of ${f(t.lines)} lines`, why: "Each one either named something no cited source names (flagged, shown with the gap) or was dropped. A reader sees the flag, but the model still wrote it." },
    { key: "retry", label: "Dropped lines a second draft recovered", value: pct(t.retry_recovered, t.retry_tried), unit: "%",
      of: `${f(t.retry_recovered)} of ${f(t.retry_tried)} retries`, why: "The redraft rarely finds a supported line, so a drop usually means a shorter summary, not a fixed one." },
    { key: "unjudged", label: "Country-days Claude's judge did not read", value: pct(t.country_days - t.judged_days, t.country_days), unit: "%",
      of: `${f(t.country_days - t.judged_days)} of ${f(t.country_days)} country-days`, why: "Those days had the rule check only, which checks names, numbers and dates, not whether the meaning matches the source." },
    { key: "traced_on_nothing", label: "Lines marked traced with nothing in them to check", value: pct(t.traced_on_nothing, t.kept), unit: "%",
      of: `${f(t.traced_on_nothing)} of ${f(t.kept)} kept lines`, why: "A line with no name, number or date passes the rule check by default; \"traced\" there means \"nothing to catch\"." },
  ];
  return {
    v: SCORECARD_V, at: at || null, window: { from, to: today, days },
    totals: { ...t, traced_pct: pct(t.traced, t.lines), flagged_pct: pct(t.flagged, t.lines), dropped_pct: pct(t.dropped, t.lines) },
    by_day: Object.values(byDay).sort((a, b) => a.d.localeCompare(b.d)).map((x) => ({ ...x, traced_pct: pct(x.traced, x.lines) })),
    worst, embarrass,
    basis: "Counted from each day's own source-check record (day.ground, day.retries in data/live/daily/<cc>.js), as the summary was published. The check reads names, numbers, counts, harm words and dates against the cited headlines; it does not prove the meaning matches.",
  };
}

/** One history row a day, for the trend: the headline numbers only. */
export function scorecardRow(card) {
  const t = card.totals, e = Object.fromEntries(card.embarrass.map((x) => [x.key, x.value]));
  return { d: card.window.to, lines: t.lines, traced_pct: t.traced_pct, flagged_pct: t.flagged_pct, dropped_pct: t.dropped_pct,
    retry_pct: e.retry, unjudged_pct: e.unjudged, traced_on_nothing_pct: e.traced_on_nothing, complete: card.complete !== false };
}
