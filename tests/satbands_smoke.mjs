// Headless check of the Sentinel-2 band views in Satellite before/after (assets/osap-sat.js, 4 Dec 2026): the Bands choice
// redraws both passes from the 16-bit band COGs (color infrared from B08/B04/B03, the NDVI index on its color ramp with a legend,
// short-wave infrared reading the 20 m B12/B8A bands), the choice is kept, the map note names the view, Copernicus is credited;
// and a report's "See this place from space" opens the window at the report's point, asks Earth Search for passes round the
// report's day and picks the band view its words suggest. Earth Search and the COG bucket are answered here by made-up data
// (small GeoTIFFs written with the vendored geotiff.js, no network). Run from the repo root: node tests/satbands_smoke.mjs
// (needs the playwright package and Chromium; OUT=dir saves screenshots)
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

// UTM 36N rasters over Kyiv, 40 x 40 km: 10 m bands at 100 m pixels, 20 m bands at 200 m pixels
const geo = (px) => ({ ModelPixelScale: [px, px, 0], ModelTiepoint: [0, 0, 0, 300000, 5610000, 0], ProjectedCSTypeGeoKey: 32636, GTModelTypeGeoKey: 1, GTRasterTypeGeoKey: 1 });
function tci(rgb) {
  const w = 400, h = 400, v = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { v[i * 3] = rgb[0]; v[i * 3 + 1] = rgb[1]; v[i * 3 + 2] = rgb[2]; }
  return Buffer.from(G.writeArrayBuffer(v, { width: w, height: h, BitsPerSample: [8, 8, 8], SamplesPerPixel: 3, PhotometricInterpretation: 2, PlanarConfiguration: 1, ...geo(100) }));
}
function band(v, px) {
  const n = 40000 / px, a = new Uint16Array(n * n).fill(v);
  return Buffer.from(G.writeArrayBuffer(a, { width: n, height: n, BitsPerSample: [16], SamplesPerPixel: 1, SampleFormat: [1], ...geo(px) }));
}
// L2A values with the 1000 offset: plants (NIR 0.5, red 0.04, green 0.07, SWIR2 0.1, SWIR1 0.2, NIR narrow 0.5)
const VEG = { "TCI.tif": tci([40, 90, 30]), "B08.tif": band(6000, 100), "B04.tif": band(1400, 100), "B03.tif": band(1700, 100), "B02.tif": band(1300, 100),
  "B12.tif": band(2000, 200), "B11.tif": band(3000, 200), "B8A.tif": band(6000, 200) };
const S3 = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/36/U/UA/";
const feat = (id, dt, cc) => ({ type: "Feature", id, properties: { datetime: dt, "eo:cloud_cover": cc, platform: "sentinel-2b", "grid:code": "MGRS-36UUA", "s2:processing_baseline": "05.11" },
  assets: { visual: { href: S3 + id + "/VEG/TCI.tif" } }, links: [] });
