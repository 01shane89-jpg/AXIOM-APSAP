// The area each US weather warning covers (tools/warn_areas.mjs): the Weather Service's own fields read into items, shapes
// simplified and packed for the page, zones used when a warning has no shape, and the fetch step's limits.
// Run from the repo root: node tests/warn_areas.test.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { outer, simplify, pack, nwsItems, build, writeAreas } from "../tools/warn_areas.mjs";
let bad = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
const box = (x, y, d) => [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]];
const feat = (id, o = {}, geometry = null) => ({ id, geometry, properties: { "@id": "https://api.weather.gov/alerts/" + id, headline: "Test Warning " + id, areaDesc: "Alpha, XX; Beta, XX", severity: "Severe",
  sent: "2026-12-23T02:00:00-06:00", expires: "2026-12-23T03:00:00-06:00", ends: null, description: "TEST\n\nDetails.", affectedZones: ["https://api.weather.gov/zones/county/XXC001"], ...o } });

ok(outer({ type: "GeometryCollection", geometries: [{ type: "Polygon", coordinates: [box(0, 0, 1), box(0.4, 0.4, 0.1)] }, { type: "MultiPolygon", coordinates: [[box(2, 2, 1)]] }] }).length === 2, "outer rings of every kind of shape, holes left out");
const wavy = []; for (let i = 0; i <= 20000; i++) { const a = i / 20000 * 2 * Math.PI; wavy.push([-90 + Math.cos(a) * (1 + 0.002 * Math.sin(400 * a)), 30 + Math.sin(a)]); }
const s = simplify(wavy, 0.02);
ok(s.length > 8 && s.length < 60 && wavy.every((p) => Math.abs(Math.hypot(p[0] + 90, p[1] - 30) - 1) < 0.01), "a 20,001-point coastline becomes " + s.length + " points");
ok(s.every(([x, y]) => Math.abs(Math.hypot(x + 90, y - 30) - 1) < 0.03), "and every point left is on the coastline");
const p = pack({ type: "MultiPolygon", coordinates: [[box(-81.8, 24.5, 0.001)], [box(-90, 30, 1)]] });
ok(p.length === 2 && p[0][0] === 30 && p[0][1] === -90, "rings are [lat, lon, ...], the biggest first");
ok(p[1].length === 8 && p[1][0] < p[1][4], "an islet smaller than the simplifying keeps a box round it");
ok(pack({ type: "MultiPolygon", coordinates: Array.from({ length: 90 }, (_, i) => [box(i, 0, 0.5)]) }).length === 60, "at most 60 rings a zone");

const items = nwsItems({ features: [feat("a", {}, { type: "Polygon", coordinates: [box(-90, 30, 1)] }), feat("b"), feat("c", { affectedZones: ["https://api.weather.gov/zones/county/XXC002", "https://evil.example/zones/../x"] }), { properties: { headline: "No link" } }] });
ok(items.length === 3 && items[0].link === "https://api.weather.gov/alerts/a.cap", "the link is the one the old feed gave, so nothing already sent is sent again; an alert without one is left out");
ok(/^Area: Alpha, XX; Beta, XX\. TEST Details\.$/.test(items[0].summary) && items[0].expires === "2026-12-23T03:00:00-06:00", "the summary starts with the places named; no end time falls back to the expiry");
ok(items[2].zones.join() === "county/XXC002", "only well-formed zone ids are ever fetched");
ok(nwsItems({}).length === 0 && nwsItems(null).length === 0, "an empty answer gives no items");
const b = build(items, { "county/XXC001": { r: [[1, 2, 3, 4, 5, 6]] } }, "now");
ok(b.body.items[0].g.length === 1 && !b.body.items[0].z && b.body.items[1].z.join() === "county/XXC001" && b.none === 1, "a warning's own shape is used, else its zones; one with neither is counted");

const cwd = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "warnareas-")); process.chdir(dir);
const asked = [], get = async (u) => { asked.push(u); if (/XXC002/.test(u)) throw new Error("HTTP 500"); return JSON.stringify({ geometry: { type: "Polygon", coordinates: [box(-95, 35, 1)] } }); };
const read = () => { const window = {}; new Function("window", fs.readFileSync("data/live/warn-areas/us.js", "utf8"))(window); return window.ASAP_WARNAREA.us; };
await writeAreas(items, "now", get);
ok(asked.length === 2 && read().items.length === 3 && read().zones["county/XXC001"][0][0] === 35, "each zone is fetched once and the page's file reads back");
await writeAreas(items, "now", get);
ok(asked.length === 3 && /XXC002/.test(asked[2]), "a zone already held is not asked for again; one that failed is");
await writeAreas(nwsItems({ features: [feat("d", { affectedZones: ["https://api.weather.gov/zones/county/XXC009"] })] }), "now", get, { ms: -1 });
ok(asked.length === 3 && read().items.length === 1, "out of time: the file is still written, the zones come next run");
process.chdir(cwd); fs.rmSync(dir, { recursive: true });
console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
