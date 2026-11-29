// Headless check of the landing zone finder (assets/osap-lz.js) on a desktop and a phone. Elevation tiles and OpenStreetMap
// (Overpass) are answered by made-up test data, so the check is the same every run; tools/lz_live.mjs checks the real hosts.
// The test ground round 13.75 N, 100.50 E: flat at 100 m with a steep slope east of 100.512 E, a forest to the north-west,
// a village to the south with a sports pitch in it, open farmland with a house in the middle, a lake, a power line running
// north-south, and a mapped helipad.
// Checks: no toolbar button; the long-press "Find LZ" and Area > Landing zones open it; a search finds candidates, every one
// outside forest, village, lake and the steep ground, clear of the power line and the house by at least the LZ radius;
// a 100 m LZ on the pitch inside the village is confined by the houses (10 to 1 approach) and a 50 m one is found there; every
// candidate has a clear approach; LZ sizes are the pathfinder sizes; on a phone, Area > Landing zones opens in half screen, the map numbers
// are sharp solid badges, a tapped candidate and its pop-up sit above the panel, and in Full window the switch stays in view; roads from residential up block, tracks do not; each candidate pop-up says "candidate from open data, verify on the ground" and
// gives an MGRS grid; the helipad is listed; a bigger LZ finds fewer; a failed Overpass request is reported as a failure
// with no candidates; the distance transform matches brute force; closing removes the marks; no page errors.
// Run from the repo root: node tests/lz_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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
const EAST = 100.512;
function elev(lat, lon) { return 100 + (lon > EAST ? (lon - EAST) * 108000 * 0.35 : 0); }   /* about 19 degrees east of EAST */
function tile(z, x, y) {
  const n = 2 ** z, rgb = Buffer.alloc(256 * 256 * 3);
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const lon = (x + (i + 0.5) / 256) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + 0.5) / 256) / n))) * 180 / Math.PI;
    const v = elev(lat, lon) + 32768, k = (j * 256 + i) * 3;
    rgb[k] = Math.floor(v / 256); rgb[k + 1] = Math.floor(v) % 256; rgb[k + 2] = Math.round((v % 1) * 256) % 256;
  }
  return png(256, 256, rgb);
}

/* ---------- made-up OpenStreetMap ---------- */
/* a vector tile with one layer "building" holding two squares (one underground), as Overture's buildings tiles have them */
function mvt() {
  const vi = (n) => { const o = []; while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } o.push(n); return o; };
  const fld = (f, t, body) => t === 2 ? [...vi(f * 8 + 2), ...vi(body.length), ...body] : [...vi(f * 8 + t), ...vi(body)];
  const str = (x) => [...Buffer.from(x)];
  const zz = (n) => (n << 1) ^ (n >> 31);
  const sq = (x, y, d) => [9, zz(x), zz(y), 26, zz(d), 0, zz(0), zz(d), zz(-d), 0, 15];
  const packed = (a) => a.flatMap(vi);
  const feat = (tags, g) => fld(2, 2, [...fld(2, 2, packed(tags)), ...fld(3, 0, 3), ...fld(4, 2, packed(g))]);
  const layer = [...fld(15, 0, 2), ...fld(1, 2, str("building")), ...feat([0, 0], sq(1000, 1000, 400)), ...feat([0, 1], sq(3000, 3000, 200)),
    ...fld(3, 2, str("is_underground")), ...fld(4, 2, fld(7, 0, 0)), ...fld(4, 2, fld(7, 0, 1)), ...fld(5, 0, 4096)];
  return fld(3, 2, layer);
}
const box = (s, w, n, e) => [{ lat: s, lon: w }, { lat: s, lon: e }, { lat: n, lon: e }, { lat: n, lon: w }, { lat: s, lon: w }];
const C0 = [13.75, 100.5];
const LINE_LON = 100.5035;
const HOUSE = [13.7485, 100.4930];
const OSM = { elements: [
  { type: "way", id: 1, tags: { landuse: "forest" }, geometry: box(13.752, 100.484, 13.766, 100.4985) },
  { type: "way", id: 2, tags: { landuse: "residential", name: "Test Village" }, geometry: box(13.733, 100.488, 13.7445, 100.507) },
  { type: "way", id: 3, tags: { leisure: "pitch", sport: "soccer" }, geometry: box(13.7383, 100.4965, 13.7400, 100.4983) },
  { type: "way", id: 4, tags: { landuse: "farmland" }, geometry: box(13.7455, 100.484, 13.7515, 100.502) },
  { type: "way", id: 5, tags: { building: "house" }, geometry: box(HOUSE[0] - 0.0001, HOUSE[1] - 0.0001, HOUSE[0] + 0.0001, HOUSE[1] + 0.0001) },
  { type: "way", id: 6, tags: { natural: "water" }, geometry: box(13.7525, 100.5045, 13.757, 100.5105) },
  { type: "way", id: 7, tags: { power: "line", voltage: "115000" }, geometry: [{ lat: 13.744, lon: LINE_LON }, { lat: 13.768, lon: LINE_LON }] },
  { type: "node", id: 8, lat: 13.7505, lon: 100.5005, tags: { aeroway: "helipad", name: "Test Pad" } },
  /* a grass strip across the farmland, about 860 m long */
  { type: "way", id: 9, tags: { aeroway: "runway", ref: "09/27", surface: "grass", width: "30" }, geometry: [{ lat: 13.7470, lon: 100.486 }, { lat: 13.7470, lon: 100.494 }] }
] };
/* the same obstacles as Postpass answers them: closed ways as polygons, the line as a line, the helipad as a point */
const PPOSM = { type: "FeatureCollection", features: OSM.elements.map((e) => {
  const c = (e.geometry || []).map((g) => [g.lon, g.lat]), closed = c.length > 3 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1];
  return { type: "Feature", properties: { osm_type: e.type[0].toUpperCase(), osm_id: e.id, tags: e.tags },
    geometry: e.type === "node" ? { type: "Point", coordinates: [e.lon, e.lat] } : closed ? { type: "Polygon", coordinates: [c] } : { type: "LineString", coordinates: c } };
}) };
const inBox = (p, s, w, n, e) => p[0] >= s && p[0] <= n && p[1] >= w && p[1] <= e;
const metres = (a, b) => { const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r; return Math.hypot(x, y) * 6371008.8; };

