// Satellite before/after helpers (assets/osap-sat.js): the Earth Search query, Sentinel-2 items grouped into passes (newer
// processing of a tile kept), the default before/after pair, WGS84 -> UTM against PROJ (pyproj 3, EPSG 326xx/327xx) and the
// web-map grid. Run: node tests/sat.test.mjs
import { createRequire } from "node:module";
const T = createRequire(import.meta.url)("../assets/osap-sat.js");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// bbox and query
const bb = T.bboxOf([[50.3, 30.4], [50.55, 30.4], [50.55, 30.7], [50.3, 30.7]]);
ok(JSON.stringify(bb) === JSON.stringify([30.4, 50.3, 30.7, 50.55]), "bbox of a drawn area is [w,s,e,n]");
ok(T.bboxOf([]) === null && T.bboxOf([[NaN, 1]]) === null, "no bbox for an empty or broken area");
const u = T.searchUrl(bb, Date.parse("2026-07-21T00:00:00Z"), Date.parse("2026-10-19T07:00:00Z"), 100);
ok(u === "https://earth-search.aws.element84.com/v1/search?collections=sentinel-2-l2a&bbox=30.4,50.3,30.7,50.55&datetime=2026-07-21T00:00:00Z/2026-10-19T07:00:00Z&limit=100&sortby=-properties.datetime", "Earth Search GET query (no preflight): " + u);

// passes
const feat = (id, dt, cc, extra) => ({ id, properties: Object.assign({ datetime: dt, "eo:cloud_cover": cc, platform: id.startsWith("S2B") ? "sentinel-2b" : "sentinel-2a", "grid:code": "MGRS-" + id.split("_")[1] }, extra || {}),
  assets: { visual: { href: "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/x/" + id + "/TCI.tif" } },
  links: [{ rel: "self", href: "https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/" + id }] });
