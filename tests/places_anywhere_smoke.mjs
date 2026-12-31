// A ticked My places folder shows its items whatever country is open; one that is not ticked shows nothing (assets/osap-places.js,
// owner 28 Dec 2026: two folders ticked and Taiwan open, neither drew, while a third folder's layers did).
// - points, areas, shapes, rulers, drawings and routes in a ticked folder draw from another country's page; unticked, none do
// - an item in no folder still shows on its own country's map only
// - with the Pacific in the middle of the screen the far side of the date line draws too, and goes back when the map does
// - a layer left on by a folder that is not ticked goes off by itself; ticking a folder leaves its unticked sub-folders off
// - ticking and unticking folders quickly, one after another, drops nothing
// Run from the repo root: node tests/places_anywhere_smoke.mjs   (needs playwright + Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const NOW = new Date().toISOString(), FIX = {};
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
const pt = (id, cc, lat, lon) => ({ id, cc, lat, lon, n: id, t: 1 });
const area = (id, cc, pts) => ({ id, type: "NAI", name: id, cc, pts, created: NOW, updated: NOW });
const LY = ["ly:choke-on", "ly:inf-port", "ly:wg-sea"];
const SEED = {
  "osap-atak-pts": [pt("cu1", "cu", 23.1, -82.3), pt("sb1", "sb", -9.4, 160), pt("loose", "cu", 22, -80), pt("home", "tw", 24, 121)],
  "osap-aoi": [area("acu", "cu", box(22, 23, -83, -81)), area("asb", "sb", box(-10, -9, 159, 161)), area("ax", "tw", box(23, 25, 119, 121)), area("ay", "ph", box(10, 12, 119, 121))],
  "osap-shapes": [{ id: "scu", kind: "line", name: "scu", cc: "cu", pts: [[23, -82], [25, -80]], st: {} }],
  "osap-rulers": [{ id: "ru-rcu1", name: "rcu", cc: "cu", pts: [[23, -82], [24, -81]], closed: false, col: "#1c7ed6", created: 1, updated: 1 }],
  "osap-draw": [{ id: "dw-dcu1", t: "line", name: "dcu", cc: "cu", pts: [[23, -82], [22, -81]], col: "#1c7ed6", w: 3, dash: "", created: 1, updated: 1 }],
  "osap-routes": [{ id: "ocu", name: "ocu", cc: "cu", show: true, wps: [{ lat: 23, lon: -82 }, { lat: 22, lon: -80 }] }],
  "osap-places": { v: 2, folders: [{ id: "fcuba", name: "Far", parent: "" }, { id: "fsolo", name: "Second", parent: "" }, { id: "froot", name: "Reports", parent: "" },
    { id: "fxxxx", name: "X", parent: "froot" }, { id: "fxarea", name: "Areas", parent: "fxxxx" }, { id: "fxlay", name: "Map layers", parent: "fxxxx" },
    { id: "fyyyy", name: "Y", parent: "froot" }, { id: "fyarea", name: "Areas", parent: "fyyyy" }, { id: "fylay", name: "Map layers", parent: "fyyyy" }],
    of: { "pt:cu1": "fcuba", "ai:acu": "fcuba", "sh:scu": "fcuba", "ru:ru-rcu1": "fcuba", "dw:dw-dcu1": "fcuba", "rt:ocu": "fcuba", "pt:sb1": "fsolo", "ai:asb": "fsolo",
      "ai:ax": "fxarea", "ai:ay": "fyarea", ...Object.fromEntries(LY.map((k) => [k, ["fxlay", "fylay"]])) },
    off: { fsolo: 1, fxxxx: 1, fyyyy: 1 }, hide: {}, open: { froot: 1, fxxxx: 1, fxlay: 1, fyyyy: 1, fylay: 1 } },
};
const PHONE = process.env.PHONE === "1";
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: PHONE ? { width: 390, height: 844 } : { width: 1400, height: 900 }, hasTouch: PHONE, isMobile: PHONE });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript((seed) => { try { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("osap-home", "map"); for (const k in seed) localStorage.setItem(k, JSON.stringify(seed[k])); } } catch (e) {} }, SEED);
const errors = [];
const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
async function ready() {
  await p.waitForFunction((n) => window.TSAP && window.OSAP_PLACES && window.OSAP_AOI && window.OSAP_RULERS && window.OSAP_DRAW && window.OSAP_WARNGEO && window.OSAP_INFRA && n.every((k) => window.OSAP_PLACES.layers().some((x) => x.key === k)), LY, { timeout: 60000 });
  await p.waitForTimeout(2000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); window.OSAP_PLACES.open(); });
}
const view = async (lat, lon, z) => { await p.evaluate((v) => { window.__asapMap.setView([v[0], v[1]], v[2], { animate: false }); }, [lat, lon, z]); await p.waitForTimeout(500); };
/* what is drawn, by the pane its tool uses: { pane: [longitudes] } */
const drawn = () => p.evaluate(() => {
  const o = {}; window.__asapMap.eachLayer((l) => { const n = l.options && l.options.pane; if (!["atakpane", "areapane", "wsshapes", "rulpane", "dwpane", "plcpane"].includes(n)) return;
    const q = l.getLatLng ? l.getLatLng() : l.getLatLngs ? l.getLatLngs().flat(4)[0] : null; if (q) (o[n] = o[n] || []).push(Math.round(q.lng)); });
  for (const k in o) o[k] = [...new Set(o[k])].sort((a, b) => a - b); return o; });
