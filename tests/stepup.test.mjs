// The owner's second step (tools/stepup.mjs, netlify/functions/osap-passkey.mjs, docs/OWNER_PASSKEY.md), no network.
// Refusals first: with the step on, the owner's password alone must open nothing that is the owner's, on any server file.
// The passkey itself is checked in a real browser with a virtual authenticator: tests/stepup_smoke.mjs.
// Run from the repo root after `npm ci --prefix netlify`: node tests/stepup.test.mjs
import fs from "node:fs";
import { HELD, isOwner, planOf } from "../tools/owner.mjs";
import { staffRole } from "../tools/support.mjs";
import { qaRole } from "../tools/qa_notes.mjs";
import { tierOfRoles } from "../tools/tiers.mjs";
import { STEP_MS, mintStep, ownerStep, recoveryOk, stepCookie, stepOk, stepOn } from "../tools/stepup.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const HOST = "osap.axiom-intelligence-systems.com", SITE = "https://" + HOST, CODE = "test-recovery-code-0123456789abcdef";
const OWNER = { id: "u-owner", email: "owner@osap.test", confirmed_at: "2026-01-01T00:00:00Z", app_metadata: { roles: ["owner"] } };
const FULL = { id: "u-full", email: "full@osap.test", confirmed_at: "2026-01-01T00:00:00Z", app_metadata: { roles: ["full"] } };
let ENV = {};
const get = (k) => ENV[k], on = { OSAP_STEPUP: "on", OSAP_OWNER_RECOVERY: CODE, OSAP_OWNERS: "owner@osap.test" };
const req = (cookie, url = SITE + "/x") => new Request(url, { headers: cookie ? { cookie } : {} });
const ck = (v) => "a=1; __Host-osap_step=" + v + "; b=2";

/* ---------- the switch and the cookie ---------- */
ENV = {}; ok(!stepOn(get), "not set: off"); ENV = { OSAP_STEPUP: "off" }; ok(!stepOn(get), "off: off");
ENV = { OSAP_STEPUP: "ture" }; ok(stepOn(get), "a typing slip counts as on, never as open");
ENV = { ...on, OSAP_STEPUP: "off" }; ok(isOwner(await ownerStep(req(), OWNER, get), ""), "off: the owner is the owner with the password, as before");
ENV = { ...on };
const good = await mintStep({ uid: "u-owner", host: HOST }, get);
ok(await stepOk(req(ck(good)), "u-owner", get), "a good cookie passes");
ok(!(await stepOk(req(), "u-owner", get)), "no cookie: refused");
ok(!(await stepOk(req(ck(good)), "u-full", get)), "another account's cookie: refused");
ok(!(await stepOk(req(ck(good), "https://deploy-preview-7--axiom-osap.netlify.app/x"), "u-owner", get)), "the live site's cookie on a preview: refused");
const prev = await mintStep({ uid: "u-owner", host: "deploy-preview-7--axiom-osap.netlify.app", ms: 3600e3 }, get);
ok(!(await stepOk(req(ck(prev)), "u-owner", get)), "a preview's cookie on the live site: refused");
ok(!(await stepOk(req(ck(good)), "u-owner", get, Date.now() + STEP_MS + 1000)), "after a week: refused");
const [v, t, s] = good.split(".");
ok(!(await stepOk(req(ck([v, String(Number(t) + 1000), s].join("."))), "u-owner", get)), "a later end written in: refused");
ok(!(await stepOk(req(ck([v, "9999999999999", s].join("."))), "u-owner", get)), "an end years away: refused");
ok(!(await stepOk(req(ck([v, t, (s[0] === "A" ? "B" : "A") + s.slice(1)].join("."))), "u-owner", get)), "a changed signature: refused");
ENV.OSAP_OWNER_RECOVERY = CODE + "2"; ok(!(await stepOk(req(ck(good)), "u-owner", get)), "a new recovery code ends every cookie given before");
ENV.OSAP_OWNER_RECOVERY = "short"; ok(!(await stepOk(req(ck(good)), "u-owner", get)) && (await mintStep({ uid: "u-owner", host: HOST }, get)) === null && !(await recoveryOk("short", get)), "a recovery code under 24 characters: nothing passes");
delete ENV.OSAP_OWNER_RECOVERY; ok(!isOwner(await ownerStep(req(ck(good)), OWNER, get), "") && !(await recoveryOk("", get)), "on without a recovery code: closed, and an empty code is no code");
ENV = { ...on };
ok((await recoveryOk(" " + CODE + " ", get)) && !(await recoveryOk(CODE.slice(0, -1), get)) && !(await recoveryOk(undefined, get)), "only the whole recovery code is accepted");
ok(/^__Host-osap_step=x; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=604800$/.test(stepCookie("x")), "the cookie is HttpOnly, Secure, same-site and this host's only");

