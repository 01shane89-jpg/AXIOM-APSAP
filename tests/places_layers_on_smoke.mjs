// A ticked My places folder's map layers come on together and stay on (assets/osap-places.js applyNext, relight; owner 28 Dec 2026:
// "the saved data layers still arnt turning on when i want them to"):
// - with a large tree open, one tick switches the folder's layers on together, and the tree is painted once, not once a layer
// - they come back after a reload, also when the page is reloaded straight after the tick
// - one switched off by hand, and those of a folder that was unticked, stay off after a reload
// - ticking a folder inside an unticked one shows that folder, and nothing else the unticked one holds
// - All on beside a folder that holds folders ticks every one of them, with their layers and the items hidden one by one; the
//   folder's own box still does not; All off unticks them again (owner 28 Dec 2026, "an option to turn on all subfolders")
// Run from the repo root: node tests/places_layers_on_smoke.mjs   (needs playwright + Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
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
/* a tree the size of a real one: 60 more folders, open, each with a layer filed in it and unticked */
for (let i = 0; i < 60; i++) {
  const f = "fmore" + String(i).padStart(2, "0"), P = SEED["osap-places"];
  P.folders.push({ id: f, name: "More " + i, parent: "" }); P.off[f] = 1; P.open[f] = 1;
  for (const k of LY) P.of[k] = [].concat(P.of[k], f);
}
SEED["osap-places"].of["ly:fx-fire"] = [].concat(SEED["osap-places"].of["ly:fx-fire"], "fsudanl");
SEED["osap-places"].of = { "ds:news": ["fsudanl", "firanl"], ...SEED["osap-places"].of };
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
const on = () => p.evaluate(() => window.OSAP_PLACES.layers().filter((x) => x.on).map((x) => x.key));
const box1 = (fid) => p.evaluate((f) => document.querySelector('[data-plf="' + f + '"]').click(), fid);
const all = async () => { const o = await on(); return LY.filter((k) => o.includes(k)); };
const reload = async () => { await p.reload({ waitUntil: "domcontentloaded" }); await ready(); await p.waitForTimeout(2500); };
ok((await all()).length === 0, "at the start none of the folder's layers are on");

// together, and the tree painted once for the lot
await p.evaluate(() => { window.__paints = 0; new MutationObserver((l) => { if (l.some((m) => m.addedNodes.length)) window.__paints++; }).observe(document.querySelector(".pltree"), { childList: true }); });
await box1("firanl"); await p.waitForFunction((ks) => { const o = window.OSAP_PLACES.layers().filter((x) => x.on).map((x) => x.key); return ks.every((k) => o.includes(k)); }, LY, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(1500);
ok((await all()).length === LY.length, "one tick switches all its layers on", await all());
const paints = await p.evaluate(() => window.__paints);
ok(paints <= 4, "the tree is not painted again for each layer", paints);
ok(await p.evaluate(() => [...document.querySelectorAll('[data-plin="firanl"]')].every((i) => i.checked)), "and their boxes show it");

await reload();
ok((await all()).length === LY.length, "after a reload they are all on again", await all());
ok(await p.evaluate((ks) => { const s = window.OSAP_PLACES.state().scope; return ks.every((k) => String(s[k]) === "firanl"); }, LY), "still kept to that folder's area");

// one switched off by hand in Map overlays stays off
await p.evaluate(() => window.OSAP_PLACES.setLayer("ly:inf-port", false)); await p.waitForTimeout(500);
await reload();
ok(String(await all()) === String(LY.filter((k) => k !== "ly:inf-port")), "one switched off by hand stays off after a reload", await all());

// an unticked folder's layers stay off
await box1("firanl"); await p.waitForTimeout(1500);
ok((await all()).length === 0, "unticked: all off", await all());
await reload();
ok((await all()).length === 0, "and off after a reload", await all());

// reloaded straight after the tick
await box1("firanl"); await reload();
ok((await all()).length === LY.length, "a reload straight after the tick loses none", await all());
await box1("firanl"); await p.waitForTimeout(1500);

// inside an unticked folder
await box1("fsudanl"); await p.waitForTimeout(1200); await box1("fsudanl"); await p.waitForTimeout(1200);
await box1("fsitreps"); await p.waitForTimeout(800);
await box1("fsudanl"); await p.waitForTimeout(1500);
const st = await p.evaluate(() => window.OSAP_PLACES.state());
ok(!st.off.fsitreps && !st.off.fsudanl && String(await all()) === "ly:choke-on,ly:fx-fire", "ticking a folder inside an unticked one shows it", [await all(), st.off]);
ok(st.off.firan === 1 && st.off.fnone === 1, "and leaves the other folders in there off", st.off);

// every sub-folder at once
await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("osap-places")); s.hide["ai:aoi-ps"] = 1; localStorage.setItem("osap-places", JSON.stringify(s)); });
await box1("fsitreps"); await p.waitForTimeout(800); await box1("fsitreps"); await p.waitForTimeout(1500);
ok((await p.evaluate(() => window.OSAP_PLACES.state().off.firan)) === 1, "the main folder's own box leaves its unticked folders off");
const subs = () => p.evaluate(() => { const b = document.querySelector('[data-plsubs="fsitreps"]'); return b && b.textContent; });
const press = () => p.evaluate(() => document.querySelector('[data-plsubs="fsitreps"]').click());
ok(await subs() === "All on", "it has an All on button", await subs());
await press(); await p.waitForTimeout(2500);
let a1 = await p.evaluate(() => window.OSAP_PLACES.state());
ok(["fsitreps", "firan", "firana", "firanl", "fsudan", "fsudana", "fsudanl", "fnone"].every((f) => !a1.off[f]) && a1.off.fmore00 === 1, "All on ticks every folder inside, and none outside", a1.off);
ok((await all()).length === LY.length && !a1.hide["ai:aoi-ps"], "with their layers and hidden items", [await all(), a1.hide]);
ok(await p.evaluate(() => String(window.OSAP_PLACES.state().scope["ly:fx-fire"].slice().sort())) === "firanl,fsudanl", "a satellite picture filed in two of them is on from both, after a data set was switched between", await p.evaluate(() => window.OSAP_PLACES.state().scope));
ok(await subs() === "All off", "then it offers All off", await subs());
await press(); await p.waitForTimeout(2000);
a1 = await p.evaluate(() => window.OSAP_PLACES.state());
ok(!a1.off.fsitreps && a1.off.firan === 1 && a1.off.fsudan === 1 && a1.off.fnone === 1 && (await all()).length === 0, "All off unticks them and their layers go off", [a1.off, await all()]);

ok(errors.length === 0, "no page errors", errors);
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
