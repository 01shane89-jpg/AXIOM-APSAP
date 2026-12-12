// Headless check of Radar and change alerts in Satellite before/after (assets/osap-satradar.js, 4 Dec 2026): the section lists
// Sentinel-1 days from NASA CMR, leaves out a day GIBS has not drawn, picks Before on the same orbit track as After, stitches GIBS
// tiles onto both pictures, lays a day on the map and takes it off again on close; NISAR and change alerts switch in, the change
// alert legend shows; a report's "See this place from space" picks round the report's day; a CMR failure leaves the Sentinel-2
// part working; no address the page asks carries an Earthdata token. CMR, GIBS and Earth Search are answered here by made-up
// data (no network). Run from the repo root: node tests/satradar_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { deflateSync } from "node:zlib";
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

// a solid 256 x 256 PNG
function crc(b) { let c, k, t = []; for (let n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); }
function png(rgb) {
  const w = 256, row = Buffer.alloc(1 + w * 3); for (let i = 0; i < w; i++) { row[1 + i * 3] = rgb[0]; row[2 + i * 3] = rgb[1]; row[3 + i * 3] = rgb[2]; }
  const raw = Buffer.concat(Array(w).fill(row)), ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(w, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
// a clear 256 x 256 PNG: what GIBS sends where it has no data
function pngClear() {
  const w = 256, row = Buffer.alloc(1 + w * 4), raw = Buffer.concat(Array(w).fill(row)), ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(w, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
// NISAR 5 Nov: a listed day whose passes miss the box (all tiles clear). Change alerts 20 Nov: the first tile fails once.
const CLEAR = new Set(["NISAR_L2_Geocoded_Polarimetric_Covariance 2026-11-05"]);
let failOnce = "OPERA_L3_DIST-ALERT-HLS_Color_Index 2026-11-20";
// one color per day so the pictures show which day was drawn
const COL = { "2026-11-30": [200, 40, 40], "2026-11-24": [40, 200, 40], "2026-11-26": [40, 40, 200], "2026-11-14": [200, 200, 40], "2026-11-17": [90, 90, 220], "2026-12-01": [224, 27, 7], "2026-11-20": [222, 224, 67] };
const iso = (s) => s + "T23:08:52.000Z";
const CMR = {
  "OPERA_L2_RTC-S1_V1": [["OPERA_L2_RTC-S1_T062-132018-IW2_x", "2026-11-30"], ["OPERA_L2_RTC-S1_T062-132019-IW2_x", "2026-11-29"], ["OPERA_L2_RTC-S1_T172-367372-IW2_x", "2026-11-26"], ["OPERA_L2_RTC-S1_T062-132018-IW2_y", "2026-11-24"], ["OPERA_L2_RTC-S1_T172-367372-IW2_y", "2026-11-14"]],
  "NISAR_L2_GCOV_V1": [["NISAR_L2_PR_GCOV_036_004_D_082_4005_DHDH_A_x", "2026-11-17"], ["NISAR_L2_PR_GCOV_035_004_D_082_4005_DHDH_A_x", "2026-11-05"]],
  "OPERA_L3_DIST-ALERT-HLS_V1": [["OPERA_L3_DIST-ALERT-HLS_T47PPR_a", "2026-12-01"], ["OPERA_L3_DIST-ALERT-HLS_T47PPR_b", "2026-11-20"]],
  "OPERA_L3_DSWX-S1_V1": [["OPERA_L3_DSWx-S1_T47PPR_a", "2026-11-30"], ["OPERA_L3_DSWx-S1_T47PPR_b", "2026-11-24"]],
  "OPERA_L3_DSWX-HLS_V1": [["OPERA_L3_DSWx-HLS_T47PPR_a", "2026-12-01"]],
};
const DOMAIN = "<Domains><DimensionDomain><ows:Identifier>time</ows:Identifier><Domain>2026-09-01/2026-11-28/P1D,2026-11-30/2026-12-02/P1D</Domain></DimensionDomain></Domains>";
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
let log = { cmr: [], tiles: [], all: [] }, cmrFail = false;
async function context(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", timezoneId: "Asia/Bangkok", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url(); log.all.push(u);
    const cors = { "access-control-allow-origin": "*" };
    if (u.startsWith("https://cmr.earthdata.nasa.gov/search/granules.json?")) {
      log.cmr.push(u);
      if (cmrFail) return r.fulfill({ status: 500, headers: cors, body: "" });
      const sn = new URL(u).searchParams.get("short_name");
      return r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ feed: { entry: (CMR[sn] || []).map(([t, d]) => ({ title: t, time_start: iso(d) })) } }) });
    }
    if (/^https:\/\/gibs\.earthdata\.nasa\.gov\/wmts\/epsg3857\/best\/1\.0\.0\/.*\/all\//.test(u)) return r.fulfill({ status: 200, contentType: "text/xml", headers: cors, body: DOMAIN });
    const m = /^https:\/\/gibs\.earthdata\.nasa\.gov\/wmts\/epsg3857\/best\/([^/]+)\/default\/(\d{4}-\d\d-\d\d)\//.exec(u);
    if (m && failOnce === m[1] + " " + m[2]) { failOnce = ""; log.tiles.push(m[1] + " " + m[2] + " failed"); return r.fulfill({ status: 503, headers: cors, body: "" }); }
    if (m && CLEAR.has(m[1] + " " + m[2])) { log.tiles.push(m[1] + " " + m[2]); return r.fulfill({ status: 200, contentType: "image/png", headers: cors, body: pngClear() }); }
    if (m) { log.tiles.push(m[1] + " " + m[2]); return r.fulfill({ status: 200, contentType: "image/png", headers: cors, body: png(COL[m[2]] || [128, 128, 128]) }); }
    if (/^https:\/\/earth-search\.aws\.element84\.com\/v1\/search\?/.test(u)) return r.fulfill({ status: 200, contentType: "application/geo+json", headers: cors, body: JSON.stringify({ type: "FeatureCollection", features: [], links: [] }) });
    return r.abort();
  });
  return ctx;
}
async function open(ctx) {
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_SAT && window.OSAP_SATRADAR && window.TSAP.records && window.TSAP.records.length > 0, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); }); await p.waitForTimeout(300);
  return { p, errors };
}
const mid = (p, k) => p.evaluate((k) => { const c = document.querySelector('#satrad [data-satrpic="' + k + '"] canvas'); if (!c) return null; const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return [d[0], d[1], d[2]]; }, k);
const near = (a, b) => !!a && b.every((v, i) => Math.abs(a[i] - v) <= 3);
const two = (p) => p.waitForFunction(() => document.querySelectorAll("#satrad figure canvas").length === 2, null, { timeout: 20000 }).catch(() => {});