const now = Date.now(), iso = (d) => new Date(now - d * 864e5).toISOString();
const STAC = { type: "FeatureCollection", links: [], features: [feat("S2B_36UUA_V1_0_L2A", iso(4), 2), feat("S2B_36UUA_V2_0_L2A", iso(35), 3)] };

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);
let log = { stac: [], cog: [] };
async function context(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", timezoneId: "Asia/Bangkok", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const q = r.request(), u = q.url();
    if (/^https:\/\/earth-search\.aws\.element84\.com\/v1\/search\?/.test(u)) { log.stac.push(u); return r.fulfill({ status: 200, contentType: "application/geo+json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(STAC) }); }
    if (u.startsWith(S3)) {
      const file = u.split("/").pop(), buf = VEG[file]; log.cog.push(file);
      if (!buf) return r.fulfill({ status: 404 });
      const m = /bytes=(\d+)-(\d*)/.exec(q.headers()["range"] || "");
      if (!m) return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "image/tiff" }, body: buf });
      const a = +m[1], b = Math.min(buf.length - 1, m[2] ? +m[2] : buf.length - 1);
      return r.fulfill({ status: 206, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "content-range", "content-type": "image/tiff", "content-range": `bytes ${a}-${b}/${buf.length}` }, body: buf.subarray(a, b + 1) });
    }
    return r.abort();
  });
  return ctx;
}
async function open(ctx, hash) {
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + (hash || "#th/timeline"), { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_SAT && window.TSAP.records && window.TSAP.records.length > 0, null, { timeout: 90000 });
  await p.waitForTimeout(2000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); }); await p.waitForTimeout(300);
  return { p, errors };
}
const mid = (p, k) => p.evaluate((k) => { const c = document.querySelector('#satba [data-pic="' + k + '"] canvas'); if (!c) return null; const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return [d[0], d[1], d[2]]; }, k);
const near = (a, b, t) => !!a && b.every((v, i) => Math.abs(a[i] - v) <= (t || 3));
const waitPic = (p, fn) => p.waitForFunction(fn, null, { timeout: 20000 }).catch(() => {});

