// Headless check of "Load only in a box" (assets/osap-loadbox.js, owner 2027-01-01: "an option to load data only in a drawn box"):
// a dragged box makes aircraft and ship requests cover only the box, tiles of a picture layer outside it are never asked for,
// pins outside it are kept off the map and come back when it is cleared, the person's own points always show, a layer switched
// off while boxed stays off, the box survives a reload, and panning away from it asks for nothing.
// Run from the repo root: node tests/loadbox_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg" };
const root = process.cwd(), air = [], sea = [];
const json = (res, o) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (/^\/api\/air$/.test(u.pathname) && u.searchParams.has("nm")) {
    const q = { lat: +u.searchParams.get("lat"), lon: +u.searchParams.get("lon"), nm: +u.searchParams.get("nm") }; air.push(q);
    // one aircraft every half degree over the region: the page draws only what its box holds
    const f = ["hex", "cs", "reg", "t", "lat", "lon", "alt", "gs", "trk", "sqk", "pos", "fl"], now = Math.floor(Date.now() / 1000), ac = [];
    for (let la = 10; la <= 19; la += 0.5) for (let lo = 96; lo <= 106; lo += 0.5) ac.push([(1e6 + Math.round(la * 2) * 1000 + Math.round(lo * 2)).toString(16), "T" + la + lo, null, "A320", la, lo, 30000, 400, 90, "1000", now, 0]);
    return json(res, { schema: "osap-air-live/1", built: new Date().toISOString(), src: { name: "test", licence: "test" }, lat: q.lat, lon: q.lon, nm: q.nm, f, ac });
  }
  if (/^\/api\/ships/.test(u.pathname) || u.searchParams.has("bbox")) { if (u.searchParams.has("bbox")) sea.push(u.searchParams.get("bbox").split(",").map(Number)); return json(res, { features: [] }); }
  const path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
const ready = async (p) => { await p.waitForFunction(() => window.__asapMap && window.OSAP_ATAK && window.OSAP_MLFOLD && window.OSAP_LOADBOX, null, { timeout: 60000 }); await p.waitForTimeout(1500); };
async function open(opts) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: "block" });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("osap-home", "map"); sessionStorage.setItem("osap-today", "0"); } });
  const p = await ctx.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(base + "#th/map"); await ready(p);
  return { ctx, p, errs };
}
const overlays = async (p) => { await p.click('#atk-tools [data-atk="overlays"]'); await p.waitForSelector("#atk-om .mlbox button", { timeout: 15000 }); await p.waitForTimeout(300); };
const planes = (p) => p.evaluate(() => { let a = []; window.__asapMap.eachLayer((l) => { if (l._trid) { const q = l.getLatLng(); a.push([q.lat, q.lng]); } }); return a; });