/* osmFail: every OpenStreetMap server answers 504; ppDown: Postpass alone is down and Overpass answers */
async function open(opts, osmFail, ppDown) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [], pp = [];
  let overpassCalls = 0;
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url();
    const m = u.match(/elevation-tiles-prod\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png/);
    if (m) return r.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: tile(+m[1], +m[2], +m[3]) });
    if (/postpass\.geofabrik\.de/.test(u)) { pp.push(r.request().postData() || ""); overpassCalls++; return osmFail || ppDown ? r.fulfill({ status: 503, body: "down" }) : r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(PPOSM) }); }
    if (/\/api\/interpreter/.test(u)) { overpassCalls++; return osmFail ? r.fulfill({ status: 504, body: "busy" }) : r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(OSM) }); }
    return r.abort();
  });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK, null, { timeout: 60000 }); await p.waitForTimeout(3500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors, pp, calls: () => overpassCalls };
}
const done = (p) => p.waitForFunction(() => window.OSAP_LZ && !window.OSAP_LZ.state().busy && (window.OSAP_LZ.state().res || window.OSAP_LZ.state().err), null, { timeout: 60000 });

/* ---------- Postpass down: the Overpass servers give the same answer ---------- */
const candsOf = (p) => p.evaluate(() => { const s = window.OSAP_LZ.state(); return s.res ? s.res.cands.map((k) => k.lat.toFixed(5) + "," + k.lon.toFixed(5)).join(" ") : "err " + s.err; });
let viaPostpass = "";
{
  const { ctx, p, errors, pp, calls } = await open({ viewport: { width: 1366, height: 860 } }, false, true);
  await p.evaluate((c) => window.__asapMap.setView(c, 14), C0);
  await p.evaluate(() => (window.OSAP_AREA_TOOLS || []).filter((t) => t.id === "lz")[0].run()); await p.waitForFunction(() => window.OSAP_LZ, null, { timeout: 15000 });
  await p.evaluate((c) => window.OSAP_LZ.at(c), C0); await done(p);
  const viaOverpass = await candsOf(p);
  ok(pp.length === 1 && calls() === 2 && !/^err/.test(viaOverpass), "fallback: Postpass down, one Overpass server answers and the search runs (" + calls() + " calls)");
  ok(/postpass_pointpolygon/.test(decodeURIComponent(pp[0])) && /ST_ClipByBox2D/.test(decodeURIComponent(pp[0])), "postpass: asks both tables, clipped to the window");
  await ctx.close();
  const o = await open({ viewport: { width: 1366, height: 860 } });
  await o.p.evaluate((c) => window.__asapMap.setView(c, 14), C0);
  await o.p.evaluate(() => (window.OSAP_AREA_TOOLS || []).filter((t) => t.id === "lz")[0].run()); await o.p.waitForFunction(() => window.OSAP_LZ, null, { timeout: 15000 });
  await o.p.evaluate((c) => window.OSAP_LZ.at(c), C0); await done(o.p);
  viaPostpass = await candsOf(o.p);
  ok(o.calls() === 1 && viaPostpass === viaOverpass, "postpass: Postpass alone answers and the candidates are the same as Overpass's (" + o.calls() + " calls)");
  ok(errors.length === 0 && o.errors.length === 0, "fallback: no page errors " + errors.concat(o.errors).join(" | "));
  await o.ctx.close();
}