const F = [
  feat("S2A_36UUA_20261018_1_L2A", "2026-10-18T09:16:31Z", 99.9),
  feat("S2A_36UUB_20261018_1_L2A", "2026-10-18T09:16:17Z", 98.1),
  feat("S2B_36UUA_20261013_0_L2A", "2026-10-13T09:06:00Z", 4.2),
  feat("S2B_36UUA_20261013_1_L2A", "2026-10-13T09:06:00Z", 3.8),
  feat("S2A_36UUA_20260918_0_L2A", "2026-09-18T09:16:00Z", 12),
  feat("S2B_36UUA_20260913_0_L2A", "2026-09-13T09:06:00Z", 60),
  feat("S2A_36UUA_20260828_0_L2A", "2026-08-28T09:16:00Z", 1),
  { id: "bad", properties: { datetime: "2026-10-01T00:00:00Z" }, assets: { visual: { href: "javascript:alert(1)" } } },
  { id: "bad2", properties: { datetime: "nope" }, assets: { visual: { href: "https://x/TCI.tif" } } }
];
const P = T.groupPasses(F);
ok(P.length === 5, "5 passes (two tiles of one pass merged, broken items dropped): " + P.map((p) => p.key).join(" "));
ok(P[0].key === "S2A_2026-10-18" && P[0].items.length === 2 && Math.abs(P[0].cloud - 99) < 0.01, "newest pass first, two tiles, mean cloud");
const p13 = P.find((p) => p.date === "2026-10-13");
ok(p13.items.length === 1 && p13.items[0].id === "S2B_36UUA_20261013_1_L2A", "a tile processed twice keeps the newer processing");
ok(p13.items[0].stac === "https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/S2B_36UUA_20261013_1_L2A", "each scene keeps its STAC item link");
ok(P.every((p) => p.items.every((i) => /^https:\/\//.test(i.href))), "only https picture links kept");

// default pair
const d = T.pickDefault(P, 20, 30);
ok(d.after && d.after.date === "2026-10-13", "after = newest clear pass (cloudy 18 Oct skipped): " + (d.after && d.after.date));
ok(d.before && d.before.date === "2026-09-18", "before = clear pass nearest 30 days earlier: " + (d.before && d.before.date));
const d2 = T.pickDefault(P.filter((p) => p.cloud > 50), 20, 30);
ok(d2.after && d2.after.date === "2026-10-18" && d2.before && d2.before.date === "2026-09-13", "no clear pass: newest, and the nearest older one");
ok(T.pickDefault([], 20, 30).after === null, "no passes: nothing picked");
const real = T.groupPasses([feat("S2A_36UUA_20261005_1_L2A", "2026-10-05T09:06:00Z", 2.2), feat("S2B_36UUA_20260908_0_L2A", "2026-09-08T09:06:00Z", 35.9), feat("S2C_36UUA_20260906_0_L2A", "2026-09-06T09:16:00Z", 73.8)]);
const d3 = T.pickDefault(real, 20, 30);
ok(d3.before && d3.before.date === "2026-09-08", "no clear before: the least cloudy within 12 days of the target, not the nearest (" + (d3.before && d3.before.date) + ")");

// UTM against PROJ
const REF = [[51.5074, -0.1278, 30, false, 699316.234, 5710163.758], [50.45, 30.52, 36, false, 323940.495, 5591604.544], [-33.87, 151.21, 56, true, 334435.706, 6250816.398],
  [13.75, 100.5, 47, false, 662176.290, 1520582.494], [64.1, -21.9, 27, false, 456137.554, 7108467.417], [50.45, 35.9, 36, false, 705871.577, 5592684.578]];
for (const [la, lo, z, s, E, N] of REF) { const m = T.utm(la, lo, z, s), e = Math.hypot(m[0] - E, m[1] - N); ok(e < 0.01, `UTM ${z}${s ? "S" : "N"} ${la},${lo} within 1 cm of PROJ (${(e * 100).toFixed(3)} cm)`); }
ok(JSON.stringify(T.utmOf(32636)) === '{"zone":36,"south":false}' && JSON.stringify(T.utmOf(32756)) === '{"zone":56,"south":true}' && T.utmOf(3857) === null, "EPSG code -> UTM zone");

// web-map grid
ok(Math.abs(T.latOfY(T.mercY(50.3)) - 50.3) < 1e-9, "mercator round trip");
const g = T.gridLL([30.4, 50.3, 30.7, 50.55], 100, 40, 16);
ok(g.nx === 8 && g.ny === 4 && g.ll.length === 32, "grid nodes every 16 px plus the far edge");
ok(Math.abs(g.ll[0][0] - 50.55) < 1e-9 && Math.abs(g.ll[0][1] - 30.4) < 1e-9 && Math.abs(g.ll[31][0] - 50.3) < 1e-9 && Math.abs(g.ll[31][1] - 30.7) < 1e-9, "grid corners on the bbox corners");
ok(T.cloudTxt(0.3) === "<1% cloud" && T.cloudTxt(12.6) === "13% cloud" && T.cloudTxt(null) === "cloud ?", "cloud text");
const k = T.sizeKm([30.4, 50.3, 30.7, 50.55]); ok(Math.abs(k[0] - 21.3) < 0.3 && Math.abs(k[1] - 27.6) < 0.3, "area size in km " + k.map((x) => x.toFixed(1)).join(" x "));

// bright ground: the 16-bit bands of an item, the L2A offset and the one fixed stretch (Jebel Dukhan, Bahrain, 2026-11-16: 90 % of
// the TCI pixels around the radar were 255; the B04 / B03 / B02 values there ran 1300 to 6500)
const it0 = P.find((p) => p.date === "2026-10-13").items[0];
ok(JSON.stringify(it0.bands) === JSON.stringify(["B04", "B03", "B02"].map((b) => "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/x/S2B_36UUA_20261013_1_L2A/" + b + ".tif")), "bands next to TCI.tif when the item lists none");
const fb = { id: "S2B_39RVJ_20261114_0_L2A", properties: { datetime: "2026-11-14T07:07:00Z" }, assets: { visual: { href: "https://h/a/TCI.tif" }, red: { href: "https://h/a/B04.tif" }, green: { href: "https://h/a/B03.tif" }, blue: { href: "javascript:x" } } };
ok(JSON.stringify(T.bandsOf(fb, "https://h/a/TCI.tif")) === '["https://h/a/B04.tif","https://h/a/B03.tif","https://h/a/B02.tif"]', "listed band links used, an unsafe one replaced by the file next to TCI.tif");
ok(T.bandsOf({ assets: {} }, "https://h/a/visual.tif") === null, "no bands when unsure where they are");
ok(T.boaOffset({ "s2:processing_baseline": "05.11" }, 0) === 1000 && T.boaOffset({ "s2:processing_baseline": "03.01" }, Date.now()) === 0, "offset 1000 from processing baseline 04.00");
ok(T.boaOffset({}, Date.parse("2026-11-14")) === 1000 && T.boaOffset({}, Date.parse("2021-06-01")) === 0 && T.boaOffset({ "earthsearch:boa_offset_applied": true, "s2:processing_baseline": "05.11" }, 0) === 0, "offset by date when the baseline is missing, none when already applied");
ok(T.stretch(0, 1000) === 0 && T.stretch(900, 1000) === 1 && T.stretch(3500, 1000) === 128 && T.stretch(6000, 1000) === 255 && T.stretch(9000, 1000) === 255, "stretch: 0 is no data, reflectance 0 to 50 % onto 1..255");

// pixel edges: a box widened to the tile's 10 m grid (tile corner 399960, 2790240)
ok(JSON.stringify(T.snap([454203.2, 2879951.7, 454398.9, 2880100], [399960, 2790240, 509760, 2900040], 10)) === "[454200,2879950,454400,2880100]", "box snapped outward to whole pixels");
// ---------- older pictures (Landsat) ----------
const box = [100.7, 13.6, 100.8, 13.7], ring = (w, s, e, n) => ({ type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] }), ALL = ring(99, 12, 102, 15);
const ls = (id, sat, dt, cc, geo, extra) => ({ id, geometry: geo || ALL, properties: Object.assign({ datetime: dt, platform: "LANDSAT_" + sat, "eo:cloud_cover": cc, "view:sun_elevation": 45 }, extra || {}) });
ok(T.lsUrl(true, box, Date.parse("1972-07-25"), Date.parse("1976-12-31"), 50) === "https://landsatlook.usgs.gov/stac-server/search?collections=landsat-c2l1&bbox=100.7,13.6,100.8,13.7&datetime=1972-07-25T00:00:00Z/1976-12-31T00:00:00Z&limit=50&sortby=%2Bproperties.datetime", "USGS query, oldest first");
const M = T.lsPasses([
  ls("LM01_L1GS_138051_19721009_20200909_02_T2", 1, "1972-10-09T03:06:00Z", 1),
  ls("LM01_L1TP_138051_19721219_20200909_02_T2", 1, "1972-12-19T03:06:00Z", 2), ls("LM01_L1TP_138050_19721219_20200909_02_T2", 1, "1972-12-19T03:05:30Z", 4),
  ls("LM01_L1TP_138051_19730106_20200909_02_T2", 1, "1973-01-06T03:06:00Z", 90),
  ls("LM02_L1TP_138051_19750301_20200909_02_T2", 2, "1975-03-01T03:06:00Z", 0, ring(99, 12, 100.72, 15)),
  ls("LM02_L1TP_138051_19750401_20200909_02_T2", 2, "1975-04-01T15:06:00Z", 0, ALL, { "view:sun_elevation": -20 }),
  ls("../evil", 1, "1974-01-01T00:00:00Z", 0), ls("LT05_L2SP_129051_19900131_20200916_02_T1_SR", 5, "1990-01-31T03:00:00Z", 2), null, {}
], true, box);
ok(M.map((p) => p.key).join() === "LS1M_1973-01-06,LS1M_1972-12-19,LS1M_1972-10-09", "1970s scenes joined by day, newest first; night, mostly outside, foreign and broken ones left out: " + M.map((p) => p.key).join());
ok(M[1].items.length === 2 && M[1].cloud === 3 && M[1].ls.res === 60 && M[1].ls.cover === 1 && !M[1].ls.rough && M[2].ls.rough, "60 m, cloud averaged, rough position marked");
ok(T.pickOldest(M, 20).key === "LS1M_1972-12-19", "oldest: the first clear one in place, not the rough earlier one");
ok(T.pickOldest([M[0]], 20).key === "LS1M_1973-01-06" && T.pickOldest([], 20) === null, "oldest: a cloudy one when it is all there is, none for none");
const L7 = T.lsPasses([ls("LE07_L2SP_129051_20040115_20200916_02_T1_SR", 7, "2004-01-15T03:20:00Z", 0), ls("LT05_L2SP_129051_20040620_20200916_02_T1_SR", 5, "2004-06-20T03:20:00Z", 10), ls("LE07_L2SP_129051_20021226_20200916_02_T1_SR", 7, "2002-12-26T03:26:00Z", 10)], false, box);
ok(L7.find((p) => p.date === "2004-01-15").ls.striped && !L7.find((p) => p.date === "2002-12-26").ls.striped && L7[0].ls.res === 30, "Landsat 7 marked striped after May 2003 only");
const aft = Date.parse("2026-12-31T04:00:00Z");
ok(T.pickYear(L7, 2004, aft, 20).sat === "Landsat 5", "year: a whole picture before a striped one");
ok(T.pickYear(L7, 1999, aft, 20) === null && T.pickYear(L7, 2004, Date.parse("2004-01-10"), 20) === null, "year: none in that year, none after the After picture");
const p10 = { key: "s", t: Date.parse("2016-07-01"), cloud: 5 }, p30 = { key: "l", t: Date.parse("2016-12-30"), cloud: 5, ls: { res: 30, cover: 1 } }, p10b = { key: "s2", t: Date.parse("2016-01-08"), cloud: 15 };
ok(T.pickYear([p10, p30, p10b], 2016, aft, 20).key === "s2", "year: the sharper, then the same time of year (across New Year)");
ok(T.lsBands(T.viewOf("natural"), false).q === "bands=red,green,blue&rescale=7273,18182&rescale=7273,18182&rescale=7273,18182", "natural color scale = Level-2 reflectance 0 to 0.3");
ok(T.lsBands(T.viewOf("natural"), true).q === "bands=nir08,red,green", "1970s scanners: infrared, red, green");
const tl = T.lsTiles(box, 512, 527);
ok(tl.every((t) => t.z >= 7 && t.z <= 12 && t.y >= 0) && Math.min(...tl.map((t) => t.px)) <= 0 && Math.max(...tl.map((t) => t.px + t.w)) >= 512 && Math.min(...tl.map((t) => t.py)) <= 0 && Math.max(...tl.map((t) => t.py + t.h)) >= 526 && tl.length <= 25, "tiles cover the whole picture (" + tl.length + " at zoom " + tl[0].z + ")");
ok(T.lsTiles([179.95, 10, 180.05, 10.1], 512, 512).every((t) => t.x >= 0 && t.x < 2 ** t.z), "tiles wrap at the date line");
const gp = new Uint8ClampedArray(400); for (let i = 0; i < 100; i++) { gp[i * 4] = 50 + i; gp[i * 4 + 3] = 255; } ok(T.span98(gp, 0)[0] === 51 && T.span98(gp, 0)[1] === 147, "contrast stretch from the 2nd to the 98th percentile");
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
