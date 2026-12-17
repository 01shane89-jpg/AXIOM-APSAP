// Scorecard for the translation guard (MT guard), the second of the measured feature scorecards Shane approved on 5 Dec 2026
// (daily briefing, part 2; the AI source check in tools/scorecard_source_check.mjs was the first). It measures what the rule
// checks (tools/mt_guard.mjs, tools/mt_facts.mjs) and Claude's check (tools/mt_verify.mjs) did to the machine translations of
// headlines, and how much of what readers see each of them actually looked at.
// Internal: kept in the private Blobs store "ceo-metrics" (netlify/functions/ceo-scorecards.mjs), shown only on the owner-only
// /team dashboard. Each card carries numbers chosen to embarrass us (Shane's rule), with why each matters.
// Pure: reads the three refresh lanes' published files as given (data/live/translation-cache[-lane].json and
// data/live/mt-verify[-lane].json). It never re-checks or rewrites a translation, and it holds no headline text: counts only.
import crypto from "node:crypto";

export const MT_SCORECARD_V = "scorecard-mt-guard/1";
export const WINDOW_DAYS = 7;
export const LANES = [["main", ""], ["news", "-news"], ["fast", "-fast"]];
export const KINDS = ["number", "name", "place", "hedge", "negation", "other"];
const DAILY_CAP_DEFAULT = 2000; // tools/mt_verify.mjs DAILY_CAP (Claude checks a lane may make a UTC day)

// Same as tools/mt_verify.mjs enHash (a verdict belongs to one English text); kept here so this module needs nothing but crypto.
// tests/scorecard_mt.test.mjs checks the two agree.
export const enHash = (en) => crypto.createHash("sha1").update(String(en || "")).digest("hex").slice(0, 12);

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const f = (x) => Number(x).toLocaleString("en-US");
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const dayOf = (t) => { const ms = typeof t === "number" ? t : Date.parse(String(t || "").length === 16 ? t + "Z" : t); return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : ""; };

/** Why a Claude retry was not used, in three groups: a rule check failed it, Claude's check failed it, or there was no usable answer. */
export function retryWhy(why) {
  const s = String(why || "");
  if (/^Claude check/i.test(s)) return "claude";
  if (!s || /max_tokens|unreadable|refus|no answer|error|timeout/i.test(s)) return "no_answer";
  return "rule";
}

/**
 * The card. lanes: [{ lane, cache, verify }] where cache is the published translation cache ({ key: { en, tool, rejected, claude,
 * retry, at } }) and verify the published Claude check file ({ usage, records }). A lane whose files are missing is listed as
 * missing and left out of the totals, never guessed. opts: { today (UTC date), days, at, dailyCap }.
 */
