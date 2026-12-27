// Reset a payment test account (tools/test_accounts.mjs): POST { confirm: "RESET" } with the account's own sign-in token.
// Only on the test copy of OSAP (a Stripe sandbox key) and only for an account listed in OSAP_TEST_ACCOUNTS. In this order,
// each step safe to repeat if a later one fails:
//   1. the account's test team, if it is that team's admin and everyone on it is a test account, is taken down
//      (tools/teams.mjs dropTestTeam) and the team's sandbox subscription is canceled; every member's seat is cleared
//   2. the account's own sandbox subscriptions (marked osap_test) are canceled
//   3. the account is deleted (tools/account_delete.mjs), so the next run starts again at sign-up with the same email
// Nothing here can touch a live payment: with a live key it refuses before doing anything.
import { admin } from "@netlify/identity";
import { getStore } from "@netlify/blobs";
import { deleteAccount, DeleteError } from "../../tools/account_delete.mjs";
import { actorOf, dropTestTeam, writeSeats, TeamError } from "../../tools/teams.mjs";
import { listMine, actorOf as caseActor } from "../../tools/cases.mjs";
import { forget } from "../../tools/entity_decisions.mjs";
import { stripeEnv, stripeCall, searchQuery, retireForDeletion } from "../../tools/stripe.mjs";
import { isTestAccount } from "../../tools/test_accounts.mjs";

const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let stores = () => ({ teams: getStore({ name: "osap-teams", consistency: "strong" }), cases: getStore({ name: "osap-cases", consistency: "strong" }),
  deletions: getStore({ name: "osap-deletions", consistency: "strong" }), entities: getStore({ name: "osap-entities", consistency: "strong" }) });
let identity = () => admin, fetchFn = (...a) => fetch(...a), getEnv = (k) => Netlify.env.get(k), whoFn = null;
/** tests only: stand-ins for Netlify Blobs, the Identity admin API, Stripe's API, the environment and the signed-in user */
export function useStores(f) { stores = f; }
export function useIdentity(f) { identity = f; }
export function useFetch(f) { fetchFn = f; }
export function useEnv(f) { getEnv = f; }
export function useWho(f) { whoFn = f; }

async function who(req) {
  if (whoFn) return whoFn(req);
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
}
const LIVE = new Set(["active", "trialing", "past_due", "incomplete", "unpaid"]);

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const u = await who(req);
  if (!u || !u.id) return json({ error: "Sign in first." }, 401);
  const env = stripeEnv(getEnv);
  if (!env.ok || !env.test) return json({ error: "Reset works only on the test copy of OSAP." }, 403);
  if (!isTestAccount(u, getEnv)) return json({ error: "Only a payment test account can be reset." }, 403);
  const body = await req.json().catch(() => ({}));
  if (!body || body.confirm !== "RESET") return json({ error: "Confirm the reset first." }, 400);
  const S = stores();
  try {
    // 1. the test team
    const team = await dropTestTeam(S.teams, actorOf(u), (email) => isTestAccount(email, getEnv));
    if (team) {
      if (team.subscription) await stripeCall(env, "DELETE", "/subscriptions/" + encodeURIComponent(team.subscription), null, fetchFn).catch(() => null);
      await writeSeats(identity(), team.seats);
    }
    // 2. the account's own sandbox subscriptions, including any its plan record no longer names
    const q = searchQuery(u.id);
    const found = q ? await stripeCall(env, "GET", "/subscriptions/search?limit=20&query=" + encodeURIComponent(q), null, fetchFn).catch(() => ({ data: [] })) : { data: [] };
    let canceled = 0;
    for (const s of found.data || []) {
      if (!s || !LIVE.has(s.status) || (s.metadata || {}).osap_uid !== u.id || s.livemode !== false) continue;
      await stripeCall(env, "DELETE", "/subscriptions/" + encodeURIComponent(s.id), null, fetchFn).then(() => canceled++, () => null);
    }
    // 3. the account itself
    const c = await listMine(S.cases, caseActor(u)).catch(() => ({ cases: [] }));
    await deleteAccount({ identity: identity(), store: S.deletions, team: null, cases: c.cases, ownersCsv: getEnv("OSAP_OWNERS"),
      forget: S.entities ? (uid) => forget(S.entities, uid) : null, retire: (x) => retireForDeletion(env, x, fetchFn).catch(() => null) }, u, { confirm: "DELETE", email: u.email });
    console.log("osap test account reset", String(u.id).slice(0, 8), team ? "team removed" : "no team", "subscriptions " + canceled);
    return json({ reset: true, team: !!team, canceled });
  } catch (e) {
    if (e instanceof DeleteError || e instanceof TeamError) return json({ error: e.message }, e.status);
    console.log("osap test account reset failed", String(u.id).slice(0, 8), e && e.message ? e.message.slice(0, 80) : "");
    return json({ error: "The reset did not finish. Try again in a minute." }, 500);
  }
};

export const config = { path: "/api/osap-test-reset" };
