// Headless check of three map changes owner asked for on 12 Dec 2026 ("I want the info box to be off to the side so that it
// doesnt block the map view. also I want a picture of the craft if it is available. and an option to turn on all layers."),
// with the box moved to the bottom on 14 Dec 2026 ("this info box should pop up as a bottom of the map info pannel not in the
// middle. lets make that the normal pop up area for info boxes when clicked on the map"):
// 1. the info box of a tapped ship or aircraft docks in a panel along the bottom of the map (#popdock, index.html popDock) when
//    the Reports panel is hidden, as in his screenshot; it stops short of the map toolbar; the item is moved up out from under it;
//    a ring marks the item; its buttons keep working; it closes with ×; on a narrow map it is still the bottom panel; a box
//    with no layer behind it (a question box, a menu) or one a tool opens itself stays where it was; with the Reports panel
//    showing, the box still opens there as before;
// 2. a ship with a valid IMO number gets its picture from /api/craft-photo (answered here from a fixture) with author, licence
//    and file page; an aircraft with no picture of its own gets one of its type, said to be the type, and one whose type has none
//    gets no picture and no empty gap; a ship with an invalid IMO is never asked about;
// 3. Map overlays > Turn on all layers ticks the layer switches, never an owner-only row (a stand-in #ml-rfi row) nor one the
//    plan lacks (data-tier-need), nor Weather, Data sets or Map display; the page stays responsive; "Turn those off again"
//    unticks exactly what it ticked.
// Live-air files and Open Waters are answered from fixtures; every other outside host is blocked.
// Run from the repo root: node tests/popdock_smoke.mjs   (OUT=dir saves screenshots)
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
const OUT = process.env.OUT || "";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
// a step that never comes back (main, 15 Dec 2026: twice stopped after 20 min right after "the map still answers") fails in
// 90 s instead, and says which page code was running: the page's script is paused and the top of its stack is printed
async function guard(p, label, step, ms = 90000) {
  // the debugger is switched on before the step: once the page's script is spinning only a pause request still gets through
  const cdp = await p.context().newCDPSession(p); await cdp.send("Debugger.enable");
  const STUCK = {}; let t; const late = new Promise((res) => { t = setTimeout(() => res(STUCK), ms); });
  const r = await Promise.race([step(), late]); clearTimeout(t);
  if (r !== STUCK) { await cdp.detach().catch(() => {}); return r; }
  const where = await Promise.race([
    new Promise((res) => { cdp.once("Debugger.paused", (e) => res(e.callFrames.slice(0, 12).map((f) => (f.functionName || "(anonymous)") + " " + f.url.split("/").pop() + ":" + (f.location.lineNumber + 1)).join(" < "))); cdp.send("Debugger.pause").catch(() => {}); }),
    new Promise((res) => setTimeout(() => res("the page did not pause (not stuck in its own script)"), 10000))]);
  if (guard.onStuck) guard.onStuck();
  ok(false, label + ": no answer in " + Math.round(ms / 1000) + " s; page was running: " + where);
  console.log(fails + " FAILED"); process.exit(1);
}

const F = ["hex", "cs", "reg", "t", "desc", "lat", "lon", "alt", "gs", "trk", "pos", "src", "sqk", "cat", "fl"];
const SRC = [{ id: "fi", name: "adsb.fi", site: "https://adsb.fi/", licence: "adsb.fi open data terms", nc: true, track: "https://globe.adsb.fi/?icao={hex}" }];
const AC_LL = [13.7, 100.6], SHIP_LL = [13.3, 100.7], BAD_LL = [13.1, 100.9], CELL = "10_100";
const now = Math.round(Date.now() / 1000), built = new Date().toISOString();
const NOPIC_LL = [13.5, 100.9];
const AC = [["d4e5f6", "ZZZ9", "N999ZZ", "ZZZZ", "HOMEBUILT", NOPIC_LL[0], NOPIC_LL[1], 3000, 90, 60, now - 30, 0, "1200", "A1", 0],
  ["a1b2c3", "SWA123", "N123SW", "B738", "BOEING 737-800", AC_LL[0], AC_LL[1], 36000, 452, 60, now - 30, 0, "1200", "A3", 0]];
const INDEX = { schema: "osap-air-traffic/1", built, sweep: 1, cell: 10, f: F, sources: SRC, status: [], asked: 1, unasked: 0, total: 2, cells: { [CELL]: 2 }, circ: [] };
const ship = (mmsi, name, ll, imo) => ({ type: "Feature", id: mmsi, geometry: { type: "Point", coordinates: [ll[1], ll[0]] }, properties: { mmsi, name, imo, type: 70, kind: "vessel", sog: 11, cog: 90, heading: 90,
  flag: "SG", seen: new Date(Date.now() - 120e3).toISOString(), source: "aishub", station: "aishub", length: 180, beam: 30 } });
