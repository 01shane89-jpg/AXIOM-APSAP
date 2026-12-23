// Headless check of deleting saved items in the Saved data layers tree (assets/osap-places.js delItem; owner 15 Dec 2026, of two
// saved rows in the desktop column: "need to be able to deleted these if i want"). Desktop (the left column) and phone (My places):
// - each saved item has a Delete button; pressing it takes the item out of its own store and every folder, and off the map
// - an Undo bar shows at the top of the tree; Undo puts the item back in its place and its folders
// - after the undo time the deletion stands and the bar goes; the other items are untouched
// - a map layer filed in a folder (a reference) has no Delete: it is taken out of the folder, never deleted
// Run from the repo root: node tests/places_delete_smoke.mjs   (needs playwright + Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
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
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
const T0 = Date.now();
const SEED = {
  "osap-atak-pts": [{ id: "poda1", cc: "th", lat: 13.75, lon: 100.5, n: "ODA THA", t: T0 }, { id: "psfr2", cc: "th", lat: 13.8, lon: 100.6, n: "SFRE THA", t: T0 }],
  "osap-routes": [{ id: "rt-x1", name: "MSR Blue", cc: "th", mode: "car", wps: [{ lat: 13.7, lon: 100.4 }, { lat: 13.9, lon: 100.7 }], show: true, color: "#2b8a3e", saved: "2026-11-20" }],
  "osap-places": { v: 2, folders: [{ id: "fteama1", name: "Team A", parent: "" }], of: { "pt:poda1": ["fteama1"], "rt:rt-x1": ["fteama1"], "ly:ml-x": ["fteama1"] }, off: {}, hide: {}, open: { fteama1: 1 } },
};
for (const [name, opts] of [["desktop", { viewport: { width: 1400, height: 900 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((seed) => { try { if (sessionStorage.getItem("seeded")) return; sessionStorage.setItem("seeded", "1"); localStorage.setItem("osap-home", "map"); for (const k in seed) localStorage.setItem(k, JSON.stringify(seed[k])); } catch (e) {} }, SEED);
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_PLACES, null, { timeout: 60000 }); await p.waitForTimeout(2000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  const desk = await p.evaluate(() => document.documentElement.classList.contains("desk"));
  ok(name === "phone" ? !desk : desk, name + ": tree in the " + (desk ? "left column" : "My places sheet"));
  if (!desk) { await p.evaluate(() => window.OSAP_PLACES.open()); await p.waitForTimeout(500); }
  const row = (n) => p.evaluate((n) => [...document.querySelectorAll("#plc .pli")].filter((li) => li.querySelector(".pln") && li.querySelector(".pln").textContent.indexOf(n) === 0).length, n);
  const pts = () => p.evaluate(() => JSON.parse(localStorage.getItem("osap-atak-pts") || "[]").map((x) => x.id).join(","));
  const of = () => p.evaluate(() => JSON.stringify((JSON.parse(localStorage.getItem("osap-places")).of || {})["pt:poda1"] || null));
  const onMap = () => p.evaluate(() => [...document.querySelectorAll(".leaflet-atakpane-pane .atk-pt")].length);
  ok(await row("ODA THA") === 1 && await row("SFRE THA") === 1, name + ": both saved points listed");
  const m0 = await onMap();
  const sel = '#plc [data-pldel="pt:poda1"]';
  ok(await p.evaluate((s) => !!document.querySelector(s) && /Delete ODA THA/.test(document.querySelector(s).getAttribute("aria-label")), sel), name + ": the point has a Delete button named for it");
  ok(await p.evaluate(() => !document.querySelector('#plc [data-pldel^="ly:"]')), name + ": a map layer filed in a folder has no Delete (a reference, taken out instead)");
  // as a person: point at the row (the desktop column shows a row's buttons on hover), then press Delete
  await p.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center" }), sel);
  if (desk) await p.hover('#plc .pli:has([data-pldel="pt:poda1"]) .plr');
  await p.click(sel); await p.waitForTimeout(400);
  ok(await row("ODA THA") === 0 && await pts() === "psfr2", name + ": deleted from the tree and from its store; the other point stays", await pts());
  ok(await of() === "null", name + ": and out of its folder");
  ok(await onMap() === m0 - 1, name + ": and off the map");
  ok(await p.evaluate(() => { const b = document.querySelector("#plc .plundo"); return !!b && /Deleted ODA THA/.test(b.textContent) && !!b.querySelector("[data-plundo]"); }), name + ": an Undo bar names it");
  if (OUT) await p.screenshot({ path: `${OUT}/places-delete-${name}.png` });
  await p.click("#plc [data-plundo]"); await p.waitForTimeout(400);
  ok(await row("ODA THA") === 1 && (await pts()).split(",")[0] === "poda1" && /fteama1/.test(await of()), name + ": Undo puts it back in its place and its folder", [await pts(), await of()]);
  ok(await onMap() === m0, name + ": and back on the map");
  ok(await p.evaluate(() => !document.querySelector("#plc .plundo")), name + ": the bar goes after Undo");
  // a route too, and this time the deletion stands
  await p.evaluate(() => window.OSAP_PLACES.deleteItem("rt:rt-x1"));
  await p.waitForTimeout(10600);
  ok(await p.evaluate(() => !document.querySelector("#plc .plundo") && JSON.parse(localStorage.getItem("osap-routes")).length === 0 && !window.OSAP_PLACES.undoDelete()), name + ": after 10 s the route stays deleted and Undo is gone");
  ok(await pts() === "poda1,psfr2" && await row("MSR Blue") === 0, name + ": the points are untouched");
  ok(await p.evaluate(() => window.OSAP_PLACES.deleteItem("pt:nope") === false && window.OSAP_PLACES.deleteItem("ly:ml-x") === false), name + ": an unknown item or a reference is never deleted");
  ok(!errors.length, name + ": no page errors " + errors.slice(0, 2).join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
