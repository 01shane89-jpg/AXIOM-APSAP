// Delete my account (tools/account_delete.mjs): POST { confirm: "DELETE", email } with the person's own sign-in token.
// It deletes only the signed-in account. Refused while the account is on a team or in shared cases, or is the owner's.
import { admin } from "@netlify/identity";
import { getStore } from "@netlify/blobs";
import { deleteAccount, DeleteError } from "../../tools/account_delete.mjs";
import { mine, actorOf } from "../../tools/teams.mjs";
import { listMine, actorOf as caseActor } from "../../tools/cases.mjs";
import { forget } from "../../tools/entity_decisions.mjs";
import { forget as forgetHunt } from "../../tools/hunt.mjs";
import { forget as forgetBoard } from "../../tools/board.mjs";
import { stripeEnv, retireForDeletion } from "../../tools/stripe.mjs";

const MAX_BODY = 1024;
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let stores = () => ({ teams: getStore({ name: "osap-teams", consistency: "strong" }), cases: getStore({ name: "osap-cases", consistency: "strong" }),
  deletions: getStore({ name: "osap-deletions", consistency: "strong" }), entities: getStore({ name: "osap-entities", consistency: "strong" }), hunt: getStore({ name: "osap-hunt", consistency: "strong" }),
  board: getStore({ name: "osap-board", consistency: "strong" }) });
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

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const u = await who(req);
  if (!u || !u.id) return json({ error: "Sign in first." }, 401);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "too large" }, 413);
  let body = {};
  try { body = JSON.parse(raw || "{}"); } catch (e) { return json({ error: "Type DELETE to confirm." }, 400); }
  const S = stores();
  try {
    const t = await mine(S.teams, actorOf(u)).catch(() => ({ team: null }));
    const c = await listMine(S.cases, caseActor(u)).catch(() => ({ cases: [] }));
    const env = stripeEnv(getEnv);
    const out = await deleteAccount({ identity: identity(), store: S.deletions, team: t.team, cases: c.cases, ownersCsv: getEnv("OSAP_OWNERS"),
      forget: async (uid) => { if (S.entities) await forget(S.entities, uid); if (S.hunt) await forgetHunt(S.hunt, uid); if (S.board) await forgetBoard(S.board, uid); }, retire: (x) => retireForDeletion(env, x, fetchFn) }, u, body);
    console.log("osap account deleted", String(u.id).slice(0, 8), out.canceled ? "plan canceled" : "no plan");
    return json(out);
  } catch (e) {
    if (e instanceof DeleteError) return json({ error: e.message, blockers: e.blockers || null }, e.status);
    console.log("osap account delete failed", String(u.id).slice(0, 8), e && e.message ? e.message.slice(0, 80) : "");
    return json({ error: "That did not go through. Try again, or write to support@axiom-intelligence-systems.com." }, 500);
  }
};

export const config = { path: "/api/osap-delete-account" };
