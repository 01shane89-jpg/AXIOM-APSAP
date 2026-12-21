// Headless check of the range survey and range card (assets/osap-range.js) on a desktop and a phone. Elevation tiles and
// OpenStreetMap (Postpass) are answered by made-up test data, so the check is the same every run.
// The test range: firing line centre at 15.10 N, 100.60 E, 100 m wide, limits 350° to 010° true, 5.56mm M855. The ground rises
// 10 m per km to the east, with a 30 m hill 400 m north-east of the firing line. A road crosses the impact area 1500 m north, a
// house sits 1000 m north (impact area), a school is 2 km south (behind the line, outside the SDZ).
// Checks: no toolbar button and nothing loaded until used; Plans lists Range survey and Range card; Area menu lists the range
// survey; long-press > Plans > Range survey here opens it at that point with its MGRS; the SDZ figures come from the table
// (Distance X 3,437 m, Area A 100 m, table 4-7) and the SDZ is drawn; the road and house are found in the impact area and the
// school is not; typed limits in magnetic degrees are stored true; Other ammunition with no figures draws no SDZ; the survey's
// own entries are kept, Save puts one record in "osap-ranges" and My places lists it; the range card shows range and azimuth in
// degrees and mils; line of sight to a TRP behind the hill is masked and to one in the open is clear; Export PDF prints the card
// with the sector sketch and no form fields, and the survey with the SDZ figures and source; a failed OpenStreetMap lookup says
// it failed; the phone window fits the screen; no page errors.
// Run from the repo root: node tests/range_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const C0 = [15.10, 100.60];
const dLat = (m) => m / 110574, dLon = (m) => m / (111320 * Math.cos(C0[0] * Math.PI / 180));
const at = (e, n) => [C0[0] + dLat(n), C0[1] + dLon(e)];

/* ---------- made-up elevation: terrarium tiles, 50 m at the centre rising 10 m per km to the east ---------- */
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(b) { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(t, d) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); }
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const elev = (lat, lon) => {
  const e = (lon - C0[1]) * 111320 * Math.cos(C0[0] * Math.PI / 180), n = (lat - C0[0]) * 110574;
  return 50 + e * 0.01 + 30 * Math.exp(-(((e - 283) ** 2 + (n - 283) ** 2) / (2 * 90 * 90)));
};
function tile(z, x, y) {
  const n = 2 ** z, rgb = Buffer.alloc(256 * 256 * 3);
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const lon = (x + (i + 0.5) / 256) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + 0.5) / 256) / n))) * 180 / Math.PI;
    const v = elev(lat, lon) + 32768, k = (j * 256 + i) * 3;
    rgb[k] = Math.floor(v / 256); rgb[k + 1] = Math.floor(v) % 256; rgb[k + 2] = Math.round((v % 1) * 256) % 256;
  }
  return png(256, 256, rgb);
}
const tiles = new Map();
const SAT = png(4, 4, Buffer.alloc(4 * 4 * 3, 90));

/* ---------- made-up OpenStreetMap, as Postpass GeoJSON ---------- */
const ll = (p) => [p[1], p[0]];
const OSM = { type: "FeatureCollection", features: [
  { type: "Feature", properties: { osm_type: "W", osm_id: 21, tags: { highway: "secondary", name: "Test road" } }, geometry: { type: "LineString", coordinates: [ll(at(-2000, 1500)), ll(at(2000, 1500))] } },
  { type: "Feature", properties: { osm_type: "W", osm_id: 22, tags: { building: "house" } }, geometry: { type: "Point", coordinates: ll(at(0, 1000)) } },
  { type: "Feature", properties: { osm_type: "W", osm_id: 23, tags: { amenity: "school", name: "Test school" } }, geometry: { type: "Point", coordinates: ll(at(0, -2000)) } }
] };

