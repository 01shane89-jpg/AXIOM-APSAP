// Headless check of opening OSAP after the sign-in ran out (it lasts an hour): the sign-in is renewed first, behind the loading
// cover, and the app starts once (owner 2026-12-28: "OSAP take way too long to open the app"). Before, the app started with the
// run-out sign-in, had every data file refused, renewed and started again: twice the wait, and it could open on Thailand instead of
// the last country, because the refused files hold the countries. On a phone:
//   1. run-out sign-in, last country the United States: the first page runs none of the app and shows the cover, the second opens
//      Today on the United States, and the renewal is asked for once;
//   2. a renewal the account service refuses: the sign-in screen, not a loop;
//   3. a renewal that cannot be reached: the app still starts, once;
//   4. a sign-in still good, and an address with something in it (?x=1): one page, as before.
// Netlify Identity is a stand-in; the account function is the real one. Outside hosts are blocked.
// Run from the repo root: node tests/renew_first_smoke.mjs   (needs playwright, Chromium, and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
import { TERMS_VERSION } from "../tools/terms.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
let base = "", renew = "ok", asks = 0, pages = 0;
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  const json = (st, o) => { res.writeHead(st, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (p === ".netlify/identity/user") {
    if (req.headers.authorization !== "Bearer tok-new") return json(401, {});
    return json(200, { id: "u1", email: "a@test", app_metadata: { roles: ["full"], osap_seen: new Date().toISOString(), osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } });
  }
  if (p === ".netlify/identity/token") {
    asks++; await new Promise((r) => setTimeout(r, 300));
    if (renew === "down") { req.socket.destroy(); return; }
    return renew === "ok" ? json(200, { access_token: "tok-new", refresh_token: "r2", expires_in: 3600 }) : json(400, { error: "invalid_grant" });
  }
  if (p === "api/osap-account") {
    const r = await ACCOUNT(new Request(base + req.url.slice(1), { headers: req.headers })), h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  /* the gate: no data without a good sign-in */
  if (/^(data|source)\//.test(p) && !/nf_jwt=tok-new/.test(req.headers.cookie || "")) { res.writeHead(401, { "content-type": "text/plain" }); res.end("/* osap-locked */"); return; }
  if (p === "index.html") pages++;
  try { const b = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
globalThis.Netlify = { env: { get: () => undefined } };
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function start(left, path, mode) {
  renew = mode; asks = 0; pages = 0;
  const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addCookies(left > 0 ? [{ name: "nf_jwt", value: "tok-new", url: base }] : []);
  await ctx.addInitScript((left) => {
    if (!localStorage.getItem("seeded")) {
      localStorage.setItem("seeded", "1"); localStorage.setItem("osap-gated", "1"); localStorage.setItem("osap-last-cc", '"us"');
      localStorage.setItem("osap-auth", JSON.stringify({ access_token: left > 0 ? "tok-new" : "tok-old", refresh_token: "r1", until: Date.now() + left }));
    }
    /* what each page was, noted as it goes */
    addEventListener("pagehide", () => {
      const b = document.getElementById("osap-boot"), l = JSON.parse(sessionStorage.getItem("seen") || "[]");
      l.push({ app: typeof window.L !== "undefined", cover: !!b && !b.hidden && getComputedStyle(b).position === "fixed" }); sessionStorage.setItem("seen", JSON.stringify(l));
    });
  }, left);
  const p = await ctx.newPage();
  await p.goto(base + path);
  await p.waitForFunction(() => (window.OSAP_TODAY && OSAP_TODAY.isOpen() && document.getElementById("osap-boot").classList.contains("gone")) || document.querySelector("#tierdlg.trwall:not([hidden])"), null, { timeout: 45000 }).catch(() => {});
  await p.waitForLoadState("load"); await p.waitForTimeout(1500);
  const r = await p.evaluate(() => ({ seen: JSON.parse(sessionStorage.getItem("seen") || "[]"), today: !!(window.OSAP_TODAY && OSAP_TODAY.isOpen()), hash: location.hash, wall: !!document.querySelector("#tierdlg.trwall:not([hidden])"),
    auth: !!localStorage.getItem("osap-auth"), mark: sessionStorage.getItem("osap-renew") }));
  await ctx.close();
  return { ...r, asks, pages };
}
const a = await start(-1000, "", "ok"), A = JSON.stringify(a);
ok(a.pages === 2 && a.seen.length === 1 && !a.seen[0].app, "run-out sign-in: the page that renews runs none of the app, and the app starts once " + A);
ok(a.seen[0] && a.seen[0].cover, "the loading cover is up while it renews");
ok(a.today && /^#us\//.test(a.hash) && a.asks === 1 && !a.mark, "Today opens on the last country, and the renewal was asked for once");
const b = await start(-1000, "", "refused");
ok(b.wall && !b.auth && b.pages === 2 && !b.today, "a refused renewal ends on the sign-in screen, with no loop " + JSON.stringify(b));
const c = await start(-1000, "", "down");
ok(c.auth && c.pages === 2 && c.seen.length === 1 && c.today && /^#us\//.test(c.hash), "an account service that cannot be reached: the sign-in is kept, and the app starts once, on the last country " + JSON.stringify(c));
const d = await start(3000e3, "", "ok");
ok(d.today && d.pages === 1 && d.asks === 0, "a sign-in still good starts at once " + JSON.stringify(d));
const e = await start(-1000, "?x=1", "ok");
ok(e.today && e.seen.length >= 1 && e.seen[0].app && /^#us\//.test(e.hash), "an address with something in it starts as before, and comes back to the last country " + JSON.stringify(e));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
