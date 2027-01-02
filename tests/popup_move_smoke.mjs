// Headless check of moving and resizing a map item's detail box (assets/osap-popmove.js; owner 28 Dec 2026: "in a item detail
// box like this i want to be able to drag it around and resize it as needed. when i drag it around it will still have a line
// attached to the object"):
// a saved point's box drags by its strip and by its title; a line runs from the box to the point and stays on it while the map
// pans and zooms, with the box holding its place; the corner and edges resize it, within the map; the arrow keys do both; its
// buttons still work after a move; closing takes the line away and the next box opens as usual; a click on the text moves
// nothing; a box in the bottom panel (#popdock) can be pulled out; on a phone a finger does it; the map's own taps still work.
// Also: a saved point's box no longer says "your own mark" (owner, same day), but still says who added a shared one.
// Run from the repo root: node tests/popup_move_smoke.mjs   (OUT=dir saves screenshots)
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
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const LL = [13.75, 100.5], NOTE = Array.from({ length: 24 }, (_, i) => `Line ${i + 1}: residents reported smoke near the test warehouse.`).join("\n");
const PTS = [
  { id: "ptest1", cc: "th", lat: LL[0], lon: LL[1], n: "Test strike: river warehouse", t: 1798400000000, sym: "sh:star:d62828", note: NOTE },
  { id: "ptest2", cc: "th", lat: 13.60, lon: 100.7, n: "Shared mark", t: 1798400000000, addedBy: "Alex", addedAt: 1798400000000 },
];
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts }), errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((pts) => { try { localStorage.setItem("osap-home", "map"); if (!localStorage.getItem("osap-atak-pts")) localStorage.setItem("osap-atak-pts", JSON.stringify(pts)); } catch (e) {} }, PTS);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_POPMOVE && window.OSAP_POPDOCK, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  await p.evaluate((ll) => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); window.__asapMap.setView(ll, 11, { animate: false }); }, LL);
  await p.waitForTimeout(700);
  return { ctx, p, errors };
}
const openPoint = async (p, id = "ptest1") => {
  await p.evaluate((n) => { const m = window.__asapMap; window.OSAP_POPMOVE.closeAll(); m.closePopup(); m.eachLayer((l) => { if (l.options && l.options.pane === "atakpane" && l.options.title === n) l.openPopup(); }); }, PTS.find((x) => x.id === id).n);
  await p.waitForTimeout(600);
};
/* where things are on the screen: the box, its text part, both ends of the line, the item */
const at = (p, ll = LL) => p.evaluate((ll) => {
  const m = window.__asapMap, mr = m.getContainer().getBoundingClientRect(), el = document.querySelector(".leaflet-popup"), r = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const c = m.latLngToContainerPoint(ll), svg = document.getElementById("popline"), ln = svg.querySelector(".l"), n = (k) => +(ln ? ln.getAttribute(k) : 0);
  return { box: el && r(el.querySelector(".leaflet-popup-content-wrapper")), body: el && r(el.querySelector(".leaflet-popup-content")), grip: el && el.querySelector(".pmgrip") && r(el.querySelector(".pmgrip")),
    free: !!(el && el.closest("#popfree")), docked: !!(el && el.parentNode.id === "popdock"), line: !!ln && ln.parentNode.style.display !== "none",
    from: { x: mr.left + n("x1"), y: mr.top + n("y1") }, to: { x: mr.left + n("x2"), y: mr.top + n("y2") }, item: { x: mr.left + c.x, y: mr.top + c.y }, map: r(m.getContainer()), scroll: el && el.querySelector(".leaflet-popup-content").scrollTop };
}, ll);
const near = (a, b, d) => Math.hypot(a.x - b.x, a.y - b.y) <= d;
const onEdge = (q, b) => q.x >= b.l - 2 && q.x <= b.r + 2 && q.y >= b.t - 2 && q.y <= b.b + 2;
const drag = async (p, x, y, dx, dy) => { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await p.mouse.move(x + dx, y + dy, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(150); };

// ---------- desktop ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1500, height: 900 } });
  await openPoint(p, "ptest2");
  ok(/added by Alex/.test(await p.textContent(".leaflet-popup-content")), "a shared point still says who added it");
  await openPoint(p);
  const txt = await p.textContent(".leaflet-popup-content");
  ok(!/your own mark/i.test(txt) && /Test strike/.test(txt), "a saved point's box does not say \"your own mark\"");
  const a = await at(p);
  ok(!!a.grip && !a.free && !a.line, "the box opens beside its item, with a drag strip and no line");
  if (OUT) await p.screenshot({ path: OUT + "/1-open.png" });
  // a click on the strip, or selecting text, moves nothing
  await p.mouse.click(a.grip.l + 40, a.grip.t + 5); await drag(p, a.body.l + 60, a.body.t + 120, 60, 20);
  ok(!(await at(p)).free, "a click on the strip or a drag across the text does not move the box");

  await p.evaluate(() => { document.querySelector(".leaflet-popup-content").scrollTop = 90; });
  const right = a.map.r - a.box.r - 90;
  await drag(p, a.grip.l + 60, a.grip.t + 5, Math.min(260, right), 160);
  const b = await at(p);
  ok(b.free && Math.abs(b.box.l - a.box.l - Math.min(260, right)) < 3 && Math.abs(b.box.t - a.box.t - 160) < 3, `the box follows the drag ${JSON.stringify({ from: [a.box.l, a.box.t], to: [b.box.l, b.box.t] })}`);
  ok(Math.abs(b.box.w - a.box.w) < 2 && Math.abs(b.box.h - a.box.h) < 2 && b.scroll > 60, "it keeps its size and the place it was scrolled to");
  ok(b.line && near(b.to, b.item, 14) && onEdge(b.from, b.box), `a line runs from the box to the item ${JSON.stringify({ to: b.to, item: b.item })}`);
  // by its title too
  const hd = await p.evaluate(() => { const r = document.querySelector(".leaflet-popup .pophead").getBoundingClientRect(); return { x: r.left + 50, y: r.top + 8 }; });
  await drag(p, hd.x, hd.y, -40, 30);
  const c = await at(p);
  ok(Math.abs(c.box.l - b.box.l + 40) < 3 && Math.abs(c.box.t - b.box.t - 30) < 3, "the title drags it too");

  // pan and zoom: the box stays, the line stays on the item
  await p.evaluate(() => { window.__asapMap.panBy([140, -60], { animate: false }); }); await p.waitForTimeout(200);
  const d = await at(p);
  ok(Math.abs(d.box.l - c.box.l) < 1 && Math.abs(d.box.t - c.box.t) < 1 && !near(d.item, c.item, 100) && near(d.to, d.item, 14), "after a pan the box has not moved and the line still ends at the item");
  await p.evaluate(() => { window.__asapMap.panBy([-140, 60], { animate: false }); window.__asapMap.zoomIn(1); }); await p.waitForTimeout(110);
  /* halfway through the zoom the item is where its marker is drawn, not where the map will put it */
  const mid = await p.evaluate(() => { const s = [...document.querySelectorAll(".leaflet-atakpane-pane .leaflet-marker-icon")].find((e) => /Test strike/.test(e.title)), i = s.getBoundingClientRect(), n = document.querySelector("#popline .l"), m = window.__asapMap.getContainer().getBoundingClientRect(); return Math.hypot(i.left + i.width / 2 - m.left - n.getAttribute("x2"), i.top + i.height / 2 - m.top - n.getAttribute("y2")); });
  ok(mid < 40, `during a zoom the line keeps to the item (${Math.round(mid)} px)`);
  await p.waitForTimeout(700);
  const e = await at(p);
  ok(near(e.to, e.item, 14) && Math.abs(e.box.l - c.box.l) < 1, "after a zoom the line still ends at the item");

  // resize: corner, then the left edge (the right edge holds), then far past the map's edge
  await drag(p, e.box.r - 5, e.box.b - 5, 120, -110);
  const f = await at(p);
  ok(Math.abs(f.box.w - e.box.w - 120) < 3 && Math.abs(f.box.h - e.box.h + 110) < 3 && Math.abs(f.box.l - e.box.l) < 1, `the corner resizes it ${JSON.stringify([e.box.w, e.box.h, f.box.w, f.box.h])}`);
  await drag(p, f.box.l - 1, f.box.t + f.box.h / 2, 70, 0);
  const g = await at(p);
  ok(Math.abs(g.box.w - f.box.w + 70) < 3 && Math.abs(g.box.r - f.box.r) < 2, "the left edge resizes it and the right edge holds");
  await drag(p, g.box.r - 5, g.box.b - 5, 3000, 3000);
  const h = await at(p);
  ok(h.box.r <= h.map.r + 1 && h.box.b <= h.map.b + 1, "it never grows past the map");
  await drag(p, h.box.r - 5, h.box.b - 5, -3000, -3000);
  const i = await at(p);
  ok(i.box.w >= 215 && i.box.h >= 60, `it never shrinks too small to use (${Math.round(i.box.w)} by ${Math.round(i.box.h)})`);
  await drag(p, i.grip.l + 60, i.grip.t + 5, -3000, -3000);
  const j = await at(p);
  ok(j.box.l >= j.map.l - 1 && j.box.t >= j.map.t - 1, "it never leaves the map");
  if (OUT) { await drag(p, j.grip.l + 60, j.grip.t + 5, 90, 120); const q = await at(p); await drag(p, q.box.r - 5, q.box.b - 5, 150, 260); await p.screenshot({ path: OUT + "/2-moved.png" }); }

  // keys
  await p.focus(".pmgrip"); const k0 = await at(p);
  await p.keyboard.press("ArrowRight"); await p.keyboard.press("ArrowDown"); await p.keyboard.press("Shift+ArrowRight");
  const k = await at(p), z = await p.evaluate(() => window.__asapMap.getZoom());
  ok(Math.abs(k.box.l - k0.box.l - 20) < 2 && Math.abs(k.box.t - k0.box.t - 20) < 2 && Math.abs(k.box.w - k0.box.w - 20) < 2 && near(k.item, k0.item, 1) && z === 12, "the arrow keys move it and Shift resizes it, and the map stays put");

  // a button inside still works, and closing leaves nothing behind
  await p.evaluate(() => { const b = document.querySelector(".leaflet-popup-content"); b.scrollTop = b.scrollHeight; });
  await p.click('.leaflet-popup [data-pp="measure"]'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => !document.querySelector(".leaflet-popup") && !!document.querySelector(".meascard") && !document.querySelector("#popfree > *, #popline > *")), "a button in a moved box works, and the box and its line go");
  await p.evaluate(() => { const x = document.querySelector('.meascard [data-m="close"], .meascard .mx'); if (x) x.click(); }); await p.waitForTimeout(300);
  await p.evaluate((ll) => window.__asapMap.setView(ll, 11, { animate: false }), LL); await openPoint(p);
  const n = await at(p);
  ok(!n.free && !n.line && Math.abs(n.box.w - a.box.w) < 2 && Math.abs(n.box.h - a.box.h) < 2, "opened again it is in its usual place at its usual size");
  await drag(p, n.grip.l + 60, n.grip.t + 5, 120, 60);
  await p.click(".leaflet-popup-close-button"); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !document.querySelector(".leaflet-popup, #popline > *")), "× closes a moved box and its line");

  // a box in the bottom panel
  await p.evaluate((ll) => {
    document.getElementById("rv").hidden = true; const m = window.__asapMap; m.invalidateSize(); m.setView([ll[0] + 0.2, ll[1]], 11, { animate: false });
    L.marker([ll[0] + 0.2, ll[1]], { icon: L.divIcon({ className: "", html: '<i style="display:block;width:20px;height:20px;background:#c00"></i>', iconSize: [20, 20] }) }).bindPopup('<div class="pop"><h3>Docked item</h3><p>Details of the item.</p></div>').addTo(m);
  }, LL);
  const DL = [LL[0] + 0.2, LL[1]]; await p.waitForTimeout(500);
  const o0 = await at(p, DL); await p.mouse.click(o0.item.x, o0.item.y); await p.waitForTimeout(1300);
  const o = await at(p, DL);
  ok(o.docked && o.box.w > 600, "a tapped item's box still opens in the bottom panel");
  await drag(p, o.grip.l + o.grip.w - 80, o.grip.t + 5, -200, -260);
  const q = await at(p, DL);
  ok(q.free && q.box.w <= 470 && q.line && near(q.to, q.item, 14) && await p.evaluate(() => document.getElementById("popdock").hidden && !window.OSAP_POPDOCK.ring()), `pulled out of the panel it is a box again, with a line, and the panel is gone (${Math.round(q.box.w)} px wide)`);
  ok(q.box.l <= o.grip.l + o.grip.w - 280 && q.box.r >= o.grip.l + o.grip.w - 280, "the pointer is still over the box it pulled out");
  if (OUT) await p.screenshot({ path: OUT + "/3-from-panel.png" });
  // a tap on the map still counts as a tap (every pointer the box took was given back), and a moved box stays
  await p.evaluate(() => { window.__taps = 0; window.addEventListener("osap-map-tap", () => window.__taps++); });
  await p.mouse.click(q.map.l + 420, q.map.b - 160); await p.waitForTimeout(500);
  ok(await p.evaluate(() => window.__taps === 1 && !!document.querySelector("#popfree .leaflet-popup")), "a tap on the map still works, and a moved box stays open");
  ok(!errors.length, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}