async function open(opts, flags = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  /* the classic layout, where My places shows each item's kind; the desktop layout's narrower column hides it (tests/desk_layout_smoke.mjs) */
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-desk", "off"); } catch (e) {} });
  const errors = [], hits = { postpass: 0, overpass: 0, tiles: 0 };
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url(), m = u.match(/elevation-tiles-prod\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png/);
    /* satellite imagery tiles for the PDF diagram (Esri World Imagery): a small grey PNG, with CORS as Esri sends it */
    if (/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\//.test(u)) { hits.sat = (hits.sat || 0) + 1; return flags.satFail ? r.abort() : r.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: SAT }); }
    if (m) { hits.tiles++; if (!tiles.has(u)) tiles.set(u, tile(+m[1], +m[2], +m[3])); return r.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: tiles.get(u) }); }
    if (/postpass\.geofabrik\.de/.test(u)) { hits.postpass++; return flags.osmFail ? r.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": "*" }, body: "down" }) : r.fulfill({ status: 200, contentType: "application/geo+json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(OSM) }); }
    if (/\/api\/interpreter/.test(u)) { hits.overpass++; return r.fulfill({ status: 504, headers: { "Access-Control-Allow-Origin": "*" }, body: "busy" }); }
    return r.abort();
  });
  await ctx.addInitScript((c) => {
    try {
      localStorage.setItem("osap-home", "map");
    } catch (e) {}
  }, C0);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_DZ && window.__asapMap && window.OSAP_RANGE_GO, null, { timeout: 60000 }); await p.waitForTimeout(3000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errors, hits };
}
const st = (p) => p.evaluate(() => window.OSAP_RANGE.state());
const settled = (p) => p.waitForFunction(() => { const s = window.OSAP_RANGE && window.OSAP_RANGE.state && window.OSAP_RANGE.state(); return s && s.r && s.tableLoaded && !s.busy.el && !s.busy.osm && (s.r.mode === "card" || s.r.auto.osm || s.err.osm || !s.sdz); }, null, { timeout: 30000 });
const text = (p) => p.evaluate(() => (document.getElementById("rng") || {}).innerText || "");
async function setF(p, sel, v) { await p.fill("#rng " + sel, String(v)); await p.dispatchEvent("#rng " + sel, "change"); await p.waitForTimeout(80); }

