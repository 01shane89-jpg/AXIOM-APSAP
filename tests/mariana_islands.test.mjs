// The Mariana Islands (gu): one place for two US territories, Guam (GU) and the Northern Mariana Islands (MP). No network, no browser.
//   node tests/mariana_islands.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { COUNTRIES, ccFromA2, ccFromA3, ccFromName, ccsAt, ccsInText } from "../tools/geo_cc.mjs";
import { writeAreas, nwsItems } from "../tools/warn_areas.mjs";
let bad = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) bad++; };

const C = COUNTRIES.filter((c) => c.id === "gu");
ok(C.length === 1 && C[0].name === "Mariana Islands", "one place, chosen like a country");
ok(["GU", "MP"].every((a) => ccFromA2(a) === "gu") && ["GUM", "MNP"].every((a) => ccFromA3(a) === "gu"), "both territories' codes lead to it");
ok(["Guam", "Northern Mariana Islands", "Mariana Islands", "CNMI"].every((n) => ccFromName(n) === "gu"), "so do both names");
for (const [n, la, lo] of [["Hagåtña", 13.476, 144.749], ["Andersen", 13.584, 144.93], ["Rota", 14.15, 145.2], ["Tinian", 15.0, 145.63], ["Saipan", 15.19, 145.75], ["Pagan", 18.11, 145.77]])
  ok(ccsAt(la, lo).join() === "gu", n + " stands on it");
ok(!ccsAt(9.5, 138.1).includes("gu") && !ccsAt(24.78, 141.3).includes("gu"), "Yap and Iwo Jima do not");
ok(ccsInText("Typhoon nears Saipan").includes("gu") && ccsInText("Bombers land on Guam").includes("gu"), "a headline naming an island reaches it");
ok(!ccsInText("US destroyers leave the naval base at Rota, Spain").includes("gu"), "Rota alone does not: the naval station of that name is in Spain");

// every file the page asks for by name
const world = fs.readFileSync("data/basemap/world-countries.js", "utf8"), ring = fs.readFileSync("data/basemap/country-outlines.js", "utf8");
ok(/"id":"gu"[^{]*"bounds"/.test(world) && ring.includes('"Mariana Islands"') && !ring.includes('"N. Mariana Is."'), "the islands have one outline");
ok(["gum", "mnp"].every((a) => fs.existsSync(`data/basemap/ts12/${a}.js`)), "each territory has its sea line");
const W = {}; new Function("window", fs.readFileSync("data/sof/gu.js", "utf8"))(W);
const S = W.ASAP_SOF.gu, src = JSON.parse(fs.readFileSync("source/sof/gu.json", "utf8")), P = ["airports", "seaports", "hospitals", "exercises"].flatMap((k) => S[k]);
ok(JSON.stringify(S) === JSON.stringify(src), "the page's file is the researched one");
ok(P.length > 10 && P.every((p) => /^https:/.test(p.src) && p.srcname && p.coord_basis && /^[0-9a-f]{64}$/.test(p.fp)), "every airport, port, hospital and exercise carries its source");
ok(P.every((p) => ccsAt(p.lat, p.lon, 0.1).includes("gu")), "and stands on the islands");
ok(S.advisory === null && S.posts.length === 0, "US soil: no travel advisory and no embassy");

// the islands' weather warnings never overwrite the mainland's
const cwd = process.cwd(), feeds = JSON.parse(fs.readFileSync("tools/warning_feeds.json", "utf8")).feeds.filter((f) => f.type === "nws");
ok(feeds.length === 2 && feeds.some((f) => f.cc === "gu" && /area=GU,MP/.test(f.url)), "the US National Weather Service is read for Guam and the Northern Marianas");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marianas-")); process.chdir(dir);
const alert = (id) => nwsItems({ features: [{ id: "https://api.weather.gov/alerts/" + id, geometry: null, properties: { headline: "TEST Typhoon Warning " + id, areaDesc: "Guam", severity: "Extreme", sent: "2026-12-23T01:00:00+10:00",
  affectedZones: ["https://api.weather.gov/zones/forecast/GUZ001"] } }] });
const shape = async () => JSON.stringify({ geometry: { type: "Polygon", coordinates: [[[144.6, 13.2], [145, 13.2], [145, 13.7], [144.6, 13.7], [144.6, 13.2]]] } });
const read = (cc) => { const w = {}; new Function("window", fs.readFileSync(`data/live/warn-areas/${cc}.js`, "utf8"))(w); return w.ASAP_WARNAREA[cc]; };
const log = console.log; console.log = () => {};
await writeAreas(alert("us"), "now", shape); await writeAreas(alert("gu"), "now", shape, { cc: "gu" }); console.log = log;
ok(/ us$/.test(read("us").items[0].t) && / gu$/.test(read("gu").items[0].t) && read("gu").zones["forecast/GUZ001"].length === 1, "their areas go to a file of their own");
process.chdir(cwd); fs.rmSync(dir, { recursive: true });
console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