export function mtScorecard(lanes, { today, days = WINDOW_DAYS, at = null, dailyCap = DAILY_CAP_DEFAULT, sample = undefined } = {}) {
  const end = Date.parse(today + "T00:00:00Z"), from = new Date(end - (days - 1) * 86400e3).toISOString().slice(0, 10);
  const inWin = (d) => d && d >= from && d <= today;
  const t = { shown: 0, held: 0, held_by_claude: 0, held_actor: { actor: 0, country: 0 }, retry_shown: 0, checked: 0, checked_stale: 0, verdicts: 0, fails: 0, repeat_fails: 0,
    no_verdict: 0, kinds: Object.fromEntries(KINDS.map((k) => [k, 0])), retry_tried: 0, retry_used: 0,
    retry_failed: { rule: 0, claude: 0, no_answer: 0 } };
  const per = [], missing = [], byDay = {};
  for (const l of lanes || []) {
    const name = String((l && l.lane) || "?");
    if (!l || !isObj(l.cache) || !isObj(l.verify) || !isObj(l.verify.records)) { missing.push(name); continue; }
    const recs = l.verify.records, p = { lane: name, shown: 0, held: 0, checked: 0, verdicts: 0, fails: 0, oldest: null, newest: null };
    // 1) what readers can see now: the lane's cache as published (its last ~6,000 texts, a few hours of feeds)
    for (const [k, e] of Object.entries(l.cache)) {
      if (!isObj(e)) continue;
      if (Number.isFinite(e.at)) { p.oldest = p.oldest === null ? e.at : Math.min(p.oldest, e.at); p.newest = p.newest === null ? e.at : Math.max(p.newest, e.at); }
      if (e.en) {
        p.shown++; if (e.retry) t.retry_shown++;
        const r = recs[k];
        if (r && r.v === "ok" && r.h === enHash(e.en)) p.checked++;
        else if (r && r.h && r.h !== enHash(e.en)) t.checked_stale++;
      } else if (e.rejected) {
        p.held++; if (e.claude) t.held_by_claude++;
        // held for a changed actor or country (tools/mt_guard.mjs heldLine): kept beside the original, never the headline
        if (isObj(e.held) && e.held.why in t.held_actor) t.held_actor[e.held.why]++;
      }
    }
    // 2) Claude's verdicts and retries made inside the window
    for (const r of Object.values(recs)) {
      if (!isObj(r)) continue;
      const d = dayOf(r.at);
      if (r.v && inWin(d)) {
        p.verdicts++;
        const bd = byDay[d] || (byDay[d] = { d, verdicts: 0, fails: 0 });
        bd.verdicts++;
        if (r.v === "fail") {
          p.fails++; bd.fails++;
          if ((+r.f || 0) >= 2) t.repeat_fails++;
          for (const k of Array.isArray(r.k) ? r.k : []) if (k in t.kinds) t.kinds[k]++;
        }
      } else if (!r.v && inWin(d)) t.no_verdict++;
      const rt = r.retry;
      if (isObj(rt) && inWin(dayOf(rt.at))) {
        t.retry_tried++;
        if (rt.ok) t.retry_used++; else t.retry_failed[retryWhy(rt.why)]++;
      }
    }
    const u = isObj(l.verify.usage) ? l.verify.usage : {};
    p.cap = { day: u.day || null, items: +u.items || 0, of: dailyCap, reached: (+u.items || 0) >= dailyCap, tokens_in: +u.in || 0, tokens_out: +u.out || 0 };
    p.oldest = p.oldest && new Date(p.oldest).toISOString(); p.newest = p.newest && new Date(p.newest).toISOString();
    p.checked_pct = pct(p.checked, p.shown); p.fail_pct = pct(p.fails, p.verdicts);
    t.shown += p.shown; t.held += p.held; t.checked += p.checked; t.verdicts += p.verdicts; t.fails += p.fails;
    per.push(p);
  }
  const unchecked = t.shown - t.checked, worstLane = per.slice().sort((a, b) => (a.checked_pct ?? 101) - (b.checked_pct ?? 101))[0];
  const retryBad = t.retry_tried - t.retry_used, heldActor = per.length ? t.held_actor.actor + t.held_actor.country : null;
  const embarrass = [
    { key: "unchecked", label: "Translations readers can see that Claude never checked", value: pct(unchecked, t.shown), unit: "%",
      of: `${f(unchecked)} of ${f(t.shown)} shown now` + (worstLane ? `; ${worstLane.lane} lane ${worstLane.checked_pct}% checked` : ""),
      why: "Those stand on the rule checks alone, which look for one known pattern at a time (invented numbers, deaths, places, hedges). Claude's check stops at a daily cap and at 300 a run, newest first, so most of a busy lane is never read by it." },
    { key: "claude_fail", label: "Translations the rule checks passed and Claude then failed", value: pct(t.fails, t.verdicts), unit: "%",
      of: `${f(t.fails)} of ${f(t.verdicts)} Claude verdicts in ${days} days`,
      why: "This is the rule checks' miss rate on what Claude read. Applied to the translations Claude never reads, it is roughly how many wrong ones readers see unflagged." },
    { key: "held", label: "Headlines left in the original language because no translation could be trusted", value: pct(t.held, t.shown + t.held), unit: "%",
      of: `${f(t.held)} of ${f(t.shown + t.held)} texts now`,
      why: "The guard is doing its job, but the reader gets a headline they may not be able to read." },
    // Shane's 12 Dec 2026 brief rule: the nightly reports the held-line count with its reason; its own second line says it is a floor
    { key: "held_actor", label: "Translations held because they changed who acted (another actor or another country)", value: heldActor, unit: "",
      of: `${f(t.held_actor.actor)} another actor, ${f(t.held_actor.country)} another country, of ${f(t.shown + t.held)} texts now`,
      why: "A wrong actor is the worst translation error. These lines are kept under the original, labelled, and never shown as the headline. A floor, not a measure: the guard only knows the names on its lists.",
      floor: "A floor, not a measure: the guard only knows the names on its lists. The nightly actor sample below is what sees the rest." },
    { key: "retry_bad", label: "Claude retranslations that still failed a check", value: pct(retryBad, t.retry_tried), unit: "%",
      of: `${f(retryBad)} of ${f(t.retry_tried)} retries in ${days} days`,
      why: "A retry is used only if it passes both checks. The rest leave the original text, and a retry that a rule check fails means Claude also added something." },
  ];
  return {
    v: MT_SCORECARD_V, at: at || null, window: { from, to: today, days },
    totals: { ...t, unchecked, checked_pct: pct(t.checked, t.shown), fail_pct: pct(t.fails, t.verdicts), held_pct: pct(t.held, t.shown + t.held),
      retry_used_pct: pct(t.retry_used, t.retry_tried) },
    lanes: per, missing,
    by_day: Object.values(byDay).sort((a, b) => a.d.localeCompare(b.d)).map((x) => ({ ...x, fail_pct: pct(x.fails, x.verdicts) })),
    embarrass,
    second_line: actorSampleLine(sample, { today, days }),
    basis: "Counted from the three refresh lanes' published translation caches (what readers can see now, the last ~6,000 texts a lane) and Claude check records (data/live/mt-verify*.json, verdicts and retries in the window). A translation counts as checked only when Claude passed that exact English. A text keeps only its latest verdict, so a text failed and then retried counts once. Counts only, no text.",
  };
}

