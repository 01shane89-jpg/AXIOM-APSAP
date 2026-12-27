// Payment test accounts (owner 2026-12-25, morning brief "payment-test-account": "Build it"). A person who checks the payment
// path (QA) pays on the test copy of OSAP, which runs on Stripe's sandbox keys, with a test card: no money moves. Netlify
// Identity and the Blobs stores are shared by every copy of the site, so without this a sandbox payment turned on a real
// Full plan on the live site and used up a real launch-offer place.
//
// The accounts are listed in the Netlify environment variable OSAP_TEST_ACCOUNTS (email addresses, comma separated), never
// in this repo or in logs. What that changes:
//   - checkout: a listed account pays only with a sandbox key (the live site refuses it), and its checkout carries metadata
//     osap_test "1" on the session, the subscription (or the pilot's payment) so counts of real buyers leave it out
//   - webhook: a sandbox event (livemode false) changes an account or a team only when it carries osap_test "1"
//   - launch offer: a test or sandbox payment never takes one of the places (tools/teams.mjs applyBilling)
//   - the owner's Users list marks the account as a test
//   - reset (netlify/functions/osap-test-reset.mjs): on the test copy only, the account's own test subscriptions are
//     canceled, its test team is taken down, and the account is deleted, so the next run starts again at sign-up
export const TEST_FLAG = "osap_test";

/** The listed test accounts: a Set of lowercase email addresses. get: (name) => environment value. */
export function testAccounts(get) {
  return new Set(String((get && get("OSAP_TEST_ACCOUNTS")) || "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => /^[^@\s]+@[^@\s]+$/.test(s)));
}
/** Whether an account (Identity user, or its email) is a listed test account. */
export function isTestAccount(u, get) {
  const email = String(typeof u === "string" ? u : (u && u.email) || "").trim().toLowerCase();
  return !!email && testAccounts(get).has(email);
}
/** Whether a verified Stripe event may change anything: every live event, and a sandbox event only from a test account's
    checkout (metadata osap_test "1"). An event with no livemode field (older tests, hand-made events) counts as live. */
export function eventCounts(ev) {
  if (!ev || ev.livemode !== false) return true;
  const m = (ev.data && ev.data.object && ev.data.object.metadata) || {};
  return m[TEST_FLAG] === "1";
}
/** Whether an event is a test payment: sandbox, or marked by a test account's checkout. */
export function isTestEvent(ev) {
  const m = (ev && ev.data && ev.data.object && ev.data.object.metadata) || {};
  return !!ev && (ev.livemode === false || m[TEST_FLAG] === "1");
}
/** Why a checkout must not open for this account on this key, or null when it may. env: tools/stripe.mjs stripeEnv. */
export function checkoutRefusal(test, env) {
  if (test && env && env.ok && !env.test) return "This is a payment test account, so it cannot pay real money here. Use the test copy of OSAP. Nothing was charged.";
  return null;
}
