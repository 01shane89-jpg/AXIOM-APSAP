// Headless check of the sync code kept on the account, locked with the password (assets/osap-tier.js syncLink and syncSave,
// assets/osap-sync.js joinFirst; owner 2026-12-21 on a new iPad: "plan and saved data should be there", picked "Sync code locked
// to your password"). Device A syncs and signs in: the account keeps a sealed copy of its code, never the code itself. Device B,
// new and empty, signs in with the password: sync turns on, the first sync runs behind the "Please wait while your data loads"
// cover, and the map opens with A's saved point already on it. An account whose copy the password does not open signs in as
// before, with sync off. In the panel, a wrong password is refused and Remove takes the copy off the account.
// The real edge gate and account function run here; Netlify Identity and the Nostr relay are stand-ins.
// Run from the repo root: node tests/sync_signin_smoke.mjs   (needs playwright, Chromium, and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
import { TERMS_VERSION } from "../tools/terms.mjs";
const core = createRequire(import.meta.url)("../assets/osap-sync.js");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const users = { "tok-own": { id: "u1", email: "own@test", roles: ["full"], meta: {} }, "tok-c": { id: "u2", email: "c@test", roles: ["full"], meta: {} } };
const PW = { "own@test": ["tok-own", "password1"], "c@test": ["tok-c", "password2"] };
let base = "";
async function file(res, p) {
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream", "Cache-Control": "max-age=600" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}
async function send(res, r) { const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); }
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
const puts = [];
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice("AXIOM-APSAP/".length));
  const raw = /GET|HEAD/.test(req.method) ? undefined : await body(req);
  const R = new Request(base + req.url.slice(1), { method: req.method, headers: req.headers, body: raw });
  if (p === ".netlify/identity/user") {
    const who = users[(req.headers.authorization || "").replace(/^Bearer /, "")];
    if (!who) { res.writeHead(401); res.end("{}"); return; }
    if (req.method === "PUT") {
      const j = JSON.parse(raw || "{}"); puts.push({ who: who.email, body: raw });
      if (j.data) for (const k in j.data) { if (j.data[k] === null) delete who.meta[k]; else who.meta[k] = j.data[k]; }
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: who.id, email: who.email, user_metadata: who.meta, app_metadata: { roles: who.roles, osap_seen: new Date().toISOString(), osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } })); return;
  }
  if (p === ".netlify/identity/token") {
    const f = new URLSearchParams(raw || ""), e = PW[f.get("username")];
    const t = f.get("grant_type") === "password" ? (e && f.get("password") === e[1] ? e[0] : null) : f.get("refresh_token");
    if (!users[t]) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "invalid_grant", error_description: "Invalid email or password" })); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ access_token: t, refresh_token: t, expires_in: 3600 })); return;
  }
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (/^(data|source)\//.test(p)) { const r = await GATE(R); if (r) return send(res, r); }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
const env = { OSAP_DATA_ORIGIN: base + "AXIOM-APSAP", OSAP_EARLY_ACCESS: "off" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;

/* the stand-in relay (as tests/sync_smoke.mjs) */
const RELAY = "wss://relay.test/", store = new Map();
function relayFor(ctx) {
  return ctx.routeWebSocket(RELAY, (ws) => {
    ws.onMessage((m) => {
      let a; try { a = JSON.parse(m); } catch { return; }
      if (a[0] === "EVENT") {
        const e = a[1], d = (e.tags.find((t) => t[0] === "d") || [])[1] || "", k = e.pubkey + ":" + e.kind + ":" + d, old = store.get(k);
        if (!old || e.created_at >= old.created_at) store.set(k, e);
        ws.send(JSON.stringify(["OK", e.id, true, ""]));
      } else if (a[0] === "REQ") {
        const f = a[2];
        for (const e of store.values()) if ((!f.authors || f.authors.includes(e.pubkey)) && (!f.kinds || f.kinds.includes(e.kind))) ws.send(JSON.stringify(["EVENT", a[1], e]));
        ws.send(JSON.stringify(["EOSE", a[1]]));
      }
    });
  });
}

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function device(seed) {
  const ctx = await browser.newContext({ ...devices["iPad (gen 7)"], serviceWorkers: "block" });
  await relayFor(ctx);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((S) => {
    window.OSAP_SYNC_RELAYS = ["wss://relay.test/"];
    if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("osap-gated", "1"); localStorage.setItem("osap-home", "map"); sessionStorage.setItem("osap-today", "0"); for (const k in S) localStorage.setItem(k, S[k]); }
  }, seed || {});
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e.message)));
  return { ctx, p, errors };
}
async function signIn(D, email, pw) {
  await D.p.goto(base);
  await D.p.waitForSelector("#tierdlg.trwall:not([hidden])", { timeout: 15000 });
  await D.p.fill('#tierdlg input[name="email"]', email); await D.p.fill('#tierdlg input[name="password"]', pw);
  await Promise.all([D.p.waitForEvent("domcontentloaded", { timeout: 30000 }).catch(() => null), D.p.click('#tierdlg button[type="submit"]')]);
}
const coverUp = () => { const c = document.getElementById("osap-boot"); return !!(c && !c.hidden && !c.classList.contains("gone")); };
const pts = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("osap-atak-pts") || "[]").map((x) => x.n).sort());