/* ---------- what a held owner is ---------- */
const held = await ownerStep(req(), OWNER, get);
ok(held[HELD] && !isOwner(held, "owner@osap.test"), "password only: not the owner, by role or by OSAP_OWNERS");
ok(planOf(held, "owner@osap.test", tierOfRoles) === "full", "and still an ordinary Full account, so nothing else locks");
ok(staffRole({ ...held, app_metadata: { roles: ["owner", "support"] } }, "") === null && qaRole({ ...held, app_metadata: { roles: ["owner", "support"] } }, "") === null, "and no staff powers");
ok(!OWNER[HELD] && isOwner(await ownerStep(req(ck(good)), OWNER, get), ""), "with the passkey: the owner");
const f = await ownerStep(req(), FULL, get); ok(f === FULL && (await ownerStep(req(), null, get)) === null, "everyone else passes through untouched");
ok(!JSON.stringify(held).includes("held"), "the mark never shows in an answer");

ok(isOwner({ ...FULL, email: "new@osap.test" }, "id:u-full") && !isOwner(FULL, "id:u-other") && !isOwner({ ...FULL, id: undefined }, "id:undefined") && !isOwner({ id: "x", email: "id:u-full", confirmed_at: "2026" , app_metadata: {} }, "id:u-other"), "OSAP_OWNERS can name the account by its id, and only that account");
ok(!isOwner(await ownerStep(req(), { ...FULL }, (k) => ({ ...on, OSAP_OWNERS: "id:u-full" })[k]), "id:u-full"), "and the step holds an owner named by id too");

