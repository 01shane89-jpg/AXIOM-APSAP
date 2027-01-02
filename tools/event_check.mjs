// The nightly check on OSAP's source counts (owner 29 Dec 2026; docs/SOURCE_COUNT_CHECK.md). Every night a Claude session that has no
// part in the grouping reads ten of the day's events that claim two or more sources, picked at random, and answers one question for
// each: are these reports about the same event? The share that pass is a private scorecard. Under nine in ten over a week of seven
// checked nights, OSAP lists the outlets in place of the count, until a later week is back at nine in ten.
// Pure: picks the sample, checks a night's record before it is saved, and works out the card and what the page shows.
// Shared by tools/event_sample.mjs, netlify/functions/osap-source-count.mjs, netlify/functions/ceo-metrics.mjs and
// tests/event_check.test.mjs.

export const CHECK_V = "source-count/1";
export const PER_NIGHT = 10, KINDS = ["page", "story"]; // five from each of OSAP's two groupings (see population)
export const WEEK = 7, WEEK_SPAN_DAYS = 10, PASS_MARK = 0.9, MIN_DECIDED = 8, LATE_DAYS = 2;
export const VERDICTS = ["same", "mixed", "cant_tell"];
const DAY = 864e5;

const clean = (s, n = 300) => String(s == null ? "" : s).replace(/[\u200b-\u200f\u2060\ufeff]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const msOf = (d) => { const s = String(d || ""); return Date.parse(s.length <= 10 ? s : s.replace(" ", "T").replace(/Z?$/, "Z")); };

/**
 * The events the sample is drawn from: those with a report in the 24 hours before the data was built that claim two or more sources.
 *   page   the page's own grouping ("N sources", the timeline's events), as the page itself made them (data/live/evsum.js)
 *   story  Story coverage's grouping ("N outlets", data/live/stories/<cc>.js); a story on several countries' pages counts once
 * headlines: link -> the outlet's own headline, for reports the page shows only as "not translated yet".
 */
export function population({ evsum, stories, headlines = new Map() }) {
  const page = [], story = new Map();
  const end = msOf(evsum && evsum.asof);
  const row = (source, title, url, ts) => {
    const own = /, not translated yet$/.test(title) && headlines.get(url);
    return { source: clean(source, 120), title: clean(own || title), url: String(url || "").slice(0, 600), ts: String(ts || "").slice(0, 16) };
  };
  for (const [id, e] of Object.entries((evsum && evsum.items) || {})) {
    if (!e || e.seen !== evsum.asof || !Array.isArray(e.refs)) continue; // no longer an event on the page
    const reports = e.refs.map((r) => row(r.source, r.title, r.url, r.ts));
    const newest = Math.max(...reports.map((r) => msOf(r.ts) || 0));
    if (newest < end - DAY || new Set(reports.map((r) => r.source)).size < 2) continue;
    page.push({ kind: "page", id: clean(id, 80), cc: clean(e.cc, 4), claims: new Set(reports.map((r) => r.source)).size, reports });
  }
  for (const d of stories || []) {
    const to = msOf(d && d.asof);
    for (const s of (d && d.stories) || []) {
      if (!(s.n >= 2) || story.has(s.id) || !(msOf(s.d) >= to - DAY)) continue;
      story.set(s.id, { kind: "story", id: clean(s.id, 80), cc: clean(s.cc || d.cc, 4), claims: s.n, reports: (s.src || []).map((r) => row(r[0], r[6], r[5], r[4])) });
    }
  }
  return { page, story: [...story.values()] };
}

/** k different items of a list, each equally likely. rnd(n) gives a whole number from 0 to n - 1. */
export function pick(list, k, rnd) {
  const a = list.slice(), out = [];
  while (out.length < k && a.length) out.push(a.splice(rnd(a.length), 1)[0]);
  return out;
}

const bag = (e) => new Set(e.reports.flatMap((r) => r.title.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []));

/**
 * One night's sample: five events from each grouping, and one planted event that joins the reports of two unrelated events. The
 * reader is not told which it is. A night on which the reader calls the planted one "same" proves nothing and is not counted.
 * Returns { items, planted }: items in random order, each with a plain number; planted is that number, kept apart from the items.
 */
export function drawSample(pop, rnd) {
  const each = PER_NIGHT / KINDS.length, real = KINDS.flatMap((k) => pick(pop[k], each, rnd));
  if (real.length !== PER_NIGHT) throw new Error("too few events to sample: " + KINDS.map((k) => k + " " + pop[k].length).join(", "));
  const used = new Set(real.map((e) => e.kind + e.id)), small = (e) => e.reports.length <= 4 && !used.has(e.kind + e.id);
  const pool = pick(pop.story.filter(small), 400, rnd);
  let fake = null;
  for (const a of pool) {
    const wa = bag(a), b = pool.find((x) => x !== a && x.cc === a.cc && ![...bag(x)].some((w) => wa.has(w)));
    if (b) { fake = { kind: "story", id: a.id, cc: a.cc, claims: new Set([...a.reports, ...b.reports].map((r) => r.source)).size, reports: [...a.reports, ...b.reports].sort((x, y) => x.ts.localeCompare(y.ts)) }; break; }
  }
  if (!fake) throw new Error("no two unrelated events to plant");
  const items = pick([...real, fake], PER_NIGHT + 1, rnd);
  return { planted: items.indexOf(fake) + 1, items: items.map((e, i) => ({ no: i + 1, ...e })) };
}

export class CheckError extends Error { constructor(status, m) { super(m); this.status = status; } }
const need = (c, m) => { if (!c) throw new CheckError(400, m); };

/** A night's record from what the run sent, or a CheckError. Counts are worked out here, never taken from the sender. */
export function makeNight(b, now) {
  const day = String((b && b.day) || ""), today = new Date(now).toISOString().slice(0, 10);
  need(day === today, "The day must be today's date in UTC, " + today + ".");
  need(Array.isArray(b.items) && b.items.length === PER_NIGHT, "A night is " + PER_NIGHT + " events.");
  need(b.control === "same" || b.control === "mixed" || b.control === "cant_tell", "The planted event has no answer.");
  const seen = new Set();
  const items = b.items.map((x) => {
    need(x && KINDS.includes(x.kind) && x.id && !seen.has(x.kind + x.id), "Each event must be named once.");
    seen.add(x.kind + x.id);
    need(VERDICTS.includes(x.verdict), "Unknown answer for " + clean(x.id, 80) + ".");
    const claims = Math.trunc(+x.claims), strays = x.verdict === "mixed" ? Math.trunc(+x.strays) : 0;
    need(claims >= 2 && claims <= 2000, "An event in the sample claims two or more sources.");
    need(x.verdict !== "mixed" || (strays >= 1 && strays < claims), "A mixed event says how many of its sources belong to another event.");
    need(clean(x.why).length >= 10, "Each answer needs its reason.");
    return { kind: x.kind, id: clean(x.id, 80), cc: clean(x.cc, 4), title: clean(x.title), url: /^https?:\/\//.test(x.url) ? String(x.url).slice(0, 600) : "",
      claims, verdict: x.verdict, strays, why: clean(x.why, 400), opened: Math.max(0, Math.trunc(+x.opened) || 0) };
  });
  for (const k of KINDS) need(items.filter((x) => x.kind === k).length === PER_NIGHT / KINDS.length, "Half the events come from each grouping.");
  const n = (v) => items.filter((x) => x.verdict === v).length;
  return { v: CHECK_V, day, at: new Date(now).toISOString(), commit: /^[0-9a-f]{40}$/.test(b.commit) ? b.commit : "", asof: clean(b.asof, 20),
    control: b.control, same: n("same"), mixed: n("mixed"), cant_tell: n("cant_tell"), items };
}

/** A night counts when the reader caught the planted event and could decide at least eight of the ten. */
export const counts = (x) => x.control === "mixed" && x.same + x.mixed >= MIN_DECIDED;

/** The week ending at the last of these nights: its seven newest counted nights, if they fall within ten days. Else null. */
export function weekOf(nights) {
  const w = nights.filter(counts).slice(-WEEK);
  if (w.length < WEEK || (Date.parse(w[WEEK - 1].day) - Date.parse(w[0].day)) / DAY >= WEEK_SPAN_DAYS) return null;
  const same = w.reduce((a, x) => a + x.same, 0), of = w.reduce((a, x) => a + x.same + x.mixed, 0);
  return { from: w[0].day, to: w[WEEK - 1].day, same, of, share: same / of };
}

/** What the page shows, worked out from every night in order: { show: "count" | "outlets", since }. A gap in the nights changes nothing. */
export function showNow(nights) {
  const s = nights.slice().sort((a, b) => a.day.localeCompare(b.day));
  let show = "count", since = null;
  s.forEach((x, i) => {
    if (!counts(x)) return;
    const w = weekOf(s.slice(0, i + 1)); if (!w) return;
    const next = w.share < PASS_MARK ? "outlets" : "count";
    if (next !== show) { show = next; since = x.day; }
  });
  return { show, since };
}

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);