const SHIPS = { type: "FeatureCollection", attribution: { aishub: "AISHub (https://www.aishub.net)" }, features: [ship(563000009, "PIC CARGO", SHIP_LL, 9321483), ship(563000010, "NO PIC", BAD_LL, 600000000)] };
const PIC = { found: true, basis: "imo", id: "9321483", category: "Emma Mærsk (ship, 2006)", thumb: "https://upload.wikimedia.org/wikipedia/commons/0/01/Emma_test.jpg", w: 640, h: 427,
  page: "https://commons.wikimedia.org/wiki/File:Emma_test.jpg", title: "Emma_test.jpg", author: "Test Photographer", licence: "CC BY-SA 2.0", licenceUrl: "https://creativecommons.org/licenses/by-sa/2.0", date: "2013-05-25" };
const TYPEPIC = { found: true, basis: "type", id: "B738", name: "Boeing 737-800", thumb: "https://thumb.wikimedia.org/wikipedia/commons/thumb/0/02/Type_test.jpg/960px-Type_test.jpg", w: 640, h: 427,
  page: "https://commons.wikimedia.org/wiki/File:Type_test.jpg", title: "Type_test.jpg", author: "Type Photographer", licence: "CC BY 2.0", licenceUrl: "https://creativecommons.org/licenses/by/2.0", date: "2019" };
const png = await readFile(join(root, "assets/logo-mark.png"));

const asked = [];
async function open(viewport) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport });
  await ctx.route(/raw\.githubusercontent\.com\/.*\/live-air\//, (r) => {
    const u = r.request().url();
    if (/index\.json$/.test(u)) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(INDEX) });
    if (u.endsWith("a/" + CELL + ".json")) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ schema: "osap-air-cell/1", built, cell: CELL, ac: AC }) });
    return r.fulfill({ status: 404, body: "" });
  });
  await ctx.route(/ais\.openwaters\.io/, (r) => r.fulfill({ status: 200, contentType: "application/geo+json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(SHIPS) }));
  await ctx.route(/(upload|thumb)\.wikimedia\.org/, (r) => r.fulfill({ status: 200, contentType: "image/png", body: png }));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)(?!raw\.githubusercontent\.com\/.*\/live-air\/)(?!ais\.openwaters\.io)(?!upload\.wikimedia\.org)(?!thumb\.wikimedia\.org)/, (r) => r.abort());
  await ctx.route(/\/api\/craft-photo\?/, (r) => {
    const q = new URL(r.request().url()).searchParams; asked.push(String(q));
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(q.get("imo") === "9321483" ? PIC : q.get("type") === "B738" ? TYPEPIC : q.get("type") ? { found: false, basis: "type", id: q.get("type") } : { found: false, basis: q.get("imo") ? "imo" : "reg", id: q.get("imo") || q.get("reg") }) });
  });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-traffic", JSON.stringify({ air: true, sea: true })); } catch (e) {} });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TRAFFIC && window.__asapMap && window.OSAP_POPDOCK, null, { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); return 0; });
  return { ctx, p, errors };
}
const tapAt = async (p, ll) => {
  await p.evaluate((ll) => { const m = window.__asapMap; m.closePopup(); m.setView(ll, 10, { animate: false }); return 0; }, ll); await p.waitForTimeout(1800);
  const c = await p.evaluate((ll) => { const m = window.__asapMap, pt = m.latLngToContainerPoint(ll), r = m.getContainer().getBoundingClientRect(); return { x: r.left + pt.x, y: r.top + pt.y }; }, ll);
  await p.mouse.click(c.x, c.y); await p.waitForTimeout(1500);
};
const state = (p, ll) => p.evaluate((ll) => {
  const d = document.getElementById("popdock"), pop = d.querySelector(".leaflet-popup"), m = window.__asapMap, mr = m.getContainer().getBoundingClientRect(), dr = d.getBoundingClientRect();
  const pt = ll && m.latLngToContainerPoint(ll), img = d.querySelector(".trpicf img");
  return { docked: !d.hidden && !!pop, inPane: !!document.querySelector(".leaflet-popup-pane .leaflet-popup"), sheet: d.classList.contains("sheet"),
    text: pop ? pop.innerText : "", box: { l: dr.left - mr.left, r: dr.right - mr.left, t: dr.top - mr.top, b: dr.bottom - mr.top, w: mr.width, h: mr.height },
    pt: pt && { x: pt.x, y: pt.y }, img: img ? { src: img.src, w: img.naturalWidth, alt: img.alt } : null, cap: (d.querySelector(".trpicf figcaption") || {}).innerText || "",
    slots: document.querySelectorAll("[data-trpic]").length, ring: window.OSAP_POPDOCK.ring() };
}, ll);

