// Who is the owner (Shane 2026-10-18: "As the owner I want to see who is using the app"): an Identity account holding the
// "owner" role (set in Netlify > Identity > the user > Roles), or whose confirmed email is listed in the Netlify environment
// variable OSAP_OWNERS (comma-separated). Only the owner can list accounts (netlify/functions/osap-users.mjs).
import { betaActive } from "./codes.mjs";
import { termsAccepted } from "./terms.mjs";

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
export function isOwner(u, ownersCsv) {
  if (!u) return false;
  const roles = [].concat((u.app_metadata || u.appMetadata || {}).roles || []);
  if (roles.includes("owner")) return true;
  const list = String(ownersCsv || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return !!(u.email && (u.confirmed_at || u.confirmedAt) && list.includes(String(u.email).toLowerCase()));
}
/** Early access (Shane 2026-11-14, "Early access: Full free"): until paid plans open, every signed-in account has Full.
    It ends with OSAP_EARLY_ACCESS=off in the Netlify environment (set on Production since Stripe went live, 2026-12-03),
    or by setting EARLY_ACCESS to false here. Signed-out
    visitors get nothing more: the sign-in screen still comes first. `get` reads one environment variable. */
export const EARLY_ACCESS = true;
export function earlyAccess(get) {
  if (!EARLY_ACCESS || typeof get !== "function") return false;
  return String(get("OSAP_EARLY_ACCESS") || "").trim().toLowerCase() !== "off";
}
/** The plan an account has: the owner always has everything (Shane 2026-10-18: "I want my account 01shane89@gmail.com to be
    unlocked fully"), whether the owner is set by role or by OSAP_OWNERS; everyone else has what their roles give, or Full
    while early access is on (`early`, from earlyAccess()). */
export function planOf(u, ownersCsv, tierOfRoles, early = false) {
  if (!u) return "free";
  if (isOwner(u, ownersCsv)) return "full";
  if (early) return "full";
  const m = u.app_metadata || u.appMetadata || {};
  if (betaActive(m)) return "full"; // a beta tester code (tools/codes.mjs)
  if (seatActive(m)) return "full"; // a seat on a paid Team, Organisation or pilot (tools/teams.mjs)
  const own = tierOfRoles(m.roles);
  // a comp (tools/support.mjs) lifts the plan, never lowers a paid one; the "support" role itself gives no plan
  if (compActive(m) && (m.osap_comp.tier === "full" || own === "free")) return m.osap_comp.tier;
  return own;
}
/** The row the owner sees for one account: no password, no tokens, nothing but email, times and plan. */
export function userRow(u, tierOfRoles, ownersCsv) {
  const m = u.appMetadata || u.app_metadata || {};
  return {
    email: u.email || "",
    joined: u.createdAt || u.created_at || null,
    confirmed: !!(u.confirmedAt || u.confirmed_at),
    lastSignIn: u.lastSignInAt || u.last_sign_in_at || null,
    lastSeen: m.osap_seen || null,
    tier: planOf(u, ownersCsv, tierOfRoles),
    owner: isOwner(u, ownersCsv),
    // a paid team seat shows as Team, not Full (Shane 2026-12-07: "thats different")
    team: seatActive(m),
    // when this account agreed to the current Terms (tools/terms.mjs), or null: not yet
    terms: (termsAccepted({ app_metadata: m }) || {}).at || null,
  };
}
