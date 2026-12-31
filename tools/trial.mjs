// The 14-day free trial of Full (owner 2026-12-29). No card and no Stripe: the account's own record says when it began and when
// it ends, every read works the plan out again (tools/owner.mjs planOf), so it goes back to Free by itself with nothing to run.
//   app_metadata.osap_trial = { at, until, reminded?, tries?, held?, released?, was? }   written by the server only, and never taken off: one trial per account
// Started by the person (POST /api/osap-account { trial: "start" }), reminded once by email from day 11
// (netlify/functions/osap-trial-remind.mjs), counted in the owner's Users list and the hourly snapshot (trialSummary).
// OSAP_TRIAL=off in the Netlify environment stops new trials; one already running carries on to its date.
// The one exception to 14 days (owner 2026-12-31): a trial that would end while checkout is paused (STRIPE_CHECKOUT=off) runs on until
// checkout is open again, then ends seven days later, with notice (pauseStep, run hourly by the reminder job).
// A trial is Full and no more: what is owner-only (tools/locked.mjs) asks who the account is, never its plan.
export const TRIAL_DAYS = 14;
export const REMIND_DAY = 11;   // the reminder goes out from the start of day 11, so four days are left
export const REMIND_TRIES = 3;  // an email that fails is tried again the next hour, this many times in all
export const REVIEW_AT = 20;    // the owner reviews the trial after this many
export const NOTICE_DAYS = 7;   // after a pause: how long the trial still runs, and the notice given
const DAY = 86400e3, HOUR = 3600e3;
// The job runs hourly. A trial is kept on from three hours before its end, so one missed run ends nobody early, and up to two hours
// after it, for one that ended between the pause starting and the job's first run.
const HOLD_BEFORE = 3 * HOUR, HOLD_AFTER = 2 * HOUR;

const metaOf = (u) => (u && (u.app_metadata || u.appMetadata)) || {};
const ms = (t) => (typeof t === "string" ? Date.parse(t) || 0 : 0);
const rec = (m) => { const t = m && m.osap_trial; return t && typeof t === "object" && ms(t.at) && ms(t.until) ? t : null; };

export function trialOn(get) { return !/^(0|false|no|off)$/i.test(String(get("OSAP_TRIAL") || "").trim()); }
/** Is checkout paused on purpose? The same switch and spelling as tools/stripe.mjs. Unset: not paused. */
export function checkoutPaused(get) { return /^(0|false|no|off)$/i.test(String(get("STRIPE_CHECKOUT") || "").trim()); }
/** Kept on past its end by a pause? The date in `until` is then only a safety stop that the job keeps moving, never shown to anyone. */
export function trialHeld(m) { const t = rec(m); return !!(t && t.held); }
export function trialActive(m, now = Date.now()) { const t = rec(m); return !!t && ms(t.until) > now; }
export function newTrial(now = Date.now()) { return { at: new Date(now).toISOString(), until: new Date(now + TRIAL_DAYS * DAY).toISOString() }; }

/** Why this account cannot start a trial, as { status, error }, or null when it can. base: its plan without any trial. */
export function trialRefusal(u, base, { on, early, terms }) {
  if (!u || !u.id) return { status: 401, error: "Sign in first." };
  if (!on || early) return { status: 409, error: "The free trial is not open right now." };
  if (!(u.confirmed_at || u.confirmedAt)) return { status: 403, error: "Confirm your email first: open the link we sent you, then start the trial." };
  if (!terms) return { status: 403, error: "Agree to the Terms first, then start the trial." };
  if (metaOf(u).osap_trial) return { status: 409, error: "This account has already had its free trial." };
  if (base !== "free") return { status: 409, error: "The free trial is for accounts on the Free plan." };
  return null;
}

/** The trial's new record when a checkout pause changes it now, or null to leave it alone. base: the plan without the trial.
    paused: STRIPE_CHECKOUT=off. selling: Full can really be bought at this moment; a held trial is let go only then.
    While held, the end is kept six to seven days ahead: if the job ever stops, the trial still ends by itself. */
