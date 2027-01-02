// Headless check that OSAP updates itself while it stays open (owner 2026-12-28: "the app needs to self update"; another person's
// device kept the old release and old news after a release until it was closed and reopened). With the real service worker, on a
// page that is never closed or put away (assets/osap-update.js, its waits shortened by OSAP_UPDATE_MS):
//   1. a new release reaches a page in use on Today by itself, once it has been left alone, and Today is still open;
//   2. not while words are typed: they stay, Refresh says "Update ready", and it goes ahead once they are gone;
//   3. newer news reloads Today at the same place on the page; not when only the breaking file is newer; not a second time;
//   4. on the map: not while a drawing is under way and not on coming back, then while put away, and the map opens where it was;
//      with the same map layers on; layers a reload forgets (weather, infrastructure, embassies, cameras) included;
//   5. after work on the map that cannot be put back (a filter, a tool): it waits, with an Update button beside the data badge, and
//      a tap on it updates with the layers still on;
//   6. with a dialog open, or navigation running, nothing happens.
// External hosts are blocked. Run from the repo root: node tests/self_update_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const root = process.cwd(), NEWS = /^data\/live\/news\/ww\.js$/, BRK = /^data\/live\/breaking\.js$/;
let ver = "v1", newsAsof = "", brkAsof = "";
const restamp = (b, t) => (t ? b.toString("utf8").replace(/("asof"\s*:\s*")[^"]+(")/, `$1${t}$2`) : b);
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try {
    let b = await readFile(join(root, p));
    if (p === "sw.js") b = b.toString().replace(/const VERSION = "[^"]*"/, `const VERSION = "${ver}"`);
    if (p === "index.html") b = b.toString().replace("<head>", `<head><meta name="t-rel" content="${ver}">`);
    if (NEWS.test(p)) b = restamp(b, newsAsof);
    if (BRK.test(p)) b = restamp(b, brkAsof);
    res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream", "Cache-Control": "no-cache" }); res.end(b);
  } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const ctx = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), "osap-upd-")), { ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), viewport: { width: 1280, height: 800 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => {
  try { if (!localStorage.getItem("osap-home")) localStorage.setItem("osap-home", JSON.stringify("today")); } catch (e) {}
  window.OSAP_UPDATE_MS = { tick: 400, release: 1500, news: 1500, first: 500, idle: 3000, unseen: 1000, gap: 0 };
  if (window.top === window) sessionStorage.setItem("t-loads", String(+(sessionStorage.getItem("t-loads") || 0) + 1));
});
const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
const rel = () => p.evaluate(() => (document.querySelector("meta[name=t-rel]") || {}).content);
const loads = () => p.evaluate(() => +sessionStorage.getItem("t-loads"));
const onToday = () => p.evaluate(() => !!(window.OSAP_TODAY && window.OSAP_TODAY.isOpen()));
const until = (fn, arg, ms = 45000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const settled = () => until(() => document.readyState === "complete" && window.OSAP_TODAY && window.OSAP_UPDATE && navigator.serviceWorker.controller && (!window.OSAP_TODAY.isOpen() || document.querySelectorAll("#today .tdnews button.tdsth").length >= 3) && (() => { const b = document.getElementById("osap-boot"); return !b || b.hidden || b.classList.contains("gone"); })());
const isRel = (v) => until((v) => (document.querySelector("meta[name=t-rel]") || {}).content === v, v);
const pending = () => until(() => window.OSAP_UPDATE && window.OSAP_UPDATE.state().release);
/* the page's own idea of being put away and coming back */
const see = (v) => p.evaluate((v) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v }); document.dispatchEvent(new Event("visibilitychange")); }, v);

await p.goto(base + "#ww/timeline"); await until(() => !!navigator.serviceWorker.controller); await p.reload(); await settled();
await p.waitForTimeout(9000);
const why = await p.evaluate(() => window.OSAP_UPDATE.state());
ok(why.clear, "Today, left alone: nothing on it counts as work in progress " + JSON.stringify(why));

await p.keyboard.press("Shift"); ver = "v2";
ok((await isRel("v2")) && (await settled()) && (await onToday()), `a new release reaches a page in use by itself, still on Today (now ${await rel()})`);

await p.waitForTimeout(9000);
await p.click("#nq-q"); await p.keyboard.type("port blast"); ver = "v3"; await pending(); await p.waitForTimeout(5000);
const held = await p.evaluate(() => ({ q: document.getElementById("nq-q").value, b: (document.querySelector("#today [data-tdrefresh]") || {}).textContent }));
ok((await rel()) === "v2" && held.q === "port blast" && held.b === "Update ready", "words typed: they stay, and Refresh says an update is ready " + JSON.stringify(held));
await p.fill("#nq-q", "");
ok((await isRel("v3")) && (await settled()), "the words gone: the release comes in");

