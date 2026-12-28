// The OSAP Users list and beta tester codes for the company team site (tools/staff_users.mjs decides who may do what; this
// file only carries it out). Server to server only: the team site sends
//   Authorization: Bearer <OSAP_STAFF_TOKEN>
//   POST { cmd: "list",    actor }                         every account (tools/owner.mjs userRow) and every code (codeRow)
//   POST { cmd: "mkcode",  actor, op, for, note, until, tester }   a new code (tester: true = a beta tester's, tools/codes.mjs) for one existing account (for = its email
//                                                          from "list"), returned once; only that account can use it
//   POST { cmd: "offcode", actor, op, id }                 turn a code off; takes Full away from the account that used it
//   POST { cmd: "log",     actor }                         audit records (owner: all; ops: its own)
// actor = { role: "owner" | "ops", email } is the person signed in on the team site. Unset or short token = 503 for everyone
// (fails closed); wrong token = 401. Function logs carry the command, the role and the result only: never an email, a note
// or a code.
import { admin } from "@netlify/identity";
import { getStore } from "@netlify/blobs";
import { tierOfRoles } from "../../tools/tiers.mjs";
import { isOwner, userRow } from "../../tools/owner.mjs";
import { makeCode, findAccount, listCodes, turnOffCode, codeRow, codeDetail, testerGrants } from "../../tools/codes.mjs";
import { tokenOk, TOKEN_MIN } from "../../tools/ceo_metrics.mjs";
import { auditKey, opKey } from "../../tools/support.mjs";
import { StaffError, STAFF_TOKEN_ENV, staffActor, authorizeStaff, staffLog, viewKey, staffAudit } from "../../tools/staff_users.mjs";

const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let codesFor = () => getStore({ name: "osap-codes", consistency: "strong" });
let auditFor = () => getStore({ name: "osap-admin", consistency: "strong" });
let identity = () => admin;
/** tests only: stand-ins for Netlify Blobs and the Identity admin API */
export function useStores(codes, audit) { codesFor = codes; auditFor = audit; }
export function useIdentity(f) { identity = f; }
const env = (k) => Netlify.env.get(k);
const rand = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");

async function writeAudit(store, rec) {
  const r = await store.setJSON(auditKey(Date.parse(rec.at), rand()), rec, { onlyIfNew: true });
  if (r && r.modified === false) throw new StaffError(503, "The audit log did not save. Nothing was changed. Try again.");
}
async function readLog(store) {
  const { blobs } = await store.list({ prefix: "a/" });
  const keys = blobs.map((b) => b.key).sort().slice(0, 1000);
  return (await Promise.all(keys.map((k) => store.get(k, { type: "json" })))).filter(Boolean);
}
async function allUsers() {
  const out = [];
  for (let page = 1; page <= 50; page++) {
    const batch = await identity().listUsers({ page, perPage: 100 });
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

export default async (req) => {
  const token = env(STAFF_TOKEN_ENV);
  if (String(token || "").trim().length < TOKEN_MIN) return json({ error: "not set up" }, 503);
  if (!tokenOk(req.headers.get("authorization"), token)) return json({ error: "not allowed" }, 401);
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const raw = await req.text();
  if (raw.length > 4096) return json({ error: "too large" }, 413);
  let b;
  try { b = JSON.parse(raw) || {}; } catch (e) { return json({ error: "bad json" }, 400); }
  const cmd = String(b.cmd || ""), audit = auditFor(), now = Date.now();
  let actor;
  try {
    actor = staffActor(b.actor);
    if (cmd === "list") {
      authorizeStaff(actor, "list");
      const vk = await viewKey(actor, now), first = await audit.setJSON(vk, { at: new Date(now).toISOString() }, { onlyIfNew: true });
      if (!first || first.modified !== false) await writeAudit(audit, staffAudit(actor, "users-view", { detail: "viewed the Users list", result: "done", now }));
      const owners = env("OSAP_OWNERS");
      const users = (await allUsers()).map((u) => userRow(u, tierOfRoles, owners));
      const recs = await listCodes(codesFor()), grants = await testerGrants(identity(), recs);
      const codes = recs.map((c) => codeRow(c, now, grants));
      console.log("osap staff list", actor.role, users.length);
      return json({ count: users.length, users, codes, role: actor.role });
    }
    if (cmd === "log") {
      authorizeStaff(actor, "log");
      return json({ records: staffLog(await readLog(audit), actor) });
    }
    if (cmd !== "mkcode" && cmd !== "offcode") throw new StaffError(400, "Unknown command.");
    const ok = await opKey(actor.uid, b.op), done = await audit.get(ok, { type: "json" });
    if (done) { console.log("osap staff repeat", cmd, actor.role); return json({ ...done, repeat: true }); }
    if (cmd === "mkcode") {
      const until = b.until == null || b.until === "" ? null : String(b.until);
      authorizeStaff(actor, "mkcode", { until, now });
      const note = String(b.note || "").trim().slice(0, 80);
      if (!String(b.for || "").trim()) throw new StaffError(400, "Pick the account the code is for.");
      const forUser = await findAccount(identity(), b.for);
      if (!forUser) throw new StaffError(400, "There is no account with that email. Refresh the list and pick one.");
      await writeAudit(audit, staffAudit(actor, "code-make", { detail: "code for " + (note || "(no note)") + ", ends " + (until || "never"), result: "started", op: b.op, now }));
      const { code, rec } = await makeCode(codesFor(), { note, until, tester: b.tester === true }, forUser, now);
      const row = codeRow(rec, now);
      await writeAudit(audit, staffAudit(actor, "code-make", { detail: codeDetail(rec), result: "done", op: b.op }));
      // a repeat of the same op gets the row back, never the code: the code is shown once
      await audit.setJSON(ok, { row });
      console.log("osap staff code made", actor.role);
      return json({ code, row });
    }
    // offcode
    const id = String(b.id || "");
    if (!/^[0-9a-f]{32}$/.test(id)) throw new StaffError(400, "No such code.");
    const cur = await codesFor().get(id, { type: "json" });
    if (!cur) throw new StaffError(400, "No such code.");
    let usedByOwner = false;
    if (cur.usedBy && cur.usedBy.uid) {
      const u = await identity().getUser(cur.usedBy.uid).catch(() => null);
      usedByOwner = !!(u && isOwner(u, env("OSAP_OWNERS")));
    }
    authorizeStaff(actor, "offcode", { usedByOwner });
    await writeAudit(audit, staffAudit(actor, "code-off", { target: cur.usedBy, detail: codeDetail(cur), result: "started", op: b.op, now }));
    const { rec, cleared } = await turnOffCode(codesFor(), identity(), id);
    const row = codeRow(rec);
    await writeAudit(audit, staffAudit(actor, "code-off", { target: rec.usedBy, detail: codeDetail(rec) + (cleared ? ", Full taken away" : ""), result: "done", op: b.op }));
    await audit.setJSON(ok, { row, cleared });
    console.log("osap staff code off", actor.role, cleared);
    return json({ row, cleared });
  } catch (e) {
    const status = (e && e.status) || 400, msg = String((e && e.message) || e);
    if (actor && (status === 403) && (cmd === "mkcode" || cmd === "offcode")) {
      await writeAudit(audit, staffAudit(actor, cmd === "mkcode" ? "code-make" : "code-off", { detail: msg, result: "refused", op: b.op || null })).catch(() => {});
    }
    console.log("osap staff refused", cmd, actor ? actor.role : "-", status);
    return json({ error: msg }, status);
  }
};

export const config = { path: "/api/osap-staff-users" };
