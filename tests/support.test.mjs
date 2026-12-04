// User support (tools/support.mjs, netlify/functions/osap-admin.mjs): who may do what, privacy of the lookup, the audit log,
// ops done once, comps in planOf, and that support never reaches the owner-only locked features.
// Run from the repo root after `npm ci --prefix netlify`: node tests/support.test.mjs
import http from "node:http";
import { memoryStore } from "./codes_store.mjs";
import { staffRole, authorize, lookupRow, cleanLookupEmail, cleanReason, makeComp, nextMeta, visibleLog, SUPPORT_COMP_DAYS } from "../tools/support.mjs";
import { planOf, compActive } from "../tools/owner.mjs";
import { tierOfRoles } from "../tools/tiers.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function throws(f, status, m) {
  try { await f(); ok(false, m + " (did not refuse)"); } catch (e) { ok(!status || e.status === status, m + (e.status === status ? "" : " (got " + e.status + " " + e.message + ")")); }
}
const C = "2026-01-01T00:00:00Z";

/* ---------- roles ---------- */
const OWNERS = "shane@x.io";
ok(staffRole({ email: "shane@x.io", confirmed_at: C, app_metadata: {} }, OWNERS) === "owner", "the OSAP_OWNERS email is the owner");
ok(staffRole({ email: "o@x.io", app_metadata: { roles: ["owner"] } }, OWNERS) === "owner", "the owner role is the owner");
ok(staffRole({ email: "s@x.io", confirmed_at: C, app_metadata: { roles: ["support", "full"] } }, OWNERS) === "support", "a confirmed account with the support role is support");
ok(staffRole({ email: "s@x.io", app_metadata: { roles: ["support"] } }, OWNERS) === null, "an unconfirmed account with the support role is nobody");
ok(staffRole({ email: "f@x.io", confirmed_at: C, app_metadata: { roles: ["full"] } }, OWNERS) === null && staffRole(null, OWNERS) === null, "a paying account is not staff");
ok(planOf({ email: "s@x.io", confirmed_at: C, app_metadata: { roles: ["support"] } }, OWNERS, tierOfRoles) === "free", "the support role gives no plan by itself");

/* ---------- comps in planOf ---------- */
const later = new Date(Date.now() + 864e5).toISOString(), past = new Date(Date.now() - 1000).toISOString();
ok(planOf({ app_metadata: { osap_comp: { tier: "full", until: later } } }, "", tierOfRoles) === "full", "a comp gives its plan");
ok(planOf({ app_metadata: { osap_comp: { tier: "full", until: null } } }, "", tierOfRoles) === "full", "a comp with no end gives its plan");
ok(planOf({ app_metadata: { osap_comp: { tier: "full", until: past } } }, "", tierOfRoles) === "free", "an ended comp gives nothing");
ok(planOf({ app_metadata: { roles: ["full"], osap_comp: { tier: "mid", until: later } } }, "", tierOfRoles) === "full", "a Mid comp never lowers a paid Full plan");
ok(planOf({ app_metadata: { roles: ["mid"], osap_comp: { tier: "full", until: later } } }, "", tierOfRoles) === "full", "a Full comp lifts a paid Mid plan");
ok(!compActive({ osap_comp: { tier: "owner", until: null } }), "a comp can only be Mid or Full");

/* ---------- authorize ---------- */
const plain = { id: "u-plain", email: "p@x.io", confirmed_at: C, app_metadata: {} };
const sup2 = { id: "u-sup2", email: "s2@x.io", confirmed_at: C, app_metadata: { roles: ["support"] } };
const ownerT = { id: "u-own", email: "shane@x.io", confirmed_at: C, app_metadata: {} };
await throws(() => authorize(null, "x", "lookup"), 403, "nobody: lookup refused");
await throws(() => authorize("full", "x", "lookup"), 403, "an unknown role is refused");
authorize("support", "s", "lookup"); ok(true, "support may look up");
authorize("support", "s", "confirm", plain, {}, OWNERS); ok(true, "support may confirm a user's email");
authorize("support", "s", "comp", plain, { tier: "full", days: SUPPORT_COMP_DAYS }, OWNERS); ok(true, "support may comp up to 30 days");
await throws(() => authorize("support", "s", "comp", plain, { tier: "full", days: SUPPORT_COMP_DAYS + 1 }, OWNERS), 403, "support: a comp over 30 days is refused");
await throws(() => authorize("support", "s", "comp", plain, { tier: "full", days: null }, OWNERS), 403, "support: a comp with no end is refused");
await throws(() => authorize("support", "s", "staff", plain, { on: true }, OWNERS), 403, "support cannot give the support role");
await throws(() => authorize("support", "s", "reset", ownerT, {}, OWNERS), 403, "support cannot act on the owner set by email");
await throws(() => authorize("support", "s", "reset", { ...plain, app_metadata: { roles: ["owner"] } }, {}, OWNERS), 403, "support cannot act on the owner set by role");
await throws(() => authorize("support", "s", "comp", sup2, { tier: "full", days: 5 }, OWNERS), 403, "support cannot act on another support account");
await throws(() => authorize("support", "s", "uncomp", { ...plain, app_metadata: { osap_comp: { tier: "full", by: { role: "owner" } } } }, {}, OWNERS), 403, "support cannot end the owner's comp");
await throws(() => authorize("support", "s", "delete", plain, {}, OWNERS), 400, "an unknown command is refused");
authorize("owner", "o", "staff", plain, { on: true }, OWNERS); ok(true, "the owner may give the support role");
await throws(() => authorize("owner", "o", "staff", { ...plain, confirmed_at: null }, { on: true }, OWNERS), 400, "the support role needs a confirmed email");
await throws(() => authorize("owner", "u-own", "staff", ownerT, { on: true }, OWNERS), 400, "the owner's account does not take the support role");
authorize("owner", "o", "comp", plain, { tier: "full", days: null }, OWNERS); ok(true, "the owner may comp with no end");

