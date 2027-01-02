// Headless check of the signed-out start on the Netlify site at iPad size (index.html, the "sign-in only" script after
// assets/osap-tier.js; owner 2026-12-21, iPad: "the first sign-in felt glitchy"). Signed out, the page used to read all of its
// ~220 scripts behind the sign-in screen, Today showed and took taps for several seconds before the sign-in screen came up,
// owner-only files were asked for (404) and blocked outside services were tried. Now: only the sign-in screen is built, the app's
// scripts are not run, no owner-only file is asked for, nothing outside is asked for, and the sign-in screen keeps the app's
// look. Signing in reloads into the full app behind a "Please wait while your data loads" cover that stays up until the page
// has loaded. The real edge gate and account function run here; Netlify Identity is a stand-in (as tests/locked_requests_smoke.mjs).
// Run from the repo root: node tests/signin_first_smoke.mjs   (needs playwright, Chromium, and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
import { LOCKED_ASSETS } from "../tools/locked.mjs";
import { TERMS_VERSION } from "../tools/terms.mjs"; // every account here has agreed to the Terms, so OSAP opens without the Terms screen
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const users = { "tok-free": { id: "u1", email: "free@test", roles: [] }, "tok-mid": { id: "u2", email: "mid@test", roles: ["mid"] }, "tok-full": { id: "u3", email: "full@test", roles: ["full"] } };
const PW = { "free@test": "tok-free" };
let gate = true, base = "";
async function file(res, p) {
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream", "Cache-Control": "max-age=600" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}
async function send(res, r) { const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); }
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice("AXIOM-APSAP/".length)); // GitHub Pages, where the gate reads
  if (!gate) return file(res, p);
  const R = new Request(base + req.url.slice(1), { method: req.method, headers: req.headers, body: /GET|HEAD/.test(req.method) ? undefined : await body(req) });
  if (p === ".netlify/identity/user") {
    const who = users[(req.headers.authorization || "").replace(/^Bearer /, "")];
    if (!who) { res.writeHead(401); res.end("{}"); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ id: who.id, email: who.email, app_metadata: { roles: who.roles, osap_seen: new Date().toISOString(), osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } })); return;
  }
  if (p === ".netlify/identity/token") {
    const f = new URLSearchParams(await R.text()), t = f.get("grant_type") === "password" ? (f.get("password") === "password1" ? PW[f.get("username")] : null) : f.get("refresh_token");
    if (!users[t]) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "invalid_grant" })); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ access_token: t, refresh_token: t, expires_in: 3600 })); return;
  }
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (/^(data|source)\//.test(p)) { const r = await GATE(R); if (r) return send(res, r); }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
const env = { OSAP_DATA_ORIGIN: base + "AXIOM-APSAP", OSAP_EARLY_ACCESS: "off" }; // early access (tools/owner.mjs) off: these checks are about the paid plans
globalThis.Netlify = { env: { get: (k) => env[k] } };
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function context() {
  const ctx = await browser.newContext({ ...devices["iPad (gen 7)"], serviceWorkers: "block" });
  const outside = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { outside.push(r.request().url()); r.abort(); });
  const p = await ctx.newPage(), log = { reqs: [], refused: [], errors: [], loads: 0, outside };
  p.on("pageerror", (e) => log.errors.push(String(e.message)));
  // a start is counted when the page asks for its document, not at its load event: a start that reloads before its own load event
  // fires (this one has no account service and reloads as soon as the account check fails) never fires one, so counting load
  // events saw 1 start where there were 2 (map-smoke shard 6, PR #955, 27 Nov 2026)
  p.on("request", (r) => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) log.loads++; });
  p.on("request", (r) => { if (r.url().startsWith(base)) log.reqs.push(r.url().slice(base.length)); });
  p.on("response", (r) => { if (r.status() === 402 || r.status() === 401) log.refused.push(r.status() + " " + r.url().slice(base.length)); });
  const reset = () => { log.reqs.length = 0; log.refused.length = 0; log.errors.length = 0; log.loads = 0; log.outside.length = 0; };
  return { ctx, p, log, reset };
}

