// Push watches kept on OSAP's server, not in the public repository (netlify/functions/osap-push.mjs, tools/gh_oidc.mjs,
// tools/push_lib.mjs fetchList, assets/osap-push.js).
// 1. GitHub Actions OIDC tokens: only a correctly signed, unexpired token for audience "osap-push" from this repository's
//    main branch is accepted.
// 2. The function: every account lists, adds and stops its own watches only, up to its plan's limit (Free none, Full 25; an old Mid subscription counts as Full); no
//    sign-in gets nothing; the refresh job's GitHub token can only read, and reads every account's watches tagged with the
//    account's plan now, ids made unique, a deleted or downgraded account's left out; bad or oversized watches are refused.
// 3. fetchList (the refresh job) asks GitHub for its token, reads the list with it, and drops a watch that does not check.
// 4. The page: Send to OSAP keeps the watch on the server (no GitHub issue), the status turns On, Stop removes it.
// 5. OSAP's own notifications: Allow notifications subscribes this device with OSAP's public key, and the watch goes to the
//    server with the subscription and without ntfy; the panel names the Home Screen step on an iPhone browser.
// Run from the repo root: node tests/push_server_smoke.mjs   (needs the playwright package and Chromium for part 4)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { verifyActionsToken } from "../tools/gh_oidc.mjs";
import { memoryStore } from "./codes_store.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const b64u = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/* a stand-in for GitHub's OIDC signer */
const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const pub = await crypto.subtle.exportKey("jwk", kp.publicKey);
const JWKS = { keys: [{ kty: "RSA", kid: "k1", n: pub.n, e: pub.e, alg: "RS256", use: "sig" }] };
const jwks = async () => JWKS;
async function token(over = {}, head = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = { alg: "RS256", kid: "k1", typ: "JWT", ...head };
  const c = { iss: "https://token.actions.githubusercontent.com", aud: "osap-push", repository: "01shane89-jpg/AXIOM-APSAP", ref: "refs/heads/main", iat: now, nbf: now, exp: now + 300, ...over };
  const data = b64u(JSON.stringify(h)) + "." + b64u(JSON.stringify(c));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, new TextEncoder().encode(data));
  return data + "." + b64u(new Uint8Array(sig));
}
const OPT = { aud: "osap-push", repo: "01shane89-jpg/AXIOM-APSAP", ref: "refs/heads/main", fetchJwks: jwks };
const rejects = (p) => p.then(() => false, () => true);

// ---------- 1. OIDC tokens ----------
ok(!!(await verifyActionsToken(await token(), OPT)), "a token from this repository's main branch is accepted");
ok(!!(await verifyActionsToken(await token({ repository: "01shane89-jpg/axiom-apsap" }), OPT)), "the repository name is matched without case");
ok(await rejects(verifyActionsToken(await token({ repository: "someone/AXIOM-APSAP" }), OPT)), "another repository's token is refused");
ok(await rejects(verifyActionsToken(await token({ ref: "refs/heads/claude/x" }), OPT)), "another branch's token is refused");
ok(await rejects(verifyActionsToken(await token({ aud: "other" }), OPT)), "a token for another audience is refused");
ok(await rejects(verifyActionsToken(await token({ exp: Math.floor(Date.now() / 1000) - 5 }), OPT)), "an expired token is refused");
ok(await rejects(verifyActionsToken(await token({ iss: "https://evil.example" }), OPT)), "another issuer is refused");
ok(await rejects(verifyActionsToken(await token({}, { kid: "nope" }), OPT)), "an unknown key is refused");
const good = await token(), parts = good.split(".");
ok(await rejects(verifyActionsToken(parts[0] + "." + b64u(JSON.stringify({ iss: "https://token.actions.githubusercontent.com", aud: "osap-push", repository: "01shane89-jpg/AXIOM-APSAP", ref: "refs/heads/main", exp: 9e9 })) + "." + parts[2], OPT)), "a token with changed claims is refused");
ok(await rejects(verifyActionsToken(b64u(JSON.stringify({ alg: "none", kid: "k1" })) + "." + parts[1] + ".", OPT)), "an unsigned token is refused");

