// Headless check of OSAP on a slow, restricted network (owner 2 Jan 2027): the built site, with its start-up scripts joined
// (tools/pack_scripts.mjs), starts the same features as the single files with no new error and far fewer requests; Light mode
// (assets/osap-lite.js) turns itself on when answers are slow and stays off when they are not, holds the map's pictures until it
// rests, skips the background copy, and can be set by hand in Settings.
// Run from the repo root: node tests/slow_network_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { chromium } from "playwright";
import { lockedAsset, lockedData } from "../tools/locked.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2" };
const dir = await mkdtemp(join(tmpdir(), "osap-slow-")), root = process.cwd();
execFileSync(process.execPath, [resolve("tools/netlify_build.mjs")], { cwd: dir, env: { ...process.env, OSAP_COMMERCIAL: "", OSAP_PACK: "" }, stdio: "ignore" });
let wait = 0;
function serve(top) {
  const s = createServer(async (req, res) => {
    const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
    if (wait) await new Promise((r) => setTimeout(r, wait));
    if (lockedAsset(p) || lockedData(p)) { res.writeHead(404); res.end(); return; }
    try { const b = await readFile(existsSync(join(top, p)) ? join(top, p) : join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(b); }
    catch { res.writeHead(404); res.end(); }
  }).listen(0, "127.0.0.1");
  return new Promise((r) => s.once("listening", () => r(`http://127.0.0.1:${s.address().port}/`)));
}
const single = await serve(root), built = await serve(join(dir, "_site"));
const png = await readFile("assets/icons/icon-192.png");
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
async function open(base, set) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" }), tiles = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    if (r.request().resourceType() !== "image") return r.abort();
    if (/\/\d+\/\d+\/\d+/.test(r.request().url())) tiles.push(r.request().url());
    return r.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "image/png" }, body: png });
  });
  await ctx.addInitScript((s) => { try { if (!localStorage.getItem("osap-home")) { localStorage.setItem("osap-home", "map"); sessionStorage.setItem("osap-today", "0"); if (s) localStorage.setItem("osap-lite", s); } } catch (e) {} }, set || "");
  const p = await ctx.newPage(), errs = [], asked = [];
  p.on("pageerror", (e) => errs.push(e.message)); p.on("request", (r) => { if (r.resourceType() === "script" && /\/assets\//.test(r.url())) asked.push(r.url()); });
  await p.goto(base + "#th/map", { waitUntil: "load", timeout: 120000 });
  await p.waitForFunction(() => window.__asapMap && window.OSAP_LITE && window.OSAP_UPDATE, null, { timeout: 60000 }); await p.waitForTimeout(3000);
  return { ctx, p, errs, tiles, asked };
}
const names = (p) => p.evaluate(() => Object.keys(window).filter((k) => /^OSAP_|^__asap/.test(k)).sort());

const a = await open(single), b = await open(built);
{
  const na = await names(a.p), nb = await names(b.p);
  ok(na.length > 100 && na.join() === nb.join(), "the joined site starts the same features", { single: na.length, built: nb.length, missing: na.filter((x) => !nb.includes(x)), extra: nb.filter((x) => !na.includes(x)) });
  ok(b.errs.filter((e) => !a.errs.includes(e)).length === 0, "and raises no new error", b.errs);
  ok(b.asked.length < a.asked.length / 2, "with less than half the script requests", { single: a.asked.length, built: b.asked.length });
  ok(!(await b.p.evaluate(() => OSAP_LITE.on())), "a quick network leaves Light mode off");
}
await a.ctx.close();
/* one drag across the map: how many pictures were asked for before the button came up, and after */
async function drag(t) {
  await t.p.evaluate(() => { const T = window.OSAP_TODAY; if (T && T.isOpen && T.isOpen() && T.close) T.close(); __asapMap.setView([14, 101], 7, { animate: false }); }); await t.p.waitForTimeout(1500);
  const m = await t.p.locator("#map").boundingBox(), x = m.x + m.width * 0.8, y = m.y + m.height / 2; t.tiles.length = 0;
  await t.p.mouse.move(x, y); await t.p.mouse.down(); for (let i = 1; i <= 20; i++) { await t.p.mouse.move(x - i * 18, y); await t.p.waitForTimeout(40); }
  const during = t.tiles.length; await t.p.mouse.up(); await t.p.waitForTimeout(1500);
  return { during, after: t.tiles.length - during };
}
{
  const d = await drag(b); ok(d.during > 0, "without it, pictures are asked for all along a drag", d);
  await b.ctx.close();
  const c = await open(built, "on"), e = await drag(c);
  ok(e.during === 0 && e.after > 0, "with it, only once the map rests", e);
  const z = await c.p.evaluate(() => __asapMap.getZoom()); c.tiles.length = 0;
  { const m = await c.p.locator("#map").boundingBox(); await c.p.mouse.move(m.x + m.width / 2, m.y + m.height / 2); }
  for (let i = 0; i < 4; i++) { await c.p.mouse.wheel(0, -100); await c.p.waitForTimeout(80); }
  const mid = c.tiles.length; await c.p.waitForTimeout(1500);
  const lv = new Set(c.tiles.map((u) => u.match(/\/(\d+)\/\d+\/\d+/)[1]));
  ok(mid === 0 && (await c.p.evaluate(() => __asapMap.getZoom())) === z + 2 && lv.size === 1, "four wheel turns ask for the last level only", { from: z, to: await c.p.evaluate(() => __asapMap.getZoom()), sample: c.tiles[0], levels: [...lv], mid });
  await c.p.click("#tidy-set"); await c.p.waitForSelector('#tidy-pop [data-tset="lite:off"]');
  ok((await c.p.getAttribute('#tidy-pop [data-tset="lite:on"]', "aria-pressed")) === "true", "Settings shows it on");
  await c.p.click('#tidy-pop [data-tp="@speed"]'); await c.p.waitForSelector("#litedlg dl", { timeout: 15000 });
  const t = await c.p.innerText("#litedlg"); ok(/Wait for each file/.test(t) && /Graphics/.test(t) && !/undefined|NaN/.test(t), "the speed check shows its figures", t.replace(/\s+/g, " ").slice(0, 330));
  if (process.env.SHOT) await c.p.screenshot({ path: process.env.SHOT });
  await c.p.click("#litedlg button"); await c.p.click("#tidy-set"); await c.p.click('#tidy-pop [data-tset="lite:off"]');
  ok(!(await c.p.evaluate(() => OSAP_LITE.on() || document.documentElement.classList.contains("osap-lite"))) && (await c.p.evaluate(() => localStorage.getItem("osap-lite"))) === "off", "Off in Settings turns it off and is kept");
  await c.ctx.close();
}
{
  wait = 600; const s = await open(built); wait = 0;
  ok(await s.p.waitForFunction(() => OSAP_LITE.on() && OSAP_LITE.mode() === "auto", null, { timeout: 15000 }).then(() => true, () => false), "a network that holds every file 0.6 s turns it on by itself");
  ok(await s.p.evaluate(() => { const o = []; for (const m of [300, 200, 300, 460]) { OSAP_LITE.judge(m); o.push(OSAP_LITE.on()); } OSAP_LITE.set("off"); OSAP_LITE.judge(900); o.push(OSAP_LITE.on()); return o.join(); }) === "true,false,false,true,false", "between the two limits the last answer stands, and Off is never overruled");
  await s.ctx.close();
}
ok(/OSAP_LITE && OSAP_LITE\.on\(\)\) return; \(window\.requestIdleCallback \|\| setTimeout\)\(function \(\) \{ if \(r\.active\) r\.active\.postMessage\(/.test(await readFile("index.html", "utf8")), "the background offline copy is skipped in Light mode");
await browser.close(); await rm(dir, { recursive: true, force: true });
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
