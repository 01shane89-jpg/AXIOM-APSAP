// Headless check that opening the app never shows the home page (Today), lets a tap on "Go to map" through and then replaces
// the page with a fresh Today (owner 2026-10-31: "hesitates and glitches and repeats the home page after I click maps").
// Two start-ups load the page a second time on their own: a signed-in open more than an hour after the last one (the sign-in
// ran out, so assets/osap-tier.js renews it and loads once more for the plan's data) and the first open after a new release
// (the service worker takes over and the page reloads, index.html). On a 412 px phone:
//   1. run-out sign-in: the loading cover stays up until the second load (Today is never seen on the first), Today shows
//      once after it, and Go to map then stays on the map with no further load;
//   2. run-out sign-in the account service refuses to renew: the page that asked is replaced once, by the sign-in screen, and by
//      nothing after it (before 28 Dec 2026 the app had already started behind it; index.html now renews first);
//   3. new release: the cover is back up before the reload, and after it Go to map stays on the map; also when the release
//      is found while the page is still loading;
//   5. new release while the person is already using the app: no reload, and the hidden frame that hands over to it saves
//      nothing to their downloads (owner 2026-12-25: opening a story also downloaded manifest.webmanifest).
// Netlify Identity is a stand-in; the account function is the real one. External hosts are blocked.
// Run from the repo root: node tests/start_reload_smoke.mjs   (needs playwright, Chromium, and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
import { TERMS_VERSION } from "../tools/terms.mjs"; // every account here has agreed to the Terms, so OSAP opens without the Terms screen
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/octet-stream" /* as the live site sends it */ };
const root = process.cwd();
const users = { "tok-full": { id: "u3", email: "full@test", roles: ["full"] } };
let base = "", renew = "ok", swVer = "v1", netlify = true;
async function file(res, p) {
  try {
    let body = await readFile(join(root, p));
    if (p === "sw.js") body = Buffer.from(body.toString().replace(/const VERSION = "[^"]*"/, `const VERSION = "${swVer}"`));
    res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream", "Cache-Control": "no-cache" }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
}
async function send(res, r) { const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); }
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (p === ".netlify/identity/user") {
    const who = users[(req.headers.authorization || "").replace(/^Bearer /, "")];
    if (!who) { res.writeHead(401); res.end("{}"); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ id: who.id, email: who.email, app_metadata: { roles: who.roles, osap_seen: new Date().toISOString(), osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } })); return;
  }
  if (p === ".netlify/identity/token") {
    const f = new URLSearchParams(await body(req));
    await new Promise((r) => setTimeout(r, 1500)); // a phone's round trip to renew
    if (renew !== "ok" || !users[f.get("refresh_token")]) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "invalid_grant" })); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ access_token: f.get("refresh_token"), refresh_token: f.get("refresh_token"), expires_in: 3600 })); return;
  }
  if (p === "api/osap-account" && !netlify) { res.writeHead(404); res.end(); return; }
  if (p === "api/osap-account") return send(res, await ACCOUNT(new Request(base + req.url.slice(1), { headers: req.headers })));
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
globalThis.Netlify = { env: { get: () => undefined } };
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;
const exe = process.env.CHROME ? { executablePath: process.env.CHROME } : {};
const browser = await chromium.launch(exe);
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
/* every load records, in this tab's sessionStorage, whether Today was ever on screen and whether the cover was up when the page went */
const WATCH = `(() => {
  if (window.top !== window) return; /* not the hidden scan frames */
  const n = +(sessionStorage.getItem("t-loads") || 0) + 1; sessionStorage.setItem("t-loads", n);
  const rec = (k, v) => { const L = JSON.parse(sessionStorage.getItem("t-log") || "{}"); (L[n] = L[n] || {})[k] = v; sessionStorage.setItem("t-log", JSON.stringify(L)); };
  const up = () => { const b = document.getElementById("osap-boot"); return !!(b && !b.hidden && !b.classList.contains("gone")); };
  const look = () => { const t = document.getElementById("today"); if (t && !t.hidden && !up()) { rec("todaySeen", true); if (!window.__lifted) { window.__lifted = 1; rec("liftedAt", Math.round(performance.now())); } } };
  document.addEventListener("DOMContentLoaded", () => { new MutationObserver(look).observe(document.documentElement, { attributes: true, subtree: true, childList: true, attributeFilter: ["hidden", "class"] }); });
  addEventListener("pagehide", () => rec("coverAtLeave", up()));
})();`;
const log = (p) => p.evaluate(() => JSON.parse(sessionStorage.getItem("t-log") || "{}"));
const loads = (p) => p.evaluate(() => +sessionStorage.getItem("t-loads"));
async function openMapAndStay(p, what) {
  await p.waitForSelector("#today:not([hidden]) #td-head [data-go=\"map\"]", { timeout: 30000 });
  await p.waitForFunction(() => { const b = document.getElementById("osap-boot"); return !b || b.hidden || b.classList.contains("gone"); }, null, { timeout: 30000 });
  const n = await loads(p);
  await p.tap("#today #td-head [data-go=\"map\"]");
  await p.waitForTimeout(8000);
  const s = await p.evaluate(() => ({ today: !!document.querySelector("#today:not([hidden])"), loads: +sessionStorage.getItem("t-loads") }));
  ok(!s.today && s.loads === n, `${what}: Go to map stays on the map for 8 s with no further load ${JSON.stringify(s)}`);
}
async function signedIn(state) {
  renew = state;
  const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  /* signed in, the sign-in ran out while the app was closed */
  await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded'))try{sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'tok-full',refresh_token:'tok-full',until:Date.now()-60e3}));localStorage.setItem('osap-home','\"today\"')}catch(e){}" });
  await ctx.addInitScript({ content: WATCH });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e.message)));
  return { ctx, p, errors };
}

