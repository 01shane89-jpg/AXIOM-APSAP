// Headless check of shipping chokepoints against last year (assets/osap-choke.js): the switch sits in Map overlays > Ships with
// its AIS caveat and NC credit; nothing is fetched while off; data/live/choke/index.json (the committed file) draws one marker
// per chokepoint; a pop-up gives the last 7 days against the base year, a sparkline, the AIS caveat and the source; the World
// Bank price table shows with its CC BY credit and no cause; a list row moves the map; a missing file is reported; phone fit.
// Run from the repo root: node tests/choke_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);



import fs from "node:fs";
// The committed file depends on the build: the sold version (OSAP_COMMERCIAL) carries no PortWatch ship counts. So the drawing
// checks use a made-up file (fixture numbers, not PortWatch's) with the committed World Bank prices, and a second file with
// no PortWatch block checks the sold version.
const LIVE = JSON.parse(fs.readFileSync("data/live/choke/index.json", "utf8"));
const wk = (a, b) => Array.from({ length: 48 }, (_, i) => +(i < 40 ? a + (i % 5) : b + (i % 3)).toFixed(1));
const row = (id, name, lat, lon, avg7, v, chgBase, tanker7) => ({ id, name, lat, lon, last: "2026-11-29", avg7, prev28: avg7 + 1, yago28: v, base: { label: "2025 average", year: 2025, v }, chg28: -10, chgYago: chgBase, chgBase, tanker7, tankerBase: Math.round(v / 2), weeks: wk(v, avg7), weekEnd: "2026-11-29", s: "portwatch" });
const PW = { ok: true, read: "2026-12-03T04:52Z", latest: "2026-11-29", rows: 12000, name: "IMF PortWatch, daily transit calls", url: "https://portwatch.imf.org/pages/port-monitor",
  lic: "IMF PortWatch (IMF copyright and usage terms, imf.org/external/terms.htm); attribution, not yet cleared for commercial reuse", nc: true };
const FILE = { schema: "osap-choke/1", asof: new Date().toISOString().slice(0, 19) + "Z", rules: "choke-v1", built: new Date().toISOString().slice(0, 16) + "Z",
  sources: { portwatch: PW, pinksheet: LIVE.sources.pinksheet }, prices: LIVE.prices,
  choke: [row("chokepoint6", "Strait of Hormuz", 26.29685349, 56.85984844, 1.7, 85.5, -98, 0.4), row("chokepoint28", "Kerch Strait", 45.267, 36.544, 0.4, 13.8, -97, 0.4),
    row("chokepoint4", "Bab el-Mandeb Strait", 12.788, 43.349, 26, 36, -28, 8), row("chokepoint1", "Suez Canal", 30.59, 32.44, 45, 41, 10, 12),
    Object.assign(row("chokepoint20", "Torres Strait", -10.6, 142.2, 7.3, 9, null, 1.1), { base: null, chgBase: null, tankerBase: null })] };
