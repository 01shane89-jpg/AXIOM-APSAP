// Delete my account (app stores, 2026-12-19: Apple guideline 5.1.1(v) needs an app with sign-up to let people delete their
// account inside the app; Google Play asks for the same). A person deletes their own account, never anyone else's: the
// function (netlify/functions/osap-delete-account.mjs) passes in the signed-in Identity user and nothing the page says about
// who it is. The page sends only what the person typed: the word DELETE and their own email, so a stray tap cannot do it.
//
// Refused while something else depends on the account, so deleting never leaves other people's work without an owner:
//   - the OSAP owner's account (the owner list lives in the site's settings, not in a button)
//   - a seat on a team (leave the team first; a team admin hands the team over first, tools/teams.mjs)
//   - membership of shared cases (leave them first, tools/cases.mjs)
// Otherwise, in this order, each step safe to repeat if a later one fails:
//   1. the person's own Mid or Full plan is canceled and the unused days refunded (tools/stripe.mjs retireForDeletion)
//      then the person's own decisions about names in reports are deleted (tools/entity_decisions.mjs),
//      and so is their answer to the one question (tools/why_ask.mjs)
//   2. the Identity account is deleted: the email, password, plan and every app_metadata field go with it
//   3. a deletion record is written to the Netlify Blobs store "osap-deletions": d/<hash of account id> holding when, and
//      what was canceled. No email, no name: it shows a deletion happened without keeping who it was.
// Left as the privacy policy says: Stripe invoices and accepted report requests (tax law), and reviews (shown without an email).
// Logs carry the step and a short hash only.
import { isOwner } from "./owner.mjs";

export const CONFIRM = "DELETE";
export class DeleteError extends Error { constructor(status, message) { super(message); this.status = status; } }

async function hash(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
export const recordKey = async (uid) => "d/" + (await hash("osap-deletion:" + uid));

/** What stops this account being deleted now: a list of plain sentences, empty when nothing does. */
export function blockers({ owner, team, cases }) {
  const out = [];
  if (owner) out.push("The owner account cannot be deleted from here.");
  if (team) out.push("You are on the team " + JSON.stringify(team.name || "") + ". Leave it first under Settings > Plan and sign-in > Team plans and my team" +
    (team.role === "admin" ? " (make someone else admin first, or cancel the team's plan if you are the only one on it)." : "."));
  const n = (cases || []).length;
  if (n) out.push("You are in " + n + " shared case" + (n === 1 ? "" : "s") + " (" + cases.slice(0, 3).map((c) => JSON.stringify(c.name || "")).join(", ") + (n > 3 ? ", …" : "") + "). Leave " + (n === 1 ? "it" : "them") + " first.");
  return out;
}

/** Check what the person typed against their own account. */
export function checkConfirm(u, body) {
  const b = body && typeof body === "object" ? body : {};
  if (String(b.confirm || "") !== CONFIRM) throw new DeleteError(400, "Type DELETE to confirm.");
  const typed = String(b.email || "").trim().toLowerCase(), own = String((u && u.email) || "").trim().toLowerCase();
  if (!own || typed !== own) throw new DeleteError(400, "Type the email you sign in with, exactly.");
}

/**
 * deps: { identity (Identity admin: deleteUser), store (Blobs "osap-deletions"), teams (team view or null), cases ([{name}]),
 *         ownersCsv, retire (u) => Promise<{tier, refunded, currency} | null>, forget (uid) => Promise (optional), now }
 * Returns { deleted: true, canceled: { tier, refunded, currency } | null }.
 */
export async function deleteAccount(deps, u, body) {
  if (!u || !u.id) throw new DeleteError(401, "Sign in first.");
  checkConfirm(u, body);
  const stop = blockers({ owner: isOwner(u, deps.ownersCsv), team: deps.team, cases: deps.cases });
  if (stop.length) throw Object.assign(new DeleteError(409, stop.join(" ")), { blockers: stop });
  const key = await recordKey(u.id), now = deps.now || Date.now();
  let canceled = null;
  try { canceled = await deps.retire(u); }
  catch (e) { throw new DeleteError(502, "Your plan could not be canceled just now, so nothing was deleted. Try again in a minute, or write to support@axiom-intelligence-systems.com."); }
  // names the person confirmed or merged (tools/entity_decisions.mjs): theirs alone, so they go too
  if (deps.forget) { try { await deps.forget(u.id); } catch (e) { throw new DeleteError(502, "Your saved decisions could not be deleted just now, so your account is still here. Try again in a minute, or write to support@axiom-intelligence-systems.com."); } }
  await deps.identity.deleteUser(u.id);
  await deps.store.setJSON(key, { schema: "osap-deletion/1", at: new Date(now).toISOString(), by: "self",
    canceled: canceled ? { tier: canceled.tier, refunded: canceled.refunded || 0, currency: canceled.currency || "usd" } : null });
  return { deleted: true, canceled: canceled ? { tier: canceled.tier, refunded: canceled.refunded || 0, currency: canceled.currency || "usd" } : null };
}