/* ---------- every server file that reads the owner goes through it ---------- */
const EXEMPT = {
  "netlify/functions/osap-delete-account.mjs": "refuses to delete the owner's account, so it must know the owner with or without the step",
  "netlify/functions/osap-passkey.mjs": "is the step",
  "netlify/functions/osap-usage.mjs": "leaves the owner out of anonymous counts; opens nothing",
};
const READS = /\b(isOwner|staffRole|qaRole|ownersCsv\(\)|OSAP_LOCKED_GRANTS)\b/;
const files = ["netlify/functions", "netlify/edge-functions"].flatMap((d) => fs.readdirSync(d).filter((x) => /\.m?js$/.test(x)).map((x) => d + "/" + x));
const readers = files.filter((p) => { const x = fs.readFileSync(p, "utf8"); return x.includes("/.netlify/identity/user") && READS.test(x.replace(/^\s*\/\/.*$/gm, "")); });
const open = readers.filter((p) => !EXEMPT[p] && !/await ownerStep\(req, /.test(fs.readFileSync(p, "utf8")));
ok(readers.length >= 17 && !open.length, readers.length + " server files read the owner from a sign-in; without the step: " + (open.join(", ") || "none"));
ok(Object.keys(EXEMPT).every((p) => files.includes(p) && !fs.readFileSync(p, "utf8").includes("ownerStep(")), "the exceptions are real files, and the account deletion sees the owner as the owner either way");

/* ---------- the owner-only endpoints, run for real: password alone, then with the step ---------- */
globalThis.Netlify = { env: { get } };
const realFetch = globalThis.fetch; let who = OWNER;
globalThis.fetch = async (u) => {
  const p = String(u && u.url ? u.url : u);
  if (p.includes("/.netlify/identity/user")) return Response.json(who);
  return new Response("nothing here", { status: 404 });
};
const load = async (p) => (await import("../netlify/" + p)).default;
const ask = (path, cookie, o = {}) => new Request(SITE + path, { ...o, headers: { authorization: "Bearer aaa.bbb.ccc", cookie: "nf_jwt=aaa.bbb.ccc" + (cookie ? "; __Host-osap_step=" + cookie : ""), ...(o.headers || {}) } });
const ctx = { next: async () => new Response("locked file", { status: 200 }), geo: {} };
const locked = await load("edge-functions/osap-locked.js"), data = await load("edge-functions/osap-data.js");
{ const pv = (c) => locked(new Request("https://deploy-preview-7--axiom-osap.netlify.app/assets/osap-rfi.js", { headers: { cookie: "nf_jwt=aaa.bbb.ccc; __Host-osap_step=" + c } }), ctx);
  ok((await pv(prev)).status === 200 && (await locked(ask("/assets/osap-rfi.js", prev), ctx)).status === 404, "a preview cookie just accepted on its preview is still refused on the live site"); }
for (const [name, fn, path] of [["a locked app file", locked, "/assets/osap-rfi.js"], ["locked data", data, "/data/live/gnss/latest.json"]]) {
  ok((await fn(ask(path), ctx)).status === 404, name + ": password alone gets 404");
  ok((await fn(ask(path, good), ctx)).status !== 404 || name === "locked data", name + ": with the step it is answered");
  ok((await fn(ask(path), ctx)).status === 404, name + ": and password alone still gets 404 right after (the kept answer is not shared)");
}
ENV.OSAP_LOCKED_GRANTS = "owner@osap.test=radar";
ok((await locked(new Request(SITE + "/assets/osap-rfi.js", { headers: { authorization: "Bearer other.token.x" } }), ctx)).status === 404, "a grant in the owner's own name does not get round the step");
delete ENV.OSAP_LOCKED_GRANTS;
const mem = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null), setJSON: async (k, x) => { m.set(k, structuredClone(x)); return { modified: true }; }, delete: async (k) => { m.delete(k); }, list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
const users = await load("functions/osap-users.mjs"), admin = await load("functions/osap-admin.mjs"), pass = await load("functions/osap-preview-pass.mjs"), account = await load("functions/osap-account.mjs");
for (const p of ["osap-darkfleet", "osap-planeref"]) {
  const m = await import("../netlify/functions/" + p + ".mjs"), store = mem(); m.useStore(() => store);
  ok((await m.default(ask("/api/" + p))).status === 404 && (await m.default(ask("/api/" + p, good))).status === 200, "/api/" + p + ": 404 on the password, answers with the step");
}
ok((await users(ask("/api/osap-users"))).status === 403, "the list of accounts: 403 on the password alone");
ok((await admin(ask("/api/osap-admin", null, { method: "POST", body: "{}" }))).status === 403, "the support page: 403 on the password alone");
ok((await pass(ask("/api/osap-preview-pass", null, { method: "POST", body: '{"pr":7}' }))).status === 403, "a preview pass: 403 on the password alone");
const me = async (c) => (await account(ask("/api/osap-account", c), {})).json();
let j = await me(); ok(j.owner === false && j.tier === "full" && j.staff === null && j.qa === null && j.step.on && j.step.held && j.step.ready, "the page is told: not the owner here, Full plan, the step is owed");
j = await me(good); ok(j.owner === true && j.step.held === false, "and with the step: the owner");
who = FULL; j = await me(); ok(j.step === null && j.owner === false, "nobody else is told the step exists");
who = OWNER; ok((await me()).hunt === false && (await me(good)).hunt === true, "the Easter egg hunt before its day: the owner only with the step");
who = FULL; ENV.OSAP_HUNT_TESTERS = "full@osap.test"; const tst = await me(); ENV.OSAP_HUNT_TESTERS = "someone@osap.test"; ok(tst.hunt === true && (await me()).hunt === false && !JSON.stringify(tst).includes("someone@"), "and a named tester; nobody else"); delete ENV.OSAP_HUNT_TESTERS;

