// The Users list and beta codes for the company team site (tools/staff_users.mjs, netlify/functions/osap-staff-users.mjs):
// the shared token fails closed, only owner and ops get in, ops limits (code end dates, the owner's account), nobody can
// change a plan, a role or the owner from here, every view and change is in the audit log, an op is done once, and the
// owner's in-app code changes are audited too (netlify/functions/osap-codes.mjs).
// Run from the repo root after `npm ci --prefix netlify`: node tests/staff_users.test.mjs
import http from "node:http";
import { readFileSync } from "node:fs";
import { memoryStore } from "./codes_store.mjs";
import { staffActor, authorizeStaff, staffLog, OPS_CODE_DAYS } from "../tools/staff_users.mjs";
import { makeCode, codeDetail } from "../tools/codes.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
function throws(f, status, m) {
  try { f(); ok(false, m + " (did not refuse)"); } catch (e) { ok(!status || e.status === status, m + (e.status === status ? "" : " (got " + e.status + " " + e.message + ")")); }
}
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

/* ---------- rules ---------- */
const OWNER = { role: "owner", email: "owner@axiom-intelligence-systems.com" };
const OPS = { role: "ops", email: "ops@axiom-intelligence-systems.com" };
ok(staffActor(OPS).uid === "team:ops@axiom-intelligence-systems.com", "ops is a team actor");
ok(staffActor({ role: "ops", email: "OPS@axiom-inteligence-systems.com" }).email === "ops@axiom-inteligence-systems.com", "the one-L primary domain is accepted, lower case");
throws(() => staffActor({ role: "ops", email: "pat@gmail.com" }), 403, "an address outside the team domain is refused");
throws(() => staffActor({ role: "support", email: OPS.email }), 403, "a role the team site does not have is refused");
throws(() => staffActor({ role: "owner", email: "x@axiom-intelligence-systems.com.evil.io" }), 403, "a look-alike domain is refused");
throws(() => staffActor(null), 403, "no actor is refused");
const ops = staffActor(OPS), own = staffActor(OWNER);
ok(authorizeStaff(ops, "list") && authorizeStaff(ops, "log"), "ops may see the list and its own log");
throws(() => authorizeStaff(ops, "mkcode", { until: null }), 403, "ops: a code with no end is refused");
throws(() => authorizeStaff(ops, "mkcode", { until: day(OPS_CODE_DAYS + 2) }), 403, "ops: a code past 30 days is refused");
ok(authorizeStaff(ops, "mkcode", { until: day(OPS_CODE_DAYS) }), "ops: a code ending within 30 days is allowed");
throws(() => authorizeStaff(ops, "mkcode", { until: day(-2) }), 400, "ops: a past end date is refused");
ok(authorizeStaff(own, "mkcode", { until: null }), "owner: a code with no end is allowed");
throws(() => authorizeStaff(ops, "offcode", { usedByOwner: true }), 403, "ops cannot turn off a code on the owner's account");
ok(authorizeStaff(own, "offcode", { usedByOwner: true }), "the owner can");
for (const cmd of ["comp", "staff", "role", "plan", "refund", "delete", "subscription"]) throws(() => authorizeStaff(own, cmd), 400, "no command for " + cmd + ", even for the owner");
const recs = [{ actor: { uid: "team:a" } }, { actor: { uid: ops.uid } }];
ok(staffLog(recs, ops).length === 1 && staffLog(recs, own).length === 2, "ops reads only its own audit records; the owner reads all");

