// Headless check of "Where would a radar sit?" (assets/osap-radarsite.js) on a desktop and a phone. Elevation tiles are made-up
// terrarium tiles: a plain at 20 m round 13.75 N, 100.50 E with one 300 m hill about 4 km north-east. A possible radar emitter
// sits at the centre with a placed 95 % ellipse (8 x 4 km, long axis north-east).
// Checks: the emitter pop-up has "Narrow the search (terrain)"; it shades the 50 % and 90 % areas, both smaller than the
// ellipse alone needs for 90 %, numbers five spots with spot 1 on the hill, and the legend gives the areas and the model's
// limits; a spot's pop-up has Radar coverage from here; Clear empties the map; the radar layer's "Terrain under the radar
// layer" switch turns on Elevation colors and Contour lines and off again; long-press > Terrain > "Best radar spots round here"
// ranks five spots by the ground they see, with the hill first; on a 390 px phone it runs and the legend fits; no page errors.
// Run from the repo root: node tests/radarsite_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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

/* ---------- made-up elevation: terrarium PNG tiles ---------- */
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(b) { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(t, d) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); }
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const C0 = [13.75, 100.5], HILL = [13.776, 100.527];
function elev(lat, lon) { const d = Math.hypot((lat - HILL[0]) * 110.6, (lon - HILL[1]) * 108) ; return d < 1.6 ? 20 + 280 * (1 - d / 1.6) : 20; }
function tile(z, x, y) {
  const n = 2 ** z, rgb = Buffer.alloc(256 * 256 * 3);
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const lon = (x + (i + 0.5) / 256) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + 0.5) / 256) / n))) * 180 / Math.PI;
    const v = elev(lat, lon) + 32768, k = (j * 256 + i) * 3;
    rgb[k] = Math.floor(v / 256); rgb[k + 1] = Math.floor(v) % 256; rgb[k + 2] = Math.round((v % 1) * 256) % 256;
  }
  return png(256, 256, rgb);
}
const NOW = Date.now(), iso = (t) => new Date(t).toISOString().slice(0, 19) + "Z", DAY = 864e5;
const RFI = { schema: "osap-rfi/1", rules: "rfi-v1", built: new Date(NOW - 40 * 60e3).toISOString(), window: { days: 90, recent: 30, oldest: iso(NOW - 89 * DAY), newest: iso(NOW - DAY), complete: true },
  counts: { scenes: 1000, sites: 1, new: 0, quiet: 0 },
  sites: [{ id: "rfi-test", la: 13.75, lo: 100.5, r: 30, cells: 3, area: [[100.45, 13.7], [100.55, 13.7], [100.55, 13.8], [100.45, 13.8]], st: "recurring", hits: 9, looks: 12, days: 8, geo: 3,
    fix: { la: 13.75, lo: 100.5, a: 8, b: 4, az: 45, n: 6, g: 2 },
    recent: [2, 3], base: [4, 6], first: iso(NOW - 80 * DAY), last: iso(NOW - 3 * DAY), passes: [] }] };
const dist = (a, b) => Math.hypot((a[0] - b[0]) * 110.6, (a[1] - b[1]) * 108);

