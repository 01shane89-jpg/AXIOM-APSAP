// Map layers switched on from a My places folder that has areas show inside those areas only (assets/osap-places.js "layers kept to
// a folder's area", owner 26 Dec 2026: "my sitrep map layers turn on for the entire globe"):
// - ticking a SITREP's Map layers folder clips the layers that have a map pane to themselves (chokepoints, satellite fire picture)
//   and cuts the ones that share a pane (infrastructure points and cables, sea warnings) to a box round that SITREP's areas
// - a dashed box says where the layers stop; the rows say "this area only"
// - on from two SITREPs, a layer shows in both boxes, and switching one off leaves the other; it is not on in the other's rows
// - the layer's own Map overlays switch is worldwide, as is a folder with no areas (even beside a SITREP that has some)
// - a reload keeps the area; taking the areas away switches the layer off rather than showing the whole world
// - the 3D view reads the same boxes
// Run from the repo root: node tests/places_scope_smoke.mjs   (needs playwright + Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const NOW = new Date().toISOString();
const ck = (id, name, lat, lon) => ({ id, name, lat, lon, avg7: 40, last: NOW.slice(0, 10), chgBase: -20, base: { v: 50, label: "2025 average", year: 2025 }, weeks: [40, 41, 42], days: [] });
const CHOKE = { schema: "osap-choke/1", built: NOW, sources: { portwatch: { ok: true, latest: NOW.slice(0, 10) } }, prices: [],
  choke: [ck("hormuz", "Strait of Hormuz", 26.5, 56.4), ck("portsudan", "Port Sudan approaches", 19.6, 37.2), ck("malacca", "Malacca Strait", 2.5, 101.4), ck("panama", "Panama Canal", 9, -79.6)] };
const sea = (id, geometry, shape) => [id, { type: "Feature", geometry, properties: { w: id, shape } }];
const SEA = [sea("IN 1/26", { type: "Point", coordinates: [57, 26] }, "point"), sea("OUT 2/26", { type: "Point", coordinates: [120, 20] }, "point"),
  sea("ACROSS 3/26", { type: "Polygon", coordinates: [[[56, 25], [75, 25], [75, 26], [56, 26], [56, 25]]] }, "area"), sea("TRACK 4/26", { type: "LineString", coordinates: [[57, 25.5], [90, 10]] }, "track")];
const WARN = { schema: "osap-warngeo/1", built: NOW, sources: [], unplaced: [], czib: [], features: SEA.map((x) => x[1]),
  warnings: Object.fromEntries(SEA.map(([id]) => [id, { id, src: "nga", cat: "sea", kind: "other", text: id, ufn: true }])) };