/* ---------- desktop ---------- */
{
  const { ctx, p, errors, hits } = await open({ viewport: { width: 1440, height: 900 } });
  ok(await p.evaluate(() => !document.querySelector('#atk-tools [data-atk="range"]') && !window.OSAP_RANGE), "desktop: no range toolbar button, and the range tool is not loaded until used");
  ok(await p.evaluate(() => (window.OSAP_AREA_TOOLS || []).some((t) => t.id === "range" && /Range survey/.test(t.label) && t.point)), "desktop: Area menu lists the range survey, usable with no shape");
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="plans"]').click()); await p.waitForTimeout(150);
  ok(await p.evaluate(() => { const t = document.getElementById("atk-pop").innerText; return /Range survey and SDZ/.test(t) && /Range card/.test(t); }), "desktop: Plans lists Range survey and SDZ and Range card");
  await p.keyboard.press("Escape"); await p.evaluate(() => { const x = document.getElementById("atk-pop"); if (x) x.hidden = true; });
  await p.evaluate((c) => { window.__asapMap.setView(c, 14); window.OSAP_ATAK.ring(c[0], c[1]); }, C0); await p.waitForTimeout(200);
  await p.click('#atk-ring [data-rk="plans"]'); await p.waitForTimeout(150);
  ok(/Range survey here/.test(await p.textContent("#atk-pop")) && /Range card here/.test(await p.textContent("#atk-pop")), "desktop: long-press > Plans lists Range survey here and Range card here");
  await p.click('#atk-pop [data-pk="range"]');
  await p.waitForFunction(() => window.OSAP_RANGE && window.OSAP_RANGE.isOpen && window.OSAP_RANGE.isOpen(), null, { timeout: 15000 });
  /* limits 350 to 010 true; the test sets the reference to true first */
  await p.selectOption('#rng [data-f="ref"]', "true"); await p.waitForTimeout(80);
  await setF(p, '[data-f="left"]', 350); await setF(p, '[data-f="right"]', 10); await setF(p, '[data-f="flw"]', 100);
  await p.waitForTimeout(900); await settled(p);
  let s = await st(p), t = await text(p);
  const mg = await p.evaluate((c) => window.OSAP_GEO.mgrs(c[0], c[1], 5), C0);
  ok(s.r.mode === "survey" && Math.abs(s.r.fp[0] - C0[0]) < 1e-5 && t.includes(mg), "desktop: opens a range survey at the long-pressed point with its MGRS " + mg);
  ok(s.r.wpn === "556-m855" && /3,437 m/.test(t) && /100 m/.test(t) && /table 4-7/.test(t) && /325 m/.test(t), "desktop: M855 figures come from the table: Distance X 3,437 m, Area A 100 m, table 4-7, vertical hazard 325 m");
  ok(s.sdz && s.sdz.impact.length > 5 && await p.evaluate(() => document.querySelectorAll(".leaflet-rngpane-pane path").length >= 4), "desktop: the SDZ (impact area and Area A) and the limits are drawn on the map");
  const O = s.r.auto.osm, road = O && O.items.find((x) => x.k === "road"), sch = O && O.items.find((x) => x.k === "school");
  ok(road && road.w === 2 && /in the impact area/.test(road.where) && O.bldg.impact === 1 && !sch, "desktop: the road 1500 m north and the house are in the impact area; the school behind the line is not: " + JSON.stringify(O && { n: O.n, b: O.bldg }));
  ok(hits.postpass >= 1 && /Test road/.test(t) && /mapped features in the impact area/.test(t), "desktop: the window lists what OpenStreetMap maps inside the SDZ");

  /* typed magnetic limits are stored true */
  const dec = await p.evaluate(() => window.OSAP_RANGE.state().r.auto.decl.v);
  await p.selectOption('#rng [data-f="ref"]', "mag"); await p.waitForTimeout(80);
  await setF(p, '[data-f="left"]', 340);
  s = await st(p);
  const dd = ((s.r.left - (340 + dec)) % 360 + 360) % 360;
  ok(dd < 0.11 || 360 - dd < 0.11, "desktop: a left limit typed as 340° magnetic is kept as " + s.r.left + "° true (declination " + dec + "°)");
  await p.selectOption('#rng [data-f="ref"]', "true"); await p.waitForTimeout(80); await setF(p, '[data-f="left"]', 350);

  /* other ammunition with no figures: no SDZ, said so */
  await p.selectOption('#rng [data-f="wpn"]', "other"); await p.waitForTimeout(150);
  ok(!(await st(p)).sdz && /No SDZ drawn: enter Distance X/.test(await text(p)), "desktop: Other ammunition with no figures draws no SDZ and says why");
  await p.selectOption('#rng [data-f="wpn"]', "556-m855"); await p.waitForTimeout(900); await settled(p);

  /* the survey's own entries and a steel target warning */
  await setF(p, '[data-o="surveyor"]', "SSG Test, range NCO");
  await p.selectOption('#rng [data-o="media"]', "Steel / concrete / rock"); await p.waitForTimeout(100);
  ok(/Steel, concrete or rock targets/.test(await text(p)), "desktop: steel targets bring the warning that the steel / concrete rows are not drawn");
  await setF(p, '[data-f="name"]', "Test range");
  await p.click('#rng [data-rg="save"]'); await p.waitForTimeout(400);
  let saved = await p.evaluate(() => JSON.parse(localStorage.getItem("osap-ranges") || "[]"));
  ok(saved.length === 1 && saved[0].name === "Test range" && saved[0].obs.surveyor === "SSG Test, range NCO" && saved[0].wpn === "556-m855" && saved[0].auto.osm, "desktop: Save keeps one record with the surveyed values and the from-sources lookups apart");
  ok(await p.evaluate(() => { window.OSAP_PLACES.open(); const tx = document.getElementById("plc").innerText; window.OSAP_PLACES.close(); return /Test range/.test(tx) && /Range survey/.test(tx); }), "desktop: My places lists the range");

  /* survey PDF */
  await p.evaluate(() => { window.__pdf = null; window.__pdfHold = (info) => { const r = info.root; window.__pdf = { title: info.title, poly: r.querySelectorAll("svg polygon").length, inputs: r.querySelectorAll("input,select,button,textarea").length, text: r.innerText }; }; });
  await p.click('#rng [data-rg="pdf"]'); await p.waitForFunction(() => window.__pdf, null, { timeout: 15000 });
  let pdf = await p.evaluate(() => window.__pdf);
  ok(/^Range survey: Test range/.test(pdf.title) && pdf.poly >= 2 && pdf.inputs === 0 && /Distance X 3,437 m/.test(pdf.text) && /USMC Range Safety Pocket Guide/.test(pdf.text) && /range control approves/.test(pdf.text) && /Test road/.test(pdf.text),
    "desktop: the survey PDF has the SDZ diagram, the figures with their source, what is in the SDZ and no form fields: " + pdf.title);

  /* the range card: two TRPs, one in the open to the north, one behind the hill to the north-east */
  await p.click('#rng [data-rg="mode"][data-m="card"]'); await p.waitForTimeout(200);
  await setF(p, '[data-o="weapon"]', "M249"); await setF(p, '[data-o="mel"]', 800);
  await setF(p, '[data-f="right"]', 60);
  await p.click('#rng [data-rg="tadd"][data-k="trp"]'); await p.waitForTimeout(100);
  await p.click('#rng [data-rg="tadd"][data-k="trp"]'); await p.waitForTimeout(100);
  const g1 = await p.evaluate((q) => window.OSAP_GEO.mgrs(q[0], q[1], 5), at(0, 600)), g2 = await p.evaluate((q) => window.OSAP_GEO.mgrs(q[0], q[1], 5), at(566, 566));
  await setF(p, '[data-tg="g"][data-i="0"]', g1); await setF(p, '[data-tg="g"][data-i="1"]', g2);
  await p.fill('#rng [data-tg="d"][data-i="0"]', "Lone tree"); await p.dispatchEvent('#rng [data-tg="d"][data-i="0"]', "change");
  t = await text(p);
  ok(/600 m/.test(t) && /80[01] m/.test(t) && /TRP1/.test(t) && /TRP2/.test(t) && /mils mag/.test(t), "desktop: the card lists TRP1 at 600 m and TRP2 at 800 m with azimuths in degrees and mils");
  await p.click('#rng [data-rg="los"]');
  await p.waitForFunction(() => { const s = window.OSAP_RANGE.state(); return !s.busy.los && s.r.auto.los && Object.keys(s.r.auto.los).length === 2; }, null, { timeout: 60000 });
  s = await st(p);
  const l1 = s.r.auto.los[s.r.tg[0].id], l2 = s.r.auto.los[s.r.tg[1].id];
  ok(l1.los === "CLEAR" && l2.los === "BLOCKED" && l2.block_m > 80 && l2.block_m < 420, "desktop: line of sight to TRP1 in the open is clear, to TRP2 behind the hill is masked on the hill's near slope (before its top at 400 m): " + JSON.stringify({ l1: l1.los, l2: l2.los, at: l2.block_m }));
  ok(/Masked at/.test(await text(p)), "desktop: the card shows the masked TRP");
  await p.evaluate(() => { window.__pdf = null; });
  await p.click('#rng [data-rg="pdf"]'); await p.waitForFunction(() => window.__pdf, null, { timeout: 15000 });
  pdf = await p.evaluate(() => window.__pdf);
  ok(/^Range card: Test range/.test(pdf.title) && pdf.inputs === 0 && /Sector sketch \(north up\)/.test(pdf.text) && /Data section/.test(pdf.text) && /M249/.test(pdf.text) && /Lone tree/.test(pdf.text) && /Masked at/.test(pdf.text) && /DA Form 5517/.test(pdf.text),
    "desktop: the card PDF prints the sketch, the data section and the not-official label with no form fields");
  saved = await p.evaluate(() => JSON.parse(localStorage.getItem("osap-ranges") || "[]"));
  ok(saved.length === 1 && saved[0].mode === "card" && saved[0].tg.length === 2 && saved[0].tg[0].d === "Lone tree" && saved[0].obs.mel === "800", "desktop: the card is saved in the same record");
  if (OUT) await p.screenshot({ path: OUT + "/range-desktop.png" });
  await p.click('#rng [data-rg="close"]');
  ok(await p.evaluate(() => !window.OSAP_RANGE.isOpen() && !document.querySelector(".leaflet-rngpane-pane path")), "desktop: Close hides the window and clears the map");
  await p.evaluate((id) => window.OSAP_RANGE_GO({ id }), saved[0].id); await p.waitForTimeout(300);
  s = await st(p);
  ok(s.saved && s.r.name === "Test range" && s.r.tg.length === 2, "desktop: reopening the saved range finds it");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}