// ---------- desktop: the views ----------
{
  const ctx = await context({ viewport: { width: 1360, height: 860 } });
  const { p, errors } = await open(ctx);
  await p.evaluate(() => { localStorage.removeItem("osap-sat"); window.TSAP.areaApi.setArea([[50.40, 30.45], [50.50, 30.45], [50.50, 30.60], [50.40, 30.60]]); window.__asapMap.setView([50.45, 30.525], 11, { animate: false }); window.OSAP_SAT.mode("side"); window.OSAP_SAT.open(); });
  await waitPic(p, () => document.querySelectorAll("#satba figure canvas").length === 2);
  ok(near(await mid(p, "after"), [40, 90, 30]), "natural color by default: the true-color picture " + JSON.stringify(await mid(p, "after")));
  const opts = await p.$$eval('#satba select[data-sat="view"] option', (o) => o.map((x) => x.textContent));
  ok(opts.length === 7 && opts.includes("Color infrared") && opts.includes("Short-wave infrared") && opts.includes("Water index (NDWI)"), "Bands choice lists 7 views: " + opts.join(", "));
  ok(await p.evaluate(() => { const l = document.querySelector('#satba label[for="satba-view"]'), s = document.getElementById("satba-view"); return !!(l && s && s.getAttribute("data-sat") === "view"); }), "the Bands choice has a label");
  // color infrared: NIR 0.5 of 0.5 -> 255, red 0.04 of 0.3 -> 34, green 0.07 of 0.3 -> 60
  log.cog = [];
  await p.selectOption('#satba select[data-sat="view"]', "cir");
  // both dates redraw on their own; wait for each, not just the newer one (18 Dec 2026: the check read the older picture before
  // it had redrawn and failed with the newer one already right, [255,34,60])
  await waitPic(p, () => ["after", "before"].every((k) => { const c = document.querySelector('#satba [data-pic="' + k + '"] canvas'); if (!c) return false; const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return d[0] > 200; }));
  const cir = await mid(p, "after"), cirB = await mid(p, "before");
  ok(near(cir, [255, 34, 60]) && near(cirB, [255, 34, 60]), "color infrared: plants bright red on both dates " + JSON.stringify(cir) + " and " + JSON.stringify(cirB));
  ok(["B08.tif", "B04.tif", "B03.tif"].every((f) => log.cog.includes(f)) && !log.cog.includes("TCI.tif"), "color infrared reads B08, B04, B03 next to TCI.tif");
  ok(/B08 · B04 · B03/.test(await p.textContent("#satba")) && /Healthy plants show bright red/.test(await p.textContent("#satba .vgood")), "the window names the bands and says what the view is good for");
  ok(await p.evaluate(() => /Sentinel-2 color infrared, after/.test(document.querySelector('#satba [data-pic="after"] canvas').getAttribute("aria-label"))), "picture labeled with the view for screen readers");
  // NDVI: (0.5 - 0.04) / 0.54 = 0.85 -> deep green, with a legend
  await p.selectOption('#satba select[data-sat="view"]', "ndvi");
  await waitPic(p, () => { const c = document.querySelector('#satba [data-pic="after"] canvas'); if (!c) return false; const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return d[0] < 100 && d[1] > 100; });
  const nd = await mid(p, "after");
  ok(nd && nd[1] > nd[0] + 50 && nd[1] > nd[2] + 30, "NDVI: dense plants drawn green " + JSON.stringify(nd));
  ok(await shown(p, "#satba .leg") && /Water, cloud/.test(await p.textContent("#satba .leg")) && /Dense plants/.test(await p.textContent("#satba .leg")), "NDVI legend with both ends named");
  // short-wave infrared reads the 20 m bands
  log.cog = [];
  await p.selectOption('#satba select[data-sat="view"]', "swir");
  await waitPic(p, () => { const c = document.querySelector('#satba [data-pic="after"] canvas'); if (!c) return false; const d = c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return d[1] > 200; });
  const sw = await mid(p, "after");
  ok(near(sw, [51, 255, 34]), "short-wave infrared: B12 0.1/0.5, B8A 0.5/0.5, B04 0.04/0.3 " + JSON.stringify(sw));
  ok(["B12.tif", "B8A.tif", "B04.tif"].every((f) => log.cog.includes(f)), "short-wave infrared reads B12, B8A, B04");
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem("osap-sat")).view) === "swir", "the view is kept in this browser");
  ok(!/\.leg/.test(await p.evaluate(() => document.querySelector("#satba .cbox").innerHTML)) || !(await shown(p, "#satba .leg")), "no index legend for a color composite");
  ok(/band COGs/.test(await p.textContent("#satba .attr")) && /Copernicus Sentinel data/.test(await p.textContent("#satba .attr")), "attribution says band COGs and credits Copernicus");
  if (OUT) await p.screenshot({ path: OUT + "/satbands-swir.png" });
  // swipe: the note on the map names the view
  await p.evaluate(() => window.OSAP_SAT.mode("swipe"));
  await p.waitForFunction(() => { const s = window.OSAP_SAT.state(); return s.swipe && s.swipe.note; }, null, { timeout: 20000 }).catch(() => {});
  const note = (await p.evaluate(() => window.OSAP_SAT.state())).swipe;
  ok(note && /Short-wave infrared/.test(note.note), "swipe note on the map names the view: " + (note && note.note) + " z" + (await p.evaluate(() => window.__asapMap.getZoom())));
  await p.evaluate(() => { window.OSAP_SAT.mode("side"); window.OSAP_SAT.view("natural"); window.OSAP_SAT.close(); });
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- from a report ----------
// Skip reports dated after now (4 Dec: a live record stamped 15:32Z at 15:25Z; times without a zone are UTC): no pass can follow them,
// so the search rightly ends at now and the 30-day check would fail on live data, not on the code.
{
  log = { stac: [], cog: [] };
  const ctx = await context({ viewport: { width: 1440, height: 900 } });
  const { p, errors } = await open(ctx);
  const rec = await p.evaluate(() => { const r = window.TSAP.records.find((x) => x.lat != null && isFinite(x.lat) && isFinite(x.lon) && x.prec !== "province" && x.prec !== "none" && /^\d{4}-\d\d-\d\d/.test(String(x.ts || "")) && !(Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(String(x.ts)) ? String(x.ts) : String(x.ts) + "Z") > Date.now()));
    return r ? { id: r.id, lat: r.lat, lon: r.lon, ts: String(r.ts), text: [r.title, r.cat, r.detail].join(" ") } : null; });
  ok(!!rec, "a located report to open " + (rec && rec.id));
  if (rec) {
    await p.evaluate((id) => { window.TSAP.setView("timeline"); window.TSAP.select(id, true); }, rec.id); await p.waitForTimeout(1200);
    const btn = await p.$('.pkgdl [data-satband]');
    ok(!!btn && await btn.isVisible(), "report panel: See this place from space under Where");
    if (btn) {
      await btn.click();
      await p.waitForFunction(() => window.OSAP_SAT.isOpen() && window.OSAP_SAT.state().rep, null, { timeout: 10000 }).catch(() => {});
      const st = await p.evaluate(() => window.OSAP_SAT.state()), want = await p.evaluate((t) => window.OSAP_SAT.suggest(t), rec.text);
      ok(st.src === "Report place" && st.rep && Math.abs(st.rep.lat - rec.lat) < 1e-9 && Math.abs(st.rep.lon - rec.lon) < 1e-9, "window opened at the report's point");
      ok(st.area && Math.abs((st.area[3] - st.area[1]) - 0.072) < 1e-6 && st.area[0] < rec.lon && st.area[2] > rec.lon, "box about 8 km round the point " + JSON.stringify(st.area && st.area.map((x) => +x.toFixed(3))));
      ok(st.view === want && st.rep.view === want, "band view picked from the report's words: " + want);
      await p.waitForFunction(() => document.querySelector("#satba .rep"), null, { timeout: 5000 }).catch(() => {});
      ok(/From a report/.test(await p.textContent("#satba .rep")) && /Report day \d{4}-\d\d-\d\d/.test(await p.textContent("#satba .rep")), "the window says it came from a report and names the report day");
      // a report dated by local day can sit a few hours past now (UTC); the app then asks up to now
      const q = log.stac[log.stac.length - 1] || "", end = Date.parse((/datetime=[^/]+\/([^&]+)/.exec(q) || [])[1]), rep = st.rep.when;
      ok(isFinite(end) && isFinite(rep) && end >= Math.min(rep, Date.now() - 6e4) && end <= Math.max(rep + 30 * 864e5 + 6e4, Date.now() + 6e4) && end - rep <= 30 * 864e5 + 6e4, "Earth Search asked for passes up to 30 days after the report day: " + q.replace(/^.*datetime=/, ""));
      ok(await p.evaluate(() => !!window.__asapMap.getBounds().contains([window.OSAP_SAT.state().rep.lat, window.OSAP_SAT.state().rep.lon])), "the map goes to the report's place");
      if (OUT) await p.screenshot({ path: OUT + "/satbands-report.png" });
      // Use map view leaves the report
      await p.click('#satba [data-sat="area"]'); await p.waitForTimeout(300);
      ok(!(await p.evaluate(() => window.OSAP_SAT.state().rep)), "Use map view drops the report context");
    }
  }
  ok(errors.length === 0, "report: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- phone ----------
{
  log = { stac: [], cog: [] };
  const ctx = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const { p, errors } = await open(ctx);
  await p.evaluate(() => { window.__asapMap.setView([50.45, 30.525], 12, { animate: false }); window.OSAP_SAT.mode("side"); window.OSAP_SAT.open(); window.OSAP_SAT.view("ndwi"); });
  await waitPic(p, () => document.querySelectorAll("#satba figure canvas").length === 2);
  const fs = await p.evaluate(() => getComputedStyle(document.querySelector('#satba select[data-sat="view"]')).fontSize);
  const hh = await p.evaluate(() => document.querySelector('#satba select[data-sat="view"]').getBoundingClientRect().height);
  ok(fs === "16px" && hh >= 40, "phone: Bands choice 16 px text, " + hh + " px tall");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "phone: no sideways scroll");
  const w = await mid(p, "after");
  ok(w && w[0] > w[2], "phone: NDWI over plants draws land tan " + JSON.stringify(w));
  if (OUT) await p.screenshot({ path: OUT + "/satbands-phone.png" });
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