// ---------- several at once (owner, 1 Jan 2027: "I want to be able to open multiple info pannels at once- and the white box next
// to the actual object on the map needs to close when the larger box opens") ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1500, height: 900 } });
  const IT = { A: [13.80, 100.40], B: [13.70, 100.55], C: [13.66, 100.35] };
  await p.evaluate((IT) => {
    document.getElementById("rv").hidden = true; const m = window.__asapMap; m.invalidateSize(); m.setView([13.75, 100.5], 11, { animate: false });
    const grp = window.__grp = L.layerGroup().addTo(m);
    window.__draw = () => { grp.clearLayers(); for (const k in IT) (k === "B" ? L.marker(IT[k], { icon: L.divIcon({ className: "", html: '<i style="display:block;width:20px;height:20px;background:#606"></i>', iconSize: [20, 20] }) }) : L.circleMarker(IT[k], { radius: 9, color: "#606" })).bindPopup(`<div data-keep-pop><h3>Item ${k}</h3><p>Details of ${k}.</p><button data-x="${k}" onclick="window.__asapMap.closePopup()">Done</button></div>`).bindTooltip("Hover " + k, { direction: "top" }).addTo(grp); };
    window.__draw();
  }, IT);
  await p.waitForTimeout(500);
  const px = (k) => p.evaluate((ll) => { const m = window.__asapMap, r = m.getContainer().getBoundingClientRect(), c = m.latLngToContainerPoint(ll); return { x: r.left + c.x, y: r.top + c.y }; }, IT[k]);
  const click = async (k) => { const q = await px(k); await p.mouse.move(q.x - 40, q.y - 40); await p.mouse.move(q.x, q.y, { steps: 3 }); await p.waitForTimeout(80); await p.mouse.move(q.x + 1, q.y + 1); await p.waitForTimeout(150); const tip = await p.evaluate(() => [...document.querySelectorAll(".leaflet-tooltip")].filter((t) => /^Hover/.test(t.textContent) && t.offsetWidth).map((t) => t.textContent).join()); await p.mouse.click(q.x, q.y); await p.waitForTimeout(900); return tip; };
  const boxes = () => p.evaluate(() => [...document.querySelectorAll(".leaflet-popup")].map((e) => { const r = e.querySelector(".leaflet-popup-content-wrapper").getBoundingClientRect(); return { t: (e.querySelector("h3") || {}).textContent, l: r.left, t0: r.top, r: r.right, b: r.bottom, free: !!e.closest("#popfree") }; }));
  const tips = () => p.evaluate(() => [...document.querySelectorAll(".leaflet-tooltip")].filter((t) => /^Hover/.test(t.textContent) && t.offsetWidth).map((t) => t.textContent).join());
  const shown = () => p.evaluate(() => [...document.querySelectorAll("#popline g")].filter((g) => g.style.display !== "none").map((g) => { const l = g.querySelector(".l"), r = window.__asapMap.getContainer().getBoundingClientRect(); return { x: r.left + +l.getAttribute("x2"), y: r.top + +l.getAttribute("y2") }; }));
  const pull = async (k, x, y) => { const g = await p.evaluate((k) => { const e = [...document.querySelectorAll(".leaflet-popup")].find((e) => e.querySelector("h3").textContent === "Item " + k).querySelector(".pmgrip").getBoundingClientRect(); return { x: e.left + Math.min(60, e.width / 2), y: e.top + 5 }; }, k); await drag(p, g.x, g.y, x - g.x, y - g.y); };
  const names = (b) => b.map((q) => q.t.slice(-1)).sort().join("");

  /* a circle on the map's canvas gets its label from the click itself (the owner's picture); an icon gets it on hover */
  await click("A");
  ok(await p.evaluate(() => { let n = 0; window.__grp.eachLayer((l) => { if (l.isTooltipOpen()) n++; }); return n === 1; }) && (await tips()) === "", "the click opens the item's label too, and it is out of sight while the box is open");
  await p.evaluate(() => window.__asapMap.closePopup()); await p.waitForTimeout(300);
  ok((await tips()) === "", "closing the box does not bring the label back"); await click("A");
  const m0 = await p.evaluate(() => { const r = window.__asapMap.getContainer().getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
  await pull("A", m0.l + 120, m0.b - 300);
  const hov = await click("B"); let bs = await boxes();
  ok(hov === "Hover B" && (await tips()) === "", `a hover label shows on hover and goes when the box opens (${hov})`);
  ok(names(bs) === "AB", "another item's box opens and the moved one stays " + names(bs));
  await pull("B", m0.r - 420, m0.t + 120); await click("C"); await pull("C", m0.l + 520, m0.b - 330); bs = await boxes();
  ok(names(bs) === "ABC" && bs.every((q) => q.free), "three boxes are open at once " + names(bs));
  const ends = await shown(), its = [await px("A"), await px("B"), await px("C")];
  ok(ends.length === 3 && its.every((i) => ends.some((e) => near(e, i, 14))), "each has its own line, ending at its own item");
  if (OUT) await p.screenshot({ path: OUT + "/5-several.png" });
  await p.evaluate(() => window.__asapMap.panBy([60, 40], { animate: false })); await p.waitForTimeout(200);
  const e2 = await shown(), i2 = [await px("A"), await px("B"), await px("C")];
  ok(i2.every((i) => e2.some((e) => near(e, i, 14))), "every line follows its item when the map moves");

  // the layer redraws on a map move, as the aircraft and ship layers do, and later with the map at rest
  await p.evaluate(() => window.__draw()); await p.waitForTimeout(3000); await p.evaluate(() => window.__draw()); await p.waitForTimeout(1500);
  ok(names(await boxes()) === "ABC", "the boxes outlive a redraw of their layer");
  const qa = await px("A"); await p.mouse.move(qa.x - 50, qa.y + 50); await p.mouse.move(qa.x, qa.y, { steps: 3 }); await p.waitForTimeout(80); await p.mouse.move(qa.x + 1, qa.y + 1); await p.waitForTimeout(200);
  ok((await tips()) === "", "and the hover label still stays away from the redrawn item");
  const was = (await boxes()).find((q) => q.t === "Item A"); await click("A"); bs = await boxes(); const now = bs.find((q) => q.t === "Item A");
  ok(names(bs) === "ABC" && Math.abs(now.l - was.l) < 2 && Math.abs(now.t0 - was.t0) < 2, "opening the same item again refreshes its box in place, no second copy");

  // a button that closes "the open box" closes its own, whichever opened last; the map's tap closes none
  await p.click('.leaflet-popup [data-x="B"]'); await p.waitForTimeout(400);
  ok(names(await boxes()) === "AC", "a button in one box closes that box only");
  await p.evaluate(() => window.__asapMap.fire("preclick")); await p.evaluate(() => window.__asapMap.closePopup()); await p.waitForTimeout(300);
  ok(names(await boxes()) === "AC", "a tap on the map or another tool opening leaves the moved boxes");
  const qb = await px("B"); await p.mouse.move(qb.x - 50, qb.y + 50); await p.mouse.move(qb.x, qb.y, { steps: 3 }); await p.waitForTimeout(80); await p.mouse.move(qb.x + 1, qb.y + 1); await p.waitForTimeout(200);
  ok((await tips()) === "Hover B", "once its box is closed an item's hover label is back");

  // a box that would open under a kept one is set down clear of it, and still gives way to the next
  const at0 = await px("B"); await pull("A", at0.x - 150, at0.y - 150); await p.evaluate((ll) => { window.__grp.eachLayer((l) => { if (Math.abs(l.getLatLng().lat - ll[0]) < 1e-6) l.openPopup(); }); }, IT.B); await p.waitForTimeout(700);
  bs = await boxes(); const bb = bs.find((q) => q.t === "Item B"), clear = bs.filter((q) => q !== bb).every((q) => q.r <= bb.l || q.l >= bb.r || q.b <= bb.t0 || q.t0 >= bb.b);
  ok(names(bs) === "ABC" && clear, "a new box opens clear of the ones already open " + JSON.stringify(bs));
  await p.evaluate(() => window.__asapMap.fire("preclick")); await p.waitForTimeout(300);
  ok(names(await boxes()) === "AC", "left where it opened, it closes on a tap as before");
  await p.waitForTimeout(1600); await p.evaluate(() => window.__asapMap.removeLayer(window.__grp)); await p.waitForTimeout(1700);
  ok(names(await boxes()) === "" && (await shown()).length === 0, "switching the layer off closes its boxes");
  ok(!errors.length, "several: no page errors " + errors.join(" | "));
  await ctx.close();
}

// ---------- phone: one finger ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await openPoint(p);
  const a = await at(p), cdp = await ctx.newCDPSession(p);
  const touch = async (x, y, dx, dy) => {
    const s = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts });
    await s("touchStart", [{ x, y }]); for (let i = 1; i <= 8; i++) { await s("touchMove", [{ x: x + dx * i / 8, y: y + dy * i / 8 }]); await p.waitForTimeout(20); } await s("touchEnd", []); await p.waitForTimeout(250);
  };
  ok(!!a.grip && a.grip.h >= 24, "phone: the strip is tall enough for a finger");
  const dy = a.map.b - a.box.b - 10 > 60 ? 60 : -60;
  await touch(a.grip.l + 60, a.grip.t + 12, 20, dy);
  const b = await at(p);
  ok(b.free && Math.abs(b.box.t - a.box.t - dy) < 4, `phone: a finger drags the box (${Math.round(b.box.t - a.box.t)} of ${dy} px)`);
  ok(near(b.item, a.item, 2), "phone: the map did not move with it");
  await touch(b.box.r - 12, b.box.b - 12, -10, -120);
  const c = await at(p);
  ok(Math.abs(b.box.h - c.box.h - 120) < 5, "phone: the corner resizes it");
  if (OUT) await p.screenshot({ path: OUT + "/4-phone.png" });
  ok(!errors.length, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}

await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
