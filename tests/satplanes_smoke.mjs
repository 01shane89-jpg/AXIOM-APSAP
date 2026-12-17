// Headless check of Planes in the air (assets/osap-satplanes.js) in Satellite before/after: with an area drawn over the sea off
// Dubai, "Find planes in the After pass" reads the four 10 m bands (B02, B08, B03, B04) by byte ranges, runs the search in the
// worker, lists one possible aircraft with its line of travel and a speed range, draws an orange dot and line on the map, and the
// dot's pop-up shows the colour smear picture, says it is not identified and not checked against flight tracking, and names the
// rule set; an area over 30 km is refused with a reason; Clear takes the dots off; the window works on a phone. The bands are a
// real 96 x 96 px cut-out of S2B_40RCN_20261128_0_L2A (tests/fixtures/satplanes/dxb-sea, contains modified Copernicus Sentinel
// data 2026) written here as GeoTIFFs; Earth Search and the bucket are answered locally (no network).
// Landsat 8 and 9 (l89planes-v1): "List Landsat passes over the area" searches Planetary Computer's catalog, Search fetches the
// read token, checks the rule on the recorded aircraft (assets/osap-planes-proof.js) first, reads the seven 30 m bands by byte
// ranges and finds the A380 in a real 48 x 48 px cut-out of LC08_L2SP_162042_20261125_02_T1 (tests/fixtures/satplanes-landsat,
// Landsat data courtesy of the U.S. Geological Survey); with the recorded aircraft broken, nothing is searched and the window says
// why. Planetary Computer is answered locally too.
// Run from the repo root: node tests/satplanes_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
const req = createRequire(import.meta.url);
const G = req("../assets/vendor/geotiff-3.0.5.js"), PL = req("../assets/osap-planes-lib.js");
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const served = [];
const server = createServer(async (rq, res) => {
  const path = normalize(decodeURIComponent(new URL(rq.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  served.push(path);
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;

// the fixture as four 10 m UTM 40N GeoTIFFs (its place in the real tile: column 1838, row 0 of S2B_40RCN_20261128)
const FX = JSON.parse(readFileSync("tests/fixtures/satplanes/index.json", "utf8")).find((s) => s.name === "dxb-sea");
const raw = readFileSync("tests/fixtures/satplanes/dxb-sea.u16"), n = FX.w * FX.h;
const all = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const E0 = 313600 + FX.x0 * 10, N0 = 2832690 - FX.y0 * 10;
function tif16(a) {
  return Buffer.from(G.writeArrayBuffer(a, { width: FX.w, height: FX.h, BitsPerSample: [16], SamplesPerPixel: 1, SampleFormat: [1],
    ModelPixelScale: [10, 10, 0], ModelTiepoint: [0, 0, 0, E0, N0, 0], ProjectedCSTypeGeoKey: 32640, GTModelTypeGeoKey: 1, GTRasterTypeGeoKey: 1 }));
}
const BANDS = { "B02.tif": tif16(all.slice(0, n)), "B08.tif": tif16(all.slice(n, 2 * n)), "B03.tif": tif16(all.slice(2 * n, 3 * n)), "B04.tif": tif16(all.slice(3 * n, 4 * n)) };
const tci = new Uint8Array(n * 3).fill(20);
BANDS["TCI.tif"] = Buffer.from(G.writeArrayBuffer(tci, { width: FX.w, height: FX.h, BitsPerSample: [8, 8, 8], SamplesPerPixel: 3, PhotometricInterpretation: 2, PlanarConfiguration: 1,
  ModelPixelScale: [10, 10, 0], ModelTiepoint: [0, 0, 0, E0, N0, 0], ProjectedCSTypeGeoKey: 32640, GTModelTypeGeoKey: 1, GTRasterTypeGeoKey: 1 }));
// the detector strip map (granule_metadata.xml), served only for the phone run: a 23 x 23 viewing-angle grid over the cut-out
// where only strip 4 (even) sees, in the blue and red bands, so the page must take the reversed reading (direction s2dir-v1)
const GRIDROWS = Array.from({ length: 23 }, () => "<VALUES>" + Array(23).fill("5.1").join(" ") + "</VALUES>").join("");
const GMXML = `<Geoposition resolution="10"><ULX>${E0 - 55000}</ULX><ULY>${N0 + 55000}</ULY></Geoposition>` + [1, 3].map((b) =>
  `<Viewing_Incidence_Angles_Grids bandId="${b}" detectorId="4"><Zenith><COL_STEP unit="m">5000</COL_STEP><ROW_STEP unit="m">5000</ROW_STEP><Values_List>${GRIDROWS}</Values_List></Zenith></Viewing_Incidence_Angles_Grids>`).join("");
let serveGrid = false;
// the area: the cut-out less a 50 m margin
const sw = PL.utmInv(E0 + 50, N0 - FX.h * 10 + 50, 40, false), ne = PL.utmInv(E0 + FX.w * 10 - 50, N0 - 50, 40, false);
const AREA = [[sw[0], sw[1]], [sw[0], ne[1]], [ne[0], ne[1]], [ne[0], sw[1]]];
const S3 = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/40/R/CN/2026/11/S2B_40RCN_20261128_0_L2A/";
const now = Date.now();
const STAC = { type: "FeatureCollection", links: [], features: [{ type: "Feature", id: "S2B_40RCN_20261128_0_L2A",
  properties: { datetime: new Date(now - 3 * 864e5).toISOString(), "eo:cloud_cover": 0.9, platform: "sentinel-2b", "grid:code": "MGRS-40RCN", "s2:processing_baseline": "05.11" },
  assets: { visual: { href: S3 + "TCI.tif" }, red: { href: S3 + "B04.tif" }, green: { href: S3 + "B03.tif" }, blue: { href: S3 + "B02.tif" } },
  links: [{ rel: "self", href: "https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/S2B_40RCN_20261128_0_L2A" }] }] };

// Landsat: the A380 cut-out as seven 30 m UTM 39N GeoTIFFs (column 1931, row 3076 of the scene)
const LFX = JSON.parse(readFileSync("tests/fixtures/satplanes-landsat/index.json", "utf8")).find((s) => s.name === "gulf-a380");
const lraw = readFileSync("tests/fixtures/satplanes-landsat/gulf-a380.u16"), ln = LFX.w * LFX.h;
const lall = new Uint16Array(lraw.buffer.slice(lraw.byteOffset, lraw.byteOffset + lraw.length));
const LE0 = 533385 + LFX.x0 * 30, LN0 = 2991015 - LFX.y0 * 30;
const LBLOB = "https://landsateuwest.blob.core.windows.net/landsat-c2/level-2/standard/oli-tirs/2026/162/042/LC08_L2SP_162042_20261125_20261203_02_T1/";
const LB = {};
PL.landsat.BANDS.forEach((b, k) => { LB[b] = Buffer.from(G.writeArrayBuffer(lall.slice(k * ln, (k + 1) * ln), { width: LFX.w, height: LFX.h, BitsPerSample: [16], SamplesPerPixel: 1, SampleFormat: [1],
  ModelPixelScale: [30, 30, 0], ModelTiepoint: [0, 0, 0, LE0, LN0, 0], ProjectedCSTypeGeoKey: 32639, GTModelTypeGeoKey: 1, GTRasterTypeGeoKey: 1 })); });
const lsw = PL.utmInv(LE0 + 50, LN0 - LFX.h * 30 + 50, 39, false), lne = PL.utmInv(LE0 + LFX.w * 30 - 50, LN0 - 50, 39, false);
const LAREA = [[lsw[0], lsw[1]], [lsw[0], lne[1]], [lne[0], lne[1]], [lne[0], lsw[1]]];
const LSTAC = { type: "FeatureCollection", features: [{ type: "Feature", id: "LC08_L2SP_162042_20261125_02_T1", bbox: [51.3307, 24.9247, 53.6286, 27.0409],
  properties: { datetime: "2026-11-25T06:58:40.816290Z", "eo:cloud_cover": 0.22, platform: "landsat-8" },
  assets: Object.fromEntries(PL.landsat.BANDS.map((b) => [b, { href: LBLOB + "LC08_L2SP_162042_20261125_20261203_02_T1_" + b + ".TIF" }])) }] };
const llog = { search: [], token: 0, bands: [], full: 0 };

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const log = { bands: [], full: 0 };
async function context(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", timezoneId: "Asia/Dubai", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const q = r.request(), u = q.url();
    if (/^https:\/\/earth-search\.aws\.element84\.com\/v1\/search\?/.test(u)) return r.fulfill({ status: 200, contentType: "application/geo+json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(STAC) });
    if (u === "https://planetarycomputer.microsoft.com/api/stac/v1/search") { llog.search.push(JSON.parse(q.postData() || "{}")); return r.fulfill({ status: 200, contentType: "application/geo+json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(LSTAC) }); }
    if (u === "https://planetarycomputer.microsoft.com/api/sas/v1/token/landsateuwest/landsat-c2") { llog.token++; return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ "msft:expiry": new Date(Date.now() + 3600e3).toISOString(), token: "st=x&se=y&sig=test" }) }); }
    if (u.startsWith(LBLOB)) {
      const f = u.split("?")[0].split("/").pop().replace(/^.*_T1_/, "").replace(/\.TIF$/, ""), buf = LB[f];
      if (!buf || !/sig=test/.test(u)) return r.fulfill({ status: 403 });
      llog.bands.push(f);
      const m = /bytes=(\d+)-(\d*)/.exec(q.headers()["range"] || "");
      if (!m) { llog.full++; return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "image/tiff" }, body: buf }); }
      const a = +m[1], b = Math.min(buf.length - 1, m[2] ? +m[2] : buf.length - 1);
      return r.fulfill({ status: 206, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range", "content-type": "image/tiff", "content-range": `bytes ${a}-${b}/${buf.length}` }, body: buf.subarray(a, b + 1) });
    }
    if (u.startsWith(S3)) {
      const f = u.split("/").pop(), buf = BANDS[f];
      if (f === "granule_metadata.xml") { log.grid = (log.grid || 0) + 1; return serveGrid ? r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/xml" }, body: GMXML }) : r.fulfill({ status: 404 }); }
      if (!buf) return r.fulfill({ status: 404 });
      log.bands.push(f);
      const m = /bytes=(\d+)-(\d*)/.exec(q.headers()["range"] || "");
      if (!m) { log.full++; return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "image/tiff" }, body: buf }); }
      const a = +m[1], b = Math.min(buf.length - 1, m[2] ? +m[2] : buf.length - 1);
      return r.fulfill({ status: 206, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range", "content-type": "image/tiff", "content-range": `bytes ${a}-${b}/${buf.length}` }, body: buf.subarray(a, b + 1) });
    }
    return r.abort();
  });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  return ctx;
}
async function open(ctx) {
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_SAT && window.OSAP_SATPLANES && window.OSAP_PLANES_LIB, null, { timeout: 60000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { p, errors };
}
async function openWindow(p, area, zoom) {
  await p.evaluate(([A, z]) => { window.TSAP.areaApi.setArea(A); const la = (A[0][0] + A[2][0]) / 2, lo = (A[0][1] + A[2][1]) / 2; window.__asapMap.setView([la, lo], z, { animate: false }); }, [area, zoom]);
  await p.waitForTimeout(300);
  await p.evaluate(() => window.OSAP_SAT.open());
  await p.waitForFunction(() => window.OSAP_SAT.state().passes > 0 && window.OSAP_SAT.state().after, null, { timeout: 15000 });
}

{
  const ctx = await context({ viewport: { width: 1360, height: 860 } });
  const { p, errors } = await open(ctx);
  ok(log.bands.length === 0, "nothing read before the window is opened");
  await openWindow(p, AREA, 15);
  ok(await p.isVisible('#satba button[data-sat="planes"]') && /Planes in the air/.test(await p.textContent("#satba")), "Planes in the air row with Find planes in the After pass");
  await p.click('#satba button[data-sat="planes"]');
  await p.waitForFunction(() => window.OSAP_SATPLANES.state().done, null, { timeout: 30000 });
  const st = await p.evaluate(() => window.OSAP_SATPLANES.state());
  ok(["B02.tif", "B08.tif", "B03.tif", "B04.tif"].every((b) => log.bands.includes(b)) && log.full === 0, "read blue, near-infrared, green and red by byte ranges " + JSON.stringify([...new Set(log.bands)]));
  ok(served.includes("assets/osap-planes-worker.js"), "the search ran in the worker");
  ok(st.found.length === 1 && !st.err, "one possible aircraft found " + JSON.stringify(st.found));
  const f = st.found[0] || {};
  ok(f.lat > 25.59 && f.lat < 25.61 && f.lon > 55.18 && f.lon < 55.2 && f.pic, "placed over the sea off Dubai with its picture " + JSON.stringify([f.lat, f.lon]));
  ok(f.line >= 270 && f.line <= 285 && f.pick === -1 && f.readings.length === 2, "line of travel about 279 / 099, which way left open (no contrail): " + f.line);
  const row = await p.textContent("#satpl");
  ok(/1 possible aircraft/.test(row) && /27[89]° or 09[89]°/.test(row) && /kt/.test(row) && /not an identification/.test(row) && /s2planes-g2/.test(row), "window lists it with both headings, speed range and caveats: " + row.replace(/\s+/g, " ").slice(0, 200));
  ok((await p.evaluate(() => window.OSAP_SATPLANES.state().onMap)) === 1, "orange dot on the map");
  if (OUT) await p.screenshot({ path: OUT + "/satplanes-window.png" });
  await p.click('#satpl button[data-satpl="0"]');
  await p.waitForSelector(".leaflet-popup-content", { timeout: 5000 });
  const pop = await p.textContent(".leaflet-popup-content");
  ok(/Possible aircraft in flight/.test(pop) && /Not identified/.test(pop) && /flight tracking/.test(pop) && /s2planes-g2/.test(pop) && /not certain/.test(pop) && /height/.test(pop), "pop-up: possible aircraft, which way not certain, not identified, height caveat, rule set");
  ok(st.tuned === true && f.bands === 4 && f.rules === "s2planes-g2" && f.measured && /grey military/.test(row) && /calibrated/i.test(row), "calibrated rules on by default (grey mode included): a four-picture find stays four-picture, carries its measurements, and the window states the calibration");
  ok(log.grid >= 1 && /strip map for this tile could not be read/.test(pop), "no strip map (404): asked for once, and the pop-up says why the way is open");
  ok(/s2dir-v1/.test(row), "window says grey military aircraft are missed and names the direction rules");
  ok(await p.evaluate(() => { const i = document.querySelector(".leaflet-popup-content img"); return !!i && /^data:image\/png/.test(i.src) && i.naturalWidth === 44; }), "pop-up shows the smear itself (44 x 44 px of the bands)");
  if (OUT) await p.screenshot({ path: OUT + "/satplanes-popup.png" });
  // dark theme: the pop-up's grey notes use the theme's muted color, so they stay readable (4.5:1) on the dark panel
  const dk = await p.evaluate(() => {
    document.documentElement.setAttribute("data-map", "dark");
    const lum = (c) => { const m = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
    const bg = (el) => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; if (!/rgba\(.*, 0\)$|transparent/.test(c)) return c; } return "rgb(255, 255, 255)"; };
    const out = [...document.querySelectorAll(".leaflet-popup-content span, .leaflet-popup-content div, .leaflet-popup-content p")].filter((e) => /muted/.test(e.getAttribute("style") || "")).map((e) => {
      const a = lum(getComputedStyle(e).color), b = lum(bg(e)); return +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2); });
    document.documentElement.setAttribute("data-map", "light");
    return { n: out.length, min: Math.min(...out), inline555: /#555/.test(document.querySelector(".leaflet-popup-content").innerHTML) };
  });
  ok(dk.n >= 3 && dk.min >= 4.5 && !dk.inline555, "dark theme: pop-up notes readable " + JSON.stringify(dk));
  await p.click('#satpl button[data-satpl="clear"]'); await p.waitForTimeout(200);
  ok((await p.evaluate(() => window.OSAP_SATPLANES.state().onMap)) === 0, "Clear takes the dots off the map");
  // an area over 30 km is refused, with nothing read
  const bandReads = () => log.bands.filter((b) => b !== "TCI.tif").length, before = bandReads();
  await openWindow(p, [[25.3, 55.0], [25.3, 55.5], [25.7, 55.5], [25.7, 55.0]], 9);
  await p.click('#satba button[data-sat="planes"]'); await p.waitForTimeout(500);
  const big = await p.evaluate(() => window.OSAP_SATPLANES.state());
  ok(/up to 30 × 30 km/.test(big.err) && bandReads() === before, "a 50 km area is refused with the reason, nothing read: " + big.err);
  ok(errors.length === 0, "no page errors " + JSON.stringify(errors));
  await ctx.close();
}
// ---------- Landsat 8 and 9 ----------
{
  const ctx = await context({ viewport: { width: 1360, height: 860 } });
  const { p, errors } = await open(ctx);
  await p.evaluate(([A]) => { window.TSAP.areaApi.setArea(A); const la = (A[0][0] + A[2][0]) / 2, lo = (A[0][1] + A[2][1]) / 2; window.__asapMap.setView([la, lo], 15, { animate: false }); }, [LAREA]);
  await p.waitForTimeout(300); await p.evaluate(() => window.OSAP_SAT.open()); await p.waitForTimeout(1500);
  ok(await p.isVisible('#satpl button[data-satpl="lslist"]') && /Landsat 8 and 9/.test(await p.textContent("#satpl")) && /8 days/.test(await p.textContent("#satpl")), "Landsat row with List Landsat passes and the 8-day delay said");
  ok(llog.search.length === 0 && llog.token === 0, "nothing asked of Planetary Computer before the button");
  await p.click('#satpl button[data-satpl="lslist"]');
  await p.waitForFunction(() => window.OSAP_SATPLANES.landsatState().passes, null, { timeout: 15000 });
  const q0 = llog.search[0] || {};
  ok(q0.collections && q0.collections[0] === "landsat-c2-l2" && q0.bbox && q0.bbox.length === 4 && /landsat-8/.test(JSON.stringify(q0.query)), "catalog search: Level 2, the area's box, Landsat 8 and 9 only " + JSON.stringify(q0).slice(0, 160));
  ok(/Landsat 8/.test(await p.textContent("#satpl")) && await p.isVisible('#satpl button[data-satpl="ls0"]'), "the pass is listed with Search");
  await p.click('#satpl button[data-satpl="ls0"]');
  await p.waitForFunction(() => window.OSAP_SATPLANES.state().done || window.OSAP_SATPLANES.state().err, null, { timeout: 30000 });
  const st = await p.evaluate(() => window.OSAP_SATPLANES.state());
  ok(st.proof && st.proof.ok && /A380/.test(st.proof.name), "the rule fired on the recorded aircraft before the search " + JSON.stringify(st.proof));
  ok(llog.token === 1 && PL.landsat.BANDS.every((b) => llog.bands.includes(b)) && llog.full === 0, "token fetched once, all seven bands read by byte ranges " + JSON.stringify([...new Set(llog.bands)]));
  ok(st.sensor === "landsat" && st.found.length === 1 && !st.err, "one possible aircraft in the Landsat pass " + JSON.stringify(st.found).slice(0, 300));
  const f = st.found[0] || {};
  ok(f.lat > 26.0 && f.lat < 26.2 && f.lon > 51.9 && f.lon < 52.0, "placed over the Gulf north of Qatar " + JSON.stringify([f.lat, f.lon]));
  // apparent line ESE (displacement +x, +y); the A380 flew 296: one of the two readings must be within 25 degrees of it once height is allowed
  ok(f.readings && f.readings.some((r) => Math.abs(((r.hdg11 - 296 + 540) % 360) - 180) <= 25), "one reading at about 11 km height agrees with the A380's ADS-B track 296 " + JSON.stringify(f.readings));
  const row = await p.textContent("#satpl");
  ok(/Landsat 8/.test(row) && /l89planes-v1/.test(row) && /proved able to fire/.test(row) && /no find never means no aircraft/.test(row), "window: pass, rule set, proof line, no-find caveat");
  await p.click('#satpl button[data-satpl="0"]');
  await p.waitForSelector(".leaflet-popup-content", { timeout: 5000 });
  const pop = await p.textContent(".leaflet-popup-content");
  ok(/Landsat/.test(pop) && /Seen 7 times in 0.81 s/.test(pop) && /l89planes-v1/.test(pop) && /720 m across/.test(pop) && /Not identified/.test(pop), "pop-up: Landsat, seven images in 0.81 s, rule set, not identified");
  ok(await p.evaluate(() => /U\.S\. Geological Survey/.test(document.querySelector(".leaflet-control-attribution") ? document.querySelector(".leaflet-control-attribution").textContent : "")), "USGS credit on the map");
  if (OUT) await p.screenshot({ path: OUT + "/satplanes-landsat.png" });
  // Check this pass: the broadcasts saved around the pass (sealed, read through /locked/) pair the find with the A380
  const MFX = JSON.parse(readFileSync("tests/fixtures/satplanes-match/gulf-2026-11-25.json", "utf8"));
  const sp = { proof: { rules: "match-v1", ok: true, at: "2026-12-16T06:20:00Z" }, gulf: { rules: "satpass-v1", area: "gulf", at: "2026-12-16T06:30:00Z", credit: "Aircraft positions: adsb.lol (Open Database License)",
    passes: [{ key: "landsat:landsat-8:2026-11-25T06:58", sensor: "landsat", state: "done", items: [{ id: "LC08_L2SP_162042_20261125_02_T1", t: MFX.pass.t, bb: [51.3307, 24.9247, 53.6286, 27.0409] }], ac: MFX.ac }] } };
  const splog = [];
  await ctx.route(/\/locked\/live-satpass\/satpass-(proof|gulf|tw)\.json$/, (r) => { const k = r.request().url().match(/satpass-(\w+)\.json/)[1]; splog.push(k); return sp[k] ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(sp[k]) }) : r.fulfill({ status: 404, body: "" }); });
  await p.click('#satpl button[data-satpl="check"]');
  await p.waitForFunction(() => { const c = window.OSAP_SATPLANES.checkState(); return c.rows || c.err; }, null, { timeout: 10000 });
  const ck = await p.evaluate(() => window.OSAP_SATPLANES.checkState());
  ok(ck.rows && ck.rows.length === 1 && ck.rows[0].grade === "matched" && ck.rows[0].call === "UAE9N" && ck.rows[0].km < 0.5, "Check this pass: the find is matched to UAE9N (A380) " + JSON.stringify(ck.rows || ck.err));
  ok(splog.includes("proof") && splog.includes("gulf") && !splog.includes("tw"), "only the planted-case result and the Gulf file are read " + JSON.stringify(splog));
  const ct = await p.textContent("#satpl");
  ok(/1 matched/.test(ct) && /UAE9N A388/.test(ct) && /does not mean the transponder was switched off/.test(ct) && /match-v1/.test(ct) && /adsb\.lol \(Open Database License\)/.test(ct), "window: matched count, call sign and type, switched-off caveat, rules, credit");
  sp.proof.ok = false;
  await p.click('#satpl button[data-satpl="check"]');
  await p.waitForFunction(() => window.OSAP_SATPLANES.checkState().err, null, { timeout: 10000 });
  const ck2 = await p.evaluate(() => window.OSAP_SATPLANES.checkState());
  ok(/did not pass its recorded test case/.test(ck2.err) && !ck2.rows, "a failed planted case shows no matches " + ck2.err);
  sp.proof.ok = true; sp.gulf.passes[0].state = "waiting"; sp.gulf.passes[0].why = "adsb.lol has not published 2026-11-25 yet"; delete sp.gulf.passes[0].ac;
  await p.click('#satpl button[data-satpl="check"]');
  await p.waitForFunction(() => window.OSAP_SATPLANES.checkState().err, null, { timeout: 10000 });
  const ck3 = await p.evaluate(() => window.OSAP_SATPLANES.checkState());
  ok(/not in yet/.test(ck3.err) && /not the same as no aircraft/.test(ck3.err), "a pass still waiting for its day says so, never \"no aircraft\" " + ck3.err);
  // on demand: a pass with no saved broadcasts offers "Pull broadcasts"; the job's receipt is polled until the result shows
  sp.gulf.passes = [];
  let apiLog = [], jobState = "RUNNING";
  await ctx.route(/\/api\/osap-satpass/, (r) => {
    const q = r.request(); apiLog.push(q.method() + " " + (q.headers().authorization || ""));
    if (q.method() === "POST") { apiLog.body = JSON.parse(q.postData() || "{}"); return r.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ rid: "0123456789ab", state: "QUEUED" }) }); }
    if (jobState === "COMPLETE") sp.req = { rules: "satpass-v1", area: "requests", at: "2026-12-16T13:40:00Z", credit: "Aircraft positions: adsb.lol (Open Database License)",
      passes: [{ rid: "0123456789ab", key: "req:0123456789ab", sensor: "landsat", state: "done", bb: [51.9, 26.0, 52.2, 26.3], items: [{ id: "LC08_L2SP_162042_20261125_02_T1", t: MFX.pass.t, bb: [51.3307, 24.9247, 53.6286, 27.0409] }], ac: MFX.ac }] };
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ rid: "0123456789ab", state: jobState, created_at: "2026-12-16T13:30:00Z" }) });
  });
  await ctx.route(/\/locked\/live-satpass\/satpass-req\.json$/, (r) => sp.req ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(sp.req) }) : r.fulfill({ status: 404, body: "" }));
  await p.evaluate(() => { window.OSAP_SATPASS_POLL = 300; window.OSAP_TIER = Object.assign(window.OSAP_TIER || {}, { token: () => Promise.resolve("test-token") }); localStorage.removeItem("osap-satpass-req"); });
  await p.click('#satpl button[data-satpl="check"]');
  await p.waitForSelector('#satpl button[data-satpl="pull"]', { timeout: 10000 });
  ok(/no saved broadcasts/.test(await p.textContent("#satpl")) && (await p.evaluate(() => window.OSAP_SATPLANES.checkState().need)), "a pass with no saved broadcasts offers to pull them, with the wait said");
  await p.click('#satpl button[data-satpl="pull"]');
  await p.waitForFunction(() => { const j = window.OSAP_SATPLANES.checkState().job; return j && j.state === "RUNNING"; }, null, { timeout: 10000 });
  ok(apiLog[0] === "POST Bearer test-token" && apiLog.body.sensor === "landsat" && apiLog.body.items[0].id === "LC08_L2SP_162042_20261125_02_T1" && apiLog.body.items[0].bb && apiLog.body.bb.length === 4, "Pull sends the pass, its scene box and the area, signed in " + JSON.stringify(apiLog.body).slice(0, 160));
  ok(/Job 0123456789ab: downloading and reading that day/.test(await p.textContent("#satpl")) && /keeps running if you close the app/.test(await p.textContent("#satpl")) && (await p.evaluate(() => JSON.parse(localStorage.getItem("osap-satpass-req") || "{}")["landsat:LC08_L2SP_162042_20261125_02_T1"].rid)) === "0123456789ab", "the job's state shows and its receipt is kept on the device");
  jobState = "COMPLETE";
  await p.waitForFunction(() => window.OSAP_SATPLANES.checkState().rows, null, { timeout: 15000 });
  const ck4 = await p.evaluate(() => window.OSAP_SATPLANES.checkState());
  ok(ck4.rows[0].grade === "matched" && ck4.rows[0].call === "UAE9N" && !ck4.job && !(await p.evaluate(() => localStorage.getItem("osap-satpass-req") || "")).includes("0123456789ab"), "when the job is done the pulled broadcasts match the A380, and the receipt is cleared " + JSON.stringify(ck4.rows));
  // a broken rule: the recorded aircraft no longer gives a find, so nothing is searched and the window says so
  const reads = llog.bands.length;
  await p.evaluate(() => { const P = window.OSAP_PLANES_PROOF.landsat, real = P.bands; P.bands = function () { return new Uint16Array(real().length).fill(9000); }; });
  await p.click('#satpl button[data-satpl="ls0"]');
  await p.waitForFunction(() => window.OSAP_SATPLANES.state().err, null, { timeout: 15000 });
  const br = await p.evaluate(() => window.OSAP_SATPLANES.state());
  ok(/did not fire on its recorded test aircraft/.test(br.err) && br.found.length === 0 && llog.bands.length === reads, "broken rule: refused with the reason, no bands read " + br.err);
  ok(errors.length === 0, "Landsat: no page errors " + JSON.stringify(errors));
  await ctx.close();
}
// ---------- phone ----------
{
  serveGrid = true;
  const ctx = await context({ ...(await import("playwright")).devices["iPhone 13"] });
  const { p, errors } = await open(ctx);
  await openWindow(p, AREA, 15);
  await p.click('#satba button[data-sat="planes"]');
  await p.waitForFunction(() => window.OSAP_SATPLANES.state().done, null, { timeout: 30000 });
  ok((await p.evaluate(() => window.OSAP_SATPLANES.state().found.length)) === 1, "phone: one possible aircraft found");
  const fd = (await p.evaluate(() => window.OSAP_SATPLANES.state().found[0])) || {};
  ok(fd.why === "strip" && fd.pick === 1 && fd.dir && fd.dir.det === 4 && fd.dir.how === "grid" && fd.readings[1].hdg >= 90 && fd.readings[1].hdg <= 105,
    "phone: with the strip map, even strip 4 settles which way (the reversed reading, about 099) " + JSON.stringify({ why: fd.why, pick: fd.pick, dir: fd.dir, h: fd.readings && fd.readings.map((r) => r.hdg) }));
  ok(/09[89]° \(strip 4\)/.test(await p.textContent("#satpl")), "phone: the list shows one heading and says the strip settled it");
  const fit = await p.evaluate(() => { const t = document.querySelector("#satpl table"), l = document.querySelector("#satpl .lst"); return t && l ? { right: Math.round(t.getBoundingClientRect().right), scroll: l.scrollWidth - l.clientWidth, w: innerWidth } : null; });
  ok(fit && fit.right <= fit.w + 1 && fit.scroll <= 1, "phone: the list fits the screen width " + JSON.stringify(fit));
  if (OUT) await p.screenshot({ path: OUT + "/satplanes-phone.png" });
  // Show from a full-screen window: the window drops to its Map stop, so the dot and the report can be seen (29 Nov: it stayed full)
  await p.evaluate(() => window.OSAP_SPLIT.stop(document.getElementById("satba"), "full")); await p.waitForTimeout(300);
  await p.click('#satpl button[data-satpl="0"]'); await p.waitForTimeout(1500);
  const sh = await p.evaluate(() => { const b = document.getElementById("rv-pkg"), r = b && b.getBoundingClientRect();
    return { stop: window.OSAP_SPLIT.stop(document.getElementById("satba")), report: !!b && !b.hidden && r.height > 0 && r.bottom > 0 && r.top < innerHeight && /Possible aircraft in flight/.test(b.textContent) }; });
  ok(sh.stop === "min" && sh.report, "phone: Show from a full window drops it to Map and the report shows " + JSON.stringify(sh));
  if (OUT) await p.screenshot({ path: OUT + "/satplanes-phone-show.png" });
  await p.evaluate(() => window.OSAP_SPLIT.stop(document.getElementById("satba"), "full")); await p.waitForTimeout(200);
  await p.uncheck("#satpl input[data-satpl-tuned]");
  await p.waitForSelector("#satpl input[data-satpl-grey]", { timeout: 5000 });
  await p.uncheck("#satpl input[data-satpl-grey]");
  await p.click('#satba button[data-sat="planes"]');
  await p.waitForFunction(() => window.OSAP_SATPLANES.state().done, null, { timeout: 30000 });
  const off = await p.evaluate(() => ({ st: window.OSAP_SATPLANES.state(), saved: localStorage.getItem("osap-satpl-grey"), tunedSaved: localStorage.getItem("osap-satpl-tuned"), txt: document.querySelector("#satpl").textContent }));
  ok(off.st.tuned === false && off.tunedSaved === "0" && off.st.found[0] && off.st.found[0].rules === "s2planes-v1", "phone: calibrated rules off is remembered and the search runs the original rules " + JSON.stringify(off.st.found[0] && off.st.found[0].rules));
  ok(off.st.grey === false && off.saved === "0" && off.st.found.length === 1 && /none without grey mode/.test(off.txt) && !/s2planes-g1/.test(off.txt), "phone: grey mode off is remembered, the same find, and the text says what is lost " + JSON.stringify({ g: off.st.grey, saved: off.saved }));
  ok(errors.length === 0, "phone: no page errors " + JSON.stringify(errors));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
