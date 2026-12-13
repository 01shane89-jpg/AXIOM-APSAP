// Headless check of the imagery date in the readout strip (assets/osap-imgdate.js, Shane 13 Dec 2026: "on the bottom of each map i
// want the date the imagery is current"): a map that is not a picture shows no imagery item; Satellite (Esri World Imagery) shows
// the capture date and source of the picture under the centre at street zoom, from a stand-in for Esri's metadata service, and says
// "date not published" for the dateless mosaic at low zoom; the answer is cached for the same place and zoom; Esri unreachable is
// said plainly; Daily satellite shows yesterday's UTC date; on a phone the date shows without the source. Other hosts are blocked.
// Run from the repo root: node tests/imgdate_smoke.mjs   (needs playwright + Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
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
/* Esri's World Imagery identify answer, as it came for Bangkok on 13 Dec 2026 (trimmed) */
const ID = { results: [
  { layerId: 1, attributes: { SOURCE: "Earthstar Geographics", SOURCE_INFO: "TerraColor NextGen", SRC_DATE2: "Null", SRC_DATE: "Null", "RESOLUTION (M)": "15", MinMapLevel: "0", MaxMapLevel: "11", DrawOrder: "70" } },
  { layerId: 0, attributes: { "DATE (YYYYMMDD)": "20260305", "RESOLUTION (M)": "0.5", SOURCE: "Vantor", SOURCE_INFO: "Vivid Advanced", SRC_DATE2: "3/5/2026", MinMapLevel: "12", MaxMapLevel: "19", DrawOrder: "80" } }] };
let calls = 0, esriDown = false;

async function open(vp) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url();
    if (/services\.arcgisonline\.com\/arcgis\/rest\/services\/World_Imagery\/MapServer\/identify/.test(u)) { calls++; return esriDown ? r.fulfill({ status: 503, body: "" }) : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ID) }); }
    return r.abort();
  });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_BASEMAP && window.OSAP_IMGDATE && document.getElementById("atk-bar"), null, { timeout: 60000 }); await p.waitForTimeout(2000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
  return { ctx, p, errors };
}
const item = (p) => p.evaluate(() => { const e = document.querySelector("#atk-bar .atk-img"); return e ? { hidden: e.hidden || e.getClientRects().length === 0, text: e.textContent.replace(/\s+/g, " ").trim(), src: getComputedStyle(e.querySelector(".atk-is")).display } : null; });

{
  const { ctx, p, errors } = await open({ width: 1400, height: 900 });
  await p.evaluate(() => window.OSAP_BASEMAP.set("gray")); await p.waitForTimeout(900);
  let it = await item(p);
  ok(!it || it.hidden, "a map that is not a picture (Gray) has no imagery item");
  const hasSat = await p.evaluate(() => window.OSAP_BASEMAP.list().some((x) => x.id === "sat" && /Esri/.test(x.note)));
  ok(hasSat, "Satellite is Esri World Imagery in this build");
  await p.evaluate(() => { window.OSAP_BASEMAP.set("sat"); window.__asapMap.setView([13.731, 100.511], 15, { animate: false }); }); await p.waitForTimeout(1800);
  it = await item(p);
  ok(it && !it.hidden && it.text === "Imagery current to 05 Mar 2026 · Vantor", "street zoom: the capture date and source of the picture at the centre (" + (it && it.text) + ")");
  const n0 = calls;
  await p.evaluate(() => window.__asapMap.panBy([2, 0], { animate: false })); await p.waitForTimeout(1500);
  ok(calls === n0, "the same place and zoom is not asked again (" + (calls - n0) + " more)");
  await p.evaluate(() => window.__asapMap.setView([13.75, 100.5], 8, { animate: false })); await p.waitForTimeout(1800);
  it = await item(p);
  ok(it && /^Imagery date not published · Earthstar Geographics$/.test(it.text), "low zoom: the dateless mosaic says so plainly (" + (it && it.text) + ")");
  esriDown = true;
  await p.evaluate(() => window.__asapMap.setView([14.5, 101.2], 15, { animate: false })); await p.waitForTimeout(1800);
  it = await item(p);
  ok(it && /^Imagery date not available · Esri$/.test(it.text), "Esri unreachable: said plainly (" + (it && it.text) + ")");
  esriDown = false;
  await p.evaluate(() => window.OSAP_BASEMAP.set("daily")); await p.waitForTimeout(900);
  it = await item(p);
  const y = new Date(Date.now() - 864e5), want = String(y.getUTCDate()).padStart(2, "0") + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][y.getUTCMonth()] + " " + y.getUTCFullYear();
  ok(it && it.text === "Imagery current to " + want + " · NASA MODIS", "Daily satellite: yesterday's UTC date (" + (it && it.text) + ")");
  await p.evaluate(() => window.OSAP_BASEMAP.set("streets")); await p.waitForTimeout(900);
  it = await item(p);
  ok(!it || it.hidden, "back on Streets the imagery item goes");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open({ width: 390, height: 844, mobile: true });
  await p.evaluate(() => { window.OSAP_BASEMAP.set("sat"); window.__asapMap.setView([13.731, 100.511], 15, { animate: false }); }); await p.waitForTimeout(1800);
  const it = await item(p);
  ok(it && !it.hidden && /current to 05 Mar 2026/.test(it.text) && it.src === "none", "phone: the date shows, the source name is left out for room");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: the page does not scroll sideways");
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
