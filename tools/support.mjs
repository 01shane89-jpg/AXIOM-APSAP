// User support (owner 2026-12-03: "a user admin page for me and my team so we can assist users in any issues they are having").
// Approved proposal, the same day: the owner and a small support team help people with their accounts, nothing more.
//
// Who may do what is decided here, on the server, for every request (netlify/functions/osap-admin.mjs passes in the
// signed-in account as Identity returns it, never anything the page says about itself):
//   owner    the OSAP owner (tools/owner.mjs isOwner). Everything below, plus: gives and takes the support role, gives a
//            comp longer than 30 days or with no end, ends any comp, and reads the whole audit log.
//   support  an account holding the Identity role "support", with a confirmed email. Only the owner hands it out, from the
//            admin page. It is NOT "owner": isOwner() never looks at it, so support never reaches the owner-only locked
//            features (tools/locked.mjs, netlify/edge-functions/osap-locked.js). Support may, for one account at a time:
//              look it up by its exact email (no browsing, no list of accounts)
//              confirm its email by hand, or send it a password reset email
//              comp it Mid or Full for 1 to 30 days, and end a comp that support gave
//            and reads only its own audit records. Support never acts on the owner's account or on another staff account.
// Everyone else is refused with 403. A request without a valid sign-in gets 401.
//
// What a lookup shows (lookupRow): email, join/confirm/sign-in/last-used times, how the account signs in, its plan and where
// that plan comes from, and the paid subscription's status. Never names, cases, workspaces, saved places, Ask history,
// locations, passwords, tokens or card details.
//
// Every lookup and every action writes one audit record (auditRecord) before the answer goes back: who, in which role, what,
// to which account, why, the account's support-relevant state before and after, the result, and when. Records are
// append-only: there is no command that edits or removes one. An action carries an op id from the page; the same op sent
// twice by the same person does the work once and returns the first answer.
//
// Comps are app_metadata.osap_comp = { tier, until (ISO or null = no end), by: { uid, role }, at }. tools/owner.mjs planOf()
// reads them (compActive), so every gate (data, Ask, push, cases) sees the comp. A paid plan the account also has is kept.
import { HELD, isOwner, compActive, lastSignInOf } from "./owner.mjs";
import { betaActive } from "./codes.mjs";
import { trialActive } from "./trial.mjs";
export { compActive };

export const AUDIT = "osap-admin-audit/1";
export const SUPPORT_ROLE = "support";
export const SUPPORT_COMP_DAYS = 30, OWNER_COMP_DAYS = 731;
export const REASON_MIN = 4, REASON_MAX = 300;
export const LOOKUPS_PER_DAY = 300; // per support account; the owner is not capped
export const LOG_MAX = 200;
const DAY = 864e5;
const COMP_TIERS = new Set(["mid", "full"]);

export class SupportError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const no = (m = "Not allowed.") => new SupportError(403, m);
const bad = (m) => new SupportError(400, m);

const metaOf = (u) => (u && (u.app_metadata || u.appMetadata)) || {};
const rolesOf = (u) => [].concat(metaOf(u).roles || []);
const confirmedOf = (u) => !!(u && (u.confirmed_at || u.confirmedAt));

/** The staff role of an account: "owner", "support", or null. Support needs a confirmed email, so an unconfirmed sign-up
    holding a stray role gets nothing. */
export function staffRole(u, ownersCsv) {
  if (!u || u[HELD]) return null; // the owner without the second step (tools/stepup.mjs) is no staff at all
  if (isOwner(u, ownersCsv)) return "owner";
  if (rolesOf(u).includes(SUPPORT_ROLE) && confirmedOf(u)) return "support";
  return null;
}
/** The exact email typed, cleaned: one address, lower case, nothing else. */
export function cleanLookupEmail(s) {
  const e = String(s == null ? "" : s).trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(e)) throw bad("Type one full email address.");
  return e;
}
export function cleanReason(s) {
  const r = String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  if (r.length < REASON_MIN) throw bad("Say why, in a few words (it goes in the audit log).");
  return r.slice(0, REASON_MAX);
}

/** Where the plan comes from, first match wins, in the order tools/owner.mjs planOf() checks. */
export function planSource(u, ownersCsv, now = Date.now()) {
  const m = metaOf(u), roles = rolesOf(u);
  if (isOwner(u, ownersCsv)) return "owner";
  const paid = roles.includes("full") ? "full" : roles.includes("mid") ? "mid" : null;
  const sources = [];
  if (paid) sources.push(m.osap_plan && m.osap_plan.subscription ? "paid " + paid : paid + " role");
  if (compActive(m, now)) sources.push("comp " + m.osap_comp.tier);
  if (betaActive(m, now)) sources.push(m.osap_beta.tester ? "beta tester code" : "beta code");
  if (m.osap_seat && m.osap_seat.team && m.osap_seat.until && Date.parse(m.osap_seat.until) > now) sources.push("team seat");
  if (trialActive(m, now)) sources.push("free trial");
  return sources.length ? sources.join(", ") : "none";
}

