// Headless check of Satellite before/after (assets/osap-sat.js): the Area menu entry and the Map overlays section "Satellite
// imagery" (below Population); with an area drawn the window opens docked beside the map (split view), lists the Sentinel-2
// passes from Earth Search with Zulu and local times and cloud %, picks the newest clear pass as After and the clear pass about
// 30 days earlier as Before, reads the true-colour COGs with geotiff.js by byte ranges and draws them side by side, links each
// scene to its STAC item and credits Copernicus; picking another pass redraws; the swipe mode lays both on the map with a handle
// that moves the cut; NASA GIBS daily true colour asks for the chosen day and sensor; an area too large is refused; external
// text is escaped; closing clears the map. Earth Search, the COG bucket and GIBS are answered here by made-up data (small
// GeoTIFFs written with the vendored geotiff.js, no network); the real hosts were checked from a GitHub runner on 2026-10-19.
// Run from the repo root: node tests/sat_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
const G = createRequire(import.meta.url)("../assets/vendor/geotiff-3.0.5.js");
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

// one-colour UTM 36N GeoTIFFs over Kyiv, 40 x 40 km at 100 m
function cog(rgb) {
  const w = 400, h = 400, v = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { v[i * 3] = rgb[0]; v[i * 3 + 1] = rgb[1]; v[i * 3 + 2] = rgb[2]; }
  return Buffer.from(G.writeArrayBuffer(v, { width: w, height: h, BitsPerSample: [8, 8, 8], SamplesPerPixel: 3, PhotometricInterpretation: 2, PlanarConfiguration: 1,
    ModelPixelScale: [100, 100, 0], ModelTiepoint: [0, 0, 0, 300000, 5610000, 0], ProjectedCSTypeGeoKey: 32636, GTModelTypeGeoKey: 1, GTRasterTypeGeoKey: 1 }));
}
const COGS = { RED: cog([200, 30, 30]), GREEN: cog([30, 180, 40]), BLUE: cog([30, 40, 200]), WHITE: cog([255, 255, 250]) };
// bright ground (desert): the 8-bit picture clipped white, the 16-bit bands with room left (L2A values, offset 1000)
function band(v) {
  const w = 400, h = 400, a = new Uint16Array(w * h).fill(v);
  return Buffer.from(G.writeArrayBuffer(a, { width: w, height: h, BitsPerSample: [16], SamplesPerPixel: 1, SampleFormat: [1],
    ModelPixelScale: [100, 100, 0], ModelTiepoint: [0, 0, 0, 300000, 5610000, 0], ProjectedCSTypeGeoKey: 32636, GTModelTypeGeoKey: 1, GTRasterTypeGeoKey: 1 }));
}
const BANDS = { "B04.tif": band(3500), "B03.tif": band(2250), "B02.tif": band(1500), "B08.tif": band(4000) };   // -> 128, 64, 26
const S3 = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/36/U/UA/";
const feat = (id, dt, cc, col) => ({ type: "Feature", id, properties: { datetime: dt, "eo:cloud_cover": cc, platform: id.startsWith("S2B") ? "sentinel-2b" : "sentinel-2a", "grid:code": "MGRS-36UUA" },
  assets: { visual: { href: S3 + id.replace(/[^\w]/g, "") + "/" + col + "/TCI.tif" } }, links: [{ rel: "self", href: "https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/" + encodeURIComponent(id) }] });
const now = Date.now(), iso = (d) => new Date(now - d * 864e5).toISOString();
const FEATS = [
  feat("S2A_36UUA_X1_1_L2A", iso(2), 97, "BLUE"),                  // newest, cloudy
  feat("S2B_36UUA_X2_0_L2A", iso(5), 3.5, "GREEN"),                // newest clear -> After
  feat("S2A_36UUA_X3_0_L2A", iso(20), 40, "BLUE"),
  feat("S2B_36UUA_X4_0_L2A", iso(34), 8, "RED"),                   // clear, about 30 days before After -> Before
  feat("S2A_36UUA_X5<img src=x onerror=window.__xss=1>_0_L2A", iso(60), 1, "BLUE")
];
let STAC = { type: "FeatureCollection", features: FEATS, links: [] };