async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const m = r.request().url().match(/terrarium\/(\d+)\/(\d+)\/(\d+)\.png/);
    if (m) return r.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: tile(+m[1], +m[2], +m[3]) });
    return r.abort();
  });
  await ctx.route(/\/locked\/live-rfi\/rfi\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(RFI) }));
  await ctx.route(/\/locked\/live-nisar\//, (r) => r.fulfill({ status: 404, body: "" }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_TERRAIN_ANALYSIS && window.OSAP_RADARSITE, null, { timeout: 60000 }); await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}
const done = (p) => p.waitForFunction(() => { const s = window.OSAP_RADARSITE.state(); return !s.busy && (s.result && s.result.spots.length || s.err); }, null, { timeout: 120000 });
const state = (p) => p.evaluate(() => window.OSAP_RADARSITE.state());
const legend = (p) => p.evaluate(() => (document.querySelector(".rsleg") || {}).textContent || "");

/* ---------- desktop ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 1366, height: 860 } });
  await p.evaluate(() => window.OSAP_RFI.set(true));
  await p.waitForFunction(() => window.OSAP_RFI.data(), null, { timeout: 20000 });
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 10, { animate: false }); }); await p.waitForTimeout(500);
  await p.evaluate(() => { const l = window.OSAP_RFI.layer().getLayers().find((x) => /^site/.test(x.rfi)); l.openPopup(); }); await p.waitForTimeout(400);
  ok(await p.evaluate(() => /Narrow the search \(terrain\)/.test((document.querySelector("[data-radarsite]") || {}).textContent || "")), "desktop: the emitter pop-up has Narrow the search (terrain)");
  ok(await p.evaluate(() => document.querySelector("[data-radarsite]").getAttribute("data-radarsite") === "13.75,100.5,8,4,45"), "desktop: it carries the placed ellipse (8 x 4 km, 45 degrees)");
  await p.evaluate(() => document.querySelector("[data-radarsite]").click());
  await done(p); await p.waitForTimeout(600);
  let s = await state(p);
  ok(!s.err && s.result && s.kind === "narrow" && s.img, "desktop: worked out and shaded (" + (s.err || "") + ")");
  ok(s.result.h50 < s.result.h90 && s.result.h90 < s.result.g90, "desktop: 50 % area < 90 % area < the ellipse alone's 90 % area (" + [s.result.h50, s.result.h90, s.result.g90].join(" < ") + " cells)");
  ok(s.result.spots.length === 5 && dist([s.result.spots[0].lat, s.result.spots[0].lon], HILL) < 0.6, "desktop: five spots, spot 1 on the hill (" + dist([s.result.spots[0].lat, s.result.spots[0].lon], HILL).toFixed(2) + " km)");
  let t = await legend(p);
  ok(/Half the probability: [\d.,]+ km²/.test(t) && /90 %: [\d.,]+ km² \(position error alone: [\d.,]+ km²\)/.test(t), "desktop: legend gives the 50 % and 90 % areas and the ellipse alone (" + t.slice(0, 160) + ")");
  ok(/Fixed weather radars: learned from \d+ known sites/.test(t) && /not military or mobile/.test(t) && /not a finding/.test(t), "desktop: legend states what the profile learned from and its limits");
  ok(/Tested on \d+ sites it never saw/.test(t) && /the 90 % area held it \d+ % of the time/.test(t), "desktop: legend gives the profile's own held-out test");
  ok(await p.evaluate(() => [...document.querySelectorAll('[data-rsite="profile"] option')].map((o) => o.value).join() === "weather,fixed-military"), "desktop: the Kind of site picker offers weather and fixed military radars, weather first");
  ok(await p.evaluate(() => document.querySelectorAll(".rsspot").length === 5), "desktop: five numbered spots on the map");
  await p.evaluate(() => document.querySelector(".rsspot").parentElement && document.querySelectorAll(".leaflet-marker-icon.rsspot")[0].click()); await p.waitForTimeout(300);
  ok(await p.evaluate(() => { const q = document.querySelector(".leaflet-popup .rspop"); return !!q && /Likely spot \d/.test(q.textContent) && /% of the probability within 1 km/.test(q.textContent) && /47P/.test(q.textContent) && !!q.querySelector("[data-radarcov]"); }), "desktop: a spot's pop-up: its share, grid, and Radar coverage from here");
  ok(await p.evaluate(() => { const q = document.querySelector(".leaflet-popup .rspop"); if (!q) return false; const s2 = q.querySelector('a[href*="S2_L2A_CDAS"]'), ge = q.querySelector('a[href^="https://earth.google.com/web/@"]');
    return !!q.querySelector("[data-rsite-look]") && !!s2 && /zoom=15/.test(s2.href) && !!ge && s2.target === "_blank" && /noopener/.test(ge.rel); }), "desktop: a spot's pop-up has Aerial photos here, Sentinel-2 (last 60 days) and Google Earth");
  const spotLL = await p.evaluate(() => window.OSAP_RADARSITE.state().result.spots[0]);
  await p.evaluate(() => document.querySelector(".leaflet-popup .rspop [data-rsite-look]").click()); await p.waitForTimeout(400);
  ok(await p.evaluate((ll) => { const c = window.__asapMap.getCenter(); return window.OSAP_BASEMAP.get() === "sat" && window.__asapMap.getZoom() >= 16 && Math.abs(c.lat - ll.lat) < 0.002 && Math.abs(c.lng - ll.lon) < 0.002; }, spotLL), "desktop: Aerial photos here goes to the spot on the Satellite map, zoomed in");
  await p.evaluate(() => { window.OSAP_BASEMAP.set("grey"); window.__asapMap.setView([13.75, 100.5], 10, { animate: false }); }); await p.waitForTimeout(1500);
  if (OUT) await p.screenshot({ path: OUT + "/radarsite-narrow.png" });
  /* a second profile (a made-up one that shuns high ground): the picker appears and works the same place out again with it */
  await p.evaluate(() => window.OSAP_RADARSITE.addProfile({ id: "smoke-low", name: "Smoke low ground", f: window.OSAP_RADARSITE.M.MODEL.f, w: [0, 0, 0, -2, 0, 0, 0], b: 0, n: 80,
    test: { learned: 40, held_out: 40, by_sigma: [{ sigma_km: 5, search_ratio_median: 0.9, in90_pct: 90, in50_pct: 50 }] } }));
  await p.evaluate(() => window.OSAP_RADARSITE.narrow({ la: 13.75, lo: 100.5, a: 8, b: 4, az: 45 })); await done(p); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelectorAll('[data-rsite="profile"] option').length === 3), "desktop: a profile added from outside joins the picker");
  await p.evaluate(() => { const c = document.querySelector('[data-rsite="profile"]'); c.value = "smoke-low"; c.dispatchEvent(new Event("change", { bubbles: true })); });
  await done(p); await p.waitForTimeout(300);
  s = await state(p);
  ok(s.profile === "smoke-low" && s.result && dist([s.result.spots[0].lat, s.result.spots[0].lon], HILL) > 1.5 && /Smoke low ground: learned from 80/.test(await legend(p)), "desktop: switching profile reruns it with that profile (spot 1 off the hill, legend names it)");
  await p.evaluate(() => { const c = document.querySelector('[data-rsite="profile"]'); c.value = "fixed-military"; c.dispatchEvent(new Event("change", { bubbles: true })); });
  await done(p); await p.waitForTimeout(300);
  s = await state(p); t = await legend(p);
  ok(s.profile === "fixed-military" && dist([s.result.spots[0].lat, s.result.spots[0].lon], HILL) < 0.6 && /Fixed military radars: learned from \d+ known sites/.test(t) && /not mobile/.test(t), "desktop: the fixed military profile also puts spot 1 on the hill, legend names it and its limits");
  await p.evaluate(() => { const c = document.querySelector('[data-rsite="profile"]'); c.value = "weather"; c.dispatchEvent(new Event("change", { bubbles: true })); });
  await done(p); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('[data-rsite="clear"]').click()); await p.waitForTimeout(300);
  s = await state(p);
  ok(!s.result && !s.img && await p.evaluate(() => !document.querySelector(".rsspot")), "desktop: Clear empties the map");
  /* Terrain under the radar layer */
  const tl = async () => p.evaluate(() => [window.OSAP_TERRAIN_LAYERS.on("tint"), window.OSAP_TERRAIN_LAYERS.on("contour")]);
  ok(await p.evaluate(() => !!document.querySelector('[data-rfi="terrain"]')), "desktop: the radar layer has Terrain under the radar layer");
  await p.evaluate(() => { const c = document.querySelector('[data-rfi="terrain"]'); c.checked = true; c.dispatchEvent(new Event("change", { bubbles: true })); }); await p.waitForTimeout(300);
  const on = await tl();
  await p.evaluate(() => { const c = document.querySelector('[data-rfi="terrain"]'); c.checked = false; c.dispatchEvent(new Event("change", { bubbles: true })); }); await p.waitForTimeout(300);
  const off = await tl();
  ok(on[0] && on[1] && !off[0] && !off[1], "desktop: it turns Elevation colors and Contour lines on and off (" + JSON.stringify([on, off]) + ")");
  /* best radar spots */
  await p.evaluate(() => { window.OSAP_RFI.set(false); window.__asapMap.closePopup(); });
  await p.evaluate((c) => { window.__asapMap.setView(c, 10, { animate: false }); window.OSAP_ATAK.ring(c[0], c[1]); }, C0); await p.waitForTimeout(200);
  await p.click('#atk-ring [data-rk="terrain"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => /Best radar spots round here/.test((document.querySelector(".leaflet-popup .vsmenu") || {}).textContent || "")), "desktop: long-press Terrain lists Best radar spots round here");
  await p.evaluate(() => [...document.querySelectorAll(".vsmenu [data-vm]")].find((b) => /Best radar spots/.test(b.textContent)).click());
  await done(p); await p.waitForTimeout(400);
  s = await state(p);
  ok(!s.err && s.kind === "best" && s.result.spots.length === 5 && s.result.spots.every((x) => x.seen > 0), "desktop: five spots, each with the ground it sees (" + (s.err || s.result.spots.map((x) => Math.round(x.seen)).join(", ")) + " km²)");
  ok(dist([s.result.spots[0].lat, s.result.spots[0].lon], HILL) < 0.6 && s.result.spots[0].seen >= s.result.spots[4].seen, "desktop: the hill sees most and is spot 1");
  t = await legend(p);
  ok(/Best radar spots/.test(t) && /target 100 m up/.test(t), "desktop: legend says how the spots are ranked");
  ok(errors.length === 0, "desktop: no page errors " + JSON.stringify(errors.slice(0, 3)));
  await ctx.close();
}

/* ---------- phone ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 10); window.OSAP_RADARSITE.narrow({ la: 13.75, lo: 100.5, r: 20 }); });
  await done(p);
  const s = await state(p);
  ok(!s.err && s.result && s.result.spots.length === 5 && s.result.h90 < s.result.g90, "phone: an unplaced emitter (r 20 km) narrowed too");
  const sw = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  ok(sw, "phone: nothing wider than the screen");
  if (OUT) await p.screenshot({ path: OUT + "/radarsite-phone.png" });
  ok(errors.length === 0, "phone: no page errors " + JSON.stringify(errors.slice(0, 3)));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