{
  const { ctx, p, errs } = await open({ viewport: { width: 1440, height: 900 } });
  await p.evaluate(() => {
    const m = window.__asapMap; m.setView([14.5, 101], 8, { animate: false });
    const L = window.L;
    window.__t = { inn: L.marker([14.5, 101], { pane: "tlpane" }), out: L.marker([16.5, 103], { pane: "tlpane" }), mine: L.marker([16.5, 103.2], { pane: "atakpane" }),
      line: L.polyline([[14.5, 100], [14.5, 104]]), far: L.polyline([[17, 103], [17, 104]]), asked: [] };
    window.__t.grp = L.layerGroup([window.__t.inn, window.__t.out, window.__t.mine, window.__t.line, window.__t.far]).addTo(m);
    window.__t.out.bindPopup("x");
    const T = L.GridLayer.extend({ createTile(c) { window.__t.asked.push([c.x, c.y, c.z]); return document.createElement("div"); } });
    m.createPane("testtiles"); window.__t.tiles = new T({ pane: "testtiles" }).addTo(m);
    window.__t.base = new T({}).addTo(m);
  });
  await overlays(p);
  ok(await p.locator("#atk-om [data-lb=draw]").isVisible(), "Overlays offers Load only in a box");
  await p.click("#ml-panel [data-trf=air]"); await p.click("#ml-panel [data-trf=sea]");
  await p.waitForTimeout(2500);
  const full = { nm: air.at(-1)?.nm, planes: (await planes(p)).length, tiles: await p.evaluate(() => window.__t.asked.length / 2), sea: sea.length };
  ok(full.nm > 150 && full.planes > 45, "without a box, aircraft load for the whole screen", full);
  const pt = (la, lo) => p.evaluate(([a, b]) => { const m = window.__asapMap, q = m.latLngToContainerPoint([a, b]), r = m.getContainer().getBoundingClientRect(); return [q.x + r.left, q.y + r.top]; }, [la, lo]);
  ok(await p.locator("#desk-ly [data-lb=draw]").count() === 1, "so does the Layers list on a wide screen");
  await p.click("#atk-om [data-lb=draw]"); await p.waitForSelector(".lbdraw");
  ok(!(await p.locator("#atk-om").isVisible()), "the panel gets out of the way to draw");
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/draw.png" });
  await p.keyboard.press("Escape"); ok(await p.locator(".lbdraw").count() === 0 && !(await p.evaluate(() => window.OSAP_LOADBOX.get())), "Esc cancels");
  await p.evaluate(() => { window.__t.asked.length = 0; window.OSAP_LOADBOX.draw(); }); air.length = 0; sea.length = 0;
  const a = await pt(15.25, 100.25), b = await pt(13.75, 101.75);
  await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); await p.mouse.move(...b); await p.mouse.up();
  await p.waitForTimeout(2500);
  const box = await p.evaluate(() => window.OSAP_LOADBOX.get());
  ok(box && Math.abs(box[0] - 13.75) < 0.05 && Math.abs(box[3] - 101.75) < 0.05, "dragging draws the box", box);
  const q = air.at(-1);
  ok(q && q.nm < 75 && Math.abs(q.lat - 14.5) < 0.1 && Math.abs(q.lon - 101) < 0.1, "aircraft are asked for round the box only", q);
  ok(sea.length && sea.every((s) => s[0] >= box[0] - 0.01 && s[1] >= box[1] - 0.01 && s[2] <= box[2] + 0.01 && s[3] <= box[3] + 0.01), "ships are asked for inside the box only", sea);
  const inBox = (await planes(p));
  ok(inBox.length >= 9 && inBox.every((x) => x[0] >= box[0] && x[0] <= box[2] && x[1] >= box[1] && x[1] <= box[3]), "only aircraft in the box are drawn", { before: full.planes, now: inBox.length });
  const t = await p.evaluate(() => { const m = window.__asapMap, x = window.__t, on = (l) => !!l._map; return { inn: on(x.inn), out: on(x.out), says: m.hasLayer(x.out), mine: on(x.mine), line: on(x.line), far: on(x.far), tiles: Object.keys(x.tiles._tiles).length, base: Object.keys(x.base._tiles).length, clip: getComputedStyle(x.tiles.getContainer()).clipPath.slice(0, 5), baseclip: x.base.getContainer().style.clipPath }; });
  ok(t.inn && !t.out && t.line && !t.far, "pins and lines outside the box are kept off the map", t);
  ok(t.says, "a layer kept aside still counts as on for its own module");
  ok(t.mine, "the person's own points always show");
  ok(t.tiles > 0 && t.tiles <= 4 && t.base > t.tiles && t.clip === "path(" && !t.baseclip, "picture tiles load only where they touch the box and are cut at it; the base map is whole", { over: t.tiles, base: t.base });
  ok(await p.locator(".lbchip").isVisible(), "a button on the map says a box is on");
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/boxed.png" });
  // a report opened by name shows even outside the box
  ok(await p.evaluate(() => { const x = window.__t.out; x.openPopup(); const r = !!x._map && x.isPopupOpen(); x.closePopup(); return r; }), "opening one item by name shows it");
  // off view: nothing is asked for
  air.length = 0; sea.length = 0; await p.evaluate(() => window.__asapMap.setView([40, 20], 7, { animate: false })); await p.waitForTimeout(1500);
  ok(!air.length && !sea.length && (await planes(p)).length === 0, "away from the box nothing is asked for", { air: air.length, sea: sea.length });
  ok(/Go to box/.test(await p.locator(".lbchip [data-lb=go]").innerText()), "and the button says the box is off screen");
  await p.click(".lbchip [data-lb=go]"); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => window.__asapMap.getBounds().contains([14.5, 101])), "the button goes back to it");
  await overlays(p); ok(/Loading only in your box/.test(await p.locator("#atk-om .mlbox").innerText()), "Overlays says so too", await p.locator("#atk-om .mlbox").innerText());
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/panel.png" });
  // a pin taken off while kept aside does not come back; the rest do
  await p.evaluate(() => { window.OSAP_LOADBOX.set(window.OSAP_LOADBOX.get()); window.__t.grp.removeLayer(window.__t.far); });
  await p.click("#atk-om .mlbox [data-lb=clear]"); await p.waitForTimeout(2000);
  const c = await p.evaluate(() => ({ out: !!window.__t.out._map, far: !!window.__t.far._map, held: window.OSAP_LOADBOX.held(), chip: document.querySelectorAll(".lbchip").length, clip: window.__t.tiles.getContainer().style.clipPath }));
  ok(c.out && !c.far && !c.held && !c.chip && !c.clip, "clearing the box brings everything back, except what was switched off", c);
  // kept over a reload, in this window only
  await p.evaluate(() => window.OSAP_LOADBOX.set([13, 100, 14, 101])); await p.reload(); await ready(p);
  ok(JSON.stringify(await p.evaluate(() => window.OSAP_LOADBOX.get())) === "[13,100,14,101]" && await p.locator(".lbchip").isVisible(), "the box survives a reload");
  ok(await p.evaluate(() => !localStorage.getItem("osap-loadbox")), "and is not kept after OSAP is closed");
  // the date line: a box over it matches on both sides
  ok(await p.evaluate(() => { const B = window.OSAP_LOADBOX; B.set([-20, 175, -10, 185]); return B.has(-15, 179) && B.has(-15, -178) && !B.has(-15, 170); }), "a box over the date line works on both sides");
  ok(!errs.length, "no page errors", errs); await ctx.close();
}
{
  const { ctx, p, errs } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await p.evaluate(() => window.OSAP_LOADBOX.draw()); await p.waitForSelector(".lbdraw");
  const cdp = await ctx.newCDPSession(p), r = await p.evaluate(() => { const b = window.__asapMap.getContainer().getBoundingClientRect(); return [b.left + b.width * 0.25, b.top + b.height * 0.35, b.left + b.width * 0.75, b.top + b.height * 0.55]; });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r[0], y: r[1] }] });
  for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: r[0] + (r[2] - r[0]) * i / 6, y: r[1] + (r[3] - r[1]) * i / 6 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await p.waitForTimeout(800);
  ok(await p.evaluate(() => !!window.OSAP_LOADBOX.get()), "a finger draws the box on a phone");
  ok(await p.evaluate(() => { const b = document.querySelector(".lbchip"), r = b && b.getBoundingClientRect(); return !!r && r.width > 0 && r.right <= innerWidth && [0.2, 0.9].every((f) => b.contains(document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2))); }), "the button can be tapped on a phone");
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/phone.png" });
  ok(!errs.length, "no page errors on a phone", errs); await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "all passed"); process.exit(fails ? 1 : 0);
