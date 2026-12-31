// Beta tester codes (tools/codes.mjs). The owner makes, lists and turns off codes; any signed-in account uses one.
//   GET                          owner: every code (note, last four characters, dates, who used it)
//   POST {make:{for,note,until,tester}} owner: a new code for one existing account (for = its email, picked from the Users
//                                list), returned once; tester: true makes a beta tester's code (Full and the QA button, ends
//                                after TESTER_DAYS days without a QA note)
//   POST {off:id}                owner: turns a code off, and takes Full away from the account that used it
//   POST {use:code}              the account the code is for: Full until the code's end date
// Records are in the Netlify Blobs store "osap-codes", keyed by the code's hash. Codes are never logged. The owner's make and
// off are also written to the admin audit log (Blobs "osap-admin", tools/support.mjs auditRecord).
import { admin } from "@netlify/identity";
import { getStore } from "@netlify/blobs";
import { isOwner } from "../../tools/owner.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import { makeCode, findAccount, listCodes, redeemCode, turnOffCode, codeRow, codeDetail, grantOf, testerGrants } from "../../tools/codes.mjs";
import { auditRecord, auditKey } from "../../tools/support.mjs";

const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = () => getStore({ name: "osap-codes", consistency: "strong" });
let auditFor = () => getStore({ name: "osap-admin", consistency: "strong" });
/** tests only: a stand-in for Netlify Blobs */
export function useStore(f) { storeFor = f; }
/** tests only: a stand-in for the admin audit store */
export function useAuditStore(f) { auditFor = f; }
let identity = () => admin;
/** tests only: a stand-in for the Identity admin API */
export function useIdentity(f) { identity = f; }
const rand = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
/* The owner's code changes go into the same append-only audit log as Support and the team site's Users page
   (Blobs store "osap-admin"). A failed audit write does not undo the change, but it is reported in the function log. */
async function audit(o) {
  const rec = auditRecord(o);
  try { await auditFor().setJSON(auditKey(Date.parse(rec.at), rand()), rec, { onlyIfNew: true }); }
  catch (e) { console.log("osap code audit failed"); }
}

export default async (req) => {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return json({ error: "Sign in first." }, 401);
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const me = await ownerStep(req, r && r.ok ? await r.json().catch(() => null) : null);
  if (!me) return json({ error: "Sign in first." }, 401);
  const owner = isOwner(me, Netlify.env.get("OSAP_OWNERS")), store = storeFor();
  const actor = { uid: me.id, email: me.email || "", role: owner ? "owner" : "user" };
  if (req.method === "GET") {
    if (!owner) return json({ error: "owner only" }, 403);
    const recs = await listCodes(store), grants = await testerGrants(identity(), recs), now = Date.now();
    return json({ codes: recs.map((c) => codeRow(c, now, grants)) });
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const raw = await req.text();
  if (raw.length > 4096) return json({ error: "too large" }, 413);
  let b;
  try { b = JSON.parse(raw) || {}; } catch (e) { return json({ error: "bad json" }, 400); }
  try {
    if (b.use != null) {
      const rec = await redeemCode(store, String(b.use), me);
      const fresh = await identity().getUser(me.id);
      await identity().updateUser(me.id, { app_metadata: { ...(fresh.appMetadata || {}), osap_beta: grantOf(rec) } });
      console.log("osap code used", rec.id.slice(0, 8), me.id);
      return json({ ok: true, until: rec.until, tester: !!rec.tester });
    }
    if (!owner) return json({ error: "owner only" }, 403);
    if (b.make) {
      if (!String(b.make.for || "").trim()) throw new Error("Pick the account the code is for.");
      const forUser = await findAccount(identity(), b.make.for);
      if (!forUser) throw new Error("There is no account with that email. Refresh the list and pick one.");
      const { code, rec } = await makeCode(store, b.make, forUser);
      await audit({ actor, cmd: "code-make", target: null, detail: codeDetail(rec), result: "done" });
      console.log("osap code made", rec.id.slice(0, 8));
      return json({ code, row: codeRow(rec) });
    }
    if (b.off != null) {
      const { rec, cleared } = await turnOffCode(store, identity(), String(b.off));
      await audit({ actor, cmd: "code-off", target: rec.usedBy, detail: codeDetail(rec) + (cleared ? ", Full taken away" : ""), result: "done" });
      console.log("osap code off", rec.id.slice(0, 8));
      return json({ row: codeRow(rec) });
    }
    return json({ error: "nothing to do" }, 400);
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 400);
  }
};

export const config = { path: "/api/osap-codes" };
