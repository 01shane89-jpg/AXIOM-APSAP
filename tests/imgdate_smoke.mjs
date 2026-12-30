// Headless check of the imagery date in the readout strip (assets/osap-imgdate.js, owner 13 Dec 2026: "on the bottom of each map i
// want the date the imagery is current"): a map that is not a picture shows no imagery item; Satellite (Esri World Imagery) shows
// the capture date and source of the picture under the centre at street zoom, from a stand-in for Esri's metadata service, and says
// "date not published" for the dateless mosaic at low zoom; the answer is cached for the same place and zoom; Esri unreachable is
// said plainly; Daily satellite shows yesterday's UTC date; Satellite, second look reads Esri Clarity's own metadata; printed maps
// get the same line through OSAP_IMGDATE.svgLine/fill (Esri, Clarity, Sentinel-2 vintage; none on street maps); on a phone the date shows without the source. Other hosts are blocked.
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
/* Esri's World Imagery (Clarity) metadata answer, as it came for Bangkok on 7 Nov 2026 */
const CL = { results: [{ layerId: 6, attributes: { SRC_DATE: "20171029", SRC_RES: "0.31", SRC_DESC: "WV03_VNIR", MinMapLevel: "16", MaxMapLevel: "17", NICE_NAME: "Metro", DrawOrder: "80", NICE_DESC: "DigitalGlobe" } }] };
let calls = 0, esriDown = false, paidCalls = [], paidNo = false;
const SOLD_JS = (await readFile("assets/osap-sold.js", "utf8")).replace("window.OSAP_SOLD = false;", "window.OSAP_SOLD = true;").replace("window.OSAP_SOLD_HOSTS = {};", 'window.OSAP_SOLD_HOSTS = {"esriKey":"TESTKEY0123456789012345"};');