// ---------- desktop: a drawn area ----------
{
  const ctx = await context({ viewport: { width: 1360, height: 860 } });
  const { p, errors } = await open(ctx);
  await p.evaluate(() => { localStorage.removeItem("osap-satradar"); window.TSAP.areaApi.setArea([[13.71, 100.46], [13.79, 100.46], [13.79, 100.54], [13.71, 100.54]]); window.__asapMap.setView([13.75, 100.5], 12, { animate: false }); window.OSAP_SAT.mode("side"); window.OSAP_SAT.open(); });
  await p.waitForFunction(() => window.OSAP_SATRADAR.state().rows.length > 0, null, { timeout: 20000 }).catch(() => {});
  let st = await p.evaluate(() => window.OSAP_SATRADAR.state());
  ok(/Radar and change alerts/.test(await p.textContent("#satrad")) && st.src === "s1", "the section sits in Satellite before/after, Sentinel-1 radar first");
  ok(JSON.stringify(st.rows) === JSON.stringify(["2026-11-30", "2026-11-26", "2026-11-24", "2026-11-14"]) && st.hidden === 1, "days from CMR; 29 Nov (not in GIBS yet) left out and said so: " + st.rows.join(","));
  ok(/not drawn yet/.test(await p.textContent("#satrad")), "the window says a listed day is not drawn yet");
  ok(st.after === "2026-11-30" && st.before === "2026-11-24", "After newest, Before on the same track (T062): " + st.before + " / " + st.after);
  ok(/same orbit track/.test(await p.textContent("#satrad")), "the window says both days share a track");
  await two(p);
  ok(near(await mid(p, "after"), COL["2026-11-30"]) && near(await mid(p, "before"), COL["2026-11-24"]), "both pictures stitched from the GIBS tiles of their own day");
  ok(log.tiles.some((t) => /^OPERA_L2_Radiometric_Terrain_Corrected_SAR_Sentinel-1 2026-11-30$/.test(t)) && !log.tiles.some((t) => /^(NISAR_|OPERA_L3_)/.test(t)), "Sentinel-1 tiles asked; NISAR and change alert tiles not asked until picked");
  ok(/Copernicus Sentinel data/.test(await p.textContent("#satrad")) && /OPERA/.test(await p.textContent("#satrad")), "credits OPERA and Copernicus");
  // a different track
  await p.click('#satrad [data-satr-pick="before"][data-day="2026-11-26"]');
  await p.waitForFunction(() => window.OSAP_SATRADAR.state().before === "2026-11-26", null, { timeout: 5000 }).catch(() => {});
  ok(/different orbit tracks/.test(await p.textContent("#satrad")), "a Before on another track gets the look-angle warning");
  await p.waitForFunction(() => { const c = document.querySelector('#satrad [data-satrpic="before"] canvas'); if (!c) return false; const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return d[2] > 150; }, null, { timeout: 10000 }).catch(() => {});
  ok(near(await mid(p, "before"), COL["2026-11-26"]), "picking a day redraws that picture");
  // on the map
  log.tiles = [];
  await p.click('#satrad [data-satr-map="after"]'); await p.waitForTimeout(1500);
  ok((await p.evaluate(() => window.OSAP_SATRADAR.state().onMap)) === "after" && await p.evaluate(() => document.querySelectorAll(".leaflet-satrpane-pane img.osap-satr, .leaflet-satrpane-pane .osap-satr img").length > 0), "After laid on the map");
  ok(log.tiles.some((t) => t === "OPERA_L2_Radiometric_Terrain_Corrected_SAR_Sentinel-1 2026-11-30"), "map tiles are the After day's");
  // drawn above the Sentinel-2 before/after pictures, not hidden under them (Shane 7 Dec: "the map didnt change")
  ok(await p.evaluate(() => { const m = window.__asapMap, r = +m.getPane("satrpane").style.zIndex, s2 = m.getPane("satpane") ? +m.getPane("satpane").style.zIndex : 0; return r > s2; }), "the radar picture sits above the Sentinel-2 swipe");
  ok(await p.evaluate(() => { const r = document.querySelector("#satrad .satrmap"), pics = document.querySelector("#satrad .pics"); return !!(r && pics && (r.compareDocumentPosition(pics) & Node.DOCUMENT_POSITION_FOLLOWING)); }), "Show on the map sits above the two pictures, near the source picker");
  // NISAR, change alerts
  await p.selectOption("#satrad select[data-satr=src]", "nisar");
  await p.waitForFunction(() => window.OSAP_SATRADAR.state().src === "nisar" && window.OSAP_SATRADAR.state().rows.length === 2, null, { timeout: 10000 }).catch(() => {});
  st = await p.evaluate(() => window.OSAP_SATRADAR.state());
  ok(st.after === "2026-11-17" && st.before === "2026-11-05" && st.onMap === "", "NISAR: its own days; switching source takes the map layer off");
  ok(await p.evaluate(() => !document.querySelector(".leaflet-satrpane-pane .osap-satr")), "no radar layer left on the map after the switch");
  await two(p);
  await p.waitForFunction(() => /no data for this box/.test((document.querySelector('#satrad [data-satrpic="before"] figcaption') || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
  const nd = await p.evaluate(() => ({ info: window.OSAP_SATRADAR.state().picInfo, cap: document.querySelector('#satrad [data-satrpic="before"] figcaption').textContent, capA: document.querySelector('#satrad [data-satrpic="after"] figcaption').textContent }));
  ok(nd.info["nisar:2026-11-05"] && nd.info["nisar:2026-11-05"].cover === 0 && /NASA has no data for this box on this day/.test(nd.cap) && /not water or land/.test(nd.cap), "a listed day with no data in the box says so, not a dark square that reads as no water: " + JSON.stringify(nd.info));
  ok(!/no data|did not load/.test(nd.capA), "a full picture carries no note");
  if (OUT) await (await p.$("#satrad .pics")).screenshot({ path: OUT + "/satradar-nodata.png" });
  const hatchPx = await mid(p, "before");
  ok(hatchPx && (near(hatchPx, [58, 58, 58]) || near(hatchPx, [92, 92, 92])), "the empty picture is hatched grey " + JSON.stringify(hatchPx));
  await p.selectOption("#satrad select[data-satr=src]", "dist");
  await p.waitForFunction(() => window.OSAP_SATRADAR.state().src === "dist" && window.OSAP_SATRADAR.state().rows.length === 2, null, { timeout: 10000 }).catch(() => {});
  await two(p);
  ok(near(await mid(p, "after"), COL["2026-12-01"]), "change alerts drawn from the DIST-ALERT tiles");
  await p.waitForFunction(() => /did not load/.test((document.querySelector('#satrad [data-satrpic="before"] figcaption') || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
  ok(/1 of \d+ map tiles did not load/.test(await p.textContent('#satrad [data-satrpic="before"] figcaption')) && !/no NASA data/.test(await p.textContent('#satrad [data-satrpic="before"] figcaption')) && !!(await p.$('#satrad [data-satrpic="before"] [data-satr-retry]')), "a tile that failed is counted, with Retry, and not called no data");
  if (OUT) await (await p.$("#satrad .pics")).screenshot({ path: OUT + "/satradar-tilefail.png" });
  await p.click('#satrad [data-satrpic="before"] [data-satr-retry]');
  await p.waitForFunction(() => { const i = window.OSAP_SATRADAR.state().picInfo["dist:2026-11-20"]; return i && i.bad === 0; }, null, { timeout: 10000 }).catch(() => {});
  ok((await p.evaluate(() => window.OSAP_SATRADAR.state().picInfo["dist:2026-11-20"] || {})).bad === 0 && !/did not load/.test(await p.textContent('#satrad [data-satrpic="before"] figcaption')) && near(await mid(p, "before"), COL["2026-11-20"]), "Retry loads the missing tile and the note goes");
  const leg = await p.textContent("#satrad .satrleg");
  ok(/Confirmed, half or more lost/.test(leg) && /No change/.test(leg), "change alert legend in plain words");
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem("osap-satradar")).src) === "dist", "the source is kept in this browser");
  if (OUT) await p.screenshot({ path: OUT + "/satradar-dist.png" });
  await p.click('#satrad [data-satr-map="before"]'); await p.waitForTimeout(800);
  await p.evaluate(() => window.OSAP_SAT.close()); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !document.querySelector(".leaflet-satrpane-pane .osap-satr") && window.OSAP_SATRADAR.state().onMap === ""), "closing the window takes the layer off the map");
  ok(!log.all.some((u) => /token|bearer|authorization|urs\.earthdata/i.test(u)), "no Earthdata token or login in any address (" + log.all.length + " requests)");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- from a report ----------
{
  log = { cmr: [], tiles: [], all: [] };
  const ctx = await context({ viewport: { width: 1440, height: 900 } });
  const { p, errors } = await open(ctx);
  await p.evaluate(() => localStorage.removeItem("osap-satradar"));
  await p.evaluate(() => window.OSAP_SAT.openAt(13.75, 100.5, { when: "2026-11-25T08:00:00Z", title: "Fire at warehouse", text: "Fire at warehouse near the port" }));
  await p.waitForFunction(() => window.OSAP_SATRADAR.state().rows.length > 0, null, { timeout: 20000 }).catch(() => {});
  const st = await p.evaluate(() => window.OSAP_SATRADAR.state());
  ok(st.src === "s1" && st.after === "2026-11-26" && st.before === "2026-11-14", "report 25 Nov: After 26 Nov, Before 14 Nov on the same track: " + st.before + " / " + st.after);
  const q = new URL(log.cmr[0]).searchParams;
  ok(/^2026-09-26T/.test(q.get("temporal")) && /,2026-12-25T|,20\d\d-\d\d-\d\dT/.test(q.get("temporal")) && /^100\.46\d*,13\.71\d*,100\.53\d*,13\.78\d*$/.test(q.get("bounding_box")), "CMR asked for 60 days before to 30 after the report, over the 8 km box: " + q.get("temporal") + " " + q.get("bounding_box"));
  await p.click('#satba [data-sat="radar"]'); await p.waitForTimeout(900);
  ok(await p.evaluate(() => { const r = document.getElementById("satrad").getBoundingClientRect(); return r.top >= -2 && r.top < window.innerHeight; }), "the report box button jumps to the radar section");
  await p.evaluate(() => window.OSAP_SAT.close());
  await p.evaluate(() => window.OSAP_SAT.openAt(13.75, 100.5, { when: "2026-11-25T08:00:00Z", title: "Logging clears forest", text: "Illegal logging clears forest reserve" }));
  await p.waitForFunction(() => window.OSAP_SATRADAR.state().src === "dist" && window.OSAP_SATRADAR.state().rows.length > 0, null, { timeout: 20000 }).catch(() => {});
  ok((await p.evaluate(() => window.OSAP_SATRADAR.state().src)) === "dist" && /picked from the report's words/.test(await p.textContent("#satrad")), "logging report: change alerts picked from its words");
  await p.evaluate(() => window.OSAP_SAT.close());
  log.tiles = [];
  await p.evaluate(() => window.OSAP_SAT.openAt(13.75, 100.5, { when: "2026-11-25T08:00:00Z", title: "Flash floods", text: "Flash floods submerge villages after monsoon rain" }));
  await p.waitForFunction(() => window.OSAP_SATRADAR.state().src === "dswx-s1" && window.OSAP_SATRADAR.state().rows.length > 0, null, { timeout: 20000 }).catch(() => {});
  await two(p);
  const w = await p.evaluate(() => window.OSAP_SATRADAR.state());
  ok(w.src === "dswx-s1" && w.before === "2026-11-24" && w.after === "2026-11-30" && /Water and floods from radar picked from the report's words/.test(await p.textContent("#satrad")), "flood report: the radar water map, Before 24 Nov, After 30 Nov");
  ok(/Water under plants/.test(await p.textContent("#satrad .satrleg")) && log.tiles.some((t) => t === "OPERA_L3_Dynamic_Surface_Water_Extent-Sentinel-1 2026-11-30"), "water legend shown; water tiles of the After day drawn");
  await p.selectOption("#satrad select[data-satr=src]", "dswx-hls");
  await p.waitForFunction(() => window.OSAP_SATRADAR.state().src === "dswx-hls" && window.OSAP_SATRADAR.state().rows.length === 1, null, { timeout: 10000 }).catch(() => {});
  const hs = await p.evaluate(() => window.OSAP_SATRADAR.state());
  ok(hs.after === "2026-12-01" && hs.before === "" && /Cloud/.test(await p.textContent("#satrad .satrleg")) && /Landsat/.test(await p.textContent("#satrad")), "optical water map: one day, cloud in the legend, Landsat credited");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- phone, and NASA down ----------
{
  cmrFail = true; log = { cmr: [], tiles: [], all: [] };
  const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const { p, errors } = await open(ctx);
  await p.evaluate(() => { localStorage.removeItem("osap-satradar"); window.OSAP_SAT.openAt(13.75, 100.5, { when: "2026-11-25T08:00:00Z", title: "x", text: "x" }); });
  await p.waitForFunction(() => window.OSAP_SATRADAR.state().err, null, { timeout: 20000 }).catch(() => {});
  ok(/Could not list days/.test((await p.evaluate(() => window.OSAP_SATRADAR.state())).err) && /Sentinel-2 pictures above still work/.test(await p.textContent("#satrad")), "CMR down: a plain error in the section");
  ok(await p.evaluate(() => window.OSAP_SAT.isOpen() && /Passes over the area/.test(document.getElementById("satba").textContent)), "the Sentinel-2 part of the window still works");
  const wide = await p.evaluate(() => { const b = document.getElementById("satrad").getBoundingClientRect(); return b.right <= window.innerWidth + 1; });
  ok(wide, "the section fits the phone width");
  const small = await p.$$eval("#satrad select, #satrad button", (els) => els.filter((e) => e.getBoundingClientRect().height && e.getBoundingClientRect().height < 40).length);
  ok(small === 0, "phone: controls at least 40 px tall");
  if (OUT) await p.screenshot({ path: OUT + "/satradar-phone-err.png", fullPage: false });
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
