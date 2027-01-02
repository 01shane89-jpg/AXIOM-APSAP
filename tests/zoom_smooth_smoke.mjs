// Headless check of the smooth map zoom (index.html, "smooth zoom with the mouse wheel, the touchpad and the + / - buttons"):
// mouse-wheel notches glide half a level each (owner 2027-01-01: a level a notch was "too zoomy") and none is lost while a glide runs; the zoom passes through levels in between
// (no whole-level jumps); the place under the pointer stays put; a touchpad pinch follows the fingers and settles on a
// whole level; the + / - buttons glide too; a drag or a jump mid-glide finishes it at its target; zoomend fires once.
// Run from the repo root: node tests/zoom_smooth_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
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
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 800 } });
await ctx.addInitScript(() => { try { localStorage.setItem("osap-desk", "off"); } catch (e) {} });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__asapMap && window.__asapMap._loaded, null, { timeout: 60000 });
await p.waitForTimeout(3000);
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
await p.waitForTimeout(400);
const mapBox = await p.evaluate(() => { const r = document.getElementById("map").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
/* a point left of and above the middle, so a zoom about it also moves the centre */
const at = { x: Math.round(mapBox.x + mapBox.w * 0.35), y: Math.round(mapBox.y + mapBox.h * 0.4) };
async function reset(z) {
  await p.evaluate((z) => { const m = window.__asapMap; m.setView([14.6, 101], z, { animate: false }); }, z);
  await p.waitForTimeout(300);
  await p.evaluate(() => {
    const m = window.__asapMap; window.__zt = []; window.__ze = 0;
    if (!window.__zeOn) { window.__zeOn = 1; m.on("zoomend", () => window.__ze++); }
    (function f() { window.__zt.push(m.getZoom()); if (window.__zt.length < 2000) requestAnimationFrame(f); })();
  });
}
const idle = () => p.waitForFunction(() => !window.__asapMap.scrollWheelZoom.gliding(), null, { timeout: 8000 }).then(() => p.waitForTimeout(150));
const state = () => p.evaluate(() => { const m = window.__asapMap; return { z: m.getZoom(), zt: window.__zt.slice(), ze: window.__ze }; });
const llAt = (pt) => p.evaluate(([x, y, bx, by]) => { const ll = window.__asapMap.containerPointToLatLng([x - bx, y - by]); return [ll.lat, ll.lng]; }, [pt.x, pt.y, mapBox.x, mapBox.y]);

/* 1. four mouse-wheel notches, faster than a glide: two levels, passing through levels in between */
await reset(6);
const before = await llAt(at);
await p.mouse.move(at.x, at.y);
for (let i = 0; i < 4; i++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(60); }
await idle();
let s = await state();
ok(s.z === 8, `four wheel notches in land on zoom 8 (got ${s.z})`);
const mids = s.zt.filter((z) => z > 6 && z < 8 && Math.abs(z * 2 - Math.round(z * 2)) > 0.1);
ok(mids.length >= 8, `the zoom glides through levels in between (${mids.length} in-between frames)`);
let steps = s.zt.slice(1).map((z, i) => Math.abs(z - s.zt[i]));
ok(Math.max(...steps) < 0.3, `no frame jumps a whole level (largest step ${Math.max(...steps).toFixed(2)})`);
ok(s.ze === 1, `one zoomend for the whole glide (got ${s.ze})`);
const after = await llAt(at);
ok(Math.abs(after[0] - before[0]) < 0.01 && Math.abs(after[1] - before[1]) < 0.01, `the place under the pointer stays put (${before.map((v) => v.toFixed(3))} -> ${after.map((v) => v.toFixed(3))})`);

/* 2. back out with notches */
await reset(9);
await p.mouse.move(at.x, at.y);
for (let i = 0; i < 3; i++) { await p.mouse.wheel(0, 100); await p.waitForTimeout(40); }
await idle(); s = await state();
ok(s.z === 7.5, `three notches out land on zoom 7.5 (got ${s.z})`);

/* 3. a touchpad pinch (ctrl + small deltas) follows the fingers and settles on a whole level the way it was going */
await reset(6);
await p.keyboard.down("Control");
for (let i = 0; i < 20; i++) { await p.mouse.wheel(0, -4); await p.waitForTimeout(16); }
await p.keyboard.up("Control");
await idle(); s = await state();
const peak = Math.max(...s.zt);
ok(s.z === 6.5, `a pinch of about 0.7 levels settles back on zoom 6.5 (got ${s.z}, peak ${peak.toFixed(2)})`);
ok(s.zt.some((z) => z > 6.1 && z < 6.5) && peak > 6.55, `the pinch moved through part-levels while the fingers moved (peak ${peak.toFixed(2)})`);

/* 3b. a pinch out of about 1.1 levels settles on the nearest half level */
await reset(9);
await p.keyboard.down("Control");
for (let i = 0; i < 25; i++) { await p.mouse.wheel(0, 5); await p.waitForTimeout(16); }
await p.keyboard.up("Control");
await idle(); s = await state();
ok(s.z === 8, `a pinch out of about 1.1 levels settles on zoom 8 (got ${s.z}, lowest ${Math.min(...s.zt).toFixed(2)})`);

/* 3c. a fast touchpad flick (big steps close together) is scrolling, not ten notches */
await reset(6);
await p.mouse.move(at.x, at.y);
/* sent from the page back to back, closer together than any wheel's notches (the test driver's own wheel calls, and timers on a
   busy test machine, can come further apart than a touchpad's events) */
await p.evaluate(([x, y]) => { const c = window.__asapMap.getContainer();
  for (let i = 0; i < 10; i++) c.dispatchEvent(new WheelEvent("wheel", { deltaY: -80, deltaMode: 0, clientX: x, clientY: y, bubbles: true, cancelable: true })); }, [at.x, at.y]);
await idle(); s = await state();
ok(s.z > 6 && s.z <= 9, `a flick of ten 80 px steps zooms less than ten notches would (got ${s.z}, ten notches = 11)`);
ok(s.z * 2 === Math.round(s.z * 2), `and rests on a half or whole level (${s.z})`);

/* 4. the + button glides one level */
await reset(6);
await p.evaluate(() => document.querySelector(".leaflet-control-zoom-in") && document.querySelector(".leaflet-control-zoom-in").click());
const hasBtn = await p.evaluate(() => !!document.querySelector(".leaflet-control-zoom-in"));
if (hasBtn) {
  await idle(); s = await state();
  ok(s.z === 7, `the + button lands on zoom 7 (got ${s.z})`);
  ok(s.zt.some((z) => z > 6.1 && z < 6.9), "the + button glides through part-levels");
} else {
  await p.evaluate(() => window.__asapMap.zoomIn()); await idle(); s = await state();
  ok(s.z === 7 && s.zt.some((z) => z > 6.1 && z < 6.9), `zoomIn() glides one level (got ${s.z})`);
}

/* 5. a jump (setView) mid-glide ends the glide at its target first, then goes where it was sent */
await reset(6);
await p.mouse.move(at.x, at.y);
await p.mouse.wheel(0, -100); await p.mouse.wheel(0, -100);
await p.waitForTimeout(50);
const mid = await p.evaluate(() => { const m = window.__asapMap, g = m.scrollWheelZoom.gliding(); m.setView([13.75, 100.5], 11, { animate: false }); return { g, z: m.getZoom(), after: m.scrollWheelZoom.gliding() }; });
await p.waitForTimeout(300);
ok(mid.g && !mid.after, "a jump during a glide ends the glide");
const fin = await p.evaluate(() => window.__asapMap.getZoom());
ok(fin === 11, `the jump still goes where it was sent (zoom ${fin})`);

/* 6. the map limits hold: notches past the closest zoom stop there */
await reset(await p.evaluate(() => window.__asapMap.getMaxZoom() - 1));
await p.mouse.move(at.x, at.y);
for (let i = 0; i < 4; i++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(30); }
await idle(); s = await state();
const maxZ = await p.evaluate(() => window.__asapMap.getMaxZoom());
ok(s.z === maxZ, `notches past the closest zoom stop at ${maxZ} (got ${s.z})`);

/* 7. a tile layer that draws its own tiles (terrain shading and the like) makes none during a glide, then catches up at the end */
await reset(6);
await p.evaluate(() => {
  const m = window.__asapMap; window.__own = { during: 0, after: 0 };
  const Own = L.GridLayer.extend({ createTile: function (c) { const h = m.scrollWheelZoom; window.__own[h.gliding() ? "during" : "after"]++; const d = document.createElement("div"); d.dataset.z = c.z; return d; } });
  window.__ownLayer = new Own({ zIndex: 50 }).addTo(m);
});
await p.waitForTimeout(300);
await p.evaluate(() => { window.__own = { during: 0, after: 0 }; });
await p.mouse.move(at.x, at.y);
for (let i = 0; i < 4; i++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(60); }
await idle();
const own = await p.evaluate(() => { const l = window.__ownLayer, z = window.__asapMap.getZoom(); const zs = Object.values(l._tiles).filter((t) => t.current).map((t) => t.coords.z); window.__asapMap.removeLayer(l); return { ...window.__own, z, zs: [...new Set(zs)] }; });
ok(own.during === 0, `a self-drawn tile layer makes no tiles mid-glide (made ${own.during})`);
ok(own.after > 0 && own.zs.length === 1 && own.zs[0] === Math.round(own.z), `it makes the tiles for the level the glide ended on (${own.after} tiles, level ${own.zs.join(",")} at zoom ${own.z})`);

ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