/* ---------- small pieces ---------- */
ok(cleanLookupEmail("  A@B.co ") === "a@b.co", "lookup email is trimmed and lower case");
await throws(() => cleanLookupEmail("a@b.co, c@d.co"), 400, "one email only: no lists");
await throws(() => cleanLookupEmail("@gmail.com"), 400, "no partial emails (no browsing by domain)");
await throws(() => cleanReason("ok"), 400, "a reason is required");
ok(nextMeta({ roles: ["full", "support"], osap_plan: { tier: "full" } }, "staff", { on: false }, { uid: "o", role: "owner" }).roles.join() === "full" , "taking support keeps the paid role");
ok(nextMeta({ roles: ["mid"], osap_seen: "t" }, "comp", { tier: "full", days: 7 }, { uid: "s", role: "support" }).osap_seen === "t", "a comp keeps other metadata");
await throws(() => makeComp("owner", 5, { uid: "o", role: "owner" }), 400, "a comp cannot be the owner tier");
const row = lookupRow({ id: "u1", email: "p@x.io", created_at: C, confirmed_at: C, user_metadata: { full_name: "Private Name" },
  app_metadata: { provider: "email", roles: ["full"], osap_plan: { tier: "full", subscription: "sub_1", status: "active", at: C }, osap_seen: C, osap_cases: ["c1"], osap_places: [1] } }, "full", OWNERS);
const keys = Object.keys(row).sort().join();
ok(keys === "comp,confirmationSent,confirmed,confirmedAt,email,joined,lastSeen,lastSignIn,plan,planFrom,recoverySent,signIn,staff,subscription,uid", "a lookup row holds only the support fields (" + keys + ")");
ok(!JSON.stringify(row).includes("Private Name") && !JSON.stringify(row).includes("c1"), "a lookup never carries names or user content");
ok(row.planFrom === "paid full" && row.subscription.status === "active", "a lookup shows the plan's source and the subscription status");
ok(visibleLog([{ actor: { uid: "a" } }, { actor: { uid: "b" } }], { uid: "a", role: "support" }).length === 1, "support reads only its own audit records");
ok(visibleLog([{ actor: { uid: "a" } }, { actor: { uid: "b" } }], { uid: "o", role: "owner" }).length === 2, "the owner reads every audit record");