/* ---------- device A: syncs, signs in, keeps a sealed copy of its code on the account ---------- */
const CODE = core.newCode();
const A = await device({
  "osap-sync": JSON.stringify({ v: 1, code: CODE, dev: "a1a1a1a1a1a1a1a1", name: "PC", since: Date.now(), made: true }),
  "osap-atak-pts": JSON.stringify([{ id: "pt-a1", n: "Alpha CP", lat: 6.54, lon: 101.25, cc: "th" }]),
});
await signIn(A, "own@test", "password1");
await A.p.waitForFunction(() => window.OSAP_SYNC && OSAP_SYNC.status().last.ok, null, { timeout: 45000 });
const w = users["tok-own"].meta.osap_sync;
ok(w && w.v === 1 && w.i >= 100000 && w.s && w.iv && w.c, "A: signing in kept a sealed copy of the sync code on the account " + JSON.stringify(w && Object.keys(w)));
ok(!puts.some((x) => x.body.includes(CODE)) && !JSON.stringify(users).includes(CODE), "A: the code itself never reaches the account service");
ok(store.size >= 2, "A: synced its saved work to the relay (" + store.size + " events)");
const putsAfterA = puts.length;

/* ---------- device B: new and empty, signs in with the password ---------- */
const B = await device({});
const seen = [];
let watching = true;
(async () => { while (watching) { try { seen.push(await B.p.evaluate(() => { const c = document.getElementById("osap-boot"), up = !!(c && !c.hidden && !c.classList.contains("gone")); const sh = document.querySelector(".shell"); return { up, shell: !!(sh && sh.getClientRects().length), n: JSON.parse(localStorage.getItem("osap-atak-pts") || "[]").length, t: (document.getElementById("osap-boot-t") || {}).textContent }; })); } catch (e) {} await new Promise((r) => setTimeout(r, 100)); } })();
await signIn(B, "own@test", "password1");
const early = await B.p.evaluate(() => ({ t: document.getElementById("osap-boot-t").textContent, join: sessionStorage.getItem("osap-sync-join"), on: !!localStorage.getItem("osap-sync") }));
ok(/Please wait while your data loads/.test(early.t) && early.on, "B: after signing in, sync is on and the cover reads Please wait " + JSON.stringify(early));
await B.p.waitForFunction(() => window.__asapMap && JSON.parse(localStorage.getItem("osap-atak-pts") || "[]").length > 0, null, { timeout: 60000 });
await B.p.waitForFunction(() => { const c = document.getElementById("osap-boot"); return c.hidden || c.classList.contains("gone"); }, null, { timeout: 40000 });
await B.p.waitForTimeout(1500);
watching = false;
ok(JSON.stringify(await pts(B.p)) === JSON.stringify(["Alpha CP"]), "B: A's saved point is on the new device " + JSON.stringify(await pts(B.p)));
const bare = seen.filter((s) => !s.up && s.shell && s.n === 0);
ok(!bare.length, "B: the map is never shown uncovered before the saved work is in (" + seen.length + " looks, " + bare.length + " bare)");
const bst = await B.p.evaluate(() => ({ on: OSAP_SYNC.status().on, tier: OSAP_TIER.tier(), join: sessionStorage.getItem("osap-sync-join") }));
ok(bst.on && bst.tier === "full" && !bst.join, "B: sync stays on and the plan is Full " + JSON.stringify(bst));
ok(puts.length === putsAfterA, "B: signing in took the code from the account without writing to it");
ok(!B.errors.length, "B: no page errors " + B.errors.join(" | "));

/* ---------- device C: the account's copy does not open with this password: signs in as before ---------- */
users["tok-c"].meta.osap_sync = JSON.parse(JSON.stringify(w)); // sealed with another password
const C = await device({});
await signIn(C, "c@test", "password2");
await C.p.waitForFunction(() => window.__asapMap && window.OSAP_SYNC, null, { timeout: 40000 });
await C.p.waitForFunction(() => { const c = document.getElementById("osap-boot"); return c.hidden || c.classList.contains("gone"); }, null, { timeout: 30000 });
const cst = await C.p.evaluate(() => ({ on: OSAP_SYNC.status().on, pts: localStorage.getItem("osap-atak-pts"), join: sessionStorage.getItem("osap-sync-join") }));
ok(!cst.on && !cst.join, "C: a copy this password does not open leaves sync off, and the sign-in goes on " + JSON.stringify(cst));
ok(!C.errors.length, "C: no page errors " + C.errors.join(" | "));

/* ---------- the panel on A: wrong password refused, Remove takes the copy off the account ---------- */
await A.p.evaluate(() => OSAP_SYNC.open());
await A.p.click("#syncdlg [data-sy-acct] summary");
await A.p.fill("#syncdlg [data-sy-acctf] input[name=pw]", "nope");
await A.p.click("#syncdlg [data-sy-acctf] button[type=submit]");
await A.p.waitForFunction(() => /not your OSAP password/.test(document.querySelector("#syncdlg").textContent), null, { timeout: 15000 }).catch(() => {});
ok(/not your OSAP password/.test(await A.p.textContent("#syncdlg")), "panel: a wrong password is refused");
await A.p.click("#syncdlg [data-sy-forget]");
await A.p.waitForFunction(() => /Removed/.test(document.querySelector("#syncdlg").textContent), null, { timeout: 15000 }).catch(() => {});
ok(!users["tok-own"].meta.osap_sync, "panel: Remove takes the copy off the account");
await A.p.fill("#syncdlg [data-sy-acctf] input[name=pw]", "password1");
await A.p.click("#syncdlg [data-sy-acctf] button[type=submit]");
await A.p.waitForFunction(() => /Saved\./.test(document.querySelector("#syncdlg").textContent), null, { timeout: 20000 }).catch(() => {});
ok(!!users["tok-own"].meta.osap_sync && /Saved\./.test(await A.p.textContent("#syncdlg")), "panel: Save to my account keeps it again");
await A.p.screenshot({ path: "/tmp/sync_signin_panel.png" }).catch(() => {});
ok(!A.errors.length, "A: no page errors " + A.errors.join(" | "));

await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