const n1 = await loads(); brkAsof = "2031-01-01 10:00Z"; await p.waitForTimeout(6000);
ok((await loads()) === n1, "only the breaking file is newer: Today waits for the country's own news");
await p.evaluate(() => { document.getElementById("today").scrollTop = 300; });
newsAsof = "2031-01-01 09:58Z";
const got = (await until((n) => +sessionStorage.getItem("t-loads") > n, n1)) && (await settled());
await p.waitForTimeout(1500);
const at = await p.evaluate(() => ({ asof: window.ASAP_NEWS && window.ASAP_NEWS.asof, y: document.getElementById("today").scrollTop }));
ok(got && at.asof === newsAsof && Math.abs(at.y - 300) < 40,   // under one story row: a line that loads late above it can move the list a little
  "newer news: Today shows it by itself, at the same place on the page " + JSON.stringify(at));
await p.waitForTimeout(7000);
ok((await loads()) === n1 + 1, "and does not start again for the same news (" + ((await loads()) - n1) + " reload)");

await p.evaluate(() => { window.OSAP_TODAY.hide(); window.OSAP_PLACES.layers().forEach((x) => { if (/^ly:(wxl-(radar|warn|tc)|inf-(port|dam|af)|evac-posts|cam-on|mm-on)$/.test(x.key)) window.OSAP_PLACES.setLayer(x.key, true); }); window.__asapMap.setView([23.1, -82.35], 9, { animate: false }); document.getElementById("map").classList.add("area-drawing"); });
const lit = () => p.evaluate(() => window.OSAP_PLACES.layers().filter((x) => x.on).map((x) => x.key).sort());
const same = (l) => until((l) => window.OSAP_PLACES && JSON.stringify(window.OSAP_PLACES.layers().filter((x) => x.on).map((x) => x.key).sort()) === l, JSON.stringify(l), 20000);
const on0 = await lit(); ok(on0.length >= 9, "map layers on before the update: " + on0.join(" "));
await p.keyboard.press("Shift"); ver = "v4"; await pending();
await see("hidden"); await p.waitForTimeout(1500); await see("visible"); await p.waitForTimeout(3000);
ok((await rel()) === "v3", "a drawing under way on the map: left alone, also when put away and brought back");
await p.evaluate(() => document.getElementById("map").classList.remove("area-drawing"));
await see("hidden"); await p.waitForTimeout(300); await see("visible"); await p.waitForTimeout(3000);
ok((await rel()) === "v3", "back on the map: the release does not take it away from the person who came back");
await see("hidden");
ok((await isRel("v4")) && (await settled()), "put away with nothing under way: the release comes in");
const view = (await until(() => { const m = window.__asapMap, c = m && m.getCenter(); return c && m.getZoom() === 9 && Math.abs(c.lat - 23.1) < 0.05 && Math.abs(c.lng + 82.35) < 0.05; }, null, 12000));
ok(view && !(await onToday()), "and the map opens where it was " + JSON.stringify(await p.evaluate(() => [window.__asapMap.getCenter(), window.__asapMap.getZoom()])));

ok(await same(on0), "with the same map layers on: " + (await lit()).length + " of " + on0.length);

await p.waitForTimeout(9000);
await p.focus("#tl-layer"); await p.keyboard.press("ArrowDown"); await p.evaluate(() => document.activeElement.blur());   // a real key press, as a person's change
ver = "v5"; await pending();
await see("hidden"); await p.waitForTimeout(1500); await see("visible"); await p.waitForTimeout(3000);
const w = await p.evaluate(() => { const b = document.querySelector("header .osap-upd"), r = b && b.getBoundingClientRect(); return { s: window.OSAP_UPDATE.state(), b: !!(b && !b.hidden && r.width && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b), sx: document.documentElement.scrollWidth - innerWidth }; });
ok((await rel()) === "v4" && w.s.held && w.b && w.sx <= 0, "a filter set on the map: it waits, and Update shows beside the data badge " + JSON.stringify(w));
if (process.env.SHOTS) { await p.screenshot({ path: process.env.SHOTS + "/update-1280.png" }); await p.setViewportSize({ width: 390, height: 797 }); await p.waitForTimeout(800); await p.screenshot({ path: process.env.SHOTS + "/update-390.png" }); await p.setViewportSize({ width: 1280, height: 800 }); }
await p.click("header .osap-upd").catch(() => {});
ok((await isRel("v5")) && (await settled()) && (await same(on0)), "a tap on Update brings the release in, with the map layers still on");

const blocks = await p.evaluate(() => { const c = () => window.OSAP_UPDATE.state().clear, a = c(); const d = document.createElement("div"); d.setAttribute("role", "dialog"); d.textContent = "x"; document.body.appendChild(d); const b = c(); d.remove(); document.documentElement.classList.add("nav-on"); const n = c(); document.documentElement.classList.remove("nav-on"); return [a, b, n, c()]; });
ok(JSON.stringify(blocks) === "[true,false,false,true]", "an open dialog and running navigation each hold it back " + JSON.stringify(blocks));
ok(!errors.length, "no page errors " + errors.slice(0, 3).join(" | "));
await ctx.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
