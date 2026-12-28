// User support for the owner and the support team (tools/support.mjs decides who may do what; this file only carries it out).
//   POST {cmd:"lookup", email}                          one account by its exact email
//   POST {cmd:"confirm", uid, reason, op}               confirm its email by hand
//   POST {cmd:"reset",   uid, reason, op}               send it a password reset email
//   POST {cmd:"comp",    uid, tier, days|null, reason, op}  comp Mid or Full (support: 1-30 days; owner: up to 731 or no end)
//   POST {cmd:"uncomp",  uid, reason, op}               end a comp
//   POST {cmd:"staff",   uid, on, reason, op}           owner only: give or take the support role
//   POST {cmd:"log"}                                    audit records (owner: all; support: its own)
// Every lookup writes an audit record in the Netlify Blobs store "osap-admin" before answering; every action writes a
// "started" record before it changes anything and a "done" record after. Function logs
// carry the command, the role and the result only: never emails, reasons or account details.
import { admin } from "@netlify/identity";
import { getStore } from "@netlify/blobs";
import { tierOfRoles } from "../../tools/tiers.mjs";
import { earlyAccess, planOf } from "../../tools/owner.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import {
  SupportError, LOOKUPS_PER_DAY, staffRole, authorize, cleanLookupEmail, cleanReason, lookupRow, stateOf, nextMeta,
  auditRecord, auditKey, opKey, dayKey, visibleLog,
} from "../../tools/support.mjs";

const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = () => getStore({ name: "osap-admin", consistency: "strong" });
let identity = () => admin;
/** tests only: stand-ins for Netlify Blobs and the Identity admin API */
export function useStore(f) { storeFor = f; }
export function useIdentity(f) { identity = f; }
const env = (k) => Netlify.env.get(k);
const rand = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");

async function findByEmail(email) {
  for (let page = 1; page <= 100; page++) {
    const batch = await identity().listUsers({ page, perPage: 100 });
    const hit = batch.find((u) => String(u.email || "").toLowerCase() === email);
    if (hit) return hit;
    if (batch.length < 100) return null;
  }
  return null;
}
async function audit(store, rec) {
  const r = await store.setJSON(auditKey(Date.parse(rec.at), rand()), rec, { onlyIfNew: true });
  if (r && r.modified === false) throw new SupportError(503, "The audit log did not save. Nothing was changed. Try again.");
}
async function readLog(store) {
  const { blobs } = await store.list({ prefix: "a/" });
  const keys = blobs.map((b) => b.key).sort().slice(0, 1000);
  const recs = await Promise.all(keys.map((k) => store.get(k, { type: "json" })));
  return recs.filter(Boolean);
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return json({ error: "Sign in first." }, 401);
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const me = await ownerStep(req, r && r.ok ? await r.json().catch(() => null) : null);
  if (!me || !me.id) return json({ error: "Sign in first." }, 401);
  const owners = env("OSAP_OWNERS"), role = staffRole(me, owners);
  if (!role) return json({ error: "Staff only." }, 403);
  const actor = { uid: me.id, email: me.email || "", role };

  const raw = await req.text();
  if (raw.length > 4096) return json({ error: "too large" }, 413);
  let b;
  try { b = JSON.parse(raw) || {}; } catch (e) { return json({ error: "bad json" }, 400); }
  const cmd = String(b.cmd || ""), store = storeFor(), now = Date.now();
  try {
    if (cmd === "log") {
      authorize(role, actor.uid, "log", null);
      return json({ records: visibleLog(await readLog(store), actor) });
    }
    if (cmd === "lookup") {
      authorize(role, actor.uid, "lookup", null);
      const email = cleanLookupEmail(b.email);
      if (role === "support") {
        const k = dayKey(actor.uid, now), n = ((await store.get(k, { type: "json" })) || {}).n || 0;
        if (n >= LOOKUPS_PER_DAY) throw new SupportError(429, "Daily lookup limit reached. Ask the owner.");
        await store.setJSON(k, { n: n + 1 });
      }
      const u = await findByEmail(email);
      // the lookup is recorded whether or not an account was found
      await audit(store, auditRecord({ actor, cmd, target: { uid: u ? u.id : null, email }, result: u ? "found" : "not found", now }));
      console.log("osap admin", cmd, role, u ? "found" : "not found");
      if (!u) return json({ account: null });
      return json({ account: lookupRow(u, planOf(u, owners, tierOfRoles, earlyAccess(env)), owners, now) });
    }

    // an action on one account
    const reason = cleanReason(b.reason), ok = await opKey(actor.uid, b.op);
    const done = await store.get(ok, { type: "json" });
    if (done) return json(done.answer); // the same op sent twice: the first answer, nothing done again
    const uid = String(b.uid || "");
    const target = uid ? await identity().getUser(uid).catch(() => null) : null;
    const args = { tier: b.tier, days: b.days == null || b.days === "" ? null : Number(b.days), on: !!b.on };
    authorize(role, actor.uid, cmd, target, args, owners);
    const before = stateOf(target, now), tgt = { uid: target.id, email: target.email || "" };
    let detail = null;
    // recorded before anything changes: if this write fails, nothing is done; the "done" record follows the change
    await audit(store, auditRecord({ actor, cmd, target: tgt, reason, before, result: "started", op: b.op, now }));

    if (cmd === "confirm") {
      if (before.confirmed) throw new SupportError(409, "That email is already confirmed.");
      await identity().updateUser(target.id, { confirm: true });
    } else if (cmd === "reset") {
      const rr = await fetch(new URL("/.netlify/identity/recover", req.url), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: target.email }) }).catch(() => null);
      if (!rr || !rr.ok) throw new SupportError(502, "Identity did not send the reset email (" + (rr ? rr.status : "no answer") + "). Try again in a minute.");
      detail = "reset email sent";
    } else {
      const fresh = await identity().getUser(target.id); // read just before writing, so a plan a webhook set a moment ago stays
      const meta = nextMeta(fresh.appMetadata || fresh.app_metadata, cmd, args, actor, now);
      await identity().updateUser(target.id, { app_metadata: meta });
      if (cmd === "comp") detail = args.tier + (args.days == null ? " with no end" : " for " + args.days + " days");
    }
    const after = stateOf(await identity().getUser(target.id), now);
    await audit(store, auditRecord({ actor, cmd, target: tgt, reason, before, after, result: "done", op: b.op, detail, now: Date.now() }))
      .catch(() => console.log("osap admin", cmd, role, "done, audit 'done' record not saved (the 'started' record is)"));
    const fresh = await identity().getUser(target.id);
    const answer = { ok: true, account: lookupRow(fresh, planOf(fresh, owners, tierOfRoles, earlyAccess(env)), owners, now) };
    await store.setJSON(ok, { at: new Date(now).toISOString(), answer });
    console.log("osap admin", cmd, role, "done");
    return json(answer);
  } catch (e) {
    const status = (e && e.status) || 500;
    // a refusal is recorded too, so the log shows attempts as well as changes
    if (status === 403 && cmd && cmd !== "log") {
      await audit(store, auditRecord({ actor, cmd, target: b.uid ? { uid: String(b.uid).slice(0, 64), email: "" } : null, result: "refused", now })).catch(() => {});
    }
    console.log("osap admin", cmd || "?", role, "error", status);
    return json({ error: status === 500 ? "Something went wrong. Nothing more was changed." : String(e.message || e) }, status);
  }
};

export const config = { path: "/api/osap-admin" };
