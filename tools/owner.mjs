// Who is the owner (owner 2026-10-18: "As the owner I want to see who is using the app"): an Identity account holding the
// "owner" role (set in Netlify > Identity > the user > Roles), or whose confirmed email is listed in the Netlify environment
// variable OSAP_OWNERS (comma-separated), or whose account id is there as "id:<account id>". Only the owner can list accounts (netlify/functions/osap-users.mjs).
import { betaActive } from "./codes.mjs";
import { termsAccepted } from "./terms.mjs";
import { trialActive, trialHeld } from "./trial.mjs";
import { canon } from "./tiers.mjs";

/** A seat on a team (tools/teams.mjs writes app_metadata.osap_seat = { team, until }): open until its paid-through date. */
export function seatActive(m, now = Date.now()) {
  const s = m && m.osap_seat;
  return !!(s && typeof s.team === "string" && s.until && Date.parse(s.until) > now);
}
/** A comp from the owner or support (tools/support.mjs writes app_metadata.osap_comp = { tier, until, by, at }): on until its
    end date, or with no end date until someone ends it. */
export function compActive(m, now = Date.now()) {
  const c = m && m.osap_comp;
  return !!(c && (c.tier === "mid" || c.tier === "full") && (!c.until || Date.parse(c.until) > now));
}
/** Marks the owner's account on a request that has not passed the second step (tools/stepup.mjs): not the owner until it has. */
export const HELD = Symbol("osap.held");
export function isOwner(u, ownersCsv) {
  if (!u || u[HELD]) return false;
  const roles = [].concat((u.app_metadata || u.appMetadata || {}).roles || []);
  if (roles.includes("owner")) return true;
  const list = String(ownersCsv || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (u.id && list.includes("id:" + String(u.id).toLowerCase())) return true; // "id:<account id>": the account itself, whatever its email
  return !!(u.email && (u.confirmed_at || u.confirmedAt) && list.includes(String(u.email).toLowerCase()));
}
/** Early access (owner 2026-11-14, "Early access: Full free"): until paid plans open, every signed-in account has Full.
    It ends with OSAP_EARLY_ACCESS=off in the Netlify environment (set on Production since Stripe went live, 2026-12-03),
    or by setting EARLY_ACCESS to false here. Signed-out
    visitors get nothing more: the sign-in screen still comes first. `get` reads one environment variable. */
export const EARLY_ACCESS = true;
export function earlyAccess(get) {
  if (!EARLY_ACCESS || typeof get !== "function") return false;
  return String(get("OSAP_EARLY_ACCESS") || "").trim().toLowerCase() !== "off";
}
/** The plan an account has: the owner always has everything (owner 2026-10-18: "I want my account [the owner address in OSAP_OWNERS] to be
    unlocked fully"), whether the owner is set by role or by OSAP_OWNERS; everyone else has what their roles give, or Full
    while early access is on (`early`, from earlyAccess()). */
export function planOf(u, ownersCsv, tierOfRoles, early = false) {
  if (!u) return "free";
  if (u[HELD] || isOwner(u, ownersCsv)) return "full"; // held: the owner without the second step keeps an ordinary Full account
  if (early) return "full";
  const m = u.app_metadata || u.appMetadata || {};
  if (betaActive(m)) return "full"; // a beta tester code (tools/codes.mjs)
  if (seatActive(m)) return "full"; // a seat on a paid Team, Organisation or pilot (tools/teams.mjs)
  const own = tierOfRoles(m.roles);
  // a comp (tools/support.mjs) lifts the plan, never lowers a paid one; the "support" role itself gives no plan
  if (compActive(m) && (canon(m.osap_comp.tier) === "full" || own === "free")) return canon(m.osap_comp.tier); // an old Mid comp counts as Full
  if (trialActive(m)) return "full"; // the 14-day free trial (tools/trial.mjs)
  return own;
}
/** The plan without a free trial: what the account has paid for or been given, and what it goes back to when a trial ends. */
export function planWithoutTrial(u, ownersCsv, tierOfRoles, early = false) {
  return u ? planOf({ ...u, app_metadata: { ...(u.app_metadata || u.appMetadata || {}), osap_trial: null } }, ownersCsv, tierOfRoles, early) : "free";
}
/** When an account last signed in. Netlify Identity sends last_sign_in_at back with a new sign-in but never saves it (its
    GoTrue sets the time on the user in memory only), so every account's stored value is empty. OSAP keeps its own time in
    app_metadata.osap_signin from 2026-12-13 (signInPatch, netlify/functions/osap-account.mjs): the page says when a sign-in
    has just happened (a password, a new account, an email link), never on a token renewal. Before that date nothing was
    kept, so null here means "not recorded", never "never signed in". */
export function lastSignInOf(u) {
  const m = (u && (u.appMetadata || u.app_metadata)) || {};
  const times = [u && (u.lastSignInAt || u.last_sign_in_at), m.osap_signin].filter((t) => typeof t === "string" && Date.parse(t));
  return times.sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null;
}
/** The app_metadata patch for a sign-in the page has just reported, or null: only the time, and at most once a minute, so a
    page asking again and again writes nothing new. The page can only stamp its own account, and only with the server's now. */
export const SIGNIN_EVERY_MS = 60e3;
export function signInPatch(m, now = Date.now()) {
  const last = Date.parse((m || {}).osap_signin || 0) || 0;
  return now - last >= SIGNIN_EVERY_MS ? { osap_signin: new Date(now).toISOString() } : null;
}
/** The row the owner sees for one account: no password, no tokens, nothing but email, times and plan. */
export function userRow(u, tierOfRoles, ownersCsv) {
  const m = u.appMetadata || u.app_metadata || {};
  return {
    email: u.email || "",
    joined: u.createdAt || u.created_at || null,
    confirmed: !!(u.confirmedAt || u.confirmed_at),
    lastSignIn: lastSignInOf(u),
    lastSeen: m.osap_seen || null,
    tier: planOf(u, ownersCsv, tierOfRoles),
    owner: isOwner(u, ownersCsv),
    // a paid team seat shows as Team, not Full (owner 2026-12-07: "thats different")
    team: seatActive(m),
    // on the free trial, with nothing else giving the plan: shows as Full (trial), never as a Full customer
    trial: trialActive(m) && planWithoutTrial(u, ownersCsv, tierOfRoles) !== "full" ? m.osap_trial.until : null,
    trialHeld: trialActive(m) && trialHeld(m), // kept on while checkout is paused: that date is then not its end
    // when this account agreed to the current Terms (tools/terms.mjs), or null: not yet
    terms: (termsAccepted({ app_metadata: m }) || {}).at || null,
  };
}
