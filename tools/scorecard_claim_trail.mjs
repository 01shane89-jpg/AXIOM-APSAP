// Scorecard for the claim trail, the third of the measured feature scorecards Shane approved on 5 Dec 2026 (daily briefing,
// part 2: "claim trail: earliest report OSAP holds vs hand check"; the AI source check and the translation guard came first).
// The claim trail (Go deeper's "How it developed", assets/osap-threads.js, and Play on the map, assets/osap-trailmap.js) starts
// every story at "the first report OSAP holds". This card measures how far that first report can be trusted, from the published
// story files alone, and picks a small daily sample for a person to check by hand.
// What a machine can see, and so what is counted (none of it rules a report right or wrong; each is a reason to look):
//   - off_words: the first report's headline shares fewer than two words with the story's lead headline and with the story's own
//     event words, the same word test Go deeper uses for "the same event told elsewhere" (tools/threads_lib.mjs connect). Such a
//     first report was most likely joined to the story by mistake, so the trail starts on a different story.
//   - lonely: the first report is more than LONELY_H hours ahead of every other outlet. A real scoop looks like this, and so does a
//     wrong join; only a hand check can tell them apart.
//   - edge: the first report is within EDGE_H hours of the start of OSAP's window (the file's "hours" before its asof). The story
//     may have started before OSAP's memory does, so "first report OSAP holds" is where our window stops, not where the story began.
//   - mt: the first report's headline is a machine translation, so the trail's starting line rests on the translation guard.
//   - date_only: the first report's time is exactly 00:00, usually an outlet that gives a date and no time; its place in the order
//     is not known.
//   - tie: more than one report in the first minute (OSAP keeps times to the minute and cannot say which came first).
// Internal: kept in the private Blobs store "ceo-metrics" (netlify/functions/ceo-scorecards.mjs), shown only on the owner-only
// /team dashboard. Pure: reads the published story files (data/live/threads/<cc>.js) as given and changes nothing. The hand-check
// sample holds outlets' public headlines and links (to check them), nothing else.
// The word test below is the same as tools/threads_lib.mjs stems() (daily_lib words + stem). It is copied, not imported, because
// that module's imports read repo files at load and cannot run in a Netlify function; tests/scorecard_claim_trail.test.mjs checks
// the two agree.

export const CT_SCORECARD_V = "scorecard-claim-trail/1";
export const LONELY_H = 12, EDGE_H = 3, SAMPLE = 10;