const SOLD = { schema: "osap-choke/1", asof: FILE.asof, rules: "choke-v1", built: FILE.built, sources: { pinksheet: LIVE.sources.pinksheet }, prices: LIVE.prices, choke: [] };
async function open(opts, mode = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  const errors = [], got = [];
  await ctx.route(/data\/live\/choke\/index\.json/, (r) => { got.push("choke"); return mode.down ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mode.file || FILE) }); });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_CHOKE && document.getElementById("ml-choke"), null, { timeout: 60000 });
  await p.waitForTimeout(2000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors, got };
}
const om = (p) => p.evaluate(() => window.OSAP_ATAK.overlays("overlays"));
const txt = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const hz = FILE.choke.find((c) => c.name === "Strait of Hormuz");
{
  const { ctx, p, errors, got } = await open({ viewport: { width: 1360, height: 860 } });
  await om(p); await p.waitForTimeout(400);
  ok(await shown(p, '#atk-om #ml-sea #ml-choke input[data-choke="on"]'), "desktop: switch in Overlays > Ships");
  const intro = await p.evaluate(() => document.getElementById("ml-choke").textContent);
  ok(/Shipping chokepoints: traffic against last year/.test(intro) && /transponder off is not counted/.test(intro) && /NC/.test(intro), "desktop: row, AIS caveat and NC credit");
  ok(got.length === 0, "desktop: nothing fetched while off");
  await p.check('#ml-choke input[data-choke="on"]'); await p.waitForTimeout(1500);
  const n = await p.evaluate(() => window.OSAP_CHOKE.layer().getLayers().length);
  ok(got.includes("choke") && n === FILE.choke.length, "desktop: one marker per chokepoint (" + n + ")");
  const pop = txt(await p.evaluate(() => { const l = window.OSAP_CHOKE.layer().getLayers().find((x) => x.choke === "chokepoint6"); const c = l.getPopup().getContent(); return typeof c === "function" ? c(l) : c; }));
  ok(new RegExp("Strait of Hormuz " + hz.avg7 + " tracked ships a day").test(pop) && new RegExp(String(hz.chgBase) + "% against the " + hz.base.label).test(pop), "desktop: Hormuz pop-up against the base year (" + pop.slice(0, 140) + ")");
  ok(/transponder off is not counted/.test(pop) && /IMF PortWatch/.test(pop) && /NC/.test(pop) && /Same 4 weeks a year before/.test(pop), "desktop: pop-up caveat, source, comparisons");
  ok(await p.evaluate(() => { const l = window.OSAP_CHOKE.layer().getLayers().find((x) => x.choke === "chokepoint6"); const c = l.getPopup().getContent(); return /<svg class="ckspark"/.test(c) && /<polyline/.test(c); }), "desktop: pop-up has a sparkline");
  const pr = await p.evaluate(() => document.getElementById("ck-prices").textContent);
  ok(/World prices/.test(pr) && /Crude oil, Brent/.test(pr) && /Urea/.test(pr) && /does not say what caused/.test(pr) && /CC BY 4.0/.test(pr), "desktop: price table with credit and no cause");
  const st = await p.evaluate(() => document.getElementById("ck-st").textContent);
  ok(/Ship counts to \d{4}-\d{2}-\d{2}/.test(st), "desktop: status names the latest day: " + st);
  ok(await p.evaluate(() => document.querySelectorAll("#ck-list [data-ckgo]").length >= 3), "desktop: list of the biggest falls");
  await p.evaluate(() => window.__asapMap.setView([0, 0], 3, { animate: false }));
  const first = FILE.choke.find((c) => c.chgBase != null);
  await p.click("#ck-list [data-ckgo]"); await p.waitForTimeout(600);
  ok(await p.evaluate((f) => { const c = window.__asapMap.getCenter(); return Math.abs(c.lat - f.lat) < 0.5 && Math.abs(c.lng - f.lon) < 0.5; }, first), "desktop: a list row takes the map to " + first.name);
  if (OUT) await p.screenshot({ path: OUT + "/choke-desktop.png" });
  await p.uncheck('#ml-choke input[data-choke="on"]'); await p.waitForTimeout(300);
  ok(!(await p.evaluate(() => window.__asapMap.hasLayer(window.OSAP_CHOKE.layer()))), "desktop: switching off removes the layer");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, { down: true });
  await om(p); await p.check('#ml-choke input[data-choke="on"]'); await p.waitForTimeout(1200);
  const st = await p.evaluate(() => document.getElementById("ck-st").textContent);
  ok(/Could not load: not published yet/.test(st), "down: says it could not load: " + st);
  ok(errors.length === 0, "down: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  // sold version: no PortWatch block, no rows; the switch still gives the World Bank prices and says ship counts are not in it
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, { file: SOLD });
  await om(p); await p.check('#ml-choke input[data-choke="on"]'); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => window.OSAP_CHOKE.layer().getLayers().length) === 0, "sold: no chokepoint markers");
  const st = await p.evaluate(() => document.getElementById("ck-st").textContent);
  ok(/Ship counts are not part of this version/.test(st), "sold: status says ship counts are not in this version: " + st);
  const all = await p.evaluate(() => { const d = document.getElementById("ml-choke"); return [...d.querySelectorAll("*")].filter((e) => !e.closest("[hidden]")).map((e) => e.childNodes).flatMap((n) => [...n]).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" "); });
  ok(!/PortWatch|transponder|Tracked ships/.test(all), "sold: no PortWatch credit or ship-count wording shows");
  ok(await p.evaluate(() => document.querySelectorAll("#ck-list [data-ckgo]").length) === 0, "sold: no list of falls");
  const pr = await p.evaluate(() => document.getElementById("ck-prices").textContent);
  ok(/World prices/.test(pr) && /CC BY 4.0/.test(pr), "sold: price table with its CC BY credit");
  ok(errors.length === 0, "sold: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await om(p); await p.waitForTimeout(400);
  await p.check('#ml-choke input[data-choke="on"]'); await p.waitForTimeout(1500);
  const b = await p.evaluate(() => { const e = document.querySelector("#ck-list [data-ckgo]"), r = e.getBoundingClientRect(), t = document.querySelector("#ck-prices table").getBoundingClientRect(); return { h: r.height, inside: r.right <= innerWidth + 1, table: t.right <= innerWidth + 1 }; });
  ok(b.h >= 44 && b.inside && b.table, "phone: list rows 44px+ and the price table inside the screen " + JSON.stringify(b));
  if (OUT) { await p.evaluate(() => document.getElementById("ck-prices").scrollIntoView()); await p.screenshot({ path: OUT + "/choke-phone.png" }); }
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
