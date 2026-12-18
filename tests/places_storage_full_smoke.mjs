// Saving My places folders and NAI/TAI areas when this browser's storage is full (Shane 18 Dec 2026: his SITREP and watch area
// tree did not save because neighbour-report caches had filled the ~5 MB store, and the import still said "Tree imported").
// - a full store whose space is held by the rebuildable caches ("asap-xrecs-*"): the tree import and the area import both save,
//   after the caches are let go (as saved points already do, assets/osap-atak.js)
// - a full store with nothing to let go: the tree import says it was not imported and changes nothing; the area import says so too
// Run from the repo root: node tests/places_storage_full_smoke.mjs   (needs playwright + Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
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
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }

const TREE = { schema: "osap-places-tree/1", folders: [{ id: "fsitreps", name: "SITREPs", parent: "", col: "#0c8599" }, { id: "fsrsudan", name: "Sudan", parent: "fsitreps" }],
  refs: { "ly:fx-fire": ["fsrsudan"], "ai:aoi-sdkhartoum": ["fsrsudan"] }, hide: [] };
const GEO = { type: "FeatureCollection", features: [{ type: "Feature", properties: { id: "aoi-sdkhartoum", type: "NAI", name: "Khartoum and Omdurman", country: "sd" },
  geometry: { type: "Polygon", coordinates: [[[32.3, 15.35], [32.75, 15.35], [32.75, 15.85], [32.3, 15.85], [32.3, 15.35]]] } }] };

/* fills the store to the brim: in caches ("asap-xrecs-*") when cache is true, else in a key nothing may drop */
const fill = (p, cache) => p.evaluate((cache) => {
  const pre = cache ? "asap-xrecs-z" : "osap-test-fill-", chunk = "x".repeat(256 * 1024); let n = 0;
  for (let size = chunk.length; size >= 16; size = Math.floor(size / 2)) {
    for (;;) { try { localStorage.setItem(pre + n, chunk.slice(0, size)); n++; } catch (e) { break; } }
  }
  let full = false; try { localStorage.setItem("osap-test-probe", "y".repeat(2048)); localStorage.removeItem("osap-test-probe"); } catch (e) { full = true; }
  return full ? n : -1;
}, cache);
const clearFill = (p) => p.evaluate(() => { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (/^(asap-xrecs-z|osap-test-fill-)/.test(k)) localStorage.removeItem(k); } });

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 900 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-desk", "off"); } } catch (e) {} });
const errors = [];
const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.OSAP_PLACES && window.OSAP_AOI, null, { timeout: 60000 }); await p.waitForTimeout(2000);

// 1. a store full of nothing but rebuildable caches: both imports save
ok((await fill(p, true)) > 0, "the store is filled with neighbour-report caches");
let r = await p.evaluate((g) => window.OSAP_AOI.importGeoJSON(g), GEO);
ok(r && r.added === 1 && !r.err, "the area import saves once the caches are let go", r);
ok(await p.evaluate(() => (JSON.parse(localStorage.getItem("osap-aoi")) || []).some((a) => a.id === "aoi-sdkhartoum")), "the area is in the store");
ok(await p.evaluate(() => { for (let i = 0; i < localStorage.length; i++) if (/^asap-xrecs-z/.test(localStorage.key(i))) return false; return true; }), "the filler caches were let go");
await fill(p, true);
let msg = await p.evaluate((t) => { try { return window.OSAP_PLACES.importText(JSON.stringify(t), "tree.json"); } catch (e) { return "threw " + e.message; } }, TREE);
ok(/^Tree imported: 2 folders added/.test(msg), "the tree import saves once the caches are let go", msg);
let s = await p.evaluate(() => JSON.parse(localStorage.getItem("osap-places")));
ok(s && s.folders.length === 2 && s.of["ai:aoi-sdkhartoum"] === "fsrsudan" && s.of["ly:fx-fire"] === "fsrsudan", "the folders and references are in the store", s);
await clearFill(p);

// 2. a store full of things nothing may drop: no false "imported"
const TREE2 = { schema: "osap-places-tree/1", folders: [{ id: "fwatch", name: "Watch areas", parent: "" }], refs: {}, hide: [] };
const GEO2 = { type: "FeatureCollection", features: [{ type: "Feature", properties: { id: "aoi-krstrait", type: "NAI", name: "Korea Strait", country: "kr" },
  geometry: { type: "Polygon", coordinates: [[[128.6, 34.0], [130.0, 34.0], [130.0, 35.3], [128.6, 35.3], [128.6, 34.0]]] } }] };
ok((await fill(p, false)) > 0, "the store is filled with data nothing may drop");
msg = await p.evaluate((t) => { try { return window.OSAP_PLACES.importText(JSON.stringify(t), "tree.json"); } catch (e) { return "threw " + e.message; } }, TREE2);
ok(/storage for OSAP is full/.test(msg) && !/Tree imported/.test(msg), "the tree import says the store is full", msg);
s = await p.evaluate(() => JSON.parse(localStorage.getItem("osap-places")));
ok(s && s.folders.length === 2 && !s.folders.some((f) => f.id === "fwatch"), "and the tree is unchanged", s && s.folders);
r = await p.evaluate((g) => window.OSAP_AOI.importGeoJSON(g), GEO2);
ok(r && /storage for OSAP is full/.test(r.err || ""), "the area import says the store is full", r);
ok(await p.evaluate(() => !(JSON.parse(localStorage.getItem("osap-aoi")) || []).some((a) => a.id === "aoi-krstrait")), "and the area is not half-saved");
await clearFill(p);
ok(!errors.length, "no page errors", errors);

await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
