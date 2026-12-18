// The OSAP Users list and beta tester codes on the company team site (owner 2026-12-08: "i want to be able to manage this
// list from the ceo suite and tester can also see these and manage. also i want to be able to sort these according to the
// columns").
//
// The team site (axiom-intelligence-systems.com/team, Google sign-in, its own access list) calls
// netlify/functions/osap-staff-users.mjs server to server with the shared secret OSAP_STAFF_TOKEN (32+ characters, set on
// both sites, never in a page or file). The browser never talks to OSAP for this, and without the token nobody gets in
// (unset or short token = 503, wrong token = 401). The team site says which of its people is asking; this file decides what
// that person may do:
//   owner  owner, on the team site. The same as the owner's in-app list: see every account and code, make a code with any end
//          date up to two years or none, turn any code off, read the whole audit log.
//   ops    the ops lead (Ops Manager). See every account and code, make a code that ends within OPS_CODE_DAYS days (an end date is
//          required), turn a code off unless the owner's account used it, read her own audit records.
// Nobody here can change a paid plan, a Stripe subscription, a team seat, a role or the owner's account: there is no command
// for any of that. Locked features are not reachable from here either (no role here is "owner" to tools/owner.mjs isOwner).
//
// Every request that shows or changes something writes a record to the same append-only audit log as Support (Netlify Blobs
// "osap-admin", tools/support.mjs auditRecord). Viewing the list is recorded once per person per hour; every code made or
// turned off is recorded each time, with a "started" record before the change.
import { auditRecord } from "./support.mjs";

export const STAFF_TOKEN_ENV = "OSAP_STAFF_TOKEN";
export const OPS_CODE_DAYS = 30;
export const STAFF_ROLES = new Set(["owner", "ops"]);
/* the team site's Google Workspace domain is spelled both ways (the primary domain has one L) */
const TEAM_EMAIL = /^[a-z0-9._%+-]{1,64}@axiom-intell?igence-systems\.com$/;
const DAY = 864e5;

export class StaffError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const no = (m) => new StaffError(403, m);
const bad = (m) => new StaffError(400, m);

/** The person the team site says is asking: { uid: "team:<email>", email, role }. Anything else is refused. */
export function staffActor(a) {
  const role = a && String(a.role || "");
  const email = a && String(a.email || "").trim().toLowerCase();
  if (!STAFF_ROLES.has(role)) throw no("Not a staff role.");
  if (!TEAM_EMAIL.test(email || "")) throw no("Not a team address.");
  return { uid: "team:" + email, email, role };
}

/** May this person do this? `code` is the code's record (offcode), `usedByOwner` whether the owner's account used it. */
export function authorizeStaff(actor, cmd, { until, now = Date.now(), usedByOwner = false } = {}) {
  if (!actor || !STAFF_ROLES.has(actor.role)) throw no("Not allowed.");
  if (cmd === "list" || cmd === "log") return true;
  if (cmd === "mkcode") {
    if (actor.role === "owner") return true;
    if (!until) throw no("Pick an end date. Codes made from the team site by Ops end within " + OPS_CODE_DAYS + " days.");
    const t = Date.parse(String(until) + "T23:59:59Z");
    if (!(t > now)) throw bad("The end date has passed.");
    if (t > now + (OPS_CODE_DAYS + 1) * DAY) throw no("Ops can make codes that end within " + OPS_CODE_DAYS + " days. Ask owner for longer.");
    return true;
  }
  if (cmd === "offcode") {
    if (actor.role !== "owner" && usedByOwner) throw no("Only owner can turn off a code on his own account.");
    return true;
  }
  throw bad("Unknown command.");
}

/** Audit records the person may read: the owner reads everything, ops only its own records. */
export function staffLog(records, actor, max = 200) {
  const mine = actor.role === "owner" ? records : records.filter((r) => r && r.actor && r.actor.uid === actor.uid);
  return mine.slice(0, max);
}

/** The key that keeps "viewed the list" to one record per person per hour. */
export async function viewKey(actor, now = Date.now()) {
  const h = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode("osap-staff-view:" + actor.uid)));
  return "v/" + new Date(now).toISOString().slice(0, 13) + "/" + Array.from(h.subarray(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** One audit record for the team site, in Support's format, with the team site's role marked. */
export function staffAudit(actor, cmd, { target = null, detail = null, result, op = null, now = Date.now() } = {}) {
  return auditRecord({ actor: { uid: actor.uid, email: actor.email, role: "team-" + actor.role }, cmd, target, detail, result, op, now });
}
