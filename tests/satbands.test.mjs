// Sentinel-2 band views (assets/osap-sat.js, 4 Dec 2026): band files found per item, each view's bands, composite and index
// pixels on fixed scales (same value -> same color on every date), the color ramps, the view a report's words suggest, and the
// before/after pair picked round a report's day. Run: node tests/satbands.test.mjs
import { createRequire } from "node:module";
const T = createRequire(import.meta.url)("../assets/osap-sat.js");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// band files: Earth Search asset keys first, else the sentinel-cogs file next to TCI.tif
const tci = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/36/U/UA/2026/11/S2B_X/TCI.tif";
const fb = T.bandUrls({ assets: {} }, tci);
ok(fb.B12 === tci.replace("TCI.tif", "B12.tif") && fb.B8A === tci.replace("TCI.tif", "B8A.tif") && Object.keys(fb).length === 7, "band files next to TCI.tif: B02, B03, B04, B08, B8A, B11, B12");
const own = T.bandUrls({ assets: { swir22: { href: "https://example.org/x/B12.tif" }, nir: { href: "javascript:alert(1)//B08.tif" } } }, "https://example.org/x/visual.jpg");
ok(own.B12 === "https://example.org/x/B12.tif" && !own.B08 && Object.keys(own).length === 1, "the item's own asset links are used; non-https links are dropped");

// views
const ids = T.VIEWS.map((v) => v.id);
ok(same(ids, ["natural", "cir", "swir", "urban", "ndvi", "ndwi", "nbr"]), "views: " + ids.join(", "));
ok(T.viewOf("nope").id === "natural" && T.viewOf("swir").id === "swir", "an unknown view id falls back to natural color");
const it = { b: fb };
ok(same(T.viewUrls(T.viewOf("swir"), it), ["B12", "B8A", "B04"].map((b) => tci.replace("TCI.tif", b + ".tif"))), "short-wave infrared reads B12, B8A, B04 in that order");
ok(T.viewUrls(T.viewOf("nbr"), { b: { B08: "https://x/B08.tif" } }) === null, "a view with a band missing is not drawn from that tile");
ok(T.viewUrls(T.viewOf("natural"), it) === null, "natural color has no band list (drawn from the true-color picture)");

// composites: reflectance / max onto 1..255, offset taken off (processing baseline 04.00 adds 1000)
const cir = T.viewOf("cir");
ok(same(T.viewPixel(cir, [6000, 2500, 2500], 1000), [255, 128, 128]), "color infrared: NIR 0.5 full bright, red/green 0.15 of 0.3 half");
ok(same(T.viewPixel(cir, [6000, 2500, 2500], 1000), T.viewPixel(cir, [6000, 2500, 2500], 1000)), "fixed scale: the same values give the same color on any date");
ok(T.viewPixel(cir, [0, 2500, 2500], 0) === null, "a 0 in any band is no data");
ok(same(T.viewPixel(cir, [500, 100, 100], 1000), [1, 1, 1]), "below the offset draws at 1 (not taken for no data)");

// indices
const ndvi = T.viewOf("ndvi"), ndwi = T.viewOf("ndwi"), nbr = T.viewOf("nbr");
ok(same(T.viewPixel(ndvi, [9500, 200], 0), [27, 120, 55]), "NDVI above 0.9 draws the darkest green");
const veg = T.viewPixel(ndvi, [5000, 1000], 0), bare = T.viewPixel(ndvi, [2400, 2000], 0), wat = T.viewPixel(ndvi, [300, 600], 0);
ok(veg[1] > veg[0] && bare[0] > bare[2] && wat[2] > wat[0], "NDVI: plants green, bare ground brown, water (below 0) blue-grey, not brown");
const water = T.viewPixel(ndwi, [800, 200], 0), land = T.viewPixel(ndwi, [800, 3000], 0);
ok(water[2] > water[0] && land[0] > land[2], "NDWI: water (green > NIR) blue, land tan");
ok(same(T.rampAt(ndwi.ramp, 0.0001).slice(0, 3), T.rampAt(ndwi.ramp, 0.0001)) && T.rampAt(ndwi.ramp, -0.0001)[2] < T.rampAt(ndwi.ramp, 0.0001)[2], "NDWI: hard step at 0 between land and water");
const burnt = T.viewPixel(nbr, [1200, 2400], 0), green = T.viewPixel(nbr, [4000, 800], 0);
ok(burnt[0] > burnt[1] && green[1] > green[0], "NBR: burnt ground red-black, healthy plants green");
ok(same(T.rampAt(ndvi.ramp, -5), ndvi.ramp[0][1]) && same(T.rampAt(ndvi.ramp, 5), ndvi.ramp[ndvi.ramp.length - 1][1]), "ramp ends hold past the scale");
ok(T.viewPixel(ndvi, [1000, 1000], 1000) === null, "index with both bands at zero reflectance is no data");

// view a report's words suggest
const sv = (t) => T.suggestView(t);
ok(sv("Wildfire forces evacuation near Chiang Mai") === "swir" && sv("Fire at fuel depot after drone strike") === "swir", "fire and strike words -> short-wave infrared");
ok(sv("Flooding in Hat Yai as river bursts banks") === "ndwi" && sv("Typhoon makes landfall") === "ndwi", "flood and storm words -> water index");
ok(sv("Drought hits rice crops in Isan") === "ndvi" && sv("Illegal logging in protected forest") === "ndvi", "crop and forest words -> vegetation index");
ok(sv("New construction at reclamation site") === "urban", "building words -> urban false color");
ok(sv("Minister meets ambassador") === "natural" && sv("Ceasefire talks resume") === "natural" && sv("") === "natural", "other reports -> natural color (ceasefire is not a fire)");

// passes round a report's day
const D = 864e5, day = Date.parse("2026-11-10T00:00:00Z");
const P = (k, d, c) => ({ key: k, t: day + d * D + 3.6e6 * 4, cloud: c });
const passes = [P("a", 12, 5), P("b", 3, 80), P("c", 1, 4), P("d", -2, 60), P("e", -6, 8), P("f", -20, 2)].sort((x, y) => y.t - x.t);
const pr = T.pickAround(passes, day + 3.6e6 * 10, 20);
ok(pr.after.key === "c" && pr.before.key === "e", "after = first clear pass from the report day, before = last clear pass ahead of it");
const pr2 = T.pickAround([P("x", 2, 90), P("y", -3, 90)].sort((x, y) => y.t - x.t), day, 20);
ok(pr2.after.key === "x" && pr2.before.key === "y", "no clear pass: the nearest passes either side");
const pr3 = T.pickAround([P("e", -6, 8), P("f", -20, 2)], day, 20);
ok(pr3.after.key === "e" && pr3.before.key === "f", "no pass yet after the report: the newest pass, and a clear one before it");
const pr4 = T.pickAround(passes, NaN, 20);
ok(pr4.after && pr4.after.key === "a", "no report day: the usual newest-clear default");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