async function open(vp) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url();
    if (/services\.arcgisonline\.com\/arcgis\/rest\/services\/World_Imagery\/MapServer\/identify/.test(u)) { calls++; return esriDown ? r.fulfill({ status: 503, body: "" }) : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ID) }); }
    if (/metadata\.maptiles\.arcgis\.com\/arcgis\/rest\/services\/World_Imagery_Clarity_Metadata\/MapServer\/identify/.test(u)) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(CL) });
    if (/ibasemaps-api\.arcgis\.com\/arcgis\/rest\/services\/World_Imagery\/MapServer\/identify/.test(u)) { paidCalls.push({ u, ref: r.request().headers().referer || "" }); return r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(paidNo ? { error: { code: 403, message: "Forbidden" } } : ID) }); }
    return r.abort();
  });
  if (vp.sold) await ctx.route(/\/assets\/osap-sold\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: SOLD_JS }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_BASEMAP && window.OSAP_IMGDATE && document.getElementById("atk-bar"), null, { timeout: 60000 }); await p.waitForTimeout(2000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
  return { ctx, p, errors };
}
/* the same line in the corner of the map: its words, its link, and whether it is on screen with nothing over it */
const chip = (p) => p.evaluate(() => { const e = document.querySelector("#map .osap-imgchip"); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return { text: e.textContent, href: e.getAttribute("href") || "", top: [[r.left + 4, r.top + 4], [r.right - 4, r.bottom - 4]].every(([x, y]) => e.contains(document.elementFromPoint(x, y))), cut: e.scrollWidth > e.clientWidth + 1 }; });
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
  let ch = await chip(p);
  ok(ch && ch.text === "Imagery current to 05 Mar 2026 · Vantor" && ch.top && !ch.cut, "the same line stands whole in the corner of the map " + JSON.stringify(ch));
  ok(ch && /^https:\/\/livingatlas\.arcgis\.com\/wayback\/#mapCenter=100\.51100%2C13\.73100%2C15&mode=explore$/.test(ch.href), "and opens Esri's older pictures of the same spot");
  /* the middle of one of the 0.002 degree cells an answer is kept for */
  await p.evaluate(() => window.__asapMap.setView([13.7304, 100.5104], 15, { animate: false })); await p.waitForTimeout(1500);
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
  const gibs = []; p.on("request", (r) => { if (/gibs\.earthdata\.nasa\.gov.*TrueColor/.test(r.url())) gibs.push(r.url()); });
  await p.evaluate(() => window.OSAP_BASEMAP.set("daily")); await p.waitForTimeout(900);
  it = await item(p);
  const y = new Date(Date.now() - 864e5), want = String(y.getUTCDate()).padStart(2, "0") + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][y.getUTCMonth()] + " " + y.getUTCFullYear();
  ok(!((await chip(p)) || { href: "x" }).href, "Daily satellite has no link to Esri");
  ok(it && it.text === "Imagery current to " + want + " · NASA VIIRS", "Daily satellite: yesterday's UTC date (" + (it && it.text) + ")");
  ok(gibs.length > 0 && gibs.every((u) => u.includes("/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/" + y.toISOString().slice(0, 10) + "/")), "Daily satellite asks NASA for NOAA-20 tiles of that day (" + (gibs[0] || "none") + ")");
  const hasCl = await p.evaluate(() => window.OSAP_BASEMAP.list().some((x) => x.id === "clarity"));
  if (hasCl) {
    await p.evaluate(() => { window.OSAP_BASEMAP.set("clarity"); window.__asapMap.setView([13.7563, 100.5018], 17, { animate: false }); }); await p.waitForTimeout(1800);
    it = await item(p);
    ok(it && it.text === "Imagery current to 29 Oct 2017 · DigitalGlobe", "Satellite, second look: Esri Clarity's own capture date (" + (it && it.text) + ")");
  } else ok(true, "Clarity not offered in this build (skipped)");
  /* printed maps: the caption and the SVG line OSAP_IMGDATE.fill writes in before a print */
  const pr = await p.evaluate(async () => {
    const I = window.OSAP_IMGDATE, d = document.createElement("div");
    d.innerHTML = "<svg>" + I.svgLine("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", 13.731, 100.511, 16, 700, 460) +
      I.svgLine("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg", 13.7, 100.5, 12, 700, 460) +
      I.svgLine("https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", 13.7563, 100.5018, 17, 700, 460) +
      I.svgLine("https://tile.openstreetmap.org/{z}/{x}/{y}.png", 13.7, 100.5, 12, 700, 460) + "</svg>";
    await I.fill(d);
    return { t: Array.from(d.querySelectorAll("text")).map((t) => t.textContent), left: d.querySelectorAll("[data-imgdate]").length };
  });
  ok(pr.t[0] === "Imagery current to 05 Mar 2026 at the map centre (Vantor, Esri World Imagery)", "printed Esri map: capture date line (" + pr.t[0] + ")");
  ok(/^Imagery from 2016 \(Sentinel-2 cloudless mosaic; no date per place\)$/.test(pr.t[1]), "printed Sentinel-2 map: the 2016 vintage, labeled as one (" + pr.t[1] + ")");
  ok(/^Imagery current to 29 Oct 2017 .*Clarity/.test(pr.t[2]), "printed Clarity map: Clarity's date (" + pr.t[2] + ")");
  ok(pr.t.length === 3 && pr.left === 0, "a street map gets no imagery line, and every line is filled");
  await p.evaluate(() => window.OSAP_BASEMAP.set("streets")); await p.waitForTimeout(900);
  it = await item(p);
  ok((!it || it.hidden) && !(await chip(p)), "back on Streets the imagery line goes, in the strip and the corner");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open({ width: 390, height: 844, mobile: true });
  await p.evaluate(() => { window.OSAP_BASEMAP.set("sat"); window.__asapMap.setView([13.731, 100.511], 15, { animate: false }); }); await p.waitForTimeout(1800);
  const it = await item(p);
  ok(it && !it.hidden && /current to 05 Mar 2026/.test(it.text) && it.src === "none", "phone: the date shows, the source name is left out for room");
  const ch = await chip(p); ok(ch && ch.top && /05 Mar 2026/.test(ch.text), "phone: and in the corner of the map " + JSON.stringify(ch));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + "-phone.png" });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: the page does not scroll sideways");
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const free = calls, { ctx, p, errors } = await open({ width: 1300, height: 800, sold: true });
  await p.evaluate(() => { window.OSAP_BASEMAP.set("sat"); window.__asapMap.setView([13.731, 100.511], 15, { animate: false }); }); await p.waitForTimeout(1800);
  let ch = await chip(p);
  ok(ch && ch.text === "Imagery current to 05 Mar 2026 · Vantor" && !ch.cut, "paid version: the date shows too " + JSON.stringify(ch));
  ok(paidCalls.length && paidCalls.every((c) => /token=TESTKEY/.test(c.u) && c.ref.startsWith("http://127.0.0.1")) && calls === free, "asked of the paid service with its own key, never the public one");
  ok(!/TESTKEY/.test(ch.href + (await p.evaluate(() => document.querySelector("#map .osap-imgchip").title))), "the key is not in the line or its link");
  const pr = await p.evaluate(() => window.OSAP_IMGDATE.caption(window.OSAP_ESRI("World_Imagery"), 13.731, 100.511, 16));
  ok(pr === "Imagery current to 05 Mar 2026 at the map centre (Vantor, Esri World Imagery)", "paid version: printed maps carry it (" + pr + ")");
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + "-desk.png" });
  paidNo = true; await p.evaluate(() => window.__asapMap.setView([14.5, 101.2], 15, { animate: false })); await p.waitForTimeout(1800);
  ch = await chip(p);
  ok(ch && ch.text === "Imagery date not available · Esri" && /wayback/.test(ch.href), "a key that may not read dates: said plainly, with the link to Esri's page");
  ok(errors.length === 0, "paid version: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
