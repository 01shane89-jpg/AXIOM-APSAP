// Headless check that a drawn or saved area keeps its label and controls off the map until it is tapped (Shane 18 Dec 2026:
// "When I draw an area the label and other controls related to that area need to go away unless I click on that area"), and
// that a saved area lands in the My places folder picked in its Save form ("when I draw and save an object on the map it needs
// to go into my file tree"). Phone with real touch input and desktop with a mouse.
// - the drawn shape's red delete button and size label show right after drawing, go away on a tap outside the shape, and come
//   back on a tap inside it; a pan never counts as a tap
// - a saved NAI's label (name, size, delete) is hidden until its area is tapped, then hidden again by a tap elsewhere
// - the Save form offers the My places folders; the saved area is filed in the folder picked, the next Save offers that folder
//   first, the card says where it went and "Show in My places" opens the tree with the area in that folder
// - a Draw planning graphic's sheet can file it in a folder too
// Run from the repo root: node tests/area_pick_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-desk", "off"); localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.areaApi && window.OSAP_AOI && window.OSAP_PLACES && window.OSAP_DRAW, null, { timeout: 60000 });
  await p.waitForTimeout(9000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}
/* is the element on screen (laid out and not display:none)? */
const seen = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== "none"; }), sel);
const mapBox = (p) => p.evaluate(() => { const r = document.getElementById("map").getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
/* a map point that no control, label or marker covers */
const clearAt = (p, x, y) => p.evaluate(([x, y]) => { const t = document.elementFromPoint(x, y); return !!t && !!t.closest("#map") && !t.closest(".leaflet-control,.leaflet-marker-icon,.leaflet-tooltip,.leaflet-interactive,button,a,[role=button],[role=status]"); }, [x, y]);
async function tap(p, cdp, x, y) {
  if (cdp) { await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
  else await p.mouse.click(x, y);
  await p.waitForTimeout(400);
}
async function drag(p, cdp, x0, y0, x1, y1) {
  if (cdp) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (x1 - x0) * i / 8, y: y0 + (y1 - y0) * i / 8 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else { await p.mouse.move(x0, y0); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8); await p.mouse.up(); }
  await p.waitForTimeout(400);
}
async function run(name, opts, touch) {
  const { ctx, p, errors } = await open(opts);
  const cdp = touch ? await ctx.newCDPSession(p) : null;
  await p.evaluate(() => { window.TSAP.areaApi.setArea(null); localStorage.removeItem("osap-aoi"); window.OSAP_AOI.redraw(); });
  /* a folder to file into */
  const fid = await p.evaluate(() => { const id = window.OSAP_PLACES.newFolder(""); const s = JSON.parse(localStorage.getItem(window.OSAP_PLACES.KEY)); s.folders.forEach((f) => { if (f.id === id) f.name = "Taiwan ops"; }); localStorage.setItem(window.OSAP_PLACES.KEY, JSON.stringify(s)); return id; });
  const m = await mapBox(p), cx = Math.round(m.l + m.w * 0.42), cy = Math.round(m.t + m.h * 0.45);
  /* draw a square through the page's own drawing (the same path as Area > Square) */
  await p.click('#atk-tools [data-atk="area"]'); await p.click('#atk-pop [data-pk="rect"]');
  await p.waitForTimeout(200);
  await drag(p, cdp, cx - 50, cy - 50, cx + 50, cy + 50);
  ok((await p.evaluate(() => window.TSAP.areaApi.area()) || []).length === 4, name + ": a square is drawn");
  ok(await seen(p, ".areadel") && await seen(p, ".areasz span"), name + ": right after drawing, its delete button and size label show");
  if (OUT) await p.screenshot({ path: OUT + "/" + name + "-drawn.png" });
  if (await p.$('#area-ctl [data-area="done"]')) await p.click('#area-ctl [data-area="done"]');
  await p.waitForTimeout(200);
  /* a spot on the map well away from the square */
  await p.waitForTimeout(800);
  let ox = Math.round(m.l + m.w * 0.15), oy = Math.round(m.t + m.h * 0.62);
  for (const [fx, fy] of [[0.15, 0.62], [0.2, 0.68], [0.12, 0.55], [0.3, 0.7], [0.55, 0.65]]) { const x = Math.round(m.l + m.w * fx), y = Math.round(m.t + m.h * fy); if (await clearAt(p, x, y)) { ox = x; oy = y; break; } }
  await tap(p, cdp, ox, oy);
  ok(!(await seen(p, ".areadel")) && !(await seen(p, ".areasz span")), name + ": a tap outside the shape puts its delete button and size label away");
  ok((await p.evaluate(() => window.TSAP.areaApi.area()) || []).length === 4, name + ": the shape itself stays");
  if (OUT) await p.screenshot({ path: OUT + "/" + name + "-away.png" });
  await tap(p, cdp, cx, cy);
  ok(await seen(p, ".areadel") && await seen(p, ".areasz span"), name + ": a tap inside the shape brings them back");
  await drag(p, cdp, ox, oy, ox + 40, oy - 30);
  ok(await seen(p, ".areadel"), name + ": panning the map is not a tap and leaves them as they were");
  /* save it: the form offers the folders; pick the new one */
  await p.evaluate(() => window.OSAP_AOI.saveDrawn("NAI")); await p.waitForTimeout(300);
  ok(await p.evaluate((fid) => !!document.querySelector('#aoi-fold option[value="' + fid + '"]'), fid), name + ": the Save form lists the My places folders");
  await p.selectOption("#aoi-fold", fid);
  await p.click('#aoi-form button[type="submit"]'); await p.waitForTimeout(300);
  const nai = await p.evaluate(() => window.OSAP_AOI.list(window.TSAP.country)[0]);
  ok(nai && await p.evaluate(([id, fid]) => window.OSAP_PLACES.folderOf("ai:" + id) === fid, [nai.id, fid]), name + ": the saved area is filed in the folder picked");
  ok(/Saved in My places › Taiwan ops/.test(await p.textContent("#aoidlg")), name + ": the card says where it was saved: " + (await p.textContent("#aoidlg .note")));
  await p.click("#aoidlg [data-aoi-places]"); await p.waitForTimeout(600);
  ok(await p.evaluate((name) => { const t = document.querySelector("#plc"); if (!t) return false; const r = t.getBoundingClientRect(); return r.width > 0 && r.height > 0 && t.textContent.indexOf("Taiwan ops") >= 0; }), name + ": Show in My places opens the tree with the folder");
  if (OUT) await p.screenshot({ path: OUT + "/" + name + "-tree.png" });
  await p.evaluate(() => { if (window.OSAP_PLACES.isOpen()) window.OSAP_PLACES.close(); }); await p.waitForTimeout(400);
  ok(await seen(p, ".aoilbl"), name + ": just saved, its label shows");
  await tap(p, cdp, ox, oy);
  ok(!(await seen(p, ".aoilbl")) && !(await seen(p, ".areadel")), name + ": a tap elsewhere puts the saved label away too");
  ok(await p.evaluate(() => document.querySelectorAll(".leaflet-tooltip.aoilbl").length === 1), name + ": the label is only hidden, still there for its area");
  await tap(p, cdp, cx, cy);
  ok(await seen(p, ".aoilbl") && /NAI 1/.test(await p.evaluate(() => document.querySelector(".aoilbl").textContent)), name + ": a tap inside the saved area shows its label");
  if (OUT) await p.screenshot({ path: OUT + "/" + name + "-picked.png" });
  /* a saved area with no drawn shape on top (the drawn filter cleared) still shows its label on a tap */
  await p.evaluate(() => window.TSAP.areaApi.setArea(null)); await tap(p, cdp, ox, oy);
  ok(!(await seen(p, ".aoilbl")), name + ": saved area alone: label hidden");
  await tap(p, cdp, cx, cy);
  ok(await seen(p, ".aoilbl"), name + ": saved area alone: a tap inside shows its label");
  /* the next Save offers the same folder first */
  await p.evaluate(() => { const c = window.__asapMap.getCenter(), d = 0.3; window.TSAP.areaApi.setArea([[c.lat + 3, c.lng + 3], [c.lat + 3, c.lng + 3 + d], [c.lat + 3 + d, c.lng + 3 + d]]); window.OSAP_AOI.saveDrawn("NAI"); }); await p.waitForTimeout(300);
  ok(await p.evaluate((fid) => document.querySelector("#aoi-fold").value === fid, fid), name + ": the next Save offers the folder used last");
  await p.evaluate(() => { const x = document.querySelector("#aoidlg [data-aoi-x]"); if (x) x.click(); });
  /* a Draw planning graphic can be filed from its sheet */
  const dw = await p.evaluate(() => { const c = window.__asapMap.getCenter(); return window.OSAP_DRAW.add("obj", [[c.lat, c.lng], [c.lat + 0.1, c.lng], [c.lat + 0.1, c.lng + 0.1]]); });
  await p.evaluate((id) => window.OSAP_DRAW.open(id), dw); await p.waitForTimeout(200);
  ok(await p.evaluate((fid) => !!document.querySelector('#dwdlg [data-df="fold"] option[value="' + fid + '"]'), fid), name + ": the Draw sheet lists the My places folders");
  await p.selectOption('#dwdlg [data-df="fold"]', fid); await p.waitForTimeout(200);
  ok(await p.evaluate(([id, fid]) => window.OSAP_PLACES.folderOf("dw:" + id) === fid, [dw, fid]), name + ": picking a folder files the drawing there");
  await p.evaluate(() => { const x = document.querySelector('#dwdlg [data-dx="close"]'); if (x) x.click(); });
  ok(errors.length === 0, name + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
await run("desktop", { viewport: { width: 1400, height: 900 } }, false);
await run("phone", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, true);
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
