// Unit test for the outside-map addresses and the number keys' saved choices (assets/osap-mapkeys.js). No browser.
// Run: node tests/mapkeys.test.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const M = require("../assets/osap-mapkeys.js"), L = require("../assets/osap-leave.js");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const at = (id, a = 25.1972, o = 55.2744, z = 16) => M.link(id, a, o, z);
const want = {
  gmap: "https://www.google.com/maps/@?api=1&map_action=map&center=25.1972%2C55.2744&zoom=16&basemap=satellite",
  gsv: "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=25.1972%2C55.2744",
  yandex: "https://yandex.com/maps/?ll=55.2744%2C25.1972&z=16&l=sat",
  ypano: "https://yandex.com/maps/?ll=55.2744%2C25.1972&z=17&panorama%5Bpoint%5D=55.2744%2C25.1972",
  bing: "https://www.bing.com/maps?cp=25.1972~55.2744&lvl=16&style=a",
  dgis: "https://2gis.com/?m=55.2744%2C25.1972%2F16",
  osm: "https://www.openstreetmap.org/?mlat=25.1972&mlon=55.2744#map=16/25.1972/55.2744",
  mapillary: "https://www.mapillary.com/app/?lat=25.1972&lng=55.2744&z=16",
  panoramax: "https://api.panoramax.xyz/#focus=map&map=16/25.1972/55.2744",
};
for (const [k, u] of Object.entries(want)) ok(at(k) === u, k + ": " + at(k));
ok(/^https:\/\/earth\.google\.com\/web\/@25\.1972,55\.2744,0a,\d+d,35y,0h,0t,0r$/.test(at("gearth")), "gearth: " + at("gearth"));
const d = (z) => +/,(\d+)d,/.exec(at("gearth", 25, 55, z))[1];
ok(Math.abs(d(15) / d(16) - 2) < 0.01, "Google Earth's height doubles for each zoom level out");
ok(M.OUT.every((x) => at(x[0]).startsWith("https://")) && M.OUT.length === 10, "every service has a secure address");
ok(/z=19&/.test(at("yandex", 1, 2, 20)) && /lvl=20&/.test(at("bing", 1, 2, 21)) && /zoom=17&/.test(at("gmap", 1, 2, 16.6)), "zoom is rounded and kept inside what each service takes");
ok(/ll=-170%2C/.test(at("yandex", 10, 190)) && /center=-33\.5%2C-70\.25&/.test(at("gmap", -33.5, -70.25)), "a map panned past the date line gives a real longitude; south and west stay negative");
ok(!/e-/.test(at("gmap", 0.0000004, 0.0000004)), "a spot at 0, 0 is written plainly");
ok(at("nope") === "" && at("gmap", NaN, 1) === "" && at("gmap", 95, 1) === "", "no address for an unknown service or a spot that is not one");
ok(["yandex", "ypano", "dgis"].every((k) => L.risk(at(k)) && L.liveMap(at(k))) && ["gmap", "gsv", "gearth", "bing", "osm", "mapillary", "panoramax"].every((k) => !L.risk(at(k))), "the Russian services stop on the Leaving OSAP card, as live maps; the others open");
ok(!L.liveMap("https://yandex.com/news/1") && !L.liveMap("https://tass.ru/?m=1"), "an ordinary Russian page is not taken for a map");
const c0 = M.clean(null), c1 = M.clean({ on: false, k: { 1: "o:yandex", 2: "", 3: "<img>", 4: 7, 5: "b:esri:arcgis/navigation" }, seen: { gmap: 1 } });
ok(c0.on && c0.k[1] === "b:sat" && c0.k[9] === "o:gsv", "defaults: on, 1 is Satellite, 9 is Street View");
ok(!c1.on && c1.k[1] === "o:yandex" && c1.k[2] === "" && c1.k[3] === M.DEF[3] && c1.k[4] === M.DEF[4] && c1.k[5] === "b:esri:arcgis/navigation" && c1.seen.gmap === 1, "saved choices are kept, a cleared key stays cleared, a broken one goes back to its default");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