const all6 = (d, lo, hi) => ["atakpane", "areapane", "wsshapes", "rulpane", "dwpane", "plcpane"].every((k) => (d[k] || []).some((x) => x >= lo && x <= hi));
const tick = (fid) => p.evaluate((f) => document.querySelector('[data-plf="' + f + '"]').click(), fid);
const on = () => p.evaluate((ly) => window.OSAP_PLACES.layers().filter((x) => x.on && ly.includes(x.key)).map((x) => x.key), LY);
const scope = () => p.evaluate(() => window.OSAP_PLACES.state().scope);

await p.goto(base + "#tw", { waitUntil: "domcontentloaded" }); await ready(); await view(15, 0, 2);
let d = await drawn();
ok(await p.evaluate(() => window.TSAP.country) === "tw", "Taiwan is the open country");
ok(all6(d, -84, -79), "the ticked Far folder's point, area, shape, ruler, drawing and route all draw", d);
ok(!d.atakpane.includes(160) && !d.areapane.includes(159), "the unticked Second folder draws nothing", d);
ok(d.atakpane.includes(121) && !d.atakpane.includes(-80), "a loose point shows on its own country's map only", d);
await tick("fsolo"); await p.waitForTimeout(400); d = await drawn();
ok(d.atakpane.includes(160) && d.areapane.includes(159), "ticked, the Second folder draws too", d);
await tick("fcuba"); await p.waitForTimeout(400); d = await drawn();
ok(!["wsshapes", "rulpane", "dwpane", "plcpane"].some((k) => (d[k] || []).length) && !d.atakpane.some((x) => x < 0), "unticked, everything in the Far folder goes", d);
await tick("fcuba"); await p.waitForTimeout(400);
// the Pacific in the middle
await view(5, 200, 2); d = await drawn();
/* where each is, counted from the middle of the screen (the page may count the middle as 200 east or 160 west) */
const mid = await p.evaluate(() => Math.round(window.__asapMap.getCenter().lng)), rel = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.map((x) => x - mid)]));
ok(all6(rel, 75, 82) && rel.atakpane.includes(-40) && rel.atakpane.includes(-79), "Pacific in the middle: the Far folder is drawn on the right, the Second folder and Taiwan on the left", rel);
if (OUT) { await p.evaluate(() => window.OSAP_PLACES.close()); await p.waitForTimeout(500); await p.screenshot({ path: OUT + "/anywhere-pacific" + (PHONE ? "-phone" : "") + ".png" }); await p.evaluate(() => window.OSAP_PLACES.open()); await p.waitForTimeout(300); }
await view(15, 0, 2); d = await drawn();
ok(all6(d, -84, -79), "and back again when the map goes back", d);
await p.evaluate(() => document.querySelector('[data-plgo="pt:cu1"]') ? document.querySelector('[data-plgo="pt:cu1"]').click() : (document.querySelector('[data-plfold="fcuba"]').click(), document.querySelector('[data-plgo="pt:cu1"]').click())); await p.waitForTimeout(1200);
ok(await p.evaluate(() => { const c = window.__asapMap.getCenter(); return Math.abs(c.lat - 23.1) < 1 && Math.abs(c.lng + 82.3) < 1; }), "Go to works from another country's page", await p.evaluate(() => window.__asapMap.getCenter()));
await p.evaluate(() => { if (!document.querySelector("[data-plf]")) window.OSAP_PLACES.open(); }); await view(15, 120, 4);

// map layers
await tick("froot"); await p.waitForTimeout(300); await tick("froot"); await p.waitForTimeout(1500);
ok(!(await on()).length, "ticking the folder above leaves the unticked X and Y off, their layers too", [await on(), await scope()]);
await tick("fxxxx"); await tick("fyyyy"); await p.waitForTimeout(2500);
let s = await scope();
ok(LY.every((k) => (s[k] || []).slice().sort().join() === "fxlay,fylay"), "X and Y ticked one straight after the other: every layer is on for both", s);
await tick("fxxxx"); await tick("fyyyy"); await p.waitForTimeout(2500);
ok(!(await on()).length && !Object.keys(await scope()).length, "unticked one straight after the other: every layer is off", [await on(), await scope()]);
await tick("fxxxx"); await tick("fyyyy"); await p.waitForTimeout(2500); await tick("fxxxx"); await p.waitForTimeout(1500);
ok((await on()).length === 3 && Object.values(await scope()).every((v) => String(v) === "fylay"), "X unticked: Y keeps the layers", await scope());
// what an earlier version left behind: layers on for folders that are not ticked
await p.evaluate((ly) => { const k = "osap-places", v = JSON.parse(localStorage.getItem(k)); v.off.fyyyy = 1; ly.forEach((x) => { v.scope[x] = ["fxlay", "fylay"]; }); localStorage.setItem(k, JSON.stringify(v)); }, LY);
await p.reload({ waitUntil: "domcontentloaded" }); await ready(); await view(15, 120, 4); await p.waitForTimeout(1500);
ok(!(await on()).length && await p.evaluate((ly) => ly.every((k) => !(window.OSAP_PLACES.scope(k) || []).length), LY), "layers left on by unticked folders go off by themselves", [await on(), await scope()]);
ok(await p.evaluate(() => !/folder layers stop/.test(window.__asapMap.getPane("scopepane").textContent)), "and their label goes");
await p.evaluate(() => { const b = document.querySelector('[data-pli="ly:choke-on"][data-plin="fxlay"]'); b.click(); }); await p.waitForTimeout(800);
s = await p.evaluate(() => window.OSAP_PLACES.state());
ok((await on()).join() === "ly:choke-on" && !s.off.fxxxx && s.off.fyyyy, "ticking one layer inside an unticked folder ticks that folder, and only that layer comes on", [await on(), s.off]);
ok(errors.length === 0, "no page errors", errors);
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
