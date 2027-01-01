// Headless check of the Measure box (assets/osap-measure.js; owner 23 Dec 2026: "fix the measure box issue"): on a laptop it opens
// small, Details opens the full card, it drags by its top row or its handle's arrow keys and always stays whole inside the map,
// clear of the toolbar and the grid readout; a drag never adds a point or moves the map; a phone keeps the bar at the bottom.
// Right-click ends a measurement and keeps it on the map (owner 1 Jan 2027): the next click adds no point, the line or area and its
// figures stay, the map's right-click ring works again, and Measure starts a new one; a right-button drag does not end it.
// Run from the repo root: node tests/measure_box_smoke.mjs   (needs playwright and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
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
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts }), errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_MEASURE && window.OSAP_ATAK && window.OSAP_RULERS, null, { timeout: 60000 });
  await p.waitForTimeout(8000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); window.__asapMap.setView([13.75, 100.5], 11, { animate: false }); });
  await p.waitForTimeout(500);
  return { ctx, p, errors };
}
const box = (p, s) => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, s);
const inside = async (p) => { const c = await box(p, "#meas-card"), m = await box(p, "#map"), t = await box(p, "#atk-tools"), g = await box(p, "#atk-bar"); return c.l >= m.l && c.t >= m.t && c.r <= t.l && c.b <= g.t; };
const state = (p) => p.evaluate(() => { const c = window.__asapMap.getCenter(); return JSON.stringify([window.OSAP_MEASURE.state().pts, c.lat, c.lng]); });
async function drag(p, dx, dy) {
  const g = await box(p, "#meas-card .mgrip"), x = g.l + g.w / 2, y = g.t + g.h / 2;
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2); await p.mouse.move(x + dx, y + dy); await p.mouse.up(); await p.waitForTimeout(100);
}

// ---------- laptop ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1366, height: 768 } });
  await p.click('#atk-tools [data-atk="measure"]'); await p.waitForTimeout(200);
  const m = await box(p, "#map"), cx = m.l + m.w * 0.6, cy = m.t + m.h * 0.55;
  await p.mouse.click(cx, cy); await p.mouse.click(cx + 80, cy + 60); await p.mouse.move(cx + 40, cy + 90); await p.waitForTimeout(200);
  const s = await box(p, "#meas-card");
  ok(s.w <= m.w * 0.4 && s.h <= m.h * 0.2, `laptop: the box opens small (${Math.round(s.w)}x${Math.round(s.h)} on a ${Math.round(m.w)}x${Math.round(m.h)} map)`);
  ok(await p.evaluate(() => { const c = document.getElementById("meas-card"); return /\d/.test(c.querySelector(".msum").textContent) && /to pointer/.test(c.querySelector(".mptr").textContent) && !!c.querySelector('[data-m="save"]') && !c.querySelector(".mlegs"); }), "laptop: it shows the total, the distance to the pointer and Save");
  if (OUT) await p.screenshot({ path: OUT + "/measure-laptop-small.png" });
  let before = await state(p);
  await drag(p, 150, 300);
  const d = await box(p, "#meas-card");
  ok(Math.abs(d.l - s.l - 150) < 3 && Math.abs(d.t - s.t - 300) < 3, `laptop: it follows the drag (${Math.round(d.l - s.l)}, ${Math.round(d.t - s.t)})`);
  ok(await state(p) === before, "laptop: a drag adds no point and leaves the map where it was");
  if (OUT) await p.screenshot({ path: OUT + "/measure-laptop-moved.png" });
  await drag(p, 1200, 900); ok(await inside(p), "laptop: dragged off the bottom right, it stops inside the map, clear of the toolbar and the readout");
  await p.click('#meas-card [data-mo]'); await p.waitForTimeout(100);
  ok(await inside(p) && await p.evaluate(() => !!document.querySelector("#meas-card .mlegs") && !!document.querySelector('#meas-card [data-m="copy"]')), "laptop: Details opens the full card there, still whole inside the map");
  if (OUT) await p.screenshot({ path: OUT + "/measure-laptop-details.png" });
  await p.click('#meas-card [data-mo]'); await p.waitForTimeout(100);
  ok((await box(p, "#meas-card")).h <= m.h * 0.2, "laptop: and folds back to the small box");
  await drag(p, -1500, -1500); ok(await inside(p), "laptop: dragged off the top left, it stops inside the map");
  const k0 = await box(p, "#meas-card"); await p.focus("#meas-card .mgrip"); await p.keyboard.press("ArrowRight"); await p.keyboard.press("ArrowDown");
  const k1 = await box(p, "#meas-card"); ok(Math.round(k1.l - k0.l) === 20 && Math.round(k1.t - k0.t) === 20, "laptop: the arrow keys move it from its handle");
  await p.click('#meas-card [data-mo]'); await p.click('#atk-tools [data-atk="measure"]'); await p.click('#atk-tools [data-atk="measure"]'); await p.waitForTimeout(100);
  const r = await box(p, "#meas-card"); ok(r.h <= m.h * 0.2 && Math.abs(r.l - k1.l) < 2 && Math.abs(r.t - k1.t) < 2, "laptop: opened again it is small, and where it was put");
  await p.setViewportSize({ width: 1000, height: 600 }); await p.waitForTimeout(500); ok(await inside(p), "a smaller window keeps it inside the map");
  ok(!errors.length, "laptop: no page errors " + errors.join(" | ")); await ctx.close();
}