// ---------- desktop, Reports panel hidden (owner's screenshot) ----------
{
  const { ctx, p, errors } = await open({ width: 1600, height: 900 });
  await p.evaluate(() => { document.getElementById("rv").hidden = true; window.__asapMap.invalidateSize(); return 0; });
  await tapAt(p, SHIP_LL);
  let s = await state(p, SHIP_LL);
  ok(s.docked && !s.inPane, "desktop: the ship's info box is docked in the bottom panel, not over the map " + JSON.stringify({ docked: s.docked, inPane: s.inPane }));
  ok(/PIC CARGO/.test(s.text) && /MMSI 563000009/.test(s.text), "desktop: the docked box is the ship's: " + JSON.stringify(s.text.slice(0, 60)));
  ok(s.box.b >= s.box.h - 2 && s.box.l <= 12 && s.box.r - s.box.l >= s.box.w * 0.6 && s.box.t > s.box.h * 0.45, "desktop: the box is a panel along the bottom of the map, the top half left clear " + JSON.stringify(s.box));
  ok(s.pt.y < s.box.t, "desktop: the ship is moved up out from under the box " + JSON.stringify({ pt: s.pt, top: s.box.t }));
  const tb = await p.evaluate(() => { const t = document.getElementById("atk-tools"), m = window.__asapMap.getContainer(); if (!t || !m.contains(t) || !t.offsetWidth) return null; return t.getBoundingClientRect().left - m.getBoundingClientRect().left; });
  ok(tb === null || s.box.r <= tb, "desktop: the box stops short of the map toolbar " + JSON.stringify({ right: s.box.r, toolbar: tb }));
  ok(s.ring, "desktop: a ring marks the ship on the map");
  ok(!!s.img && s.img.w > 0 && /upload\.wikimedia\.org/.test(s.img.src), "photo: the ship's picture shows " + JSON.stringify(s.img));
  ok(/IMO 9321483/.test(s.cap) && /Test Photographer/.test(s.cap) && /CC BY-SA 2\.0/.test(s.cap) && /file page/.test(s.cap) && /not of it now/.test(s.cap), "photo: credit, licence, file page and 'not of it now' are shown: " + JSON.stringify(s.cap));
  ok(await p.evaluate(() => [...document.querySelectorAll("#popdock .trpicf a")].every((a) => a.target === "_blank" && /noopener/.test(a.rel))), "photo: its links open outside OSAP (noopener)");
  // a button inside the docked box still works: Hide path
  const hid = await p.evaluate(async () => { const b = document.querySelector('#popdock [data-trpath-act="hide"]'); if (!b) return "no button"; b.click(); await new Promise((r) => setTimeout(r, 300)); return document.querySelector("#popdock [data-trpath]").textContent; });
  ok(/Path hidden/.test(hid), "desktop: a button inside the docked box works (Hide path): " + JSON.stringify(hid));
  if (OUT) await p.screenshot({ path: OUT + "/popdock-desktop.png" });
  await p.evaluate(() => document.querySelector("#popdock .leaflet-popup-close-button").click()); await p.waitForTimeout(400);
  s = await state(p, null);
  ok(!s.docked && await p.evaluate(() => document.getElementById("popdock").hidden), "desktop: × closes the docked box and the dock goes away");
  ok(!s.ring, "desktop: the ring goes with it");

  // an aircraft with no picture of its own: one of its type, and the box says so
  await tapAt(p, AC_LL);
  s = await state(p, AC_LL);
  ok(s.docked && /SWA123/.test(s.text), "desktop: an aircraft's box docks too: " + JSON.stringify(s.text.slice(0, 40)));
  ok(s.img && /thumb\.wikimedia\.org.*Type_test/.test(s.img.src) && /not this one/.test(s.img.alt), "photo: an aircraft with no picture of its own shows one of its type " + JSON.stringify(s.img));
  ok(/Same type, not this aircraft: Boeing 737-800/.test(s.cap) && /Type Photographer/.test(s.cap) && /CC BY 2\.0/.test(s.cap) && !/Filed on/.test(s.cap), "photo: the type picture says it is not this aircraft, with its credit: " + JSON.stringify(s.cap));
  ok(asked.indexOf("reg=N123SW") >= 0 && asked.indexOf("type=B738") > asked.indexOf("reg=N123SW"), "photo: its registration was asked first, then its type " + JSON.stringify(asked));
  if (OUT) await p.screenshot({ path: OUT + "/popdock-type.png" });
  // neither the aircraft nor its type has a picture: none, and no empty slot
  await tapAt(p, NOPIC_LL);
  s = await state(p, NOPIC_LL);
  ok(s.docked && /ZZZ9/.test(s.text) && !s.img && s.slots === 0, "photo: no picture of the aircraft or its type shows none and leaves no gap " + JSON.stringify({ img: s.img, slots: s.slots }));
  // a ship with an invalid IMO (as in owner's screenshot, IMO 600000000) is never looked up
  await tapAt(p, BAD_LL);
  s = await state(p, BAD_LL);
  ok(s.docked && /NO PIC/.test(s.text) && !s.img, "photo: a ship with an invalid IMO shows no picture");
  ok(!asked.some((q) => /600000000/.test(q)), "photo: an invalid IMO is never asked about " + JSON.stringify(asked));

  // a box with no layer behind it (a question box, a menu) stays a pop-up at its place
  await p.evaluate(() => { const m = window.__asapMap; m.closePopup(); L.popup({ noCenter: true }).setLatLng(m.getCenter()).setContent('<div class="pop" data-keep-pop="1"><b>Open Laos?</b><button type="button">Open</button></div>').openOn(m); return 0; });
  await p.waitForTimeout(500);
  s = await state(p, null);
  ok(!s.docked && s.inPane, "a question box with no layer behind it stays at its place on the map");
  // a layer's box a tool opens itself (a list row, the landing zone finder) is placed by that tool, not docked
  const tool = await p.evaluate(async () => { const m = window.__asapMap; m.closePopup(); await new Promise((r) => setTimeout(r, 900));
    const mk = L.marker(m.getCenter()).addTo(m); mk.bindPopup('<div class="pop" data-keep-pop="1"><b>Tool box</b></div>'); mk.openPopup(); await new Promise((r) => setTimeout(r, 400));
    const res = { docked: !document.getElementById("popdock").hidden, inPane: !!document.querySelector(".leaflet-popup-pane .leaflet-popup"), free: window.OSAP_POPDOCK.dockable(L.popup()) };
    m.closePopup(); m.removeLayer(mk); return res; });
  ok(!tool.docked && tool.inPane && !tool.free, "a box a tool opens itself, or one with no layer behind it, is not docked " + JSON.stringify(tool));

  // narrow map: the same bottom panel
  await p.evaluate(() => { const c = window.__asapMap.getContainer(); c.style.width = "560px"; window.__asapMap.invalidateSize(); return 0; });
  await tapAt(p, SHIP_LL);
  s = await state(p, SHIP_LL);
  ok(s.docked && s.box.b >= s.box.h - 2 && s.box.l <= 12, "narrow map: the box is the panel along the bottom " + JSON.stringify(s.box));
  ok(s.pt.y < s.box.t, "narrow map: the ship is above the panel " + JSON.stringify({ pt: s.pt, top: s.box.t }));
  if (OUT) await p.screenshot({ path: OUT + "/popdock-sheet.png" });
  await p.evaluate(() => { const c = window.__asapMap.getContainer(); c.style.width = ""; window.__asapMap.closePopup(); window.__asapMap.invalidateSize(); return 0; });

  // Reports panel showing (open, not folded to its strip: tests/map_report_open_smoke.mjs has that): the box opens there, as before
  await p.evaluate(() => { document.getElementById("rv").hidden = false; window.OSAP_COL("rv", false); window.__asapMap.invalidateSize(); return 0; });
  await tapAt(p, SHIP_LL);
  const rv = await p.evaluate(() => { const b = document.getElementById("rv-pkg"); return { pkg: !!b && !b.hidden && /PIC CARGO/.test(b.textContent), dock: !document.getElementById("popdock").hidden }; });
  ok(rv.pkg && !rv.dock, "Reports panel showing: the ship opens in the Reports panel, as before " + JSON.stringify(rv));
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}