const LOCKED_FILES = new Set(LOCKED_ASSETS.map((a) => a.replace(/^\//, "")));
{
  const { ctx, p, log, reset } = await context();
  await ctx.addInitScript({ content: "try{localStorage.setItem('osap-gated','1')}catch(e){}" });
  // what the screen shows while the start runs: Today or the map shell must never be seen before the sign-in screen
  const seen = [];
  const watch = setInterval(() => p.evaluate(() => {
    const vis = (e) => !!(e && !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
    const cover = document.getElementById("osap-boot"), covered = !!(cover && !cover.hidden && !cover.classList.contains("gone"));
    return { covered, today: vis(document.getElementById("today")), shell: vis(document.querySelector(".shell")), wall: vis(document.querySelector("#tierdlg.trwall")) };
  }).then((s) => seen.push(s), () => {}), 100);
  const t0 = Date.now();
  await p.goto(base);
  await p.waitForSelector("#tierdlg.trwall:not([hidden])", { timeout: 15000 });
  const wallAt = Date.now() - t0;
  await p.waitForTimeout(3000);
  clearInterval(watch);
  const g = await p.evaluate(() => ({
    only: !!window.OSAP_SIGNIN_ONLY, dark: window.OSAP_DATA.dark(),
    scripts: [...document.scripts].filter((s) => s.src).map((s) => s.src.replace(location.origin + "/", "")),
    leaflet: typeof window.L !== "undefined", today: !!document.getElementById("today"),
    cover: (() => { const c = document.getElementById("osap-boot"); return !c || c.hidden || c.classList.contains("gone"); })(),
    paper: getComputedStyle(document.getElementById("tierdlg")).backgroundColor, btn: getComputedStyle(document.querySelector("#tierdlg button[type=submit]")).backgroundColor,
    email: !!document.querySelector('#tierdlg input[name="email"]'),
  }));
  ok(g.only && g.dark && g.email, "signed out: the sign-in screen is up in sign-in-only mode " + JSON.stringify({ only: g.only, dark: g.dark, wallAt }));
  ok(wallAt < 8000, "signed out: the sign-in screen is up within 8 s (" + wallAt + " ms)");
  ok(g.cover, "signed out: no loading cover over the sign-in screen");
  ok(!g.leaflet && !g.today && g.scripts.length <= 12, "signed out: the app itself is not built (no map library, no Today, " + g.scripts.length + " scripts on the page)");
  ok(!seen.some((s) => !s.covered && (s.today || s.shell)), "signed out: Today and the map are never on screen before the sign-in screen " + JSON.stringify(seen.filter((s) => s.today || s.shell).slice(0, 3)));
  const locked = [...new Set(log.reqs.map((u) => u.split("?")[0]).filter((u) => LOCKED_FILES.has(u)))];
  ok(!locked.length, "signed out: no owner-only file is asked for " + locked.join(", "));
  const appScripts = [...new Set(log.reqs.filter((u) => /^assets\/.*\.js/.test(u)))];
  // the browser's look-ahead still downloads the app's plain script tags (they warm the cache for the start after signing in),
  // but none of them runs: only the sign-in screen's own five are on the page (checked above)
  console.log("note: " + appScripts.length + " app scripts fetched by the look-ahead, not run");
  ok(log.outside.length === 0, "signed out: nothing outside is asked for (" + log.outside.length + ")");
  ok(log.errors.length === 0, "signed out: no page errors " + log.errors.join(" | "));
  ok(g.paper !== "rgba(0, 0, 0, 0)" && g.btn !== "rgba(0, 0, 0, 0)" && g.btn !== "rgb(239, 239, 239)", "signed out: the sign-in screen keeps the app's styles " + JSON.stringify({ paper: g.paper, btn: g.btn }));
  await p.screenshot({ path: "/tmp/signin_first_wall.png" }).catch(() => {});
  // sign in: the page starts again as the full app, behind the "please wait" cover until it has loaded
  await p.fill('#tierdlg input[name="email"]', "free@test"); await p.fill('#tierdlg input[name="password"]', "password1");
  reset();
  // the cover lifts 150 ms after the load event, so what it was at that event is noted by the page itself: asked from here, a busy
  // runner's answer could come after the lift (map-smoke shard 2, PR #1488, 28 Dec 2026)
  await ctx.addInitScript(() => window.addEventListener("load", () => { const c = document.getElementById("osap-boot"); window.__coverAtLoad = !!c && !c.hidden && !c.classList.contains("gone"); }));
  await Promise.all([p.waitForEvent("domcontentloaded", { timeout: 20000 }).catch(() => null), p.click('#tierdlg button[type="submit"]')]);
  const early = await p.evaluate(() => { const c = document.getElementById("osap-boot"); return { text: document.getElementById("osap-boot-t").textContent, up: !c.hidden && !c.classList.contains("gone"), state: document.readyState }; });
  ok(/Please wait while your data loads/.test(early.text) && early.up, "signed in: the cover reads Please wait while your data loads " + JSON.stringify(early));
  await p.waitForFunction(() => document.readyState === "complete", null, { timeout: 30000 });
  await p.waitForFunction(() => window.__coverAtLoad !== undefined, null, { timeout: 5000 });
  const atLoad = await p.evaluate(() => window.__coverAtLoad);
  ok(atLoad, "signed in: the cover is still up when the page has just loaded");
  await p.waitForFunction(() => { const c = document.getElementById("osap-boot"); return c.hidden || c.classList.contains("gone"); }, null, { timeout: 20000 });
  await p.waitForTimeout(2000);
  const g2 = await p.evaluate(() => ({ only: !!window.OSAP_SIGNIN_ONLY, dark: window.OSAP_DATA.dark(), leaflet: typeof window.L !== "undefined", tier: window.OSAP_TIER && window.OSAP_TIER.tier(), text: document.getElementById("osap-boot-t").textContent, mark: sessionStorage.getItem("osap-first-open") }));
  ok(!g2.only && !g2.dark && g2.leaflet && g2.tier === "free", "signed in: the full app starts " + JSON.stringify(g2));
  ok(log.errors.length === 0, "signed in: no page errors " + log.errors.join(" | "));
  // a later open is the usual cover again
  await p.reload(); await p.waitForTimeout(500);
  const again = await p.evaluate(() => document.getElementById("osap-boot-t").textContent);
  ok(again === "Loading AXIOM OSAP", "a later open: the usual cover text (" + again + ")");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
