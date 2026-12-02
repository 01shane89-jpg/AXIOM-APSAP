// The Sharpest aerial base map (index.html AERIAL, aerialSync, PhotoTiles, clearFill): government aerial photos laid over
// the satellite base where a country publishes them openly.
// 1. It is offered in the base map list; picking it over Amsterdam at zoom 15 adds only the Netherlands layer, asks only
//    PDOK for photos, and names PDOK in the credit line.
// 2. Over Bangkok (no source) and over Amsterdam at zoom 10 (too far out) no government layer is added or asked for.
// 3. A tile the service paints flat white (outside its coverage) becomes see-through; a real photo stays opaque.
// 4. clearFill: a full fill and a fill along an edge are cleared; a small white patch on an edge (a roof) is kept.
// 5. US NAIP is offered only when the base underneath is not Esri (sold version without a key); the free version leaves it out.
// 6. Switching to another base map removes the government layers. No page errors.
// Nothing leaves the machine: every outside request is answered here or refused. Writes nothing.
// Run from the repo root: node tests/aerial_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { chromium } from "playwright";

/* a w x h PNG of one colour */
function png(r, g, b) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (buf) => { let c = -1; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const w = 4, h = 4, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([r, g, b], y * (w * 3 + 1) + 1 + x * 3);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const WHITE = png(255, 255, 255), PHOTO = png(70, 110, 60);
const SOLD_JS = readFileSync("assets/osap-sold.js", "utf8");
const GOV = /^https:\/\/(service\.pdok\.nl|wmts\.geo\.admin\.ch|data\.geopf\.fr|tms-pnoa-ma\.idee\.es|mapsneu\.wien\.gv\.at|cyberjapandata\.gsi\.go\.jp\/xyz\/seamlessphoto|wmts\.nlsc\.gov\.tw|imagery\.nationalmap\.gov)\b/;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(process.cwd(), path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let failed = 0;
const check = (ok, m) => { console.log((ok ? "PASS " : "FAIL ") + m); if (!ok) failed++; };
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });

async function run({ sold = false, white = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, serviceWorkers: "block" });
  const errors = [], gov = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url();
    if (GOV.test(u)) { gov.push(u); return r.fulfill({ contentType: "image/png", body: white ? WHITE : PHOTO, headers: { "access-control-allow-origin": "*" } }); }
    return r.abort();
  });
  const js = SOLD_JS.replace("window.OSAP_SOLD = false;", "window.OSAP_SOLD = " + sold + ";");
  await page.route("**/assets/osap-sold.js", (r) => r.fulfill({ contentType: "text/javascript", body: js }));
  await page.addInitScript(() => { localStorage.setItem("osap-home", JSON.stringify("map")); localStorage.setItem("asap-map-layers", JSON.stringify({ base: "grey" })); });
  await page.goto(base + "#th");
  await page.waitForFunction(() => window.__asapMap && window.OSAP_BASEMAP && window.OSAP_AERIAL, null, { timeout: 60000 });
  return { page, errors, gov };
}
const view = (page, ll, z) => page.evaluate(([ll, z]) => new Promise((ok) => { const m = window.__asapMap; m.once("moveend", () => setTimeout(ok, 50)); m.setView(ll, z, { animate: false }); }), [ll, z]);