export function pauseStep(m, base, { paused, selling, now = Date.now() }) {
  const t = rec(m), week = new Date(now + NOTICE_DAYS * DAY).toISOString(), at = new Date(now).toISOString();
  if (!t) return null;
  const left = ms(t.until) - now;
  if (t.held) {
    if (selling && !paused) return { at: t.at, until: week, was: t.was, released: at };
    return left < (NOTICE_DAYS - 1) * DAY ? { ...t, until: week } : null;
  }
  if (!paused || base === "full" || left > HOLD_BEFORE || left < -HOLD_AFTER) return null;
  return { at: t.at, until: week, was: t.was || t.until, held: at };
}

/** What the page shows (assets/osap-tier.js), or null for nothing. base: the plan without the trial. */
export function trialView(u, base, { on, early, paused = false, now = Date.now() }) {
  const shut = paused ? { paused: true } : {};
  if (early) return null;
  if (!u) return on ? { state: "signup", days: TRIAL_DAYS } : null;
  const m = metaOf(u), t = rec(m);
  if (base === "full") return null;
  if (trialActive(m, now)) return {
    state: "on", days: TRIAL_DAYS, until: t.until, ending: !t.held && !paused && now >= remindFrom(t), paid: base === "free" ? null : base,
    ...(t.held ? { held: true } : shut), ...(t.released ? { ranOn: true } : {}),
  };
  if (base !== "free") return null;
  if (m.osap_trial) return t ? { state: "over", ended: t.until } : null;
  return on ? { state: "offer", days: TRIAL_DAYS, ...shut } : null;
}

/* ---------- the reminder ---------- */
// after a pause the notice is due at once
const remindFrom = (t) => (t.released ? ms(t.released) : ms(t.at) + (REMIND_DAY - 1) * DAY);
/** Is this account's reminder due? Never while a pause keeps the trial on. Only while the trial runs, on a confirmed email, and only where Free is what comes next. */
export function reminderDue(u, base, now = Date.now()) {
  const m = metaOf(u), t = rec(m);
  return !!(t && !t.held && !t.reminded && (Number(t.tries) || 0) < REMIND_TRIES && trialActive(m, now) && now >= remindFrom(t) && base === "free" && u.email && (u.confirmed_at || u.confirmedAt));
}

/* ---------- how many trials turn into paid plans ---------- */
const LIVE = new Set(["active", "trialing", "past_due"]);
export const TRIAL_BASIS = "Trials started by accounts outside the company. Bought: a personal Mid or Full subscription that Stripe confirmed after the trial began. Team seats and codes do not count, and refunds are not taken off here: the buyers line has money kept.";
/** Counts only, never an account. leaveOut(u): the owner's, the company's and test accounts. */
export function trialSummary(users, { leaveOut = () => false } = {}, now = Date.now()) {
  const out = { started: 0, running: 0, ended: 0, held: 0, bought: 0, paying_now: 0, reminded: 0, left_out: 0, review_at: REVIEW_AT, review_due: false, basis: TRIAL_BASIS };
  for (const u of users || []) {
    const m = metaOf(u), t = rec(m);
    if (!t) continue;
    if (leaveOut(u)) { out.left_out++; continue; }
    out.started++;
    if (trialActive(m, now)) out.running++; else out.ended++;
    if (t.held && trialActive(m, now)) out.held++; // among the running: kept on by a checkout pause
    if (t.reminded) out.reminded++;
    const p = m.osap_plan;
    if (p && p.subscription && ms(p.at) >= ms(t.at)) {
      const live = LIVE.has(p.status) && (p.tier === "mid" || p.tier === "full");
      if (live) out.paying_now++;
      if (live || p.status === "canceled" || p.status === "unpaid") out.bought++;
    }
  }
  out.review_due = out.started >= REVIEW_AT;
  return out;
}