// Landsat scenes over Kyiv and one picture tile (512 px, flat orange)
const KY = { type: "Polygon", coordinates: [[[29, 49], [32, 49], [32, 52], [29, 52], [29, 49]]] };
const lsf = (id, n, dt, cc) => ({ id, geometry: KY, properties: { datetime: dt, platform: "LANDSAT_" + n, "eo:cloud_cover": cc, "view:sun_elevation": 40 } });
const LSF = [lsf("LM03_L1GS_195025_19780604_20200906_02_T2", 3, "1978-06-04T08:00:00Z", 0), lsf("LM03_L1TP_195025_19790710_20200906_02_T2", 3, "1979-07-10T08:00:00Z", 4), lsf("LT05_L2SP_181025_19880615_20200917_02_T1_SR", 5, "1988-06-15T08:20:00Z", 1)];
let LSFAIL = false, LPNG = null;

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
{ const pg = await browser.newPage(); LPNG = Buffer.from(await pg.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d"); g.fillStyle = "rgb(210,120,40)"; g.fillRect(0, 0, 512, 512); return c.toDataURL().split(",")[1]; }), "base64"); await pg.close(); }
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);
let log = { stac: [], cog: [], ranged: 0, full: 0, gibs: [], ls: [], lst: [] };
async function context(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", timezoneId: "Asia/Bangkok", ...opts });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const q = r.request(), u = q.url();
    if (/^https:\/\/earth-search\.aws\.element84\.com\/v1\/search\?/.test(u)) { log.stac.push(u); return r.fulfill({ status: 200, contentType: "application/geo+json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(STAC) }); }
    if (u.startsWith("https://landsatlook.usgs.gov/dynamic-tiler/")) { log.lst.push(u); return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: LPNG }); }
    if (u.startsWith(S3)) {
      const file = u.split("/").pop(), col = u.split("/").slice(-2)[0], buf = file === "TCI.tif" ? COGS[col] : col === "WHITE" || log.ls.length ? BANDS[file] : null; log.cog.push(col + "/" + file);
      if (!buf) return r.fulfill({ status: 404 });
      const m = /bytes=(\d+)-(\d*)/.exec(q.headers()["range"] || "");
      if (!m) { log.full++; return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "image/tiff" }, body: buf }); }
      log.ranged++;
      const a = +m[1], b = Math.min(buf.length - 1, m[2] ? +m[2] : buf.length - 1);
      return r.fulfill({ status: 206, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range", "content-type": "image/tiff", "content-range": `bytes ${a}-${b}/${buf.length}` }, body: buf.subarray(a, b + 1) });
    }
    if (/gibs\.earthdata\.nasa\.gov\/wmts\/epsg3857\/best\/(VIIRS|MODIS)_/.test(u)) { log.gibs.push(u); return r.fulfill({ status: 404 }); }
    return r.abort();
  });
  await ctx.route(/\/px\?u=/, (r) => {   // the USGS list through OSAP's relay
    const u = new URL(r.request().url()).searchParams.get("u"); log.ls.push(u);
    if (LSFAIL) return r.fulfill({ status: 503 });
    const d = /datetime=([^/]+)\/([^&]+)/.exec(u), set = /landsat-c2l1/.test(u) ? "LM" : "LT";
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ features: LSF.filter((f) => f.id.startsWith(set) && f.properties.datetime >= d[1] && f.properties.datetime <= d[2]) }) });
  });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  return ctx;
}
async function open(ctx) {
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_SAT, null, { timeout: 60000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { p, errors };
}
// the colour at the middle of each side-by-side picture
const pics = (p) => p.evaluate(() => ["before", "after"].map((k) => {
  const c = document.querySelector('#satba [data-pic="' + k + '"] canvas'); if (!c) return null;
  const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return [d[0], d[1], d[2], d[3]];
}));
const near = (a, b) => !!a && b.every((v, i) => Math.abs(a[i] - v) <= 3);
const AREA = [[50.40, 30.45], [50.50, 30.45], [50.50, 30.60], [50.40, 30.60]];
// ---------- desktop ----------
{
  const ctx = await context({ viewport: { width: 1360, height: 860 } });
  const { p, errors } = await open(ctx);
  ok(log.stac.length === 0 && log.cog.length === 0, "asks nothing until opened");
  ok(await p.evaluate(() => (window.OSAP_AREA_TOOLS || []).some((t) => t.id === "satba" && t.label === "Satellite before/after")), "Area menu entry Satellite before/after");
  await p.evaluate(() => window.OSAP_ATAK.overlays("overlays")); await p.waitForTimeout(400);
  ok(await shown(p, "#atk-om #ml-sat [data-sat-open]") && /Satellite imagery/.test(await p.textContent("#ml-sat .mlh")), "Map overlays > Satellite imagery with Open Satellite before/after");
  ok(await p.evaluate(() => { const a = document.getElementById("ml-pop"), b = document.getElementById("ml-sat"); return !!(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }), "Satellite imagery sits below Population");
  ok(await shown(p, "#atk-om #ml-sat input[data-satg=on]"), "NASA daily true colour switch in the section");
  await p.evaluate(() => window.OSAP_ATAK.overlays("overlays")); await p.waitForTimeout(200);
  // draw an area and run the Area menu tool
  await p.evaluate((A) => { window.TSAP.areaApi.setArea(A); window.__asapMap.setView([50.45, 30.525], 11, { animate: false }); }, AREA);
  await p.waitForTimeout(400);
  await p.evaluate(() => window.OSAP_AREA_TOOLS.filter((t) => t.id === "satba")[0].run());
  await p.waitForFunction(() => window.OSAP_SAT.state().passes > 0, null, { timeout: 15000 });
  const st = await p.evaluate(() => window.OSAP_SAT.state());
  ok(await shown(p, "#satba") && await p.evaluate(() => document.getElementById("satba").classList.contains("osplit")), "window open, docked beside the map (split view)");
  // the docked window's handle bar keeps its own look: "#satba button" boxed its title like a text field (17 Nov 2026)
  const hb = await p.evaluate(() => { const cs = (q) => { const e = document.querySelector(q); return e ? getComputedStyle(e) : null; }; const t = cs("#satba .osheet-h .osh-t"), x = cs("#satba .osheet-h .osh-x");
    return t && x ? { t: t.borderTopWidth + " " + t.backgroundColor, x: x.borderTopWidth + " " + x.backgroundColor } : null; });
  ok(hb && /^0px rgba\(0, 0, 0, 0\)$/.test(hb.t) && /^0px rgba\(0, 0, 0, 0\)$/.test(hb.x), "handle bar title and close have no box from the window's button style " + JSON.stringify(hb));
  ok(st.src === "Drawn area" && log.stac.length === 1 && /bbox=30\.45,50\.4,30\.6,50\.5&datetime=/.test(log.stac[0]) && /collections=sentinel-2-l2a/.test(log.stac[0]), "Earth Search asked for the drawn area's bbox: " + log.stac[0]);
  ok(st.passes === 5 && st.after === "S2B_" + iso(5).slice(0, 10) && st.before === "S2B_" + iso(34).slice(0, 10), "defaults: newest clear pass after, clear pass ~30 days earlier before (" + st.before + " / " + st.after + ")");
  const rows = await p.$$eval("#satba tbody tr", (t) => t.map((r) => r.textContent));
  ok(rows.length === 5 && rows.every((r) => /\d{4}Z \/ \d{2}:\d{2} /.test(r)) && rows.some((r) => /97%/.test(r)) && rows.some((r) => /4%/.test(r)), "pass list with Zulu / local time and cloud %: " + rows[1]);
  await p.waitForFunction(() => document.querySelectorAll("#satba figure canvas").length === 2, null, { timeout: 20000 });
  let px = await pics(p);
  ok(near(px[0], [200, 30, 30, 255]) && near(px[1], [30, 180, 40, 255]), "side by side: before (red COG) and after (green COG) drawn " + JSON.stringify(px));
  ok(log.ranged > 0 && log.full === 0, "COGs read by byte ranges only (" + log.ranged + " range requests)");
  const cap = await p.textContent('#satba [data-pic="after"] figcaption');
  ok(/S2B_36UUA_X2_0_L2A/.test(cap) && /4% cloud/.test(cap) && /Z \/ /.test(cap), "after caption: scene id, Zulu/local time, cloud %: " + cap.trim());
  ok(await p.evaluate(() => [...document.querySelectorAll("#satba figcaption a.sid")].every((a) => /^https:\/\/earth-search\.aws\.element84\.com\/v1\/collections\/sentinel-2-l2a\/items\//.test(a.href) && a.target === "_blank")), "each scene links to its STAC item");
  ok(/Contains modified Copernicus Sentinel data 20\d\d/.test(await p.textContent("#satba .attr")), "Copernicus attribution shown");
  ok(await p.evaluate(() => typeof window.GeoTIFF === "object" && [...document.scripts].some((s) => /assets\/vendor\/geotiff-3\.0\.5\.js$/.test(s.src))), "geotiff.js loaded from assets/vendor on first use");
  if (OUT) await p.screenshot({ path: OUT + "/sat-side.png" });
  // another pass as Before
  await p.click('#satba button[data-pick="before"][data-key="S2A_' + iso(20).slice(0, 10) + '"]');
  await p.waitForFunction(() => { const c = document.querySelector('#satba [data-pic="before"] canvas'); if (!c) return false; const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return d[2] > 150; }, null, { timeout: 15000 });
  ok(await p.evaluate(() => window.OSAP_SAT.state().before) === "S2A_" + iso(20).slice(0, 10), "picking a pass as Before redraws it (blue COG)");
  ok(await p.evaluate(() => window.__xss === undefined && !document.querySelector("#satba img")), "scene ids from the catalogue are escaped");
  // the cloud filter
  await p.selectOption('#satba select[data-sat="maxc"]', "10"); await p.waitForTimeout(300);
  const n10 = await p.$$eval("#satba tbody tr", (t) => t.length);
  ok(n10 === 4, "cloud 10% or less hides cloudy passes except the picked ones (" + n10 + " rows)");
  // swipe
  await p.click('#satba [data-sat-mode="swipe"]');
  await p.waitForFunction(() => document.querySelectorAll(".leaflet-satpane-pane img.satimg").length === 2 && document.querySelector(".satswipe"), null, { timeout: 20000 });
  const c0 = await p.evaluate(() => document.querySelector(".satimg.sata").style.clipPath);
  await p.focus(".satswipe b"); await p.keyboard.press("ArrowLeft"); await p.keyboard.press("ArrowLeft");
  const c1 = await p.evaluate(() => document.querySelector(".satimg.sata").style.clipPath);
  ok(/inset/.test(c0) && c0 !== c1, "swipe: both pictures on the map, the handle moves the cut (" + c0 + " -> " + c1 + ")");
  ok(/Before \d{4}-\d\d-\d\d/.test(await p.textContent(".satswipe .l")) && /After \d{4}-\d\d-\d\d/.test(await p.textContent(".satswipe .r")), "swipe labels before / after dates");
  ok(/Copernicus Sentinel/.test(await p.evaluate(() => document.querySelector(".leaflet-control-attribution").innerHTML)), "Copernicus credited on the map");
  if (OUT) await p.screenshot({ path: OUT + "/sat-swipe.png" });
  // NASA daily
  log.gibs = [];
  await p.check('#satba input[data-satg="on"]'); await p.waitForTimeout(1200);
  ok(log.gibs.length > 0 && log.gibs.every((u) => /VIIRS_NOAA20_CorrectedReflectance_TrueColor\/default\/\d{4}-\d\d-\d\d\/GoogleMapsCompatible_Level9\//.test(u)), "NASA daily on: GIBS VIIRS NOAA-20 tiles for a day (" + (log.gibs[0] || "none") + ")");
  ok(await p.evaluate(() => document.querySelector("#ml-sat input[data-satg=on]").checked), "Map overlays switch follows");
  log.gibs = [];
  await p.click('#satba [data-sat="gafter"]'); await p.waitForTimeout(1200);
  ok(log.gibs.length > 0 && log.gibs.every((u) => u.includes("/" + iso(5).slice(0, 10) + "/")), "Day of the after pass: GIBS date set to " + iso(5).slice(0, 10));
  log.gibs = [];
  await p.selectOption('#ml-sat select[data-satg="layer"]', "MODIS_Terra_CorrectedReflectance_TrueColor"); await p.waitForTimeout(1200);
  ok(log.gibs.length > 0 && log.gibs.every((u) => /MODIS_Terra_/.test(u)), "sensor picker switches to MODIS Terra");
  // Terra stopped on 1 Dec 2026: a later day shows its last full one, and says so; a satellite still flying gets the day back
  log.gibs = [];
  await p.evaluate(() => window.OSAP_SAT.setGibsDate("2026-12-20")); await p.waitForTimeout(1200);
  ok(log.gibs.length > 0 && log.gibs.every((u) => u.includes("/2026-11-30/")) && (await p.inputValue('#ml-sat input[data-satg="date"]')) === "2026-11-30", "a stopped satellite shows its last full day, and the day box says so (" + (log.gibs[0] || "none") + ")");
  log.gibs = [];
  await p.evaluate(() => window.OSAP_SAT.setGibsLayer("VIIRS_NOAA20_CorrectedReflectance_TrueColor")); await p.waitForTimeout(1200);
  ok(log.gibs.length > 0 && log.gibs.every((u) => /VIIRS_NOAA20_.*\/2026-12-20\//.test(u)), "back on NOAA-20 the chosen day returns");
  // a data set change does not switch it off (reference imagery, like Population)
  await p.evaluate(() => { const i = document.querySelector("#ml-ds input[data-ds]"); if (i) i.click(); }); await p.waitForTimeout(1000);
  ok(await p.evaluate(() => window.OSAP_SAT.state().gibs), "NASA daily stays on after a data set change");
  // close clears the before/after from the map
  await p.click('#satba [data-sat="close"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !document.querySelector(".satswipe") && !document.querySelector(".satimg")), "closing clears the swipe from the map");
  await p.evaluate(() => window.OSAP_SAT.gibs(false));
  // the long-press ring's Satellite button: the same window, for a box about 8 km across round the spot; a drawn area is left alone
  await p.evaluate(() => { window.TSAP.areaApi.setArea([[50.40, 30.40], [50.42, 30.40], [50.42, 30.44], [50.40, 30.44]]); window.OSAP_SAT.mode("side"); window.__asapMap.setView([50.45, 30.525], 11, { animate: false }); });
  await p.waitForTimeout(400);
  if (await shown(p, "#atk-om")) { await p.click('#atk-om [data-om="x"]'); await p.waitForTimeout(300); }   // the Overlays list covers the middle of the map
  const spot = await p.evaluate(() => { const m = window.__asapMap, r = m.getContainer().getBoundingClientRect(), x = Math.round(r.width / 2) + 40, y = Math.round(r.height / 2) - 30, g = m.containerPointToLatLng([x, y]); return { x: r.left + x, y: r.top + y, lat: g.lat, lon: g.lng }; });
  await p.mouse.click(spot.x, spot.y, { button: "right" });
  await p.locator('#atk-ring [data-rk="satba"]').waitFor({ timeout: 5000 });
  ok(await p.evaluate(() => { const b = [...document.querySelectorAll("#atk-ring [data-rk]")].filter((x) => x.getAttribute("data-rk") !== "close").map((x) => x.getBoundingClientRect()); return b.every((a, i) => b.every((c, j) => i === j || Math.hypot(a.left - c.left, a.top - c.top) >= a.width)); }), "ring: no two buttons touch");
  ok(await p.evaluate(() => { const s = document.querySelector('#atk-ring [data-rk="satba"] span'); return s.scrollWidth <= s.clientWidth; }), "ring: the Satellite label is not cut short");
  if (OUT) await p.screenshot({ path: OUT + "/sat-ring.png" });
  await p.click('#atk-ring [data-rk="satba"]');
  await p.waitForFunction(() => document.querySelectorAll("#satba figure canvas").length === 2, null, { timeout: 20000 });
  const rp = await p.evaluate(() => { const s = window.OSAP_SAT.state(), a = window.TSAP.areaApi.area(); return { src: s.src, box: s.area, rep: s.rep, b: s.before, a: s.after, drawn: a && a.length }; });
  const cy = (rp.box[1] + rp.box[3]) / 2, cx = (rp.box[0] + rp.box[2]) / 2, kmH = (rp.box[3] - rp.box[1]) * 111.2;
  ok(rp.src === "Picked point" && !rp.rep && Math.abs(cy - spot.lat) < 0.002 && Math.abs(cx - spot.lon) < 0.002 && kmH > 7.5 && kmH < 8.5, "ring > Satellite: an 8 km box round the spot pressed " + JSON.stringify(rp));
  ok(rp.b && rp.a && rp.b !== rp.a && rp.drawn === 4, "ring > Satellite: both passes picked, the drawn area still there");
  ok(!/From a report/.test(await p.textContent("#satba")), "ring > Satellite: not worded as a report's place");
  ok(await p.evaluate(() => { const f = document.querySelector("#satba figure").getBoundingClientRect(); return f.top >= 0 && f.top < innerHeight; }), "ring > Satellite: the window opens at the pictures");
  if (OUT) await p.screenshot({ path: OUT + "/sat-ring-open.png" });
  // "Load only in a box" set somewhere else: the spot the person pressed still gets its pictures (PR 1585 keeps layers outside the box off the map)
  await p.evaluate(() => { window.OSAP_LOADBOX.set([10, 10, 11, 11]); window.OSAP_SAT.mode("swipe"); });
  await p.waitForFunction(() => document.querySelectorAll(".leaflet-satpane-pane img.satimg").length === 2, null, { timeout: 20000 }).catch(() => {});
  ok(await p.evaluate(() => document.querySelectorAll(".leaflet-satpane-pane img.satimg").length === 2), "ring > Satellite: swipe shows both pictures with a load box drawn elsewhere");
  await p.evaluate(() => { window.OSAP_LOADBOX.clear(); window.OSAP_SAT.mode("side"); });
  await p.click('#satba [data-sat="close"]');
  ok(await p.evaluate(() => window.OSAP_SAT.openPoint(88, 10) === false && !window.OSAP_SAT.isOpen()), "a spot near the pole is refused, the window stays shut");
  // too large
  const nStac = log.stac.length;
  await p.evaluate(() => { window.TSAP.areaApi.setArea([[10, 20], [20, 20], [20, 30], [10, 30]]); window.OSAP_SAT.open(); }); await p.waitForTimeout(500);
  ok(/too large/.test(await p.evaluate(() => window.OSAP_SAT.state().err)) && log.stac.length === nStac, "an area too large is refused without asking Earth Search");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- phone ----------
{
  log = { stac: [], cog: [], ranged: 0, full: 0, gibs: [], ls: [], lst: [] };
  const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const { p, errors } = await open(ctx);
  await p.evaluate(() => window.__asapMap.setView([50.45, 30.525], 12, { animate: false })); await p.waitForTimeout(300);
  await p.evaluate(() => window.OSAP_SAT.open());
  await p.waitForFunction(() => document.querySelectorAll("#satba figure canvas").length === 2, null, { timeout: 20000 });
  ok(await p.evaluate(() => window.OSAP_SAT.state().src) === "Map view", "phone: with no area drawn it uses the map view");
  const hgt = await p.evaluate(() => Math.min(...[...document.querySelectorAll("#satba td button, #satba .seg button")].map((b) => b.getBoundingClientRect().height)));
  const fs = await p.evaluate(() => getComputedStyle(document.querySelector('#satba select[data-sat="maxc"]')).fontSize);
  ok(hgt >= 40 && fs === "16px", "phone: buttons at least 40 px (" + hgt + "), inputs 16 px (" + fs + ")");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "phone: no sideways scroll");
  if (OUT) await p.screenshot({ path: OUT + "/sat-phone.png" });
  // swipe with the map view: the pictures follow the map (Jebel Dukhan, 2026-11-16: opened close in, zoomed out, the pictures
  // stayed a small box and both sides showed the same base map under "Before" and "After")
  await p.evaluate(() => window.OSAP_SAT.mode("swipe"));
  await p.waitForFunction(() => { const s = window.OSAP_SAT.state(); return s.swipe && s.swipe.box; }, null, { timeout: 20000 });
  const a0 = (await p.evaluate(() => window.OSAP_SAT.state())).area;
  await p.evaluate(() => window.__asapMap.setZoom(10, { animate: false }));
  await p.waitForFunction((a0) => { const s = window.OSAP_SAT.state(); return s.area[2] - s.area[0] > 2 * (a0[2] - a0[0]); }, a0, { timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const sv = await p.evaluate(() => { const s = window.OSAP_SAT.state(), b = window.__asapMap.getBounds(); return { s, v: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] }; });
  ok(sv.s.src === "Map view" && sv.s.area.every((x, i) => Math.abs(x - sv.v[i]) < 1e-6), "phone swipe: zooming out, the map-view area follows the map " + JSON.stringify(sv.s.area.map((x) => +x.toFixed(3))));
  const iw = await p.evaluate(() => { const r = document.querySelector(".satimg.satb").getBoundingClientRect(), c = window.__asapMap.getContainer().getBoundingClientRect(); return [r.width / c.width, r.height / c.height]; });
  ok(iw[0] >= 0.99 && iw[1] >= 0.99, "phone swipe: the pictures cover the whole map (" + iw.map((x) => x.toFixed(2)).join(" x ") + ")");
  // a drawn area smaller than the view: dashed box, a note on the map, and the handle over the pictures
  await p.evaluate(() => { window.TSAP.areaApi.setArea([[50.44, 30.54], [50.46, 30.54], [50.46, 30.58], [50.44, 30.58]]); window.__asapMap.setView([50.45, 30.525], 12, { animate: false }); window.OSAP_SAT.open(); });
  await p.waitForFunction(() => { const s = window.OSAP_SAT.state(); return s.src === "Drawn area" && s.swipe && s.swipe.box; }, null, { timeout: 20000 });
  await p.waitForTimeout(500);
  const sw = await p.evaluate(() => { const s = window.OSAP_SAT.state(), m = window.__asapMap, cw = m.getContainer().clientWidth; return { s, x0: m.latLngToContainerPoint([50.46, 30.54]).x / cw, x1: m.latLngToContainerPoint([50.44, 30.58]).x / cw }; });
  ok(sw.s.swipe.x > sw.x0 && sw.s.swipe.x < sw.x1, "phone swipe: handle moved over the drawn area (" + sw.s.swipe.x.toFixed(2) + " in " + sw.x0.toFixed(2) + ".." + sw.x1.toFixed(2) + ")");
  ok(/inside the dashed box only/.test(sw.s.swipe.note), "phone swipe: note on the map says where the pictures are: " + sw.s.swipe.note);
  ok(/dashed box/.test(await p.textContent("#satba")), "phone swipe: the window explains the dashed box");
  if (OUT) await p.screenshot({ path: OUT + "/sat-phone-swipe-box.png" });
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- older pictures ----------
for (const [name, vp] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  log = { stac: [], cog: [], ranged: 0, full: 0, gibs: [], ls: [], lst: [] }; LSFAIL = false;
  STAC = { type: "FeatureCollection", features: FEATS, links: [] };
  const ctx = await context(vp), { p, errors } = await open(ctx);
  const st = () => p.evaluate(() => window.OSAP_SAT.state()), txt = () => p.textContent("#satba"), idle = () => p.waitForFunction(() => !window.OSAP_SAT.state().obusy, null, { timeout: 20000 });
  await p.evaluate(() => { window.__asapMap.setView([50.45, 30.525], 11, { animate: false }); window.OSAP_SAT.mode("side"); window.OSAP_SAT.openPoint(50.45, 30.525); });
  await p.waitForFunction(() => document.querySelectorAll("#satba figure canvas").length === 2, null, { timeout: 20000 });
  const s0 = await st();
  ok(log.ls.length === 0 && log.lst.length === 0, name + " older: USGS is not asked until a year is picked");
  ok(await p.evaluate(() => { const o = [...document.querySelectorAll('[data-sat="year"] option')].map((x) => x.value); return o[1] === String(new Date().getUTCFullYear()) && o[o.length - 1] === "1972"; }), name + " older: years from now back to 1972");
  await p.selectOption('#satba [data-sat="year"]', "1988"); await idle();
  await p.waitForFunction(() => { const c = document.querySelector('#satba [data-pic="before"] canvas'); if (!c || !document.querySelector('#satba [data-pic="after"] canvas')) return false; const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return d[0] === 210 && d[1] === 120; }, null, { timeout: 20000 }).catch(() => {});   // both: the After picture is drawn again too, and can come second
  let s = await st(), px = await pics(p);
  ok(s.before === "LS5_1988-06-15" && s.after === s0.after && s.shown === "natural" && near(px[0], [210, 120, 40, 255]) && near(px[1], [30, 180, 40, 255]), name + " older: 1988 is the Before picture, After stays " + JSON.stringify([s.before, s.after, px]));
  ok(/Landsat 5/.test(await txt()) && /about 30 m per pixel/.test(await txt()) && /about 10 m per pixel/.test(await txt()) && /U\.S\. Geological Survey/.test(await txt()) && /Copernicus Sentinel data/.test(await txt()), name + " older: satellite, sharpness of each and both credits shown");
  await p.selectOption('#satba [data-sat="year"]', "1994"); await idle(); s = await st();
  ok(s.before === "LS5_1988-06-15" && /No satellite picture of this spot in 1994, so the pictures below are unchanged/.test(s.omsg), name + " older: an empty year says so");
  await p.click('#satba [data-sat="oldest"]'); await idle(); s = await st();
  ok(s.before === "LS3M_1979-07-10" && s.year === 1979 && s.shown === "cir" && /1978-06-04, is only roughly in place/.test(s.omsg), name + " older: oldest clear picture, the rougher first one named " + JSON.stringify([s.before, s.shown, s.omsg]));
  ok(/Shown in color infrared/.test(await txt()) && /about 60 m per pixel/.test(await txt()) && !/What the eye would see/.test(await txt()), name + " older: says why the colors are not natural");
  await p.evaluate(() => window.OSAP_SAT.mode("swipe")); await p.waitForFunction(() => document.querySelector(".satswipe"), null, { timeout: 20000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector(".satswipe")), name + " older: swipe works with an old picture");
  await p.evaluate(() => window.OSAP_SAT.mode("side"));
  LSFAIL = true; await p.selectOption('#satba [data-sat="year"]', "1985"); await idle(); s = await st();
  ok(/Could not look further back: the USGS list answered 503/.test(s.omsg) && s.before === "LS3M_1979-07-10", name + " older: a failed list is reported, the pictures stay " + s.omsg);
  await p.selectOption('#satba [data-sat="year"]', ""); await p.waitForTimeout(300); s = await st();
  ok(s.before === s0.before && s.after === s0.after && s.shown === "natural", name + " older: Recent goes back to the first pair");
  ok(await p.evaluate(() => { const c = document.querySelector("#satba .cbox") || document.querySelector("#satba").firstElementChild; return c.scrollWidth <= c.clientWidth + 1; }), name + " older: nothing runs off the side");
  ok(errors.length === 0, name + " older: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- bright ground ----------
{
  log = { stac: [], cog: [], ranged: 0, full: 0, gibs: [], ls: [], lst: [] };
  STAC = { type: "FeatureCollection", links: [], features: [feat("S2B_36UUA_W1_0_L2A", iso(3), 1, "WHITE"), feat("S2B_36UUA_W2_0_L2A", iso(33), 1, "WHITE")] };
  const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const { p, errors } = await open(ctx);
  await p.evaluate(() => { window.__asapMap.setView([50.45, 30.525], 12, { animate: false }); window.OSAP_SAT.mode("side"); window.OSAP_SAT.open(); });
  await p.waitForFunction(() => window.OSAP_SAT.state().bright, null, { timeout: 20000 }).catch(() => {});
  /* both passes: waiting on the later one alone let the earlier one still be loading (main, 24 Nov 2026: [null, ...]) */
  await p.waitForFunction(() => ["before", "after"].every((k) => { const c = document.querySelector('#satba [data-pic="' + k + '"] canvas'); if (!c) return false; const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return d[0] < 200; }), null, { timeout: 20000 }).catch(() => {});
  const bp = await pics(p);
  ok(await p.evaluate(() => window.OSAP_SAT.state().bright) && near(bp[0], [128, 64, 26, 255]) && near(bp[1], [128, 64, 26, 255]), "clipped-white picture: both passes drawn again from the 16-bit bands " + JSON.stringify(bp));
  ok(log.cog.some((c) => /WHITE\/B04\.tif/.test(c)) && log.cog.some((c) => /WHITE\/B02\.tif/.test(c)), "bands B04, B03, B02 read next to TCI.tif");
  ok(/Bright ground/.test(await p.textContent("#satba")), "the window says why the colors differ");
  if (OUT) await p.screenshot({ path: OUT + "/sat-bright.png" });
  ok(errors.length === 0, "bright: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