/** The one account's row a staff member sees. `plan` is planOf() for it (with early access as the site has it). */
export function lookupRow(u, plan, ownersCsv, now = Date.now()) {
  const m = metaOf(u), p = m.osap_plan || null, c = compActive(m, now) ? m.osap_comp : null;
  return {
    uid: u.id,
    email: u.email || "",
    joined: u.created_at || u.createdAt || null,
    confirmed: confirmedOf(u),
    confirmedAt: u.confirmed_at || u.confirmedAt || null,
    confirmationSent: u.confirmation_sent_at || u.confirmationSentAt || null,
    recoverySent: u.recovery_sent_at || u.recoverySentAt || null,
    lastSignIn: lastSignInOf(u),
    lastSeen: m.osap_seen || null,
    signIn: m.provider || u.provider || "email",
    plan,
    planFrom: planSource(u, ownersCsv, now),
    subscription: p ? { tier: p.tier || null, status: p.status || null, changed: p.at || null } : null,
    comp: c ? { tier: c.tier, until: c.until || null, byRole: (c.by && c.by.role) || null, at: c.at || null } : null,
    staff: staffRole(u, ownersCsv),
  };
}
/** What an audit record keeps of an account's state: only what support actions change. */
export function stateOf(u, now = Date.now()) {
  const m = metaOf(u), c = compActive(m, now) ? m.osap_comp : null;
  return { confirmed: confirmedOf(u), support: rolesOf(u).includes(SUPPORT_ROLE), comp: c ? { tier: c.tier, until: c.until || null } : null };
}

/**
 * May `role` (staffRole of the actor) run `cmd` on `target` (an Identity user, or null for lookup/log)? Throws SupportError
 * when not. ownersCsv: OSAP_OWNERS, so the owner set by email is protected like the owner set by role. Deny by default: an unknown command or role is refused.
 */
export function authorize(role, actorUid, cmd, target, args = {}, ownersCsv = "") {
  if (role !== "owner" && role !== "support") throw no();
  if (cmd === "lookup" || cmd === "log") return;
  const known = new Set(["confirm", "reset", "comp", "uncomp", "staff"]);
  if (!known.has(cmd)) throw bad("Unknown command.");
  if (!target || !target.id) throw new SupportError(404, "No such account.");
  if (cmd === "staff") {
    if (role !== "owner") throw no("Only the owner gives or takes support access.");
    if (target.id === actorUid) throw bad("The owner's own account does not take the support role.");
    if (isOwner(target, ownersCsv)) throw bad("That account is the owner's.");
    if (args.on && !confirmedOf(target)) throw bad("Confirm the account's email first.");
    return;
  }
  if (role === "support") {
    if (isOwner(target, ownersCsv) || rolesOf(target).includes(SUPPORT_ROLE)) throw no("Support does not act on staff accounts. Ask the owner.");
    if (cmd === "comp") {
      if (args.days == null) throw no("Only the owner gives a comp with no end.");
      if (!(args.days >= 1 && args.days <= SUPPORT_COMP_DAYS)) throw no("Support gives comps of 1 to " + SUPPORT_COMP_DAYS + " days. Ask the owner for longer.");
    }
    if (cmd === "uncomp") {
      const c = metaOf(target).osap_comp;
      if (c && c.by && c.by.role === "owner") throw no("The owner gave this comp. Only the owner ends it.");
    }
  }
}

/** The comp a command writes. days: whole days from now, or null for no end (owner only, checked by authorize). */
export function makeComp(tier, days, actor, now = Date.now()) {
  if (!COMP_TIERS.has(tier)) throw bad("Comp Mid or Full.");
  let until = null;
  if (days != null) {
    const d = Number(days);
    if (!Number.isInteger(d) || d < 1 || d > OWNER_COMP_DAYS) throw bad("Pick a whole number of days, 1 to " + OWNER_COMP_DAYS + ".");
    until = new Date(now + d * DAY).toISOString();
  }
  return { tier, until, by: { uid: actor.uid, role: actor.role }, at: new Date(now).toISOString() };
}
/** The account's new app_metadata for a command; other fields kept as they are. */
export function nextMeta(meta, cmd, args, actor, now = Date.now()) {
  const m = { ...(meta || {}) };
  if (cmd === "comp") m.osap_comp = makeComp(args.tier, args.days == null ? null : args.days, actor, now);
  else if (cmd === "uncomp") m.osap_comp = null;
  else if (cmd === "staff") {
    const roles = [].concat(m.roles || []).filter((r) => r !== SUPPORT_ROLE);
    if (args.on) roles.push(SUPPORT_ROLE);
    m.roles = roles;
  }
  return m;
}

/** One audit record. The target's email is kept here (the private audit store) so staff can read their own log; it never goes
    to the function logs. */
export function auditRecord({ actor, cmd, target, reason, before, after, result, op, now = Date.now(), detail }) {
  return {
    schema: AUDIT,
    at: new Date(now).toISOString(),
    actor: { uid: actor.uid, email: actor.email || "", role: actor.role },
    cmd,
    target: target ? { uid: target.uid || null, email: target.email || "" } : null,
    reason: reason || null,
    detail: detail || null,
    before: before || null,
    after: after || null,
    result,
    op: op || null,
  };
}
/** Audit store keys: newest sort first when listed in key order (time counted down). */
export function auditKey(now, rand) {
  const down = String(9e15 - now).padStart(16, "0");
  return "a/" + down + "-" + rand;
}
/** An op already done, keyed by actor and op id. */
export async function opKey(actorUid, op) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(op || ""))) throw bad("Missing op id. Reload the page and try again.");
  const h = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode("osap-admin-op:" + actorUid + ":" + op)));
  return "o/" + Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function dayKey(actorUid, now = Date.now()) {
  return "c/" + new Date(now).toISOString().slice(0, 10) + "/" + actorUid;
}
/** The audit records a staff member may read: the owner reads all, support only its own. */
export function visibleLog(records, actor) {
  const mine = actor.role === "owner" ? records : records.filter((r) => r && r.actor && r.actor.uid === actor.uid);
  return mine.slice(0, LOG_MAX);
}
