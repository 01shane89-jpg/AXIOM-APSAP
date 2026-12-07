// Who has agreed to the Terms, Privacy Policy and Refund Policy (Shane 2026-12-07: a box users tick, with a record kept).
// Every account ticks "I have read and agree" once: at sign-up (assets/osap-tier.js sends it with the new account), or, for an
// account made before this, the first time it opens OSAP afterwards. The record is app_metadata.osap_terms = { version, at,
// via }, written only by the server (netlify/functions/osap-account.mjs), so a page cannot change it later. A sign-up's tick
// rides in user_metadata until the account first signs in, when the server copies it over.
//
// TERMS_VERSION is the date of the wording people agree to. Change it whenever terms.html, privacy.html or refunds.html change
// what someone agrees to: every account is then asked again, and paying stays closed to it until it agrees.

export const TERMS_VERSION = "2026-12-07";
export const TERMS_LINKS = { terms: "terms.html", privacy: "privacy.html", refunds: "refunds.html" };

const meta = (u, k) => (u && (u[k] || u[k === "app_metadata" ? "appMetadata" : "userMetadata"])) || {};
const iso = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/** The account's agreement to this version: { version, at, via } from the server's record, or null. */
export function termsAccepted(u, version = TERMS_VERSION) {
  const t = meta(u, "app_metadata").osap_terms;
  return t && t.version === version && iso(t.at) ? { version, at: iso(t.at), via: t.via || null } : null;
}

/** The tick sent with a new account (user_metadata), not yet copied to the server's record: { version, at } or null. */
export function termsFromSignup(u, version = TERMS_VERSION) {
  const t = meta(u, "user_metadata").osap_terms;
  return t && t.version === version && iso(t.at) ? { version, at: iso(t.at) } : null;
}

/** The record the server writes: when the person ticked the box (a sign-up's own time, never in the future), when the server
    wrote it, and how (signup, or prompt when an existing account was asked). */
export function termsRecord(via, now = Date.now(), at = null) {
  const n = new Date(now).toISOString(), a = iso(at);
  return { version: TERMS_VERSION, at: a && a <= n ? a : n, recorded: n, via };
}