/* ---------- a page from an older saved index.html has no OSAP_OSM: the finder fetches the reader itself ---------- */
{
  const o = await open({ viewport: { width: 1366, height: 860 } });
  await o.p.evaluate((c) => { delete window.OSAP_OSM; window.__asapMap.setView(c, 14); }, C0);
  await o.p.evaluate(() => (window.OSAP_AREA_TOOLS || []).filter((t) => t.id === "lz")[0].run()); await o.p.waitForFunction(() => window.OSAP_LZ, null, { timeout: 15000 });
  await o.p.evaluate((c) => window.OSAP_LZ.at(c), C0); await done(o.p);
  const got = await candsOf(o.p);
  ok(got === viaPostpass && await o.p.evaluate(() => !!window.OSAP_OSM), "stale page: no OSAP_OSM, the finder loads assets/osap-osm.js and gives the same candidates (" + got.slice(0, 60) + ")");
  ok(o.errors.length === 0, "stale page: no page errors " + o.errors.join(" | "));
  await o.ctx.close();
}
/* ---------- the reader cannot be fetched either: an error line, never a search that spins for ever ---------- */
{
  const o = await open({ viewport: { width: 1366, height: 860 } });
  await o.ctx.route(/assets\/osap-osm\.js/, (r) => r.abort());
  await o.p.evaluate((c) => { delete window.OSAP_OSM; window.__asapMap.setView(c, 14); }, C0);
  await o.p.evaluate(() => (window.OSAP_AREA_TOOLS || []).filter((t) => t.id === "lz")[0].run()); await o.p.waitForFunction(() => window.OSAP_LZ, null, { timeout: 15000 });
  await o.p.evaluate((c) => window.OSAP_LZ.at(c), C0); await done(o.p);
  const st = await o.p.evaluate(() => window.OSAP_LZ.state());
  ok(!st.busy && !st.res && /OpenStreetMap obstacles did not load/.test(st.err), "no reader: the search ends with an error line (" + st.err.slice(0, 90) + ")");
  await o.ctx.close();
}