/* ---------- OpenStreetMap down ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 1280, height: 800 } }, { osmFail: true });
  await p.evaluate((c) => window.OSAP_RANGE_GO({ at: c, mode: "survey" }), C0);
  await p.waitForFunction(() => window.OSAP_RANGE && window.OSAP_RANGE.isOpen && window.OSAP_RANGE.isOpen(), null, { timeout: 15000 }); await settled(p);
  ok(/This is a failure, not "nothing in the SDZ"/.test(await text(p)), "failure: a failed OpenStreetMap lookup is reported as a failure");
  ok(errors.length === 0, "failure: no page errors " + errors.join(" | "));
  await ctx.close();
}

/* ---------- phone ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.evaluate(() => window.OSAP_RANGE_GO({ mode: "card" }));
  await p.waitForFunction(() => window.OSAP_RANGE && window.OSAP_RANGE.isOpen && window.OSAP_RANGE.isOpen(), null, { timeout: 15000 }); await settled(p);
  await p.click('#rng [data-rg="tadd"][data-k="trp"]'); await p.waitForTimeout(150);
  const r = await p.evaluate(() => { const e = document.getElementById("rng"), b = e.getBoundingClientRect(); return { w: b.width, over: document.documentElement.scrollWidth > innerWidth + 1, boxOver: [...e.querySelectorAll(".cbox > *:not(.tw)")].some((x) => x.scrollWidth > x.clientWidth + 2) }; });
  ok(r.w <= 391 && !r.over && !r.boxOver, "phone: the range card fits the screen with no sideways scroll: " + JSON.stringify(r));
  if (OUT) await p.screenshot({ path: OUT + "/range-phone.png" });
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}

await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