/* ---------- the function, end to end ---------- */
const users = new Map([
  ["u-own", { id: "u-own", email: "shane@x.io", confirmed_at: C, app_metadata: {} }],
  ["u-sup", { id: "u-sup", email: "sup@x.io", confirmed_at: C, app_metadata: { roles: ["support", "full"] } }],
  ["u-sup2", { id: "u-sup2", email: "sup2@x.io", confirmed_at: C, app_metadata: { roles: ["support"] } }],
  ["u-new", { id: "u-new", email: "new@x.io", app_metadata: { provider: "email" } }],
  ["u-paid", { id: "u-paid", email: "paid@x.io", confirmed_at: C, app_metadata: { roles: ["mid"], osap_plan: { tier: "mid", subscription: "sub_9", status: "past_due", at: C } } }],
]);
const tokens = { "tok-owner": "u-own", "tok-sup": "u-sup", "tok-sup2": "u-sup2", "tok-new": "u-new", "tok-paid": "u-paid" };
const norm = (u) => ({ ...u, appMetadata: u.app_metadata, confirmedAt: u.confirmed_at });
const calls = { recover: 0, updates: 0 };
const fakeAdmin = {
  async listUsers({ page }) { return page === 1 ? [...users.values()].map(norm) : []; },
  async getUser(id) { const u = users.get(id); if (!u) throw new Error("nf"); return norm(u); },
  async updateUser(id, a) {
    calls.updates++; const u = users.get(id);
    if (a.confirm) u.confirmed_at = new Date().toISOString();
    if (a.app_metadata) u.app_metadata = a.app_metadata;
    return norm(u);
  },
};
const srv = http.createServer((q, s) => {
  if (q.url === "/.netlify/identity/user") {
    const id = tokens[(q.headers.authorization || "").replace(/^Bearer /, "")];
    if (!id) { s.writeHead(401); s.end("{}"); return; }
    s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify(users.get(id))); return;
  }
  if (q.url === "/.netlify/identity/recover" && q.method === "POST") { calls.recover++; s.writeHead(200); s.end("{}"); return; }
  if (q.url.startsWith("/raw/")) { s.writeHead(200); s.end("secret"); return; }
  s.writeHead(404); s.end();
});
await new Promise((r) => srv.listen(0, r));
const BASE = "http://127.0.0.1:" + srv.address().port;
const env = { OSAP_OWNERS: OWNERS, OSAP_EARLY_ACCESS: "off" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const mod = await import("../netlify/functions/osap-admin.mjs");
const store = memoryStore();
mod.useStore(() => store); mod.useIdentity(() => fakeAdmin);
let opn = 0;
const call = async (tok, body, op = true) => {
  const r = await mod.default(new Request(BASE + "/api/osap-admin", { method: "POST", headers: tok ? { authorization: "Bearer " + tok } : {}, body: JSON.stringify(op && body.cmd !== "lookup" && body.cmd !== "log" && !body.op ? { ...body, op: "op-test-" + ++opn } : body) }));
  return { status: r.status, j: await r.json() };
};
const auditCount = () => [...store.m.keys()].filter((k) => k.startsWith("a/")).length;

ok((await call(null, { cmd: "lookup", email: "new@x.io" })).status === 401, "signed out: 401");
ok((await call("forged", { cmd: "lookup", email: "new@x.io" })).status === 401, "a token Identity does not accept: 401");
ok((await call("tok-paid", { cmd: "lookup", email: "new@x.io" })).status === 403, "a paying user who is not staff: 403");
ok((await call("tok-new", { cmd: "log" })).status === 403, "a plain user cannot read the audit log");

let r = await call("tok-sup", { cmd: "lookup", email: "NEW@x.io" });
ok(r.status === 200 && r.j.account && r.j.account.email === "new@x.io" && r.j.account.confirmed === false, "support finds an account by its exact email");
ok(auditCount() === 1, "the lookup wrote an audit record");
r = await call("tok-sup", { cmd: "lookup", email: "nobody@x.io" });
ok(r.status === 200 && r.j.account === null && auditCount() === 2, "a lookup that finds nothing is answered and recorded");

r = await call("tok-sup", { cmd: "confirm", uid: "u-new", reason: "user wrote in, no email arrived" });
ok(r.status === 200 && r.j.account.confirmed === true, "support confirms an email by hand");
const before = calls.updates;
r = await call("tok-sup", { cmd: "reset", uid: "u-new", reason: "forgot password", op: "op-same-12345" });
ok(r.status === 200 && calls.recover === 1, "support sends a password reset email");
r = await call("tok-sup", { cmd: "reset", uid: "u-new", reason: "forgot password", op: "op-same-12345" });
ok(r.status === 200 && calls.recover === 1, "the same op sent twice sends one email");
ok(calls.updates === before, "a reset changes nothing in the account");

r = await call("tok-sup", { cmd: "comp", uid: "u-paid", tier: "full", days: 14, reason: "card problem, keep access" });
ok(r.status === 200 && r.j.account.plan === "full" && r.j.account.comp.tier === "full" && r.j.account.comp.byRole === "support", "support comps Full for 14 days");
ok(users.get("u-paid").app_metadata.osap_plan.subscription === "sub_9" && users.get("u-paid").app_metadata.roles.includes("mid"), "the comp keeps the paid plan's record and role");
ok((await call("tok-sup", { cmd: "comp", uid: "u-paid", tier: "full", days: 90, reason: "long comp please" })).status === 403, "support: a 90-day comp is refused");
ok((await call("tok-sup", { cmd: "comp", uid: "u-paid", tier: "full", days: null, reason: "forever please" })).status === 403, "support: a comp with no end is refused");
ok((await call("tok-sup", { cmd: "comp", uid: "u-sup2", tier: "full", days: 5, reason: "my teammate" })).status === 403, "support cannot comp another support account");
ok((await call("tok-sup", { cmd: "reset", uid: "u-own", reason: "reset the owner" })).status === 403, "support cannot act on the owner");
ok((await call("tok-sup", { cmd: "staff", uid: "u-new", on: true, reason: "make them support" })).status === 403, "support cannot give the support role");
ok((await call("tok-sup", { cmd: "staff", uid: "u-sup", on: false, reason: "drop my own role" })).status === 403, "support cannot change its own role");
ok(!users.get("u-new").app_metadata.roles || !users.get("u-new").app_metadata.roles.includes("support"), "after the refusals nobody new has the support role");
ok((await call("tok-sup", { cmd: "comp", uid: "u-new", tier: "full", days: 3, reason: "x" })).status === 400, "an action without a real reason is refused");
ok((await call("tok-sup", { cmd: "comp", uid: "u-new", tier: "full", days: 3, reason: "valid reason" }, false)).status === 400, "an action without an op id is refused");

r = await call("tok-owner", { cmd: "staff", uid: "u-new", on: true, reason: "new support hire" });
ok(r.status === 200 && r.j.account.staff === "support", "the owner gives the support role");
r = await call("tok-owner", { cmd: "comp", uid: "u-new", tier: "full", days: null, reason: "team member, Full for free" });
ok(r.status === 200 && r.j.account.comp.until === null && r.j.account.plan === "full", "the owner comps Full with no end");
ok((await call("tok-sup", { cmd: "uncomp", uid: "u-new", reason: "end it" })).status === 403, "support cannot end the owner's comp (and the account is staff now)");
r = await call("tok-owner", { cmd: "staff", uid: "u-new", on: false, reason: "left the team" });
ok(r.status === 200 && r.j.account.staff === null && r.j.account.plan === "full", "the owner takes the support role; the comp stays");

r = await call("tok-sup", { cmd: "log" });
const mine = r.j.records;
ok(r.status === 200 && mine.length > 0 && mine.every((x) => x.actor.uid === "u-sup"), "support reads only its own audit records (" + mine.length + ")");
ok(mine.some((x) => x.result === "refused"), "refused attempts are in the audit log");
ok(mine.filter((x) => x.cmd === "comp" && x.result === "started").length === mine.filter((x) => x.cmd === "comp" && x.result === "done").length, "every action has a 'started' record before its 'done' record");
{
  // the audit store refuses writes: the action must not happen
  const broken = memoryStore(); broken.setJSON = async () => ({ modified: false });
  mod.useStore(() => broken);
  const was = JSON.stringify(users.get("u-paid").app_metadata);
  const rr = await call("tok-sup", { cmd: "uncomp", uid: "u-paid", reason: "audit store down test" });
  ok(rr.status === 503 && JSON.stringify(users.get("u-paid").app_metadata) === was, "if the audit log cannot be written, nothing is changed (503)");
  mod.useStore(() => store);
}
const act = mine.find((x) => x.cmd === "comp" && x.result === "done");
ok(act && act.reason === "card problem, keep access" && act.before && act.after && act.after.comp && act.after.comp.tier === "full" && act.actor.role === "support" && act.at, "an action's record has who, role, reason, before, after and time");
r = await call("tok-owner", { cmd: "log" });
ok(r.status === 200 && r.j.records.some((x) => x.actor.uid === "u-own") && r.j.records.some((x) => x.actor.uid === "u-sup"), "the owner reads every audit record");
ok(Date.parse(r.j.records[0].at) >= Date.parse(r.j.records[r.j.records.length - 1].at), "the log is newest first");
{
  const src = (await import("node:fs")).readFileSync("netlify/functions/osap-admin.mjs", "utf8");
  ok(!/store\.delete/.test(src), "the admin function never deletes from its store");
  ok(!/console\.log\([^)]*(email|reason)/.test(src), "function logs never carry an email or a reason");
}

/* ---------- support never reaches the locked features ---------- */
{
  const { ownerOf } = await import("../netlify/edge-functions/osap-locked.js");
  const ask = (tok) => ownerOf(new Request(BASE + "/locked/live-rfi/x.json", { headers: { authorization: "Bearer " + tok } }));
  ok((await ask("tok-sup")) === false, "the locked-feature gate does not treat a support account as the owner");
  ok((await ask("tok-owner")) === true, "and still opens for the owner");
  const gate = (await import("../netlify/edge-functions/osap-locked.js")).default;
  const res = await gate(new Request(BASE + "/locked/live-rfi/rfi.json", { headers: { authorization: "Bearer tok-sup" } }), {});
  ok(res && res.status === 404, "support asking for a locked file gets 404");
}
srv.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