// 1-3, 6: free version
{
  const t = await run({});
  const ids = await t.page.evaluate(() => window.OSAP_BASEMAP.list().map((x) => x.id));
  check(ids.includes("aerial"), "Sharpest aerial is in the base map list");
  check(!(await t.page.evaluate(() => window.OSAP_AERIAL.sources())).includes("us"), "free version (Esri underneath): US NAIP is left out");
  await view(t.page, [13.75, 100.5], 15);
  await t.page.evaluate(() => window.OSAP_BASEMAP.set("aerial"));
  await t.page.waitForTimeout(800);
  check((await t.page.evaluate(() => window.OSAP_AERIAL.shown())).length === 0 && t.gov.length === 0, "Bangkok: no government layer, nothing asked (" + t.gov.length + ")");
  await view(t.page, [52.3731, 4.8926], 10);
  check((await t.page.evaluate(() => window.OSAP_AERIAL.shown())).length === 0 && t.gov.length === 0, "Amsterdam zoom 10: too far out, nothing asked");
  await view(t.page, [52.3731, 4.8926], 15);
  await t.page.waitForTimeout(1500);
  const shown = await t.page.evaluate(() => window.OSAP_AERIAL.shown());
  check(JSON.stringify(shown) === '["nl"]', "Amsterdam zoom 15: only the Netherlands layer (" + shown + ")");
  check(t.gov.length > 0 && t.gov.every((u) => u.startsWith("https://service.pdok.nl/")), "Amsterdam: only PDOK asked (" + t.gov.length + " tiles)");
  check(t.gov.some((u) => /Actueel_orthoHR\/EPSG:3857\/15\/\d+\/\d+\.jpeg$/.test(u)), "PDOK tile address is z/x/y at zoom 15");
  const attr = await t.page.evaluate(() => document.querySelector(".leaflet-control-attribution").textContent);
  check(/PDOK/.test(attr) && !/swisstopo|IGN|NLSC/.test(attr), "credit line names PDOK only");
  const alpha = await t.page.evaluate(() => { const c = [...document.querySelectorAll(".leaflet-tile-container canvas.leaflet-tile-loaded")]; return c.length ? c.map((x) => x.getContext("2d").getImageData(128, 128, 1, 1).data[3]) : null; });
  check(alpha && alpha.every((a) => a === 255), "a real photo tile stays opaque (" + (alpha || []).length + " tiles)");
  await t.page.evaluate(() => window.OSAP_BASEMAP.set("sat"));
  check((await t.page.evaluate(() => window.OSAP_AERIAL.shown())).length === 0, "switching to Satellite removes the government layers");
  // 4. clearFill on its own
  const cf = await t.page.evaluate(() => {
    const W = 64, mk = (f) => { const a = new Uint8ClampedArray(W * W * 4); for (let i = 0; i < W * W; i++) { const x = i % W, y = (i / W) | 0, c = f(x, y) ? [255, 255, 255] : [60, 90, 50]; a.set([...c, 255], i * 4); } return a; };
    const run = (f) => { const a = mk(f); const n = window.OSAP_CLEARFILL(a, W, W, [[255, 255, 255]]); let clear = 0; for (let i = 3; i < a.length; i += 4) if (!a[i]) clear++; return [n, clear]; };
    return { all: run(() => true), half: run((x) => x < 32), roof: run((x, y) => x < 4 && y < 4), inner: run((x, y) => x > 20 && x < 44 && y > 20 && y < 44) };
  });
  check(cf.all[1] === 64 * 64, "clearFill: an all-white tile becomes see-through");
  check(cf.half[1] === 32 * 64, "clearFill: a fill along an edge is cleared, the photo half kept");
  check(cf.roof[1] === 0, "clearFill: a small white patch on the edge (a roof) is kept");
  check(cf.inner[1] === 0, "clearFill: white inside the photo, not joined to an edge, is kept");
  check(!t.errors.length, "free: no page errors " + t.errors.slice(0, 3).join(" | "));
  await t.page.close();
}
// 3. outside coverage: the service paints white, the tile becomes see-through
{
  const t = await run({ white: true });
  await view(t.page, [52.3731, 4.8926], 15);
  await t.page.evaluate(() => window.OSAP_BASEMAP.set("aerial"));
  await t.page.waitForTimeout(1500);
  const alpha = await t.page.evaluate(() => { const c = [...document.querySelectorAll(".leaflet-tile-container canvas.leaflet-tile-loaded")]; return c.map((x) => x.getContext("2d").getImageData(128, 128, 1, 1).data[3]); });
  check(alpha.length > 0 && alpha.every((a) => a === 0), "a flat white fill tile becomes see-through (" + alpha.length + " tiles)");
  check(!t.errors.length, "fill: no page errors " + t.errors.slice(0, 3).join(" | "));
  await t.page.close();
}
// 5. sold version without an Esri key: NAIP is offered, asked as a WMS over Washington
{
  const t = await run({ sold: true });
  check((await t.page.evaluate(() => window.OSAP_BASEMAP.list().map((x) => x.id))).includes("aerial"), "sold version keeps Sharpest aerial (open licences)");
  check((await t.page.evaluate(() => window.OSAP_AERIAL.sources())).includes("us"), "sold version with no Esri key: US NAIP is offered");
  await view(t.page, [38.8895, -77.0353], 16);
  await t.page.evaluate(() => window.OSAP_BASEMAP.set("aerial"));
  await t.page.waitForTimeout(1500);
  check(JSON.stringify(await t.page.evaluate(() => window.OSAP_AERIAL.shown())) === '["us"]', "Washington: the NAIP layer is shown");
  const w = t.gov.find((u) => u.startsWith("https://imagery.nationalmap.gov/"));
  check(!!w && /REQUEST=GetMap/i.test(w) && /layers=USGSNAIPPlus/i.test(w) && !/fills=/i.test(w), "NAIP asked as a WMS GetMap with no stray parameters");
  check(!t.errors.length, "sold: no page errors " + t.errors.slice(0, 3).join(" | "));
  await t.page.close();
}
await browser.close(); server.close();
console.log(failed ? failed + " FAILED" : "all passed");
process.exit(failed ? 1 : 0);