// ---------- 2. the function ----------
const env = { OSAP_OWNERS: "", OSAP_EARLY_ACCESS: "off" }; // early access (tools/owner.mjs) off: these checks are about the paid plans
globalThis.Netlify = { env: { get: (k) => env[k] } };
const USERS = { OWNER: { id: "u1-owner-0001", email: "boss@test", app_metadata: { roles: ["owner"] } }, OTHER: { id: "u2-free-00002", email: "x@test", app_metadata: { roles: [] } },
  FULL: { id: "u3-full-00003", email: "m@test", app_metadata: { roles: ["full"] } }, FULL2: { id: "u4-full-00004", email: "n@test", app_metadata: { roles: ["full"] } },
  MID: { id: "u5-mid-000005", email: "p@test", app_metadata: { roles: ["mid"] } }, MID2: { id: "u6-free-00006", email: "q@test", app_metadata: { roles: [] } } };
let usersDown = false;
const listUsers = async ({ page }) => { if (usersDown) throw new Error("identity down"); return page === 1 ? Object.values(USERS) : []; };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  if (/\/\.netlify\/identity\/user$/.test(String(u))) {
    const t = /^Bearer (\S+)$/.exec((o.headers || {}).authorization || "");
    return t && USERS[t[1]] ? Response.json(USERS[t[1]]) : new Response("{}", { status: 401 });
  }
  return realFetch(u, o);
};
const fn = await import("../netlify/functions/osap-push.mjs"), PUSH = fn.default;
const store = memoryStore(); fn._test(store, jwks, listUsers);
const req = (method, tok, body, q = "", h = {}) => PUSH(new Request("https://osap.test/api/osap-push" + q, { method, headers: { ...(tok ? { authorization: "Bearer " + tok } : {}), ...h }, body }));
const W = { v: 1, id: "wtest123", name: "Flood Bangkok", cc: "th", area: null, layers: ["flood"], kw: ["flood"], minSev: 1, topic: "osap-abcdefghijklmnop1234" };
ok((await req("GET")).status === 401, "no sign-in: refused");
ok((await req("GET", "NOPE")).status === 401, "a token Identity does not know: refused");
let r = await req("GET", "OTHER"), j = await r.json();
ok(r.status === 200 && j.watches.length === 0 && j.max === 0 && j.plan === "free", "a Free account reads its own empty list, limit 0");
ok((await (await req("GET", "OWNER")).json()).watches.length === 0, "the owner reads an empty list");
r = await req("POST", "OWNER", JSON.stringify(W));
ok(r.status === 200 && (await r.json()).watches.length === 1, "the owner adds a watch");
ok((await req("POST", "OTHER", JSON.stringify({ ...W, id: "wother1" }))).status === 402, "a Free account cannot add one");
r = await req("GET", "MID"); j = await r.json();
ok(r.status === 200 && j.watches.length === 0 && j.max === 25 && j.plan === "full", "an old Mid account has Full, push alerts included");
r = await req("GET", "MID2"); j = await r.json(); ok(r.status === 200 && j.max === 0 && j.plan === "free", "a Free account reads an empty list, limit 0");
ok((await req("POST", "MID2", JSON.stringify({ ...W, id: "wmid001" }))).status === 402, "a Free account cannot add one");
r = await req("GET", "FULL"); j = await r.json();
ok(r.status === 200 && j.watches.length === 0 && j.max === 25 && j.plan === "full", "a Full account does not see the owner's watches; its limit is 25");
const fid = (i) => "wful" + String(i).padStart(3, "0");
for (let i = 1; i <= 25; i++) await req("POST", "FULL", JSON.stringify({ ...W, id: fid(i), plan: "mid" }));
r = await req("POST", "FULL", JSON.stringify({ ...W, id: fid(26) }));
ok(r.status === 409, "a Full account's 26th watch is refused");
r = await req("POST", "FULL", JSON.stringify({ ...W, id: fid(1), name: "Changed" }));
ok(r.status === 200 && (await r.json()).watches.length === 25, "a Full account can still replace one of its 25");
ok(!(await store.get("u/" + USERS.FULL.id)).watches.some((w) => "plan" in w), "the page cannot set a watch's plan");
await req("POST", "FULL2", JSON.stringify({ ...W, id: fid(1) }));
ok((await (await req("GET", "OWNER")).json()).watches.length === 1, "other accounts' watches stay out of the owner's list");
r = await req("DELETE", "FULL2", undefined, "?id=" + fid(2));
ok((await store.get("u/" + USERS.FULL.id)).watches.length === 25, "an account cannot stop another account's watch");
ok((await req("POST", "OWNER", JSON.stringify({ ...W, topic: "not-ours" }))).status === 400, "a watch with a channel the app does not make is refused");
ok((await req("POST", "OWNER", "not json")).status === 400, "text that is not a watch is refused");
ok((await req("POST", "OWNER", JSON.stringify({ ...W, name: "x".repeat(30000) }))).status === 413, "an oversized watch is refused");
const act = await token();
r = await req("GET", act, undefined, "", { "x-osap-caller": "actions" }); j = await r.json();
ok(r.status === 200 && j.watches.length === 27 && j.watches.some((w) => w.id === "wtest123" && w.plan === "full"), "the refresh job's GitHub token reads every account's watches");
const fullIds = j.watches.filter((w) => /-ful\d{3}$/.test(w.id));
ok(fullIds.length === 26 && new Set(fullIds.map((w) => w.id)).size === 26 && fullIds.every((w) => w.plan === "full" && /^w[0-9a-f]{8}-ful\d{3}$/.test(w.id)), "Full watches are tagged full, and two accounts' same id stay apart");
ok(!JSON.stringify(j).includes("@test") && !JSON.stringify(j).includes("u3-full"), "no email or account id leaves the server");
USERS.FULL.app_metadata.roles = [];
j = await (await req("GET", act, undefined, "", { "x-osap-caller": "actions" })).json();
ok(j.watches.length === 2, "an account that drops to Free has its push watches left out");
USERS.FULL.app_metadata.roles = ["full"];
delete USERS.FULL2;
j = await (await req("GET", act, undefined, "", { "x-osap-caller": "actions" })).json();
ok(j.watches.length === 26, "a deleted account's push watches are left out");
usersDown = true;
ok((await req("GET", act, undefined, "", { "x-osap-caller": "actions" })).status === 503, "when the accounts cannot be read the job gets 503, not a short list");
usersDown = false;
for (let i = 1; i <= 25; i++) await req("DELETE", "FULL", undefined, "?id=" + fid(i));
ok(!(await store.get("u/" + USERS.FULL.id)), "stopping an account's last watch removes its list");
ok((await req("POST", act, JSON.stringify({ ...W, id: "wjob1" }), "", { "x-osap-caller": "actions" })).status === 405, "the refresh job's token cannot write");
ok((await req("GET", await token({ repository: "fork/AXIOM-APSAP" }), undefined, "", { "x-osap-caller": "actions" })).status === 403, "a fork's job token is refused");
ok((await req("GET", act)).status === 401, "a GitHub token without the job header is treated as a sign-in, and refused");
r = await req("DELETE", "OWNER", undefined, "?id=wtest123");
ok(r.status === 200 && (await r.json()).watches.length === 0, "the owner stops a watch");