const STOP = new Set("the a an and or of to in on at for from with by as is are was were be been has have had it its this that these those after over into amid says said say will would could can new more than about up out not no but who what when where how why his her their our your".split(" "));
const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const words = (s) => fold(s).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
export function stem(w) {
  if (/^(die[sd]|dying)$/.test(w)) return "die";
  if (w.length > 6 && /ing$/.test(w)) return w.slice(0, -3);
  if (w.length > 5 && /ied$/.test(w)) return w.slice(0, -3) + "y";
  if (w.length > 5 && /ed$/.test(w)) return w.slice(0, -2);
  if (w.length > 4 && /[^s]s$/.test(w)) return w.slice(0, -1);
  return w;
}
export const stems = (t) => new Set(words(t).map(stem));
// "execution" and the event word "execut" (from "executed") are the same word for this test: a shared start of five letters or more
const near = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a)));
export function sharedWords(A, B) { let k = 0; const b = [...B]; for (const a of A) if (b.some((x) => near(a, x))) k++; return k; }

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const ms = (d) => Date.parse(String(d || "").replace(" ", "T").slice(0, 16) + "Z");
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const q = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
function hash(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/** A published story file (window.OSAP_THREADS={...};) as an object, or null. */
export function parseThreadsJs(text) {
  const s = String(text || ""), i = s.indexOf("{");
  if (i < 0) return null;
  try { const j = JSON.parse(s.slice(i).trim().replace(/;\s*$/, "")); return isObj(j) && Array.isArray(j.threads) ? j : null; } catch { return null; }
}

/** One story's first report and what a machine can see about it. Rows: [outlet, kind, home, cc, date, link, headline, mt, ...]. */
export function firstReport(t, { asof = null, hours = null } = {}) {
  const rows = (Array.isArray(t && t.rows) ? t.rows : []).filter((r) => Array.isArray(r) && r[0] && Number.isFinite(ms(r[4])))
    .map((r) => ({ outlet: String(r[0]).slice(0, 80), t: ms(r[4]), date: String(r[4]).slice(0, 16), link: /^https?:\/\//i.test(String(r[5] || "")) ? String(r[5]) : "",
      head: String(r[6] || "").slice(0, 300), mt: !!r[7] }))
    .sort((a, b) => a.t - b.t);
  if (!rows.length) return null;
  const f = rows[0], next = rows.find((r) => r.outlet !== f.outlet) || null;
  const S = stems(f.head);
  const fits = f.link && f.link === t.u ? true : S.size < 2 ? null
    : sharedWords(S, stems(t.t)) >= 2 || sharedWords(S, new Set((t.w || []).map(String))) >= 2;
  const start = Number.isFinite(asof) && Number.isFinite(hours) ? asof - hours * 36e5 : null;
  const lead_h = next ? (next.t - f.t) / 36e5 : null;
  return {
    first: f, next, lead_h,
    flags: {
      off_words: fits === false,
      unknown_words: fits === null,
      lonely: lead_h != null && lead_h > LONELY_H,
      edge: start != null && f.t - start <= EDGE_H * 36e5,
      mt: f.mt,
      date_only: /T00:00$/.test(f.date),
      tie: rows.filter((r) => r.t === f.t).length > 1,
      one_outlet: !next,
    },
  };
}

const FLAGS = ["off_words", "unknown_words", "lonely", "edge", "mt", "date_only", "tie", "one_outlet"];

/**
 * The card. docs: published story files (one a country). opts: { today (UTC date), at, sample }. A story is counted once per
 * country file it is in (the same event can be a story in two countries' files, each with its own reports).
 */
export function claimTrailScorecard(docs, { today, at = null, sample = SAMPLE } = {}) {
  const n = Object.fromEntries(FLAGS.map((k) => [k, 0])), leads = [], outlets = [], all = [];
  let countries = 0, threads = 0, oldest = null, newest = null;
  for (const d of docs || []) {
    if (!isObj(d) || !Array.isArray(d.threads)) continue;
    countries++;
    const asof = ms(d.asof), hours = +d.hours || null;
    if (Number.isFinite(asof)) { oldest = oldest == null ? asof : Math.min(oldest, asof); newest = newest == null ? asof : Math.max(newest, asof); }
    for (const t of d.threads) {
      if (!isObj(t)) continue;
      const fr = firstReport(t, { asof, hours });
      if (!fr) continue;
      threads++;
      for (const k of FLAGS) if (fr.flags[k]) n[k]++;
      if (fr.lead_h != null) leads.push(fr.lead_h);
      if (Number.isFinite(+t.n)) outlets.push(+t.n);
      all.push({ cc: String(d.cc || ""), id: String(t.id || ""), t, fr });
    }
  }
  const checked = threads - n.unknown_words, multi = threads - n.one_outlet;
  // the hand check: SAMPLE stories a day, half from the ones a flag says to look at, half from all, in an order fixed by the date
  // (so a later run the same day picks the same ones and a person can work through them)
  const key = (x) => hash(today + ":" + x.cc + ":" + x.id);
  const flagged = all.filter((x) => x.fr.flags.off_words || x.fr.flags.lonely || x.fr.flags.edge).sort((a, b) => key(a) - key(b));
  const pick = [], seen = new Set();
  const take = (l, k) => { for (const x of l) { if (pick.length >= k) break; const id = x.cc + ":" + x.id; if (!seen.has(id)) { seen.add(id); pick.push(x); } } };
  take(flagged, Math.ceil(sample / 2));
  take(all.slice().sort((a, b) => key(a) - key(b)), sample);
  const hand = pick.map(({ cc, id, t, fr }) => ({
    cc, id, story: String(t.t || "").slice(0, 200), outlets: +t.n || null,
    first: { outlet: fr.first.outlet, at: fr.first.date, link: fr.first.link, head: fr.first.head, mt: fr.first.mt },
    next: fr.next ? { outlet: fr.next.outlet, at: fr.next.date } : null,
    flags: FLAGS.filter((k) => fr.flags[k]),
    ask: "Is this first report about the story, and can you find an earlier report of it anywhere?",
  }));
  const P = (k, of = threads) => pct(n[k], of);
  const embarrass = [
    { key: "off_words", label: "Stories whose first report does not share the story's words", value: pct(n.off_words, checked), unit: "%",
      of: `${n.off_words} of ${checked} stories`,
      why: "The first report was most likely joined to the story by mistake, so the trail, the map replay and \"earliest report OSAP holds\" start on a different story." },
    { key: "lonely", label: `First report more than ${LONELY_H} hours ahead of every other outlet`, value: pct(n.lonely, multi), unit: "%",
      of: `${n.lonely} of ${multi} stories with two or more outlets`,
      why: "A scoop looks like this, and so does a wrong join. The machine cannot tell them apart; only the hand check can." },
    { key: "edge", label: "First report at the very start of OSAP's window", value: P("edge"), unit: "%",
      of: `${n.edge} of ${threads} stories (within ${EDGE_H} h of the window's start)`,
      why: "The story may be older than OSAP's memory, so the first report OSAP holds is where our window stops, not where the story began." },
    { key: "mt", label: "First report that is a machine translation", value: P("mt"), unit: "%",
      of: `${n.mt} of ${threads} stories`,
      why: "The starting line of the trail then rests on a translation, and most translations are never checked by Claude (see the translation guard card)." },
    { key: "hand_checked", label: "First reports checked by hand", value: 0, unit: "",
      of: `0 of the ${hand.length} picked today; nowhere to record a verdict yet`,
      why: "Until a person checks a sample, every number above is the machine marking its own work." },
  ];
  return {
    v: CT_SCORECARD_V, at: at || null, today,
    window: { asof_oldest: oldest && new Date(oldest).toISOString(), asof_newest: newest && new Date(newest).toISOString() },
    totals: { countries, stories: threads, checked_words: checked, ...n,
      pct: { off_words: pct(n.off_words, checked), lonely: pct(n.lonely, multi), edge: P("edge"), mt: P("mt"), date_only: P("date_only"), tie: P("tie"), one_outlet: P("one_outlet") },
      lead_h: { med: r1(q(leads, 0.5)), p90: r1(q(leads, 0.9)) }, outlets_med: q(outlets, 0.5) },
    embarrass,
    hand_check: { date: today, sample: hand, done: 0, recorded: false },
    basis: `Counted from the published story files (data/live/threads/<cc>.js, each the last ~72 hours of reporting a country), one story per country file. The first report is the earliest dated report in the story's rows. Word test: the first headline shares two or more words (crude stems) with the lead headline or the story's event words, as Go deeper links the same event elsewhere. Lonely: more than ${LONELY_H} h before the next outlet. Edge: within ${EDGE_H} h of the file's window start. Machine checks only, none rules a report right or wrong; the hand-check sample is how we find out.`,
  };
}

/** One history row a day, for the trend: the headline numbers only. */
export function claimTrailRow(card) {
  const t = card.totals;
  return { d: card.today, stories: t.stories, off_words_pct: t.pct.off_words, lonely_pct: t.pct.lonely, edge_pct: t.pct.edge, mt_pct: t.pct.mt,
    lead_med_h: t.lead_h.med, complete: card.complete !== false };
}