/** The private scorecard, in the same shape as the others on the owner's page (tools/scorecard_source_check.mjs). */
export function sourceCountCard(nights, now) {
  const s = nights.slice().sort((a, b) => a.day.localeCompare(b.day)), last = s[s.length - 1];
  if (!last) return null;
  const good = s.filter(counts).slice(-WEEK), sum = (f) => good.reduce((a, x) => a + f(x), 0), items = good.flatMap((x) => x.items);
  const same = sum((x) => x.same), mixed = sum((x) => x.mixed), cant = sum((x) => x.cant_tell), judged = items.filter((x) => x.verdict !== "cant_tell");
  const by = Object.fromEntries(KINDS.map((k) => { const l = judged.filter((x) => x.kind === k); return [k, pct(l.filter((x) => x.verdict === "same").length, l.length)]; }));
  const claims = judged.reduce((a, x) => a + x.claims, 0), strays = judged.reduce((a, x) => a + x.strays, 0), now2 = showNow(s), week = weekOf(s);
  return { v: CHECK_V, connected: true, at: last.at, window: { from: good.length ? good[0].day : last.day, to: last.day, nights: good.length },
    late: now - Date.parse(last.at) > LATE_DAYS * DAY, show: now2.show, since: now2.since, week: week ? { ...week, share: pct(week.same, week.of) } : null,
    totals: { same, mixed, cant_tell: cant, pass_pct: pct(same, same + mixed), page_pct: by.page, story_pct: by.story },
    by_day: s.slice(-30).map((x) => ({ d: x.day, same: x.same, mixed: x.mixed, cant_tell: x.cant_tell, counted: counts(x), control: x.control })),
    embarrass: [
      { key: "mixed", label: "Events whose reports were not all about one event", value: pct(mixed, same + mixed), unit: "%", of: mixed + " of " + (same + mixed) + " events", why: "The page told readers these sources agreed. They were reporting different things." },
      { key: "strays", label: "Sources counted behind an event they did not report", value: pct(strays, claims), unit: "%", of: strays + " of " + claims + " sources", why: "Each one made an event look better supported than it was." },
      { key: "cant_tell", label: "Events the reader could not decide", value: pct(cant, same + mixed + cant), unit: "%", of: cant + " of " + (same + mixed + cant) + " events", why: "They are left out of the share, so the share says nothing about them." }],
    failed: good.slice().reverse().flatMap((x) => x.items.filter((i) => i.verdict === "mixed").map((i) => ({ d: x.day, kind: i.kind, cc: i.cc, title: i.title, url: i.url, claims: i.claims, strays: i.strays, why: i.why }))).slice(0, 10),
    lie: "Ten events a night is a small sample, so one night means little. The reader is a Claude, not a person, and big events are as likely to be picked as small ones, so the stories most people see are a small part of it.",
    basis: "Five events a night from the page's own grouping and five from Story coverage, drawn at random from those with a report in the last 24 hours and two or more sources. An event passes only when every report listed is about the same event. A night on which the reader misses the planted false event is not counted." };
}
