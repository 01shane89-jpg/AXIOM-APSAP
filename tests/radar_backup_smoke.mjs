// Rain radar sources (assets/osap-weather.js NAT_RADAR, 2026-11-07): free and sold app both show the national weather-service
// radar networks, each only inside its own area, and never ask RainViewer (removed: not licensed for apps). The open-data
// panel's radar overlay uses the same layers (OSAP_WX.radarLayer). Every outside request is answered by the test. Writes nothing.
// Run from the repo root: node tests/radar_backup_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd(), SOLD_JS = readFileSync("assets/osap-sold.js", "utf8");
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
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const JMAT = [{ basetime: "20261107144500", validtime: "20261107144500", elements: ["hrpns", "hrpns_nd"] }];
const NAT = /geo\.weather\.gc\.ca|nowcoast\.noaa\.gov\/geoserver\/observations\/weather_radar|maps\.dwd\.de|openwms\.fmi\.fi|geoservices\.knmi\.nl|jma\.go\.jp\/bosai\/jmatile\/data\/nowc\/\d/;

async function run(sold, alt, view) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1300, height: 850 } });
  const rv = [], nat = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const url = r.request().url(), h = new URL(url).host;
    if (/rainviewer\.com/.test(h)) { rv.push(url); return r.abort(); }
    if (/targetTimes_N1\.json$/.test(url)) return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(JMAT) });
    if (NAT.test(url)) nat.push(url);
    if (/\.png|GetMap|request=GetMap/i.test(url)) return r.fulfill({ status: 200, contentType: "image/png", body: PNG });
    return r.abort();
  });
  const js = SOLD_JS.replace("window.OSAP_SOLD = false;", "window.OSAP_SOLD = " + sold + ";");
  await ctx.route("**/assets/osap-sold.js", (r) => r.fulfill({ contentType: "text/javascript", body: js }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_WX && window.__asapMap, null, { timeout: 60000 });
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
  await p.evaluate((v) => window.__asapMap.setView(v[0], v[1], { animate: false }), view);
  await p.click('[data-atk="weather"]');
  await p.waitForSelector('#ml-wx input[data-wxl="radar"]', { state: "attached", timeout: 30000 });
  await p.evaluate(() => { const c = document.querySelector('#ml-wx input[data-wxl="radar"]'); if (!c.checked) c.click(); });
  await p.waitForFunction(() => /National radar/.test((document.getElementById("wxn-radar") || {}).textContent || ""), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(2500);
  const note = await p.evaluate(() => (document.getElementById("wxn-radar") || {}).textContent || "");
  const lic = await p.evaluate(() => { const r = document.querySelector('[data-wxrow="radar"] .wxlic'); return r ? r.textContent : ""; });
  const leg = () => p.evaluate(() => (document.querySelector(".wxlegend") || {}).textContent || "");
  const far = { leg: await leg(), nat: nat.length };
  if (alt) {
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
    /* moved to a covered area and back: the note follows the map */
    await p.evaluate(() => window.__asapMap.setView([39, -95], 5, { animate: false })); await p.waitForTimeout(300); far.us = await leg();
    await p.evaluate((v) => window.__asapMap.setView(v[0], v[1], { animate: false }), view); await p.waitForTimeout(300);
    await p.evaluate(() => document.querySelector('.wxlegend [data-wxalt="sprecip"]').click()); await p.waitForTimeout(500);
    far.sat = await p.evaluate(() => document.querySelector('#ml-wx input[data-wxl="sprecip"]').checked);
    await p.evaluate(() => document.getElementById("wx-play").click()); await p.waitForTimeout(500);
    far.play = await p.evaluate(() => ({ rain: document.querySelector('#ml-wx input[data-wxl="rain"]').checked, on: document.getElementById("wx-play").getAttribute("aria-pressed") }));
    far.left = await p.evaluate(() => document.querySelectorAll(".wxlegend [data-wxalt]").length);
  }
  await ctx.close();
  return { rv, nat, note, lic, errors, far };
}

const US = [[39, -95], 5], DE = [[51, 10], 6], JP = [[36, 138], 6];
const a = await run(false, false, US);
ok(a.rv.length === 0, "free app: RainViewer never asked (" + a.rv.length + ")");
ok(a.nat.some((u) => /geo\.weather\.gc\.ca/.test(u)) && /National radar networks/.test(a.note), "free app over North America: ECCC GeoMet radar drawn (" + a.note + ")");
ok(!a.nat.some((u) => /maps\.dwd\.de|openwms\.fmi\.fi|knmi|jmatile/.test(u)), "free app over North America: networks elsewhere are not asked outside their area");
ok(/ECCC/.test(a.lic) && !/RainViewer/.test(a.lic), "licence line names the national networks (" + a.lic + ")");
const b = await run(false, false, DE);
ok(b.nat.some((u) => /maps\.dwd\.de/.test(u)) && b.nat.some((u) => /knmi/.test(u)), "free app over Germany: DWD and KNMI radar asked");
const c = await run(true, false, US);
ok(c.rv.length === 0 && c.nat.some((u) => /geo\.weather\.gc\.ca/.test(u)), "sold app: same national networks, no RainViewer (" + c.rv.length + ")");
const d = await run(true, false, JP);
ok(d.nat.some((u) => /jmatile\/data\/nowc\/20261107144500\/none\/20261107144500\/surf\/hrpns\//.test(u)), "sold app over Japan: JMA nowcast tiles of the newest base time asked (" + d.nat.length + ")");
// QA note 28 Dec 2026, Ecuador: "rain radar is not working. nothing shows on the map and the weather model plays nothing"
const e = await run(false, true, [[-1.5, -78.5], 7]);
ok(!e.far.nat && /No national ground radar covers this part of the map/.test(e.note) && /No national ground radar/.test(e.far.leg), "over Ecuador: the row and the legend say no radar covers it (" + e.note + ")");
ok(!/No national ground radar/.test(a.note + a.far.leg) && !/No national ground radar/.test(e.far.us), "over North America: no such note, and it goes when the map moves there");
ok(e.far.sat, "its button turns on the satellite rain estimate");
ok(e.far.play.rain && e.far.play.on === "true" && e.far.left === 0, "Play with no model layer on turns on the rain forecast and plays it " + JSON.stringify(e.far.play));
ok(![a, b, c, d, e].some((x) => x.errors.length), "no page errors " + [a, b, c, d, e].flatMap((x) => x.errors).slice(0, 2).join(" | "));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