/* one cable from inside the area to Mumbai, and one wholly outside it */
const cab = (id, g) => ({ k: "cable", id, nm: id, c: "#0b7285", g: [g], s: "osc" });
const CABLE = { items: [], lines: [cab("osc:in", [[25.5, 57], [24.5, 59], [19, 72.8]]), cab("osc:out", [[25.9, 54.5], [26.2, 54.4]])] };
const FIX = { "data/infra/ir/cable.json": CABLE, "data/live/choke/index.json": CHOKE, "data/live/warnings-geo.json": WARN };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (FIX[path]) { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(FIX[path])); return; }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
const box = (s, n, w, e) => [[s, w], [s, e], [n, e], [n, w]];
const area = (id, name, cc, pts) => ({ id: "aoi-" + id, type: "NAI", name, cc, pts, created: NOW, updated: NOW });
const LY = ["ly:choke-on", "ly:fx-fire", "ly:inf-cable", "ly:inf-port", "ly:wg-sea"];
const SEED = {
  "osap-aoi": [area("hormuz", "Strait of Hormuz", "ir", box(25.9, 27, 55.6, 57.2)), area("oman", "Gulf of Oman", "ir", box(22.8, 26, 56.3, 59.8)), area("ps", "Port Sudan", "sd", box(19.45, 19.75, 37.05, 37.35))],
  "osap-places": { v: 2, folders: [{ id: "fsitreps", name: "SITREPs", parent: "" },
    { id: "firan", name: "Iran war", parent: "fsitreps" }, { id: "firana", name: "Areas", parent: "firan" }, { id: "firanl", name: "Map layers", parent: "firan" },
    { id: "fsudan", name: "Sudan", parent: "fsitreps" }, { id: "fsudana", name: "Areas", parent: "fsudan" }, { id: "fsudanl", name: "Map layers", parent: "fsudan" },
    { id: "fnone", name: "No areas", parent: "fsitreps" }],
    of: { "ai:aoi-hormuz": "firana", "ai:aoi-oman": "firana", "ai:aoi-ps": "fsudana", ...Object.fromEntries(LY.map((k) => [k, "firanl"])), "ly:choke-on": ["firanl", "fsudanl", "fnone"] },
    off: { firanl: 1, fsudanl: 1, fnone: 1 }, hide: {}, open: { fsitreps: 1, firan: 1, firanl: 1, fsudan: 1, fsudanl: 1, fnone: 1 } },
};
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 900 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript((seed) => { try { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("osap-home", "map"); for (const k in seed) localStorage.setItem(k, JSON.stringify(seed[k])); } } catch (e) {} }, SEED);
const errors = [];
const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
async function ready() {
  await p.waitForFunction((n) => window.TSAP && window.OSAP_PLACES && window.OSAP_STACK && window.OSAP_WARNGEO && window.OSAP_INFRA && ["choke-on", "wg-sea", "inf-cable", "fx-fire"].every((k) => window.OSAP_PLACES.layers().some((x) => x.id === k || x.key === "ly:" + k)), 0, { timeout: 60000 });
  await p.waitForTimeout(2000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); window.OSAP_PLACES.open(); });
}
await p.goto(base + "#ir", { waitUntil: "domcontentloaded" }); await ready();
const tick = async (fid) => { await p.evaluate((f) => document.querySelector('[data-plf="' + f + '"]').click(), fid); await p.waitForTimeout(1800); };
const on = () => p.evaluate(() => window.OSAP_PLACES.layers().filter((x) => x.on).map((x) => x.key));
const scopes = () => p.evaluate(() => window.OSAP_PLACES.state().scope);
/* which chokepoints can be seen: the marker is on the map and its middle is inside what the pane lets through */
const seen = () => p.evaluate(() => {
  const m = window.__asapMap, pane = m.getPane("chokepane"), out = [], cp = pane.style.clipPath;
  const path = cp ? new Path2D(cp.replace(/^path\(["']?|["']?\)$/g, "").replace(/^nonzero,\s*["']/, "")) : null, c = document.createElement("canvas").getContext("2d");
  m.eachLayer((l) => { if (!l.choke) return; const q = m.latLngToLayerPoint(l.getLatLng()); if (!path || c.isPointInPath(path, q.x, q.y)) out.push(l.choke); });
  return out.sort().join();
});
/* the furthest any drawn part of the shared-pane layers lies outside the box, in degrees */
const spill = (pane) => p.evaluate((pane) => {
  const m = window.__asapMap, b = window.OSAP_PLACES.scope(pane === "warnpane" ? "ly:wg-sea" : "ly:inf-cable")[0]; let n = 0, out = 0;
  m.eachLayer((l) => { if (!l.options || l.options.pane !== pane) return; const g = l.getLatLngs ? l.getLatLngs().flat(4) : l.getLatLng ? [l.getLatLng()] : [];
    if (g.length) n++; g.forEach((q) => { out = Math.max(out, b[0] - q.lat, q.lat - b[2], b[1] - q.lng, q.lng - b[3]); }); });
  return { n, out: +out.toFixed(4) };
}, pane);

await p.evaluate(() => { window.__asapMap.setView([20, 60], 3, { animate: false }); }); await p.waitForTimeout(500);
ok(!(await on()).some((k) => LY.includes(k)), "at the start none of the SITREP's layers are on");
await tick("firanl"); await p.waitForTimeout(1500);
let o = await on(), s = await scopes();
ok(LY.every((k) => o.includes(k)), "ticking the Iran war Map layers folder switches its layers on", o);
ok(LY.every((k) => String(s[k]) === "firanl"), "each is kept to that folder's area", s);
const b0 = await p.evaluate(() => window.OSAP_PLACES.scope("ly:choke-on"));
ok(b0.length === 1 && b0[0][0] < 22.8 && b0[0][0] > 22 && b0[0][2] > 27 && b0[0][2] < 28 && b0[0][1] < 55.6 && b0[0][1] > 54.5 && b0[0][3] > 59.8 && b0[0][3] < 61, "the box goes round all the SITREP's areas with a little room, and round no other SITREP's", b0);
ok(await seen() === "hormuz", "of the world's chokepoints only Hormuz shows", await seen());
ok(await p.evaluate(() => { const e = window.__asapMap.getPane("stk-fx-fire"); return !!e && /^path\(/.test(e.style.clipPath); }), "the satellite fire picture is clipped");
let c = await spill("infln"); ok(c.n === 1 && c.out <= 0.001, "submarine cables are cut at the box", c);
c = await spill("infpt"); ok(c.n > 0 && c.out <= 0, "ports and landing points outside it are not drawn", c);
c = await spill("warnpane"); ok(c.n === 3 && c.out <= 0.001, "sea warnings: the one inside, and the inside part of an area and a track that cross the line", c);
ok(await p.evaluate(() => /Iran war: folder layers stop at this line/.test(window.__asapMap.getPane("scopepane").textContent)), "a labelled box says where the layers stop");
ok(await p.evaluate(() => [...document.querySelectorAll('[data-plin="firanl"]')].every((i) => i.checked && /this area only/.test(i.closest(".plr").textContent))), "the rows say this area only");
ok(await p.evaluate(() => !document.querySelector('[data-pli="ly:choke-on"][data-plin="fsudanl"]').checked), "the same layer is not shown as on in the Sudan folder");
if (OUT) { await p.evaluate(() => window.OSAP_PLACES.close()); await p.waitForTimeout(300); await p.screenshot({ path: OUT + "/scope-world.png" }); }
// zooming moves the clip with the map
await p.evaluate(() => { window.__asapMap.setView([25, 57], 6, { animate: false }); }); await p.waitForTimeout(700);
ok(await seen() === "hormuz", "still only Hormuz after a zoom", await seen());
if (OUT) await p.screenshot({ path: OUT + "/scope-area.png" });
await p.evaluate(() => { window.__asapMap.setView([20, 60], 3, { animate: false }); window.OSAP_PLACES.open(); }); await p.waitForTimeout(500);

// the war tabs hide every map pane they do not know (assets/osap-conflicts.js CF_SHOW_PANES): the box and the layers show there too
await p.evaluate(() => document.documentElement.setAttribute("data-cf", "iran")); await p.waitForTimeout(200);
ok(await p.evaluate(() => ["scopepane", "chokepane", "warnpane", "infln", "stk-fx-fire"].every((n) => getComputedStyle(window.__asapMap.getPane(n)).visibility === "visible")), "on a war tab the box and the folder's layers are still visible");
await p.evaluate(() => document.documentElement.removeAttribute("data-cf"));

// two SITREPs
await tick("fsudanl");
ok(await seen() === "hormuz,portsudan", "on from two SITREPs: both areas", await seen());
await tick("firanl");
ok((await on()).includes("ly:choke-on") && await seen() === "portsudan", "Iran war off: Sudan's stays", await seen());
ok(!(await on()).some((k) => k !== "ly:choke-on" && LY.includes(k)), "and the layers only Iran war had are off", await on());

// a reload keeps the area
await p.reload({ waitUntil: "domcontentloaded" }); await ready();
await p.evaluate(() => { window.__asapMap.setView([20, 60], 3, { animate: false }); }); await p.waitForTimeout(700);
ok((await on()).includes("ly:choke-on") && await seen() === "portsudan", "after a reload it is still kept to Sudan", await seen());

// its own switch in Map overlays is the worldwide one
await p.evaluate(() => window.OSAP_PLACES.setLayer("ly:choke-on", false)); await p.waitForTimeout(300);
await p.evaluate(() => window.OSAP_PLACES.setLayer("ly:choke-on", true)); await p.waitForTimeout(500);
ok(await seen() === "hormuz,malacca,panama,portsudan" && !(await scopes())["ly:choke-on"], "switched on in Map overlays it shows everywhere", await seen());
await p.evaluate(() => window.OSAP_PLACES.setLayer("ly:choke-on", false)); await p.waitForTimeout(300);
// a folder with no areas, beside SITREPs that have some
await tick("fnone");
ok(await seen() === "hormuz,malacca,panama,portsudan", "a folder with no areas shows its layers everywhere, never in another SITREP's area", await seen());
await tick("fnone");

// 3D reads the same boxes
await tick("fsudanl"); if (!(await on()).includes("ly:choke-on")) await tick("fsudanl");
const d3 = await p.evaluate(() => { const P = window.OSAP_PLACES, b = P.paneScope("chokepane"); return [b && b.length, P.inScope(b, 19.6, 37.2), P.inScope(b, 26.5, 56.4), P.paneScope("overlayPane")]; });
ok(d3[0] === 1 && d3[1] && !d3[2] && d3[3] === null, "the 3D view is told the same area for that pane, and nothing for the others", d3);
// the areas go: the layer goes off, never worldwide
await p.evaluate(() => window.OSAP_PLACES.deleteItem("ai:aoi-ps")); await p.waitForTimeout(900);
ok(!(await on()).includes("ly:choke-on") && !(await scopes())["ly:choke-on"], "its areas deleted: the layer is switched off, not shown worldwide", [await on(), await scopes()]);
ok(errors.length === 0, "no page errors", errors);
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