/* ---------- the passkey function's refusals ---------- */
const pk = await import("../netlify/functions/osap-passkey.mjs"), store = mem(); let now = Date.now();
pk.useTest({ store, env: get, who: async () => who, now: () => now });
const cmd = async (b, c, url = SITE) => { const r = await pk.default(new Request(url + "/api/osap-passkey", { method: "POST", body: JSON.stringify(b), headers: c ? { cookie: ck(c) } : {} })); return { st: r.status, set: r.headers.get("set-cookie"), ...(await r.json()) }; };
ok((await cmd({ cmd: "state" })).st === 404, "another account asking about passkeys: 404"); who = null; ok((await cmd({ cmd: "begin" })).st === 404, "signed out: 404"); who = OWNER;
let r = await cmd({ cmd: "add-begin" }); ok(r.st === 403 && !r.options, "adding a passkey on the password alone: refused, so a stolen password cannot add its own");
r = await cmd({ cmd: "add-begin", recovery: CODE + "x" }); ok(r.st === 403, "with a wrong recovery code: refused");
r = await cmd({ cmd: "begin" }); ok(r.st === 409 && r.why === "none", "no passkey saved yet: said plainly");
r = await cmd({ cmd: "add-begin", recovery: CODE }); ok(r.st === 200 && r.options.authenticatorSelection.userVerification === "required" && r.options.rp.id === HOST, "with the recovery code: a new passkey may be made, face, finger or PIN required");
const chal = r.options.challenge, cd = (c) => ({ id: "x", response: { clientDataJSON: Buffer.from(JSON.stringify({ challenge: c })).toString("base64url") } });
r = await cmd({ cmd: "finish", response: cd(chal) }); ok(r.st === 400 && !r.set, "a challenge made for adding does not work for the step");
r = await cmd({ cmd: "add-finish", response: cd(chal) }); ok(r.st === 400 && !r.set, "and it is used up by the try");
r = await cmd({ cmd: "add-begin", recovery: CODE }); now += 6 * 60e3; r = await cmd({ cmd: "add-finish", response: cd(r.options.challenge) }); ok(r.st === 400 && /too long/.test(r.error), "a challenge over five minutes old: refused"); 
r = await cmd({ cmd: "add-begin", recovery: CODE }); r = await cmd({ cmd: "add-finish", response: { ...cd(r.options.challenge), type: "public-key", rawId: "x" } }); ok(r.st === 400 && !r.set && !store.m.has("keys/u-owner"), "a made-up answer to a real challenge: refused, nothing saved, no cookie");
ok([...store.m.keys()].filter((k) => k.startsWith("chal/")).length === 0, "old challenges are cleared away");
store.m.set("keys/u-owner", { v: 1, keys: [{ id: "k1", key: "AA", counter: 0, transports: [], name: "Laptop", added: "2026-12-28T00:00:00Z" }] });
r = await cmd({ cmd: "state" }); ok(r.count === 1 && !r.keys && !r.passed, "before the step the list shows only how many");
ok((await cmd({ cmd: "remove", id: "k1" })).st === 403, "removing on the password alone: refused");
now = Date.now(); r = await cmd({ cmd: "remove", id: "k1" }, good); ok(r.st === 409, "the last passkey cannot be removed while the step is on");
ENV.OSAP_STEPUP = "off"; r = await cmd({ cmd: "remove", id: "k1" }, good); ok(r.st === 200 && r.count === 0, "it can once the step is off"); ENV.OSAP_STEPUP = "on";
r = await cmd({ cmd: "begin" }, null, "https://deploy-preview-7--axiom-osap.netlify.app"); ok(r.st === 409 && r.why === "address", "a preview cannot run the passkey itself");
delete ENV.OSAP_OWNER_RECOVERY; ok((await cmd({ cmd: "begin" })).st === 503, "without a recovery code in Netlify: not set up");
globalThis.fetch = realFetch;
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