/**
 * The card's second line (Shane's 11 Dec 2026 rule: every scorecard says what would make its number lie). The guard's numbers
 * count what the rule checks and Claude's check caught; they say nothing about what both let through. The nightly sample test
 * (tools/mt_actor_sample.mjs, data/live/mt-actor-sample.json) reads shown headlines that name a listed actor and counts how many
 * give that actor to someone else. sample: the parsed file, null when it could not be read, undefined when not asked for.
 */
export function actorSampleLine(sample, { today, days = WINDOW_DAYS } = {}) {
  const base = { key: "actor_sample", question: "What would make this number lie?",
    label: "Shown translations that name an actor and give it to someone else (nightly sample)", unit: "%",
    why: "The numbers above count what the checks caught. A wrong actor the checks missed (Ukraine's army as the U.S. army) is the worst error and counts nowhere above; this sample is the only number that sees it." };
  const runs = sample && Array.isArray(sample.runs) ? sample.runs : null;
  if (!runs) return { ...base, value: null, of: sample === null ? "the sample file could not be read" : "no sample yet" };
  const end = Date.parse(today + "T00:00:00Z"), from = new Date(end - (days - 1) * 86400e3).toISOString().slice(0, 10);
  const win = runs.filter((r) => r && r.d >= from && r.d <= today && r.total);
  if (!win.length) return { ...base, value: null, of: "no sample run in " + days + " days", last_run: (runs[runs.length - 1] || {}).d || null };
  const t = { answered: 0, wrong: 0, wrong_country: 0, wrong_actor: 0, dropped: 0 }, langs = {};
  for (const r of win) {
    const x = r.total; t.answered += +x.answered || 0; t.wrong_country += +x.wrong_country || 0; t.wrong_actor += +x.wrong_actor || 0; t.dropped += +x.dropped || 0;
    for (const [l, y] of Object.entries(isObj(r.langs) ? r.langs : {})) {
      const L = langs[l] || (langs[l] = { answered: 0, wrong: 0 });
      L.answered += +y.answered || 0; L.wrong += (+y.wrong_country || 0) + (+y.wrong_actor || 0) + (+y.dropped || 0);
    }
  }
  t.wrong = t.wrong_country + t.wrong_actor + t.dropped;
  const by_lang = Object.entries(langs).map(([lang, x]) => ({ lang, answered: x.answered, wrong: x.wrong, pct: pct(x.wrong, x.answered) }))
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || a.lang.localeCompare(b.lang));
  const worst = by_lang.find((x) => x.answered >= 10);
  return { ...base, value: pct(t.wrong, t.answered),
    of: `${f(t.wrong)} of ${f(t.answered)} sampled lines in ${win.length} run${win.length === 1 ? "" : "s"} (${f(t.wrong_country)} another country, ${f(t.wrong_actor)} another actor, ${f(t.dropped)} dropped)` +
      (worst ? `; worst ${worst.lang} ${worst.pct}%` : ""),
    runs: win.length, last_run: win[win.length - 1].d, counts: t, by_lang };
}

/** One history row a day, for the trend: the headline numbers only. */
export function mtScorecardRow(card) {
  const t = card.totals;
  return { d: card.window.to, shown: t.shown, checked_pct: t.checked_pct, fail_pct: t.fail_pct, held_pct: t.held_pct,
    retry_used_pct: t.retry_used_pct, held_actor: t.held_actor ? t.held_actor.actor + t.held_actor.country : null, actor_sample_pct: card.second_line ? card.second_line.value : null, complete: card.complete !== false && !(card.missing || []).length };
}
