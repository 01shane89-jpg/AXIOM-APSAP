// Headless check that OSAP opens once and stays open (owner 2026-12-31: "Opening the app is still clunky. It opens-then goes back to
// loading"). Three things used to bring the loading screen back after Today was already up. On an iPhone-size screen, with the real
// service worker:
//   1. an open just after a new release: one load, the cover lifts once, the page and its scripts are one whole release, and the
//      next open is the new release;
//   2. back after 45 minutes away: Today gets newer news without the loading screen; a picture of Today stands in, at the same place
//      on the page, and a tap on Go to map in it is not lost;
//   3. changes from another device: no load while the person looks at Today, Refresh says so, and they come in once OSAP is put away;
//   4. the host refuses the page (451): the saved page is given up, and the next open shows the refusal.
// External hosts are blocked. Run from the repo root: node tests/open_once_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const root = process.cwd(); let ver = "v1", refuse = false;
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (refuse && p === "index.html") { res.writeHead(451, { "Content-Type": "text/html" }); res.end("<h1>OSAP is not available in this location</h1>"); return; }
  try {
    let b = await readFile(join(root, p));
    if (p === "sw.js") b = b.toString().replace(/const VERSION = "[^"]*"/, `const VERSION = "${ver}"`);
    if (p === "index.html") b = b.toString().replace("<head>", `<head><meta name="t-rel" content="${ver}">`);
    if (p === "assets/osap-update.js") b = `window.T_REL = "${ver}";\n` + b;
    res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream", "Cache-Control": "no-cache" }); res.end(b);
  } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const { defaultBrowserType, ...phone } = devices["iPhone 13"];
const ctx = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), "osap-once-")), { ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), ...phone });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
/* what the person sees, every frame, kept over reloads in this tab: loading, today, picture (of Today) or map */
await ctx.addInitScript(() => {
  if (window.top !== window) return;
  try { if (!localStorage.getItem("osap-home")) localStorage.setItem("osap-home", JSON.stringify("today")); } catch (e) {}
  sessionStorage.setItem("t-loads", String(+(sessionStorage.getItem("t-loads") || 0) + 1));
  const L = JSON.parse(sessionStorage.getItem("t-seen") || "[]");
  (function look() {
    const b = document.getElementById("osap-boot"), up = b && !b.hidden && !b.classList.contains("gone"), t = document.getElementById("today");
    const s = !b ? "" : up ? (b.classList.contains("still") ? "picture" : "loading") : t && !t.hidden ? "today" : "map";
    if (s && L[L.length - 1] !== s) { L.push(s); sessionStorage.setItem("t-seen", JSON.stringify(L)); }
    requestAnimationFrame(look);
  })();
});
const errors = [];
async function open() { const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); await p.goto(base); return p; }
const until = (p, fn, arg, ms = 40000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const settled = (p) => until(p, () => document.readyState === "complete" && window.OSAP_TODAY && window.OSAP_TODAY.isOpen() && window.OSAP_UPDATE && document.getElementById("osap-boot").hidden && document.querySelectorAll("#today .tdnews button.tdsth").length >= 3);
const now = (p) => p.evaluate(() => ({ loads: +sessionStorage.getItem("t-loads"), seen: JSON.parse(sessionStorage.getItem("t-seen") || "[]").join(" > "), page: document.querySelector("meta[name=t-rel]").content, scripts: window.T_REL }));
const fresh = (p) => p.evaluate(() => { sessionStorage.setItem("t-n", sessionStorage.getItem("t-loads")); window.__old = 1; });
const again = (p, ms) => until(p, () => !window.__old && document.getElementById("osap-boot"), null, ms);
/* put away, and back after this many minutes */
const see = (p, v) => p.evaluate((v) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v }); document.dispatchEvent(new Event("visibilitychange")); }, v).catch(() => {});
const away = (p, min) => p.evaluate((m) => {
  const v = (x) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => x }); document.dispatchEvent(new Event("visibilitychange")); };
  const n = Date.now; v("hidden"); Date.now = () => n() + m * 6e4; v("visible"); Date.now = n;
}, min);