// ---------- Turn on all layers ----------
{
  const { ctx, p, errors } = await open({ width: 1600, height: 900 });
  await p.evaluate(async () => { document.querySelector("[data-atk=overlays]").click(); await new Promise((r) => setTimeout(r, 1500));
    // stand-ins: an owner-only row (as the locked radar script adds for the owner) and one the plan lacks
    const inf = document.getElementById("ml-infra");
    const lk = document.createElement("div"); lk.id = "ml-rfi"; lk.innerHTML = '<label class="mlrow"><input type="checkbox" id="lockx"> Owner-only stand-in</label>'; inf.appendChild(lk);
    const tr = document.createElement("label"); tr.className = "mlrow"; tr.setAttribute("data-tier-need", "full"); tr.innerHTML = '<input type="checkbox" id="tierx"> Full-only stand-in'; inf.appendChild(tr);
    return 0; });
  const before = await p.evaluate(() => [...document.querySelectorAll("#ml-panel input[type=checkbox]")].filter((i) => i.checked).map((i) => i.id || (i.closest("label") || i.parentElement).textContent.trim().slice(0, 30)));
  const btn = await p.evaluate(() => { const b = document.querySelector("[data-mllayers]"); return b ? b.textContent : ""; });
  ok(btn === "Turn on all layers", "all layers: the button is in Map overlays: " + JSON.stringify(btn));
  await p.evaluate(() => document.querySelector("[data-mllayers]").click());
  await p.waitForFunction(() => !window.OSAP_ALLLAYERS.state().busy, null, { timeout: 120000 });
  const r = await p.evaluate(() => ({ n: window.OSAP_ALLLAYERS.state().on.length, lock: document.getElementById("lockx").checked, tier: document.getElementById("tierx").checked,
    wx: [...document.querySelectorAll("#ml-extra input[type=checkbox]")].filter((i) => i.checked).length, ds: [...document.querySelectorAll("#ml-ds input[type=checkbox]")].filter((i) => i.checked).length,
    ships: !!(document.querySelector('[data-trf="sea"]') || {}).checked, note: document.querySelector(".mlallnote").textContent, btn: document.querySelector("[data-mllayers]").textContent }));
  ok(r.n >= 40, "all layers: many layers were turned on (" + r.n + ")");
  ok(!r.lock, "all layers: DENY an owner-only row is never turned on");
  ok(!r.tier, "all layers: DENY a row the plan does not include is never turned on");
  ok(r.wx === 0 && r.ds === 0, "all layers: Weather and Data sets are left alone " + JSON.stringify({ wx: r.wx, ds: r.ds }));
  ok(r.ships, "all layers: Ships is on");
  ok(/layers turned on/.test(r.note) && /off again/.test(r.btn), "all layers: says what it did and offers to undo: " + JSON.stringify([r.note, r.btn]));
  const live = await Promise.race([p.evaluate(async () => { const t = performance.now(); window.__asapMap.panBy([150, 0], { animate: false }); await new Promise((res) => requestAnimationFrame(() => res())); return performance.now() - t; }),
    new Promise((res) => setTimeout(() => res(-1), 30000))]);
  ok(live >= 0, "all layers: the map still answers with every layer on (" + Math.round(live) + " ms)");
  if (OUT) await p.screenshot({ path: OUT + "/alllayers-on.png" });
  // each layer the off run reaches is logged with the time it took and the page's element count, so a stall names its layer
  const offLog = []; p.on("crash", () => offLog.push("THE PAGE CRASHED (renderer gone, e.g. out of memory)")); p.on("console", (m) => { const x = m.text(); if (x.startsWith("ALLOFF ")) offLog.push(x.slice(7)); });
  await p.evaluate(() => { let t = performance.now(), last = ""; const n = document.querySelector(".mlallnote");
    new MutationObserver(() => { const x = n.textContent; if (x === last) return; const now = performance.now();
      console.log("ALLOFF +" + Math.round(now - t) + " ms, " + document.getElementsByTagName("*").length + " elements: " + x.slice(0, 70)); t = now; last = x; })
      .observe(n, { subtree: true, childList: true, characterData: true }); return 0; });
  guard.onStuck = () => console.log("last steps of Turn those off again:\n  " + offLog.slice(-6).join("\n  "));
  await guard(p, "all layers: Turn those off again", () => p.evaluate(() => { document.querySelector("[data-mllayers]").click(); return 0; }));
  await guard(p, "all layers: Turn those off again finishing", () => p.waitForFunction(() => !window.OSAP_ALLLAYERS.state().busy, null, { timeout: 85000, polling: 500 }));
  const after = await guard(p, "all layers: reading the switches after Turn those off again", () => p.evaluate(() => [...document.querySelectorAll("#ml-panel input[type=checkbox]")].filter((i) => i.checked).map((i) => i.id || (i.closest("label") || i.parentElement).textContent.trim().slice(0, 30))));
  ok(JSON.stringify(after.slice().sort()) === JSON.stringify(before.slice().sort()), "all layers: Turn those off again leaves exactly what was on before " + JSON.stringify({ before: before.length, after: after.length }));
  ok(errors.length === 0, "all layers: no page errors " + errors.join(" | "));
  await guard(p, "all layers: closing the page", () => ctx.close());
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