// ---------- right-click ends it, and it stays on the map ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1366, height: 768 } });
  const look = () => p.evaluate(() => { const M = window.OSAP_MEASURE.state(), m = document.getElementById("map"), c = document.getElementById("meas-card");
    return { on: M.on, done: M.done, n: M.pts.length, closed: M.closed, pts: JSON.stringify(M.pts), lines: m.querySelectorAll(".leaflet-measpane-pane path").length, dots: m.querySelectorAll(".measv").length, labels: m.querySelectorAll(".measlbl").length,
      armed: m.classList.contains("measuring"), card: !c.hidden, sum: c.querySelector(".msum") ? c.querySelector(".msum").textContent : "", lit: document.querySelector('#atk-tools [data-atk="measure"]').getAttribute("aria-pressed"),
      ring: !document.getElementById("atk-ring").hidden, save: !!c.querySelector('[data-m="save"]') }; });
  const m = await box(p, "#map"), cx = m.l + m.w * 0.55, cy = m.t + m.h * 0.45, at = async (x, y, o) => { await p.mouse.click(cx + x, cy + y, o); await p.waitForTimeout(150); }, R = { button: "right" };
  const press = async () => { await p.click('#atk-tools [data-atk="measure"]'); await p.waitForTimeout(200); };
  await press();
  ok(/Right-click to finish/.test(await p.textContent("#meas-card")), "finish: with a mouse the box says how to finish");
  await at(0, 0); await at(120, 10); await at(90, 130);
  await p.mouse.move(cx - 60, cy + 40); await p.mouse.down(R); await p.mouse.move(cx - 20, cy + 80, { steps: 3 }); await p.mouse.up(R); await p.waitForTimeout(150);
  /* Linux and macOS send contextmenu at the press, Windows at the release: send the Windows one by hand */
  if (!(await look()).done) ok(true, "finish: a right-button drag does not end it");
  else { await p.click('#meas-card [data-m="resume"]'); await p.evaluate(([x, y]) => { const t = document.elementFromPoint(x, y), f = (k, n, a, b) => t.dispatchEvent(new (k === "contextmenu" ? MouseEvent : PointerEvent)(k, { bubbles: true, cancelable: true, clientX: a, clientY: b, button: 2, pointerType: "mouse" }));
    f("pointerdown", 0, x, y); f("contextmenu", 0, x + 40, y + 40); }, [cx - 60, cy + 40]); ok(!(await look()).done, "finish: a right-button drag does not end it"); }
  await at(0, 0); let a = await look(); ok(a.closed && a.n === 3, "finish: point 1 closes the shape");
  await at(200, -60, R); await p.waitForTimeout(400); let b = await look();   /* the labels from before fade out */
  ok(b.done && b.on && !b.armed && b.lit === "false" && !b.ring, "finish: a right-click ends it, with no menu in the way");
  ok(b.pts === a.pts && b.closed && b.dots === 3 && b.labels === 3 && b.lines >= 3 && b.card && b.save && /[\d.]+ .*·/.test(b.sum), "finish: the area, its points, labels and figures stay: " + b.sum);
  if (OUT) await p.screenshot({ path: OUT + "/measure-finished.png" });
  await at(-150, 90); let c = await look(); ok(c.pts === b.pts && c.closed && c.lines === b.lines, "finish: the next click on the map adds no point and wipes nothing");
  await p.keyboard.press("Escape"); await p.keyboard.press("Backspace"); c = await look(); ok(c.pts === b.pts && c.on, "finish: Escape and Backspace leave it alone");
  await p.evaluate(() => window.__asapMap.closePopup()); await at(-200, -60, R); c = await look(); ok(c.ring && c.pts === b.pts, "finish: the map's own right-click ring works again");
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  await press(); c = await look(); ok(c.armed && c.n === 0 && c.lit === "true", "finish: Measure starts a new one");
  await at(0, 0); await at(120, 10); await at(120, 10, R); c = await look(); ok(c.done && c.n === 2 && c.lines === 2, "finish: a right-click on the last point ends a line too");
  await p.click('#meas-card [data-m="resume"]'); await at(60, 90); c = await look(); ok(c.armed && c.n === 3, "finish: Add points carries on with the same line");
  await p.click("#meas-card [data-mo]"); await p.click('#meas-card [data-m="done"]'); await p.waitForTimeout(100); c = await look(); ok(c.done && c.n === 3 && c.lines === 2, "finish: Done in the full card does the same without a mouse");
  await p.click('#meas-card [data-m="off"]'); await p.waitForTimeout(100); c = await look(); ok(!c.on && !c.card && c.n === 0 && c.lines === 0 && c.dots === 0, "finish: × takes it off the map");
  await press(); await at(0, 0); await at(50, 50, R); c = await look(); ok(!c.on && !c.card && c.dots === 0, "finish: with one point there is nothing to keep, so Measure just closes");
  await press(); await at(0, 0); await at(120, 10); await at(50, 90, R); await p.click('#meas-card [data-m="save"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => window.OSAP_RULERS.all().length === 1 && !window.OSAP_MEASURE.state().on), "finish: Save keeps it as a ruler");
  ok(!errors.length, "finish: no page errors " + errors.join(" | ")); await ctx.close();
}

// ---------- phone ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.evaluate(() => { window.OSAP_MEASURE.on(true); window.OSAP_MEASURE.set([[13.72, 100.46], [13.77, 100.53]], false); }); await p.waitForTimeout(300);
  const c = await box(p, "#meas-card"), g = await box(p, "#atk-bar");
  ok(c.h < 60 && c.b <= g.t + 1 && await p.evaluate(() => !document.querySelector("#meas-card .mgrip") && !!document.querySelector("#meas-card .mbar")), "phone: still the slim bar above the grid readout, with no handle");
  if (OUT) await p.screenshot({ path: OUT + "/measure-phone.png" });
  await p.click('#meas-card [data-mo]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !!document.querySelector("#meas-card .mlegs") && !document.getElementById("meas-card").style.transform), "phone: its arrow opens the full card in place");
  ok(!errors.length, "phone: no page errors " + errors.join(" | ")); await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