/* ---------- desktop ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 1366, height: 860 } });
  /* no toolbar button (the toolbar already overflows on phones): Find LZ in the long-press menu and Area > Landing zones */
  ok(await p.evaluate(() => !document.querySelector('#atk-tools [data-atk="lz"]') && !window.OSAP_LZ), "desktop: no LZ toolbar button, and the finder is not loaded until used");
  await p.evaluate((c) => { window.__asapMap.setView(c, 14); window.OSAP_ATAK.ring(c[0], c[1]); }, [13.9, 100.6]); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !!document.querySelector('#atk-ring [data-rk="lz"]')), "desktop: long-press menu has Find LZ");
  await p.evaluate(() => window.OSAP_ATAK.close());
  await p.evaluate(() => (window.OSAP_AREA_TOOLS || []).filter((t) => t.id === "lz")[0].run());
  await p.waitForFunction(() => window.OSAP_LZ && window.OSAP_LZ.isOpen(), null, { timeout: 15000 });
  ok(await p.evaluate(() => { const c = document.getElementById("lz-card"); return !!c && !c.hidden && /Draw an area first/.test(c.textContent) && /Find landing zones/.test(c.textContent); }), "desktop: Landing zones with no area drawn opens the card and asks for an area");

  /* distance transform against brute force on a small random grid */
  ok(await p.evaluate(() => {
    const w = 23, h = 17, b = new Uint8Array(w * h); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < b.length; i++) b[i] = rnd() < 0.08 ? 1 : 0;
    const d = window.OSAP_LZ.edt(b, w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = Infinity; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (b[j * w + i]) m = Math.min(m, (i - x) ** 2 + (j - y) ** 2);
      if (Math.abs(d[y * w + x] - m) > 1e-6) return false;
    }
    return true;
  }), "desktop: distance transform matches brute force");
  ok(await p.evaluate(() => { const f = window.OSAP_LZ.obCls; return f({ power: "line" })[0] === 3 && f({ building: "yes" })[0] === 1 && f({ landuse: "forest" })[0] === 2 && f({ landuse: "farmland" }) === null && window.OSAP_LZ.surfCls({ leisure: "pitch" }) === 3 && f({ highway: "residential" })[0] === 12 && f({ highway: "track" }) === null && f({ highway: "unclassified" }) === null; }), "desktop: obstacle and surface classes (roads from residential up block, tracks do not)");
  ok(await p.evaluate(() => !/maxsize/.test(window.OSAP_LZ.query([13.7, 100.4, 13.8, 100.6]))), "desktop: Overpass query declares no [maxsize]");

  await p.evaluate((c) => window.OSAP_LZ.at(c), C0);
  await done(p);
  const st = await p.evaluate(() => { const s = window.OSAP_LZ.state(); return { err: s.err, cands: s.res ? s.res.cands.map((k) => ({ lat: k.lat, lon: k.lon, clearD: k.clearD, mean: k.mean, max: k.max, near: k.near, surface: k.surface, open: k.open, axes: k.axes })) : [], pads: s.res ? s.res.pads : [] }; });
  ok(!st.err && st.cands.length >= 3, "desktop: search finds candidates (" + st.cands.length + ")" + (st.err ? " " + st.err : ""));
  const R = 50;
  const bad = st.cands.filter((k) => { const p0 = [k.lat, k.lon];
    return inBox(p0, 13.752, 100.484, 13.766, 100.4985) || (inBox(p0, 13.733, 100.488, 13.7445, 100.507) && !inBox(p0, 13.7383, 100.4965, 13.7400, 100.4983)) ||
      inBox(p0, 13.7525, 100.5045, 13.757, 100.5105) || k.lon > EAST - 0.0003; });
  ok(bad.length === 0, "desktop: no candidate in forest, village, lake or steep ground " + JSON.stringify(bad));
  const nearLine = st.cands.filter((k) => k.lat > 13.744 && k.lat < 13.768 && metres([k.lat, k.lon], [k.lat, LINE_LON]) < R + 10);
  ok(nearLine.length === 0, "desktop: every candidate is clear of the power line by the LZ radius plus its margin " + JSON.stringify(nearLine));
  ok(st.cands.every((k) => metres([k.lat, k.lon], HOUSE) >= R + 10), "desktop: every candidate is clear of the house");
  const onPitch = st.cands.filter((k) => inBox([k.lat, k.lon], 13.7383, 100.4965, 13.7400, 100.4983));
  ok(onPitch.every((k) => !k.axes.length && k.open.length <= 3), "desktop: a 100 m LZ on the sports pitch inside the village is confined by the houses round it (10 to 1): no straight-through axis " + JSON.stringify(onPitch.map((k) => k.open)));
  ok(st.cands.every((k) => k.open && k.open.length >= 1), "desktop: every candidate has at least one clear approach direction");
  ok(st.cands.some((k) => k.axes && k.axes.length >= 1), "desktop: open farmland gives a straight-through approach axis");
  ok(st.cands.some((k) => k.surface === "Farmland"), "desktop: a candidate on the farmland says so");
  ok(st.cands.every((k) => k.clearD >= 100 && k.max <= 7.01), "desktop: every candidate is at least 100 m clear with slope within 7 degrees");
  ok(st.cands.some((k) => k.near.some((o) => o.n === "Power or cable line")), "desktop: nearby power line is reported in a candidate");
  ok(await p.evaluate(() => /Only 1 building is mapped/.test(document.getElementById("lz-card").textContent)), "desktop: thin building mapping is warned about");
  ok(st.pads.length === 1 && st.pads[0].name === "Test Pad", "desktop: mapped helipad is listed");
  ok(await p.evaluate(() => document.querySelectorAll(".leaflet-lzpane-pane path.leaflet-interactive").length >= 3), "desktop: candidate circles are drawn on the map");
  /* a 100 m search also marks open ground that takes only a 50 m LZ (the village pitch), numbered after the 100 m candidates */
  const sm = await p.evaluate(() => { const r = window.OSAP_LZ.state().res; return { n: r.cands.length, small: (r.small || []).map((k) => ({ lat: k.lat, lon: k.lon, clearD: k.clearD, rank: k.rank, small: k.small })) }; });
  ok(sm.small.length >= 1 && sm.small.every((k, i) => k.small === 50 && k.clearD >= 50 && k.clearD < 100 && k.rank === sm.n + i + 1), "desktop: 50 m only spots are marked too, each 50 to 100 m clear, numbered after the rest " + JSON.stringify(sm.small.map((k) => [k.rank, k.clearD])));
  ok(sm.small.some((k) => inBox([k.lat, k.lon], 13.7383, 100.4965, 13.7400, 100.4983)), "desktop: the sports pitch in the village is one of the 50 m spots");
  ok(await p.evaluate((n) => document.querySelectorAll("#lz-card li[data-lzi]").length === n && /Also 50 m only \(UH-60 and smaller\)/.test(document.getElementById("lz-card").textContent) && document.querySelectorAll(".leaflet-tooltip.lznum.s").length >= 1 && getComputedStyle(document.querySelector(".leaflet-tooltip.lznum.s")).backgroundColor === "rgb(123, 31, 162)", sm.n + sm.small.length + (await p.evaluate(() => { const a = window.OSAP_LZ.state().res.at; return a && (a.fits || a.small) ? 1 : 0; }))), "desktop: the list has a 50 m only section and the map has purple numbered spots");
  ok(await p.evaluate(() => { const t = [...document.querySelectorAll("#lz-card li[data-lzi] .lzac")].map((e) => e.textContent); return t.length && /^Aircraft: CH-47 with sling load, CH-47, UH-60, UH-1, AH-64, MH-6, OH-58/.test(t[0]) && t.some((x) => /^Aircraft: UH-60, UH-1, AH-64, MH-6, OH-58$/.test(x)); }), "desktop: each candidate lists the aircraft it takes (100 m: up to CH-47 with sling load; 50 m: UH-60 and smaller)");
  ok(await p.evaluate((sm) => window.OSAP_LZ.state().res.small.every((k) => !!k._m)), "desktop: every 50 m spot has its map mark", sm);
  /* the search point itself (open farmland) is checked and offered as P, ahead of the ranked list */
  const at = await p.evaluate(() => { const a = window.OSAP_LZ.state().res.at; return a && { fits: a.fits, clearD: a.clearD, why: a.why, m: !!a._m }; });
  ok(at && at.fits && at.clearD >= 100 && at.m && await p.evaluate(() => { const l = document.querySelector("#lz-card li.p"); return !!l && /Your search point/.test(document.getElementById("lz-card").textContent) && l.querySelector("b.n").textContent === "P" && !!document.querySelector(".leaflet-tooltip.lznum.p"); }),
    "desktop: the search point takes the LZ and is offered as P " + JSON.stringify(at));
  /* the mapped runway is listed and drawn, with its length, width, surface and heading */
  const rw = await p.evaluate(() => (window.OSAP_LZ.state().res.strips || []).map((t) => ({ kind: t.kind, ref: t.ref, len: t.len, wid: t.wid, surface: t.surface, hd: t.hd, m: !!t._m })));
  ok(rw.length === 1 && rw[0].kind === "Runway" && rw[0].ref === "09/27" && Math.abs(rw[0].len - 864) < 20 && rw[0].wid === 30 && rw[0].surface === "grass" && Math.abs(rw[0].hd - 90) <= 1 && rw[0].m, "desktop: the mapped runway is listed with length, width, surface and heading " + JSON.stringify(rw));
  ok(await p.evaluate(() => { const l = document.querySelector("#lz-card li[data-lzs]"); return !!l && /Runway 09\/27/.test(l.textContent) && /864 m × 30 m/.test(l.textContent) && /OpenStreetMap/.test(document.getElementById("lz-card").textContent); }), "desktop: the runway's list entry names it and its source");
  // Save to folder (assets/osap-places.js): the candidates as the analyst's own points in a folder that already exists
  const lzF = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("osap-places") || "{}"); const id = "ftestlz01"; s.folders = (s.folders || []).concat([{ id, name: "HLZ recce", parent: "" }]); localStorage.setItem("osap-places", JSON.stringify(s)); return id; });
  await p.click('#lz-card [data-lz="places"]'); await p.waitForTimeout(200);
  await p.selectOption("#plcsv-f", "fid:" + lzF); await p.evaluate(() => document.querySelector('#plcsv [data-sv="save"]').click()); await p.waitForTimeout(200);
  const lzSaved = await p.evaluate((f) => { const P = JSON.parse(localStorage.getItem("osap-atak-pts") || "[]").filter((x) => x.from && x.from.tool === "lz"), st = window.OSAP_PLACES.state(); return { n: P.length, filed: P.every((x) => st.of["pt:" + x.id] === f), hlz: P.some((x) => /^HLZ 1/.test(x.n)), note: P.every((x) => /verify on the ground/.test(x.note)), drawn: document.querySelectorAll(".leaflet-atakpane-pane .atk-pt").length }; }, lzF);
  ok(lzSaved.n >= 2 && lzSaved.filed && lzSaved.hlz && lzSaved.note && lzSaved.drawn >= lzSaved.n, "desktop: Save to folder files the candidate HLZs as points in the chosen folder, each with the finder's caveat " + JSON.stringify(lzSaved));
  ok(/Runway 09\/27/.test(await p.evaluate(() => window.OSAP_LZ._kml(window.OSAP_LZ.state().res))) && /LZ at search point/.test(await p.evaluate(() => window.OSAP_LZ._kml(window.OSAP_LZ.state().res))), "desktop: the TAK package carries the runway and the search point LZ");
  await p.click("#lz-card li.p"); await p.waitForTimeout(400);
  ok(/Candidate LZ at your search point: candidate from open data/.test(await p.evaluate(() => { const e = document.querySelector(".leaflet-popup-content"); return e ? e.textContent : ""; })), "desktop: P's pop-up says it is the search point and a candidate from open data");
  /* building footprints: a vector tile decodes to its squares, the underground one flagged */
  const mv = await p.evaluate((b) => window.OSAP_LZ.mvtPolys(new Uint8Array(b).buffer, "building").map((f) => ({ u: f.props.is_underground, n: f.rings[0].length, x: f.rings[0][0][0], y: f.rings[0][0][1], ext: f.ext })), mvt());
  ok(mv.length === 2 && mv[0].u === false && mv[1].u === true && mv[0].n === 4 && mv[0].x === 1000 && mv[0].y === 1000 && mv[0].ext === 4096, "desktop: building footprint tiles decode " + JSON.stringify(mv));
  /* with footprints loaded, land cover's "built area" no longer blocks bare ground on its own, and each footprint does;
     with too few footprints for the built-up land (no coverage), land cover goes on blocking */
  const fp = await p.evaluate(() => {
    const L = window.OSAP_LZ, win = L.windowFor([13.75, 100.5], 600), n = win.w * win.h, E = new Float32Array(n).fill(100), lc = new Uint8Array(n).fill(11);
    const at = (x, y) => y * win.w + x, mid = Math.floor(win.w / 2);
    for (let y = mid - 20; y < mid + 20; y++) for (let x = mid - 20; x < mid + 20; x++) lc[at(x, y)] = 7;
    const sq = [[mid + 30, mid + 30], [mid + 34, mid + 30], [mid + 34, mid + 34], [mid + 30, mid + 34]];
    const o = { o: [13.75, 100.5], radius: 500, size: 50, slope: 7, lc };
    const a = L.analyse(win, E, [], o), b = L.analyse(win, E, [], Object.assign({ bld: { rings: [sq], n: 200 } }, o)), c = L.analyse(win, E, [], Object.assign({ bld: { rings: [sq], n: 3 } }, o));
    return { noFp: a.OBC[at(mid, mid)], fp: b.OBC[at(mid, mid)], fpBld: b.OBC[at(mid + 32, mid + 32)], thin: c.OBC[at(mid, mid)], fpOk: b.counts.fpOk, cover: (b.cands.filter((k) => /Built-up/.test(k.cover))[0] || {}).cover || "" };
  });
  ok(fp.noFp === 6 && fp.fp === 0 && fp.fpBld === 1 && fp.thin === 6 && fp.fpOk === 1, "desktop: footprints replace land cover's built-up guess (blocked only without them or where they are too few) " + JSON.stringify(fp));
  await p.click("#lz-card li[data-lzi='1']"); await p.waitForTimeout(500);
  const pop = await p.evaluate(() => { const e = document.querySelector(".leaflet-popup-content"); return e ? e.textContent : ""; });
  ok(/candidate from open data, verify on the ground/.test(pop), "desktop: pop-up says candidate from open data, verify on the ground");
  ok(/Grid:\s*47P\s?[A-Z]{2}\s?\d{5}\s?\d{5}/.test(pop), "desktop: pop-up gives an MGRS grid (" + (pop.match(/Grid:[^C]*/) || [""])[0].trim() + ")");
  ok(/Slope:.*average.*steepest/.test(pop) && /Clear ground: about \d+ m across/.test(pop), "desktop: pop-up gives slope and clear size");
  ok(/Aircraft that fit \(pathfinder landing point sizes\): CH-47 with sling load/.test(pop), "desktop: pop-up lists the aircraft that fit");
  ok(/Approach and departure \(10:1 clearance\): (clear straight through along \d{3}°–\d{3}°|confined)/.test(pop), "desktop: pop-up gives the approach and departure directions (" + (pop.match(/Approach and departure[^.]*/) || [""])[0].slice(0, 120) + ")");
  ok(await p.evaluate(() => !!document.querySelector(".leaflet-popup-content [data-keep-pop] [data-lzcopy]")), "desktop: pop-up keeps its Copy button");
  await p.check("#lz-mask"); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !!document.querySelector(".leaflet-lzpane-pane img.lzmask")), "desktop: Show blocked ground draws the mask");
  if (OUT) await p.screenshot({ path: OUT + "/lz-desktop.png" });

  /* a two-ship LZ (250 m) needs more room: fewer or equal candidates, each 250 m clear */
  await p.selectOption("#lz-d", "250"); await p.click('#lz-card [data-lz="find"]'); await done(p);
  const big = await p.evaluate(() => window.OSAP_LZ.state().res.cands.map((k) => k.clearD));
  ok(big.length <= st.cands.length && big.every((d) => d >= 250), "desktop: a 250 m LZ finds " + big.length + ", each at least 250 m clear");
  /* a size 3 (UH-60, 50 m) LZ fits the pitch with room to approach over the houses */
  await p.selectOption("#lz-d", "50"); await p.click('#lz-card [data-lz="find"]'); await done(p);
  const small = await p.evaluate(() => window.OSAP_LZ.state().res.cands.map((k) => ({ lat: k.lat, lon: k.lon, open: k.open })));
  ok(small.some((k) => inBox([k.lat, k.lon], 13.7383, 100.4965, 13.7400, 100.4983)), "desktop: a 50 m LZ on the sports pitch inside the village is found " + JSON.stringify(small.map((k) => [+k.lat.toFixed(4), +k.lon.toFixed(4)])));
  ok(await p.evaluate(() => [...document.querySelectorAll("#lz-d option")].map((o) => o.value).join(",") === "25,35,50,80,100,150,250"), "desktop: LZ sizes are the pathfinder sizes 1 to 5 plus larger areas");
  await p.selectOption("#lz-d", "100");

  /* Area menu: Landing zones searches inside the drawn area */
  ok(await p.evaluate(() => (window.OSAP_AREA_TOOLS || []).some((t) => t.id === "lz" && t.label === "Landing zones")), "desktop: Area menu offers Landing zones");
  await p.evaluate(() => window.TSAP.areaApi.setArea([[13.745, 100.484], [13.752, 100.484], [13.752, 100.5025], [13.745, 100.5025]])); await p.waitForTimeout(300);
  await p.evaluate(() => window.OSAP_AREA_TOOLS.filter((t) => t.id === "lz")[0].run()); await p.waitForTimeout(200); await done(p);
  const ar = await p.evaluate(() => window.OSAP_LZ.state().res.cands.map((k) => [k.lat, k.lon]));
  ok(ar.length >= 1 && ar.every((q) => inBox(q, 13.745, 100.484, 13.752, 100.5025)), "desktop: area search keeps candidates inside the drawn area (" + ar.length + ")");

  ok(await p.evaluate(() => { const c = document.getElementById("lz-dock").getBoundingClientRect(), m = window.__asapMap.getContainer().getBoundingClientRect(); return !!document.querySelector("#lz-dock.osplit #lz-card") && Math.abs(c.right - innerWidth) < 2 && Math.abs(c.top - Math.max(0, m.top)) < 2 && c.width <= 482; }), "desktop: split view docks the card on the right, under the header");
  ok(await p.evaluate(() => { const h = document.querySelector("#lz-dock > .osheet-h"); return !!h && h.offsetHeight > 0 && h.querySelector(".osh-t b").textContent === "Landing zones" && [...h.querySelectorAll(".osh-b button")].map((b) => b.textContent).join("/") === "Map/Half/Full"; }), "desktop: the docked card has the Map / Half / Full bar, titled Landing zones");
  ok(await p.evaluate(() => { const pad = window.OSAP_SPLIT.clear(document.getElementById("lz-dock")), m = window.__asapMap, b = m.getBounds(); return window.OSAP_LZ.state().res.cands.every((k) => { const pt = m.latLngToContainerPoint([k.lat, k.lon]); return pt.x >= pad.tl[0] && pt.x <= m.getSize().x - pad.br[0]; }); }), "desktop: every candidate is in the part of the map the panel leaves clear");
  await p.click('#lz-card [data-lz="close"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.querySelectorAll(".leaflet-lzpane-pane path, .leaflet-lzpane-pane img").length === 0 && document.getElementById("lz-card").hidden), "desktop: Close removes the card and the marks");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}

/* ---------- phone, long-press, and a failed Overpass request ---------- */
{
  const { ctx, p, errors, calls } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, true);
  await p.evaluate((c) => { window.__asapMap.setView(c, 14); window.OSAP_ATAK.ring(c[0], c[1]); }, C0); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !!document.querySelector('#atk-ring [data-rk="lz"]')), "phone: long-press menu has Find LZ");
  await p.evaluate(() => document.querySelector('#atk-ring [data-rk="lz"]').click());
  await p.waitForFunction(() => window.OSAP_LZ, null, { timeout: 15000 }); await done(p);
  const st = await p.evaluate(() => { const s = window.OSAP_LZ.state(); return { err: s.err, res: !!s.res }; });
  ok(!st.res && /OpenStreetMap obstacles did not load/.test(st.err) && calls() >= 4, "phone: failed Overpass (all hosts) is reported as a failure, no candidates: " + st.err);
  /* split view (the default): the card is the bottom half of the screen, the map above it stays usable */
  ok(await p.evaluate(() => { const c = document.getElementById("lz-card"), d = c.closest("#lz-dock"), r = c.getBoundingClientRect(); return !!d && d.classList.contains("osplit") && !d.hidden && r.top >= innerHeight * 0.45 - 2 && Math.abs(r.bottom - innerHeight) < 2 && r.left === 0; }), "phone: split view puts the card in the bottom half");
  ok(await p.evaluate(() => { const b = document.querySelector("#lz-card [data-osplit]"); return !!b && b.textContent === "Full window"; }), "phone: the card has a Full window switch");
  await p.click("#lz-card [data-osplit]"); await p.waitForTimeout(200);
  ok(await p.evaluate(() => { const c = document.getElementById("lz-card"); return c.classList.contains("lzdock") && c.closest(".leaflet-bottom.leaflet-left") !== null && document.getElementById("lz-dock").hidden && localStorage.getItem("osap.split") === "0"; }), "phone: Full window puts the card back on the map and is remembered");
  ok(await p.evaluate(() => { const c = document.getElementById("lz-card").getBoundingClientRect(), t = document.getElementById("atk-tools").getBoundingClientRect(); return c.left >= 0 && c.right <= t.left; }), "phone: the card fits beside the toolbar");
  ok(await p.evaluate(() => document.querySelector("#lz-card [data-osplit]").textContent === "Half screen"), "phone: the switch then offers Half screen");
  await p.click("#lz-card [data-osplit]"); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById("lz-dock").hidden && !!document.querySelector("#lz-dock #lz-card")), "phone: Half screen docks it again");
  await p.evaluate(() => window.OSAP_LZ.close());
  ok(await p.evaluate(() => document.getElementById("lz-dock").hidden), "phone: Close hides the docked panel");
  if (OUT) await p.screenshot({ path: OUT + "/lz-phone.png" });
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}