/* ---------- the function ---------- */
const TOKEN = "t".repeat(40);
const C = "2026-01-01T00:00:00Z";
const users = new Map();
const add = (u) => users.set(u.id, u);
add({ id: "u-owner", email: "owner@example.com", created_at: C, confirmed_at: C, app_metadata: {} });
add({ id: "u-tester", email: "tester@x.io", created_at: C, confirmed_at: C, app_metadata: {} });
add({ id: "u-paid", email: "paid@x.io", created_at: C, confirmed_at: C, app_metadata: { roles: ["full"], stripe: { sub: "sub_1" } } });
const norm = (u) => ({ ...u, appMetadata: u.app_metadata, createdAt: u.created_at, confirmedAt: u.confirmed_at });
const fakeAdmin = {
  async listUsers({ page }) { return page === 1 ? [...users.values()].map(norm) : []; },
  async getUser(id) { const u = users.get(id); if (!u) throw new Error("no user"); return norm(u); },
  async updateUser(id, a) { const u = users.get(id); if (a.app_metadata) u.app_metadata = a.app_metadata; return norm(u); },
};
const env = { OSAP_OWNERS: "owner@example.com", OSAP_EARLY_ACCESS: "off" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const mod = await import("../netlify/functions/osap-staff-users.mjs");
const codes = memoryStore(), audit = memoryStore();
mod.useStores(() => codes, () => audit); mod.useIdentity(() => fakeAdmin);
let opn = 0;
const call = async (body, tok = TOKEN, method = "POST") => {
  const r = await mod.default(new Request("http://x/api/osap-staff-users", { method, headers: tok ? { authorization: "Bearer " + tok } : {}, body: method === "POST" ? JSON.stringify(body) : undefined }));
  return { status: r.status, j: await r.json() };
};
const auditN = () => [...audit.m.keys()].filter((k) => k.startsWith("a/")).length;
// Newest = last written. Audit keys sort newest-first by millisecond, but two records in the same millisecond
// tie on time and then sort by their random suffix, so key order alone failed about half the time on fast CI runners.
const lastAudit = () => JSON.parse(audit.m.get([...audit.m.keys()].filter((k) => k.startsWith("a/")).pop()).body);

ok((await call({ cmd: "list", actor: OWNER })).status === 503, "no token set: 503 for everyone (fails closed)");
env.OSAP_STAFF_TOKEN = "short";
ok((await call({ cmd: "list", actor: OWNER }, "short")).status === 503, "a short token: 503, even when the caller sends it");
env.OSAP_STAFF_TOKEN = TOKEN;
ok((await call({ cmd: "list", actor: OWNER }, null)).status === 401, "no token sent: 401");
ok((await call({ cmd: "list", actor: OWNER }, "x".repeat(40))).status === 401, "a wrong token: 401");
ok((await call({ cmd: "list", actor: { role: "ops", email: "someone@gmail.com" } })).status === 403, "the right token with a non-team person: 403");
ok((await call(null, TOKEN, "GET")).status === 405, "GET is not served");
ok(auditN() === 0, "nothing refused at the door is audited as a view");

let r = await call({ cmd: "list", actor: OPS });
ok(r.status === 200 && r.j.count === 3 && r.j.users.some((u) => u.email === "owner@example.com" && u.owner) && Array.isArray(r.j.codes), "ops sees every account, the owner marked");
ok(!JSON.stringify(r.j).includes("u-tester") && !JSON.stringify(r.j).includes("sub_1"), "the list carries no ids or billing details");
ok(auditN() === 1 && lastAudit().cmd === "users-view" && lastAudit().actor.role === "team-ops", "viewing the list is audited");
await call({ cmd: "list", actor: OPS });
ok(auditN() === 1, "a second view in the same hour is not recorded again");
await call({ cmd: "list", actor: OWNER });
ok(auditN() === 2, "another person's view is recorded");

r = await call({ cmd: "mkcode", actor: OPS, op: "op-a1b2c3d4", note: "Tester B" });
ok(r.status === 403 && /end date/.test(r.j.error), "ops: a code with no end is refused");
ok(lastAudit().result === "refused" && lastAudit().cmd === "code-make", "the refusal is audited");
r = await call({ cmd: "mkcode", actor: OPS, op: "op-a1b2c3d6", note: "Tester B", until: day(10) });
ok(r.status === 400 && /Pick the account/.test(r.j.error) && codes.m.size === 0, "a code with no account picked is refused");
r = await call({ cmd: "mkcode", actor: OPS, op: "op-a1b2c3d7", for: "nobody@x.io", note: "Tester B", until: day(10) });
ok(r.status === 400 && /no account with that email/.test(r.j.error) && codes.m.size === 0, "a code for an account that does not exist is refused");
r = await call({ cmd: "mkcode", actor: OPS, op: "op-a1b2c3d5", for: "Tester@X.io", note: "Tester B", until: day(10) });
ok(r.status === 200 && /^OSAP-/.test(r.j.code) && r.j.row.note === "Tester B" && r.j.row.state === "not used yet" && r.j.row.forEmail === "tester@x.io", "ops makes a 10-day code for tester@x.io, shown once");
const madeAudit = [...audit.m.keys()].filter((k) => k.startsWith("a/")).map((k) => JSON.parse(audit.m.get(k).body)).filter((x) => x.op === "op-a1b2c3d5");
ok(madeAudit.length === 2 && madeAudit.some((x) => x.result === "started") && madeAudit.some((x) => x.result === "done"), "making a code writes started and done records");
ok(!JSON.stringify([...audit.m.values()]).includes(r.j.code.slice(5)), "the code itself is never in the audit store");
const again = await call({ cmd: "mkcode", actor: OPS, op: "op-a1b2c3d5", for: "tester@x.io", note: "Tester B", until: day(10) });
ok(again.status === 200 && again.j.repeat && !again.j.code && codes.m.size === 1, "the same op twice makes one code and never shows it again");
ok((await call({ cmd: "mkcode", actor: OPS, note: "x", until: day(5) })).status === 400, "an action without an op id is refused");

// a tester uses the code; ops turns it off; Full goes away
const { codeId, redeemCode } = await import("../tools/codes.mjs");
let stolen = null; try { await redeemCode(codes, r.j.code, { id: "u-paid", email: "paid@x.io" }); } catch (e) { stolen = e.message; }
ok(/not valid/.test(stolen || ""), "another account cannot use a code made for tester@x.io");
const rec = await redeemCode(codes, r.j.code, { id: "u-tester", email: "tester@x.io" });
users.get("u-tester").app_metadata = { osap_beta: { id: rec.id, until: rec.until, at: rec.usedAt } };
r = await call({ cmd: "list", actor: OPS });
ok(r.j.users.find((u) => u.email === "tester@x.io").tier === "full" && r.j.codes[0].usedBy === "tester@x.io", "the tester shows Full and the code shows who used it");
r = await call({ cmd: "offcode", actor: OPS, op: "op-off00001", id: rec.id });
ok(r.status === 200 && r.j.cleared && r.j.row.state === "off", "ops turns the code off");
ok(!users.get("u-tester").app_metadata.osap_beta, "Full is taken away from the account that used it");
r = await call({ cmd: "list", actor: OPS });
ok(r.j.users.find((u) => u.email === "tester@x.io").tier === "free", "the list shows the tester on Free straight away");

// a code on the owner's own account: only the owner can turn it off
const { code: oc, rec: orec } = await makeCode(codes, { note: "owner test", until: null }, { uid: "u-owner", email: "owner@example.com" });
await redeemCode(codes, oc, { id: "u-owner", email: "owner@example.com" });
r = await call({ cmd: "offcode", actor: OPS, op: "op-off00002", id: orec.id });
ok(r.status === 403 && JSON.parse(codes.m.get(orec.id).body).off === false, "ops cannot turn off a code on the owner's account");
r = await call({ cmd: "offcode", actor: OWNER, op: "op-off00003", id: orec.id });
ok(r.status === 200 && r.j.row.state === "off", "the owner can, from the team site");
ok((await call({ cmd: "offcode", actor: OPS, op: "op-off00004", id: "nothex" })).status === 400, "a bad code id is refused");

// nobody can change a plan, a role or a paid account from here
const paidBefore = JSON.stringify(users.get("u-paid"));
for (const cmd of ["comp", "staff", "plan", "role", "refund"]) {
  const x = await call({ cmd, actor: OWNER, op: "op-nope0" + cmd, uid: "u-paid", tier: "free", on: true });
  ok(x.status === 400, "no '" + cmd + "' command (" + x.status + ")");
}
ok(JSON.stringify(users.get("u-paid")) === paidBefore && JSON.stringify(users.get("u-owner").app_metadata).indexOf("roles") === -1, "the paid account and the owner's account are unchanged");

// audit log reading
r = await call({ cmd: "log", actor: OPS });
ok(r.status === 200 && r.j.records.length > 0 && r.j.records.every((x) => x.actor.uid === "team:" + OPS.email), "ops reads only its own records");
r = await call({ cmd: "log", actor: OWNER });
ok(r.j.records.some((x) => x.actor.role === "team-ops") && r.j.records.some((x) => x.actor.role === "team-owner"), "the owner reads everyone's");

// the audit log must save before a change
const broken = memoryStore(); broken.setJSON = async () => ({ modified: false });
mod.useStores(() => codes, () => broken);
const before = codes.m.size;
r = await call({ cmd: "mkcode", actor: OWNER, op: "op-broken01", for: "tester@x.io", note: "x" });
ok(r.status === 503 && codes.m.size === before, "no audit record, no change");
mod.useStores(() => codes, () => audit);

// function logs never carry emails, notes or codes
const src = readFileSync("netlify/functions/osap-staff-users.mjs", "utf8");
const logs = src.match(/console\.log\([^)]*\)/g) || [];
ok(logs.length > 0 && logs.every((l) => !/email|note|code\b|\.code|actor\.email/.test(l.replace(/"[^"]*"/g, ""))), "function logs carry command, role and counts only");

/* ---------- the owner's in-app codes are audited too ---------- */
const srv = http.createServer((q, s) => {
  if (q.url === "/.netlify/identity/user") {
    const who = { "tok-owner": users.get("u-owner") }[(q.headers.authorization || "").replace(/^Bearer /, "")];
    if (!who) { s.writeHead(401); s.end("{}"); return; }
    s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify(who)); return;
  }
  s.writeHead(404); s.end();
});
await new Promise((res) => srv.listen(0, res));
const BASE = "http://127.0.0.1:" + srv.address().port;
const cmod = await import("../netlify/functions/osap-codes.mjs");
const c2 = memoryStore(), a2 = memoryStore();
cmod.useStore(() => c2); cmod.useAuditStore(() => a2); cmod.useIdentity(() => fakeAdmin);
const mk = (make) => cmod.default(new Request(BASE + "/api/osap-codes", { method: "POST", headers: { authorization: "Bearer tok-owner" }, body: JSON.stringify({ make }) }));
const none = await mk({ note: "none", until: "" });
const ghost = await mk({ for: "stranger@x.io", note: "gone", until: "" });
ok(none.status === 400 && ghost.status === 400 && c2.m.size === 0, "in-app: no account picked, or an email with no account, makes no code");
const made = await (await mk({ for: "tester@x.io", note: "In-app", until: "" })).json();
ok(made.row && made.row.forEmail === "tester@x.io", "in-app: the code is for the picked account");
const aRecs = [...a2.m.values()].map((v) => JSON.parse(v.body));
ok(made.code && aRecs.length === 1 && aRecs[0].cmd === "code-make" && aRecs[0].actor.role === "owner" && /In-app/.test(aRecs[0].detail) && !aRecs[0].detail.includes(made.code.slice(5, 9) + "-"), "the owner's in-app code is audited, without the code");
ok(codeDetail({ last4: "ABCD", note: "n", until: null }) === "code ...ABCD, for n, ends never", "audit detail shows only the last four characters");
srv.close();

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