// 1. run-out sign-in, renewed: one more load, behind the cover
{
  const { ctx, p, errors } = await signedIn("ok");
  await p.goto(base);
  await p.waitForFunction(() => +sessionStorage.getItem("t-loads") >= 2, null, { timeout: 30000 }).catch(() => {});
  await p.waitForSelector("#today:not([hidden])", { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const L = await log(p);
  ok((await loads(p)) === 2, "run-out sign-in: the page loads once more after renewing it (" + (await loads(p)) + " loads)");
  ok(L[1] && !L[1].todaySeen && L[1].coverAtLeave === true, "run-out sign-in: Today is never seen before that load and the cover is up when it goes " + JSON.stringify(L[1]));
  ok(L[2] && L[2].todaySeen, "run-out sign-in: Today shows after it " + JSON.stringify(L[2]));
  await openMapAndStay(p, "run-out sign-in");
  ok(!errors.length, "run-out sign-in: no page errors " + errors.slice(0, 3).join(" | "));
  await ctx.close();
}
// 2. run-out sign-in that is refused: one more load, which is the sign-in screen
{
  const { ctx, p, errors } = await signedIn("fail");
  await p.goto(base);
  await p.waitForSelector("#today:not([hidden]) #td-head [data-go=\"map\"]", { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(2500);
  const L = await log(p), n = await loads(p);
  ok(n === 2 && L[1] && !L[1].todaySeen && L[1].coverAtLeave, "renewal refused: one more load, from behind the cover (" + n + " loads) " + JSON.stringify(L[1]));
  const wall = await p.evaluate(() => ({ up: !!document.querySelector("#tierdlg:not([hidden]) input[name=password]"), auth: !!localStorage.getItem("osap-auth"), cover: (() => { const b = document.getElementById("osap-boot"); return !!(b && !b.hidden && !b.classList.contains("gone")); })() }));
  ok(wall.up && !wall.auth && !wall.cover, "renewal refused: the sign-in screen is up, with no cover over it " + JSON.stringify(wall));
  ok(!errors.length, "renewal refused: no page errors " + errors.slice(0, 3).join(" | "));
  await ctx.close();
}
// 3. a new release: the service worker takes over and the page reloads behind the cover (signed out, GitHub Pages-like).
//    Twice: as it usually goes, and with the page's load held back 6 s (a picture that is slow to come) so the new copy is
//    found and installed while the page is still loading. Its switch-over then waits for the old copy to finish (about
//    10 s after the load), past the 8 s the page gives a release found later; one found by then still reloads (index.html).
async function newRelease(what, holdMs) {
  netlify = false;
  const ctx = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), "osap-sw-")), { ...exe, ...devices["Pixel 7"] });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/\/slow-picture\.png/, async (r) => { await new Promise((ok) => setTimeout(ok, holdMs)); r.fulfill({ status: 404, body: "" }); });
  await ctx.addInitScript({ content: WATCH });
  /* Today as the start screen (Today's footer): since 2026-12-07 a fresh open lands on the map unless the person chose Today */
  await ctx.addInitScript(() => { try { if (!localStorage.getItem("osap-home")) localStorage.setItem("osap-home", JSON.stringify("today")); } catch (e) {} });
  swVer = "v1";
  let p = await ctx.newPage();
  await p.goto(base);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  await p.waitForTimeout(3000); await p.close();
  swVer = "v2";
  /* the held picture is put on the first load after the release only */
  if (holdMs) await ctx.addInitScript({ content: `document.addEventListener("DOMContentLoaded", () => { if (window.top === window && +sessionStorage.getItem("t-loads") === 1) { const i = new Image(); i.src = "slow-picture.png"; document.body.appendChild(i); } });` });
  p = await ctx.newPage();
  const errors = []; p.on("pageerror", (e) => errors.push(String(e.message)));
  await p.goto(base);
  await p.waitForFunction(() => +sessionStorage.getItem("t-loads") >= 2, null, { timeout: 30000 }).catch(() => {});
  const n = await loads(p), L = await log(p);
  ok(n === 2, what + ": the page reloads once for it (" + n + " loads)");
  ok(L[1] && L[1].coverAtLeave === true, what + ": the cover is up when the old page goes " + JSON.stringify(L[1]));
  await openMapAndStay(p, what);
  ok(!errors.length, what + ": no page errors " + errors.slice(0, 3).join(" | "));
  await ctx.close();
}
await newRelease("new release", 0);
await newRelease("new release found while the page loads", 6000);
// 4. the race behind "the cover is up when the old page goes": once the cover is back up for a page that replaces this one
//    (OSAP_BOOT.show(), just before location.reload()), Today's done() or a released hold arriving in that gap must not lift it.
{
  netlify = false;
  const ctx = await browser.newContext({ serviceWorkers: "block", ...devices["Pixel 7"] });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage();
  await p.goto(base);
  await p.waitForFunction(() => { const b = document.getElementById("osap-boot"); return b && (b.hidden || b.classList.contains("gone")); }, null, { timeout: 30000 });
  const up = await p.evaluate(async () => {
    const b = document.getElementById("osap-boot"), isUp = () => !b.hidden && !b.classList.contains("gone");
    const release = window.OSAP_BOOT.hold();
    window.OSAP_BOOT.show(); window.OSAP_BOOT.done(); release();
    await new Promise((r) => setTimeout(r, 600));
    return isUp();
  });
  ok(up === true, "leaving: done() and a released hold after show() leave the cover up");
  await ctx.close();
}
// 5. a new release found while the page loads, with the person already using the app: the page must not reload under them, and the
//    hidden frame that makes the browser hand over must not save a file (it used to open the manifest, which did). A request the
//    old copy is busy with from the page's first moment until then keeps the new one waiting, so the frame is always needed here
//    (started only at the load, a fast machine could hand over just before it).
{
  netlify = false;
  const ctx = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), "osap-sw-")), { ...exe, ...devices["Pixel 7"] });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  let tell; const seen = new Promise((ok) => { tell = ok; }); // the busy request ends once the frame was asked for, however slow this machine is
  await ctx.route(/\/slow-picture\.png/, async (r) => { await (/busy/.test(r.request().url()) ? seen : new Promise((ok) => setTimeout(ok, 6000))); r.fulfill({ status: 404, body: "" }).catch(() => {}); });
  await ctx.addInitScript({ content: WATCH });
  swVer = "v1";
  let p = await ctx.newPage();
  await p.goto(base);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  await p.waitForTimeout(3000); await p.close();
  swVer = "v2";
  await ctx.addInitScript({ content: `document.addEventListener("DOMContentLoaded", () => { if (window.top === window) { const i = new Image(); i.src = "slow-picture.png"; document.body.appendChild(i); } });
    if (window.top === window) fetch("/slow-picture.png?busy=1").catch(() => {});` });
  p = await ctx.newPage();
  const saved = []; p.on("download", (d) => saved.push(d.suggestedFilename()));
  const frame = p.waitForRequest(/[?&]handover=1/, { timeout: 40000 }).then(() => true, () => false);
  await p.goto(base);
  await p.keyboard.press("Shift"); // the person is using the app
  const used = await frame, workers = await p.evaluate(async () => { const g = await navigator.serviceWorker.getRegistration(); return ["installing", "waiting", "active"].map((k) => k + " " + (g[k] ? g[k].state : "none")).join(", "); });
  tell();
  await p.waitForTimeout(3000);
  ok(used, "new release while in use: the hidden update frame is loaded (" + workers + ")");
  ok(!saved.length, "new release while in use: nothing is saved to the person's downloads (" + (saved.join(", ") || "none") + ")");
  ok((await loads(p)) === 1, "new release while in use: the page is not reloaded under them (" + (await loads(p)) + " loads)");
  ok((await p.locator('iframe[title="update check"]').count()) === 0, "new release while in use: the hidden frame is taken away again");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