/* ---------- phone, Area > Landing zones with results: half screen, sharp numbers, tapping a candidate ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  await p.evaluate((c) => window.__asapMap.setView(c, 14), C0);
  await p.evaluate(() => window.TSAP.areaApi.setArea([[13.745, 100.484], [13.752, 100.484], [13.752, 100.5025], [13.745, 100.5025]])); await p.waitForTimeout(300);
  await p.evaluate(() => window.OSAP_AREA_TOOLS.filter((t) => t.id === "lz")[0].run()); await p.waitForTimeout(300); await done(p);
  ok(await p.evaluate(() => !!document.querySelector("#lz-dock.osplit:not([hidden]) #lz-card")), "phone results: Landing zones opens in half screen");
  {
    const sz = () => p.evaluate(() => { const d = document.getElementById("lz-dock"), r = d.getBoundingClientRect(); return { stop: d.getAttribute("data-osheet"), h: r.height, vh: innerHeight, bar: !!d.querySelector(":scope > .osheet-h .osh-b") }; });
    const go = async (t) => { await p.click('#lz-dock > .osheet-h .osh-b button:text-is("' + t + '")'); await p.waitForTimeout(350); };
    const h0 = await sz();
    await go("Map"); const hm = await sz();
    await go("Full"); const hf = await sz();
    await go("Half"); const hh = await sz();
    ok(h0.bar && h0.stop === "half" && hm.stop === "min" && hm.h < 90 && hf.stop === "full" && hf.h > hf.vh * 0.8 && hh.stop === "half" && Math.abs(hh.h - h0.h) < 4, "phone results: the Map / Half / Full bar folds the card to its bar, fills the screen and comes back (" + [h0, hm, hf, hh].map((x) => x.stop + " " + Math.round(x.h)).join(", ") + ")");
    if (OUT) { await go("Map"); await p.screenshot({ path: OUT + "/lz-phone-map.png" }); await go("Half"); await p.screenshot({ path: OUT + "/lz-phone-half.png" }); }
  }
  const tip = await p.evaluate(() => { const t = document.querySelector(".leaflet-tooltip.lznum"); if (!t) return null; const c = getComputedStyle(t); return { bg: c.backgroundColor, col: c.color, ts: c.textShadow, op: c.opacity, h: t.getBoundingClientRect().height }; });
  ok(!!tip && tip.bg === "rgb(46, 125, 50)" && tip.col === "rgb(255, 255, 255)" && tip.ts === "none" && tip.op === "1" && Math.abs(tip.h - 24) < 0.5, "phone results: candidate numbers are solid green badges with white text, no blurred shadow, full opacity " + JSON.stringify(tip));
  /* tapping a candidate in the list centres it in the strip of map above the panel, with its pop-up there too */
  await p.click("#lz-card li[data-lzi='0']"); await p.waitForTimeout(700);
  const pos = await p.evaluate(() => { const m = window.__asapMap, k = window.OSAP_LZ.state().res.cands[0], pt = m.latLngToContainerPoint([k.lat, k.lon]), mt = m.getContainer().getBoundingClientRect().top, top = document.querySelector("#lz-dock #lz-card").getBoundingClientRect().top, pop = document.querySelector(".leaflet-popup"); return { y: pt.y + mt, top, mt, pop: pop ? pop.getBoundingClientRect() : null }; });
  ok(pos.y > pos.mt && pos.y < pos.top - 10, "phone results: the tapped candidate is in the map above the panel (y " + Math.round(pos.y) + ", panel top " + Math.round(pos.top) + ")");
  ok(!!pos.pop && pos.pop.top >= pos.mt - 1 && pos.pop.bottom <= pos.top + 1, "phone results: its pop-up fits above the panel");
  /* Full window: the title bar with the Half screen switch stays in view while the list scrolls */
  await p.evaluate(() => window.__asapMap.closePopup());
  await p.click("#lz-card [data-osplit]"); await p.waitForTimeout(200);
  await p.evaluate(() => { document.getElementById("lz-card").scrollTop = 10000; }); await p.waitForTimeout(150);
  ok(await p.evaluate(() => { const c = document.getElementById("lz-card"), b = c.querySelector("[data-osplit]"), cr = c.getBoundingClientRect(), br = b.getBoundingClientRect(); return c.scrollTop > 50 && br.top >= cr.top - 1 && br.bottom <= cr.bottom + 1 && b.textContent === "Half screen"; }), "phone results: in Full window the Half screen switch stays in view after scrolling the list");
  await p.click("#lz-card [data-osplit]"); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById("lz-dock").hidden), "phone results: Half screen docks it again");
  if (OUT) await p.screenshot({ path: OUT + "/lz-phone-results.png" });
  ok(errors.length === 0, "phone results: no page errors " + errors.join(" | "));
  await ctx.close();
}

await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