// ---------- 3. fetchList in the refresh job ----------
await req("POST", "OWNER", JSON.stringify(W));
await req("POST", "OWNER", JSON.stringify({ ...W, id: "wbadcc1", cc: "zz" }));
process.env.ACTIONS_ID_TOKEN_REQUEST_URL = "https://actions.test/token?x=1"; process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN = "rt";
process.env.PUSH_API = "https://osap.test/api/osap-push";
const asked = [];
const fnFetch = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  const s = String(u);
  if (s.startsWith("https://actions.test/token")) { asked.push(s); return Response.json({ value: act }); }
  if (s === "https://osap.test/api/osap-push") return PUSH(new Request(s, { headers: o.headers }));
  return fnFetch(u, o);
};
const { fetchList } = await import("../tools/push_lib.mjs");
const got = await fetchList();
ok(asked.length === 1 && /audience=osap-push/.test(asked[0]), "the job asks GitHub for a token for audience osap-push");
ok(got.watches.length === 1 && got.watches[0].id === "wtest123" && got.watches[0].plan === "full", "the job gets the list and drops a watch that does not check");
globalThis.fetch = realFetch;
delete process.env.ACTIONS_ID_TOKEN_REQUEST_URL; delete process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;

// ---------- 4. the page ----------
const WP_KEY = "BLp5RysdqCvkJXl7M0C5AhPkPUSG-AG12FAFi4lxrd3UzxBw-oSK2Y6Cq32I3YVen2wk1s35dDSxk3bz7SidwDk";
const pageStore = memoryStore(); fn._test(pageStore, jwks, listUsers);
globalThis.fetch = async (u, o = {}) => /\/\.netlify\/identity\/user$/.test(String(u)) ? Response.json(USERS.OWNER) : realFetch(u, o);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".woff2": "font/woff2" };
const root = process.cwd();
const server = createServer(async (rq, rs) => {
  const u = new URL(rq.url, "http://x");
  // the flash rule's daily self-test result (tools/flash_proof.mjs), as .github/workflows/proof-flash.yml commits it
  if (u.pathname === "/data/live/flash-proof.json") { rs.writeHead(200, { "content-type": "application/json" }); rs.end(JSON.stringify({ schema: "osap-flash-proof/1", at: "2026-12-17T22:50:00.000Z", ok: true, last_ok: "2026-12-17T22:50:00.000Z", checks: [] })); return; }
  // the area check's daily self-test result (tools/area_proof.mjs), as .github/workflows/proof-area.yml commits it
  if (u.pathname === "/data/live/area-proof.json") { rs.writeHead(200, { "content-type": "application/json" }); rs.end(JSON.stringify({ schema: "osap-area-proof/1", at: "2026-12-18T22:56:00.000Z", ok: true, last_ok: "2026-12-18T22:56:00.000Z", checks: [] })); return; }
  if (u.pathname === "/api/osap-webpush") { rs.writeHead(200, { "content-type": "application/json" }); rs.end(JSON.stringify({ key: WP_KEY })); return; }
  if (u.pathname === "/api/osap-push") {
    const chunks = []; for await (const c of rq) chunks.push(c);
    const res = await PUSH(new Request("https://osap.test" + rq.url, { method: rq.method, headers: rq.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }));
    rs.writeHead(res.status, { "content-type": "application/json" }); rs.end(await res.text()); return;
  }
  const path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); rs.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); rs.end(body); }
  catch { rs.writeHead(404); rs.end(); }
}).listen(0, "127.0.0.1");
await new Promise((x) => server.once("listening", x));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 860 }, timezoneId: "Asia/Bangkok" });
const outside = [];
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (x) => { outside.push(x.request().url()); x.abort(); });
await ctx.addInitScript(() => { try {
  localStorage.setItem("osap-home", "map");
  localStorage.setItem("asap-watches", JSON.stringify([{ id: "wpage123", name: "Flood watch", cc: "th", area: [[13.9, 100.4], [13.9, 100.7], [13.6, 100.7], [13.6, 100.4]], layers: ["flood"], kw: ["flood"], minSev: 1, on: true, created: Date.now() }]));
} catch (e) {} });
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (x) => errors.push(x.message));
await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.OSAP_WATCH && window.TSAP, null, { timeout: 60000 }); await p.waitForTimeout(1500);
/* signed in as the owner (the paywall's sign-in is checked in tier_smoke) */
await p.evaluate(() => { window.OSAP_TIER = Object.assign({}, window.OSAP_TIER || {}, { token: () => Promise.resolve("OWNER") }); window.OSAP_WATCH.open(); });
await p.waitForSelector('#watchdlg [data-push-open="wpage123"]', { timeout: 15000 });
await p.evaluate((s) => document.querySelector(s).click(), '#watchdlg [data-push-open="wpage123"]');
await p.waitForSelector("#watchdlg [data-push-send]", { timeout: 10000 });
ok(!(await p.evaluate(() => !!document.querySelector('#watchdlg a[href*="github.com"][href*="issues/new"]'))), "the panel no longer opens a public GitHub issue");
await p.evaluate((s) => document.querySelector(s).click(), "#watchdlg [data-push-send]");
await p.waitForFunction(() => /Status:\s*On\./.test((document.querySelector("#watchdlg .wnotif") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
const kept = await pageStore.get("watches");
ok(kept && kept.watches.length === 1 && kept.watches[0].id === "wpage123" && /^osap-[a-z0-9]{24}$/.test(kept.watches[0].topic), "Send to OSAP keeps the watch on the server");
ok(/Status:\s*On\./.test(await p.evaluate(() => document.querySelector("#watchdlg .wnotif").textContent)), "the status turns On at once");
ok(/1 of 25 push watches used on your Full plan/.test(await p.evaluate(() => document.querySelector("#watchdlg .wnotif").textContent)), "the panel says how many of the plan's push watches are used");
ok(!outside.some((u) => /github\.com/.test(u)), "nothing went to GitHub");
/* morning brief: the watch carries the phone's time zone; unticking "In my morning brief" sends brief: false at once */
ok(kept && kept.watches[0].tz === "Asia/Bangkok" && kept.watches[0].brief === undefined, "the pushed watch carries the phone's time zone and is in the morning brief");
await p.evaluate((s) => document.querySelector(s).click(), "#watchdlg [data-push-brief]");
await p.waitForFunction(() => /Left out of your morning brief/.test((document.querySelector("#push-send-out") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
ok((await pageStore.get("watches")).watches[0].brief === false, "unticking In my morning brief leaves the watch out on the server");
/* flash alerts only (tools/flash_lib.mjs): ticking it on a pushed watch saves it on the server at once, unticking takes it off */
ok(await p.evaluate(() => { const c = document.querySelector("#watchdlg [data-push-flash]"); return !!c && !c.checked; }), "the panel offers Flash alerts only, unticked");
await p.evaluate(() => document.querySelector("#watchdlg [data-push-flash]").click());
await p.waitForFunction(() => /Saved: flash alerts only/.test((document.querySelector("#push-send-out") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
ok((await pageStore.get("watches")).watches[0].flash === true, "ticking Flash alerts only saves the watch with flash on the server");
await p.evaluate(() => document.querySelector("#watchdlg [data-push-flash]").click());
await p.waitForFunction(() => /Saved: every matching report/.test((document.querySelector("#push-send-out") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
ok(!(await pageStore.get("watches")).watches[0].flash, "unticking it saves the watch without flash");
/* the flash rule's daily planted case (tools/flash_proof.mjs): the panel says when it last proved it can still fire */
await p.waitForFunction(() => /Last proved able to fire on 17 Dec 2026/.test((document.querySelector("#push-flashproof") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
ok(/Last proved able to fire on 17 Dec 2026: two outlets' recorded reports of a bombing/.test(await p.evaluate(() => (document.querySelector("#push-flashproof") || {}).textContent || "")), "the panel says when flash alerts last proved able to fire");
/* the area check's daily planted case (tools/area_proof.mjs): a watch on a drawn area also says when its area check last proved itself */
await p.waitForFunction(() => /Area check last proved on 18 Dec 2026/.test((document.querySelector("#push-areaproof") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
ok(/Area check last proved on 18 Dec 2026: a test report placed inside a watched area is caught/.test(await p.evaluate(() => (document.querySelector("#push-areaproof") || {}).textContent || "")), "a drawn-area watch's panel says when the area check last proved itself");
await p.evaluate((s) => document.querySelector(s).click(), "#watchdlg [data-push-stop]"); await p.waitForTimeout(800);
ok((await pageStore.get("watches")).watches.length === 0, "Stop push alerts removes it from the server");
ok(/Status:\s*Off\./.test(await p.evaluate(() => document.querySelector("#watchdlg .wnotif").textContent)), "and the status turns Off");

// ---------- 4b. Protected mode ----------
/* this device's push stops: its subscription is cancelled, its watch leaves the server, another device's stays, and none can be set up */
await p.evaluate((s) => document.querySelector(s).click(), "#watchdlg [data-push-send]");
await p.waitForFunction(() => /Status:\s*On\./.test((document.querySelector("#watchdlg .wnotif") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
{ const o = await pageStore.get("watches"); o.watches.push({ ...o.watches[0], id: "wother999", topic: "osap-otherdevice0000000001" }); await pageStore.setJSON("watches", o); }
ok(!(await p.evaluate(() => window.OSAP_PUSH.stopHere())) && (await pageStore.get("watches")).watches.length === 2, "Protected mode off: nothing is stopped");
const stopped = await p.evaluate(async () => {
  window.OSAP_PROTECT = Object.assign({}, window.OSAP_PROTECT, { on: () => true });
  window.__unsub = 0; if (!window.PushManager) window.PushManager = function () {};
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration: () => Promise.resolve({ pushManager: { getSubscription: () => Promise.resolve({ unsubscribe: () => { window.__unsub++; return Promise.resolve(true); } }) } }) } });
  const good = window.OSAP_TIER.token; window.OSAP_TIER.token = () => Promise.resolve(null);
  const signedOut = await window.OSAP_PUSH.stopHere(); window.OSAP_TIER.token = good;
  const r = await window.OSAP_PUSH.stopHere(), again = await window.OSAP_PUSH.stopHere();
  return { signedOut, r, again, unsub: window.__unsub, local: JSON.parse(localStorage.getItem("asap-watches")).length, team: await window.OSAP_PUSH.channel().then(() => "", (e) => e.message) };
});
const left = (await pageStore.get("watches")).watches.map((w) => w.id).join();
ok(!stopped.signedOut && stopped.r && !stopped.again, "Protected mode on: a stop that could not finish is tried again, and a finished one is not repeated");
ok(stopped.unsub >= 1 && left === "wother999", "this device's subscription is cancelled and only its own watch leaves the server (" + left + ")");
ok(stopped.local === 1, "the watch itself stays in this browser");
ok(/Protected mode is on/.test(stopped.team), "team alerts cannot be set up on this device meanwhile");
await p.evaluate(() => window.OSAP_PUSH.open("wpage123")); await p.waitForTimeout(500);
ok(await p.evaluate(() => { const b = document.querySelector("#watchdlg .pushbox"); return /push alerts are off on this device/.test(b.textContent) && !b.querySelector("[data-push-send],[data-push-web]"); }), "the panel says push is off and offers nothing to send");
await pageStore.setJSON("watches", { v: 1, watches: [] });
ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));

// ---------- 5. OSAP's own notifications ----------
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: "Asia/Bangkok", permissions: ["notifications"] });
await ctx2.route(/^https?:\/\/(?!127\.0\.0\.1)/, (x) => x.abort());
await ctx2.addInitScript(() => { try {
  localStorage.setItem("osap-home", "map");
  localStorage.setItem("asap-watches", JSON.stringify([{ id: "wpage456", name: "Quake watch", cc: "th", area: null, layers: [], kw: [], minSev: 1, on: true, created: Date.now() }]));
  /* a stand-in push service: the page's subscribe() call is recorded with the key it used */
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/page-test-1", keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } };
  let have = null; window.__subKey = null;
  const reg = { showNotification: () => Promise.resolve(), pushManager: { getSubscription: () => Promise.resolve(have),
    subscribe: (o) => { window.__subKey = o.applicationServerKey; have = { toJSON: () => sub, endpoint: sub.endpoint }; return Promise.resolve(have); } } };
  /* a browser build without the push parts (CI's headless shell) gets stand-ins, so the page's own flow is what is tested */
  if (!window.PushManager) window.PushManager = function () {};
  if (!("Notification" in window) || window.Notification.permission !== "granted") window.Notification = { permission: "granted", requestPermission: () => Promise.resolve("granted") };
  if (!navigator.serviceWorker) Object.defineProperty(navigator, "serviceWorker", { value: { register: () => Promise.resolve({}), addEventListener() {}, controller: null } });
  Object.defineProperty(navigator.serviceWorker, "ready", { get: () => Promise.resolve(reg) });
} catch (e) {} });
const p2 = await ctx2.newPage(); const errors2 = []; p2.on("pageerror", (x) => errors2.push(x.message));
await p2.goto(base + "#th", { waitUntil: "domcontentloaded" });
await p2.waitForFunction(() => window.OSAP_WATCH && window.TSAP, null, { timeout: 60000 }); await p2.waitForTimeout(1500);
await p2.evaluate(() => { window.OSAP_TIER = Object.assign({}, window.OSAP_TIER || {}, { token: () => Promise.resolve("OWNER") }); window.OSAP_WATCH.open(); });
await p2.waitForSelector('#watchdlg [data-push-open="wpage456"]', { timeout: 15000 });
await p2.evaluate((s) => document.querySelector(s).click(), '#watchdlg [data-push-open="wpage456"]');
await p2.waitForSelector("#watchdlg [data-push-web]", { timeout: 10000 }).catch(() => {});
ok(await p2.evaluate(() => !!document.querySelector("#watchdlg [data-push-web]")), "the panel leads with Allow notifications (no other app)");
ok(await p2.evaluate(() => { const d = document.querySelector("#watchdlg .pushbox details.wlimits"); return !!d && !d.open && /ntfy/.test(d.textContent); }), "the ntfy app is offered folded away as an option");
await p2.evaluate(() => document.querySelector("#watchdlg [data-push-web]").click());
await p2.waitForFunction(() => /Notifications on/.test((document.querySelector("#watchdlg .pushbox") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
ok(await p2.evaluate((k) => { const a = window.__subKey; if (!a) return false; const s = btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); return s === k; }, WP_KEY), "the device subscribed with OSAP's public key");
await p2.evaluate((s) => document.querySelector(s).click(), "#watchdlg [data-push-send]");
await p2.waitForFunction(() => /Status:\s*On\./.test((document.querySelector("#watchdlg .wnotif") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
const kept2 = ((await pageStore.get("watches")) || { watches: [] }).watches.find((w) => w.id === "wpage456");
ok(kept2 && kept2.wp && kept2.wp.endpoint === "https://fcm.googleapis.com/fcm/send/page-test-1" && kept2.ntfy === false, "the watch is kept with this device's subscription and without ntfy");
await p2.evaluate(() => { const d = document.querySelector("#watchdlg .pushbox details.wlimits"); d.open = true; document.querySelector("#watchdlg [data-push-ntfy]").click(); });
await p2.waitForFunction(() => /Saved\./.test((document.querySelector("#push-send-out") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
ok(((await pageStore.get("watches")).watches.find((w) => w.id === "wpage456") || {}).ntfy === undefined, "ticking Also send to ntfy saves the watch with ntfy too");
ok(!errors2.length, "no page errors with notifications" + (errors2.length ? ": " + errors2.join(" | ") : ""));
await ctx2.close();
/* an iPhone browser (not the Home Screen app) is told how to add OSAP to the Home Screen */
const ctx3 = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1" });
await ctx3.route(/^https?:\/\/(?!127\.0\.0\.1)/, (x) => x.abort());
await ctx3.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("asap-watches", JSON.stringify([{ id: "wpage789", name: "W", cc: "th", area: null, layers: [], kw: [], minSev: 1, on: true, created: Date.now() }])); delete window.PushManager; } catch (e) {} });
const p3 = await ctx3.newPage();
await p3.goto(base + "#th", { waitUntil: "domcontentloaded" });
await p3.waitForFunction(() => window.OSAP_WATCH && window.TSAP, null, { timeout: 60000 }); await p3.waitForTimeout(1500);
await p3.evaluate(() => { window.OSAP_TIER = Object.assign({}, window.OSAP_TIER || {}, { token: () => Promise.resolve("OWNER") }); window.OSAP_WATCH.open(); });
await p3.waitForSelector('#watchdlg [data-push-open="wpage789"]', { timeout: 15000 });
await p3.evaluate((s) => document.querySelector(s).click(), '#watchdlg [data-push-open="wpage789"]');
await p3.waitForSelector("#watchdlg [data-push-send]", { timeout: 10000 });
ok(/Add to Home Screen/.test(await p3.evaluate(() => document.querySelector("#watchdlg .pushbox").textContent)), "an iPhone browser is told to add OSAP to the Home Screen first");
await ctx3.close();
await browser.close(); server.close();

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