// the release on the phone
let p = await open(); await until(p, () => !!navigator.serviceWorker.controller); await settled(p); await p.waitForTimeout(1500); await p.close();

// 1. a new release came out since: the open is not interrupted
ver = "v2"; p = await open(); await settled(p);
const came = await until(p, () => window.OSAP_UPDATE.state().release, null, 40000); await p.waitForTimeout(4000);
let s = await now(p);
ok(came && s.loads === 1 && s.seen === "loading > today", "an open just after a release: it loads once and never goes back to loading " + JSON.stringify(s));
ok(s.page === "v1" && s.scripts === "v1", "and what is on screen is one whole release, page and scripts");
await p.close(); p = await open(); await settled(p); s = await now(p);
ok(s.page === "v2" && s.scripts === "v2" && s.loads === 1, "the next open is the new release " + JSON.stringify(s));

// 2. back after 45 minutes: newer news, with Today on screen all the way
await p.evaluate(() => { document.getElementById("today").scrollTop = 400; });
await fresh(p); await away(p, 45);
const pic = await again(p, 40000) && await until(p, () => { const f = document.querySelector("#osap-boot.still iframe"), t = f && f.contentDocument && f.contentDocument.getElementById("today"); return t && t.scrollTop > 300 && t.querySelectorAll(".tdnews button.tdsth").length >= 3 && t.scrollTop; }, null, 15000);
if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/once-picture.png" });
await settled(p); await p.waitForTimeout(500); s = await now(p);
const y = await p.evaluate(() => document.getElementById("today").scrollTop);
if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/once-after.png" });
ok(pic && s.loads === 2 && s.seen === "loading > today > picture > today", "back after 45 minutes: a picture of Today stands in, no loading screen " + JSON.stringify(s));
ok(Math.abs(y - 400) < 40, "and Today is at the same place on the page (" + y + ")");
await p.evaluate(() => { document.getElementById("today").scrollTop = 0; });
await fresh(p); await away(p, 45); await again(p, 40000);
const box = await p.waitForFunction(() => { const f = document.querySelector("#osap-boot.still iframe"), b = f && f.contentDocument && f.contentDocument.querySelector('#today [data-go="map"]'), r = b && b.getBoundingClientRect(); return r && r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; }, null, { timeout: 15000, polling: 30 }).then((h) => h.jsonValue(), () => null);
if (box) await p.touchscreen.tap(box.x, box.y);
const map = await until(p, () => window.OSAP_TODAY && !window.OSAP_TODAY.isOpen() && document.getElementById("osap-boot").hidden, null, 30000);
ok(box && map, "a tap on Go to map in the picture opens the map " + JSON.stringify(box));
await p.close();

// 3. changes from another device
p = await open(); await settled(p); await fresh(p);
await p.evaluate(() => window.OSAP_UPDATE.waiting()); await p.waitForTimeout(3000); s = await now(p);
const lab = await p.evaluate(() => (document.querySelector("#today [data-tdrefresh]") || {}).textContent);
ok(s.loads === 1 && lab === "Show synced changes", "another device's changes: Today stays, and Refresh says they are here (" + lab + ", " + s.loads + " load)");
await see(p, "hidden"); const gone = await again(p, 15000); await settled(p); s = await now(p);
ok(gone && s.loads === 2 && !/today.*loading/.test(s.seen), "and they come in once OSAP is put away, without the loading screen " + JSON.stringify(s));
await p.close();

// 4. the host refuses the page
refuse = true; p = await open(); await p.waitForTimeout(2500); await p.close();
p = await ctx.newPage(); await p.goto(base).catch(() => {});
ok(/not available in this location/.test(await p.textContent("body")), "a place the host refuses: the next open shows the refusal, not the saved page");
ok(!errors.length, "no page errors " + errors.slice(0, 3).join(" | "));
await ctx.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
