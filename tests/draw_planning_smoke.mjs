// Headless check of Draw, the planning graphics tool (owner 2026-11-07: "I need to be able to draw on the map ie add shapes and
// items for planning purposes"), assets/osap-draw.js:
//  - a Draw button on the map toolbar (and Plans > Map drawing) opens a palette: lines and arrows, areas, ranges, labels and
//    2525D control measure points;
//  - each item is placed by clicking or tapping the map, saved as one record in "osap-draw", and opens its details sheet: name
//    after its fixed prefix (PL, OBJ...), color, line style, ring distances, sector range, Edit points, Delete with Undo;
//  - a tap on an item opens it again; My places lists it with an on/off box; the workspace KML carries it;
//  - a hostile name or a broken store breaks nothing; a phone can place items with a finger and the card fits the screen.
// Run from the repo root: node tests/draw_planning_smoke.mjs   (needs playwright and Chromium; OUT=dir saves screenshots)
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
  const errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("t-init")) { sessionStorage.setItem("t-init", "1"); localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-draw", "[]"); } } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.OSAP_DRAW && window.OSAP_PLACES && window.OSAP_ATAK && document.querySelector('#atk-tools [data-atk="draw"]'), null, { timeout: 60000 });
  await p.waitForTimeout(9000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  await p.evaluate(() => { window.TSAP.areaApi.setArea(null); window.__asapMap.setView([14.7938, 100.6694], 15, { animate: false }); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}
/* a spot on the map as fractions of its width and height (kept clear of the toolbar on the right) */
const box = (p) => p.evaluate(() => { const r = document.getElementById("map").getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
const recs = (p) => p.evaluate(() => window.OSAP_DRAW.all());
const labels = (p) => p.evaluate(() => [...document.querySelectorAll(".dwl")].map((x) => x.textContent));
async function clickAt(p, pts) { for (const [x, y] of pts) { await p.mouse.click(x, y); await p.waitForTimeout(120); } }

// ---------- desktop ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1366, height: 860 } });
  const B = await box(p), at = (fx, fy) => [Math.round(B.l + B.w * fx), Math.round(B.t + B.h * fy)];
  ok(await p.evaluate(() => { const b = document.querySelector('#atk-tools [data-atk="draw"]'), r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && /Draw/.test(b.textContent); }), "toolbar: a Draw button shows on the map toolbar");
  await p.click('#atk-tools [data-atk="draw"]'); await p.waitForTimeout(200);
  const pal = await p.evaluate(() => { const c = document.getElementById("dw-card"); return { shown: !c.hidden, t: c.textContent, pressed: document.querySelector('#atk-tools [data-atk="draw"]').getAttribute("aria-pressed") }; });
  ok(pal.shown && pal.pressed === "true", "toolbar: Draw opens the palette and lights the button");
  ok(["Line", "Arrow", "Phase line", "Boundary", "Limit of advance", "Axis of advance", "Direction of attack", "Objective", "Assembly area", "Engagement area", "Battle position", "Area to avoid", "Circle", "Range rings", "Sector of fire", "Text label", "Checkpoint", "Rally point", "Target reference point", "Observation post"].every((s) => pal.t.includes(s)), "palette: lines, arrows, tactical areas, ranges, labels and control measure points are all listed");
  if (OUT) await p.screenshot({ path: OUT + "/desktop-palette.png" });

  // phase line: three clicks, Finish, then rename
  await p.click('#dw-card [data-dw-t="pl"]');
  await clickAt(p, [at(0.15, 0.55), at(0.4, 0.5), at(0.65, 0.55)]);
  ok(await p.evaluate(() => /3 points/.test(document.getElementById("dw-card").textContent) && !document.querySelector('#dw-card [data-dw-k="finish"]').disabled), "phase line: each click adds a point and Finish is ready");
  await p.click('#dw-card [data-dw-k="finish"]'); await p.waitForTimeout(250);
  let list = await recs(p);
  ok(list.length === 1 && list[0].t === "pl" && list[0].pts.length === 3 && list[0].name === "1" && list[0].cc, "phase line: saved as one record with its points, numbered 1, on this country's map");
  ok(await p.evaluate(() => !document.getElementById("dwdlg").hidden && /Phase line/.test(document.getElementById("dwdlg").textContent)), "phase line: its details open after Finish");
  await p.fill("#dw-name", "RED"); await p.press("#dw-name", "Enter"); await p.waitForTimeout(200);
  ok((await labels(p)).filter((t) => t === "PL RED").length === 2, "phase line: named \"PL RED\" at both ends");
  await p.click('#dwdlg [data-dsw="#e03131"]'); await p.waitForTimeout(150); await p.click('#dwdlg [data-dls="dash"]'); await p.waitForTimeout(150);
  list = await recs(p);
  ok(list[0].col === "#e03131" && list[0].dash === "dash" && list[0].name === "RED", "phase line: color and dashed line kept, the name too");
  ok(await p.evaluate(() => [...document.querySelectorAll(".leaflet-dwpane-pane path")].some((x) => x.getAttribute("stroke") === "#e03131" && x.getAttribute("stroke-dasharray"))), "phase line: drawn red and dashed on the map");
  await p.click('#dwdlg [data-dx="close"]'); await p.waitForTimeout(150);

  // axis of advance: two clicks and Enter
  await p.evaluate(() => window.OSAP_DRAW.start("axis"));
  await clickAt(p, [at(0.15, 0.75), at(0.6, 0.68)]); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  list = await recs(p);
  ok(list.some((r) => r.t === "axis" && r.pts.length === 2 && r.name === "1"), "axis of advance: two points and Enter keep it");
  await p.evaluate(() => window.OSAP_DRAW.close());

  // objective: four corners, then a click on the last corner again finishes it
  await p.evaluate(() => window.OSAP_DRAW.start("obj"));
  await clickAt(p, [at(0.45, 0.38), at(0.7, 0.38), at(0.7, 0.48), at(0.45, 0.48), at(0.45, 0.48)]); await p.waitForTimeout(250);
  list = await recs(p);
  const obj = list.find((r) => r.t === "obj");
  ok(obj && obj.pts.length === 4, "objective: a second click on the last corner finishes it with four corners");
  ok(await p.evaluate(() => /Area/.test(document.querySelector("#dwdlg .dwfacts").textContent) && (document.querySelector("#dwdlg .dwfacts").textContent.match(/\d+\s*(m²|km²|ha)/) || []).length > 0), "objective: its details give the area");
  ok((await labels(p)).includes("OBJ 1"), "objective: labelled OBJ 1 inside");
  await p.evaluate(() => window.OSAP_DRAW.close());

  // range rings: one click, then the distances typed in
  await p.evaluate(() => window.OSAP_DRAW.start("rings"));
  await clickAt(p, [at(0.2, 0.42)]); await p.waitForTimeout(250);
  list = await recs(p);
  ok(list.some((r) => r.t === "rings" && r.r.length === 3), "range rings: one click places three rings sized to the view");
  await p.fill('#dwdlg [data-df="r"]', "100, 250"); await p.press('#dwdlg [data-df="r"]', "Enter"); await p.waitForTimeout(250);
  list = await recs(p);
  ok(list.find((r) => r.t === "rings").r.join() === "100,250" && (await labels(p)).includes("250 m"), "range rings: typed distances redraw the rings with their labels");
  await p.evaluate(() => window.OSAP_DRAW.close());

  // sector of fire: position, left limit, right limit
  await p.evaluate(() => window.OSAP_DRAW.start("fan"));
  await clickAt(p, [at(0.4, 0.88), at(0.3, 0.8), at(0.5, 0.8)]); await p.waitForTimeout(250);
  list = await recs(p);
  const fan = list.find((r) => r.t === "fan");
  ok(fan && fan.pts.length === 3 && fan.rng > 0, "sector of fire: three clicks keep the position, limits and range");
  const ft = await p.evaluate(() => document.querySelector("#dwdlg .dwfacts").textContent);
  ok(/Left limit/.test(ft) && /Right limit/.test(ft) && /mils/.test(ft) && /° M/.test(ft), "sector of fire: left and right limits in true, magnetic and mils");
  ok((await labels(p)).some((t) => /^L \d{3}° T$/.test(t)) && (await labels(p)).some((t) => /^R \d{3}° T$/.test(t)), "sector of fire: the limits are labelled on the map");
  await p.evaluate(() => window.OSAP_DRAW.close());

  // text label: one click and the text typed in
  p.once("dialog", (d) => d.accept("HOLD HERE"));
  await p.evaluate(() => window.OSAP_DRAW.start("text"));
  await clickAt(p, [at(0.55, 0.62)]); await p.waitForTimeout(300);
  ok((await recs(p)).some((r) => r.t === "text" && r.name === "HOLD HERE") && (await labels(p)).includes("HOLD HERE"), "text label: placed with its text on the map");
  await p.evaluate(() => window.OSAP_DRAW.close());

  // a control measure point: an ordinary saved point with its 2525D symbol
  await p.evaluate(() => window.OSAP_DRAW.palette(true)); await p.click('#dw-card [data-dw-p="cp"]');
  await clickAt(p, [at(0.25, 0.92)]); await p.waitForTimeout(400);
  const cp = await p.evaluate(() => { const x = window.OSAP_ATAK.pts.all().find((q) => /^Checkpoint \d+$/.test(q.n)); return x ? { sym: x.sym, valid: !!(window.OSAP_MSYM && window.OSAP_MSYM.valid(x.sym)) } : null; });
  ok(cp && cp.sym === "ms:10032500001303000000" && cp.valid, "control measure point: a checkpoint is a saved point with its 2525D symbol (" + (cp && cp.sym) + ")");
  await p.evaluate(() => { if (window.OSAP_POINTS) window.OSAP_POINTS.close(); });
  ok(await p.evaluate(() => document.getElementById("dw-card").hidden), "control measure point: the Draw card closes once it is placed");

  // a click on a label opens the item; Edit points; Delete and Undo
  await p.evaluate(() => window.__asapMap.setView([14.7938, 100.6694], 15, { animate: false })); await p.waitForTimeout(300);
  await p.click('.dwl:text("PL RED")'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById("dwdlg").hidden && document.getElementById("dw-name").value === "RED"), "a click on an item's label opens its details again");
  await p.click('#dwdlg [data-dx="edit"]'); await p.waitForTimeout(300);
  const before = (await recs(p)).find((r) => r.t === "pl").pts[0];
  const h = await p.evaluate(() => { const r = document.querySelector(".dwh:not(.dwmv)").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await p.mouse.move(h[0], h[1]); await p.mouse.down(); await p.mouse.move(h[0] + 30, h[1] + 40, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(300);
  const after = (await recs(p)).find((r) => r.t === "pl").pts[0];
  ok(after[0] !== before[0] && after[1] !== before[1], "edit points: dragging the first handle moves that point");
  const mv = await p.evaluate(() => { const r = document.querySelector(".dwh.dwmv").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  const b2 = (await recs(p)).find((r) => r.t === "pl").pts;
  await p.mouse.move(mv[0], mv[1]); await p.mouse.down(); await p.mouse.move(mv[0] - 50, mv[1], { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(300);
  const a2 = (await recs(p)).find((r) => r.t === "pl").pts;
  ok(a2.every((q, i) => Math.abs(q[0] - b2[i][0]) < 1e-5 && q[1] < b2[i][1]), "edit points: the move handle shifts the whole line west");
  if (OUT) await p.screenshot({ path: OUT + "/desktop-edit.png" });
  await p.click('#dw-card [data-dw-k="done"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.querySelector(".dwh") && !document.getElementById("dwdlg").hidden), "edit points: Done removes the handles and shows the details");
  const n0 = (await recs(p)).length;
  await p.click('#dwdlg [data-dx="remove"]'); await p.waitForTimeout(200);
  ok((await recs(p)).length === n0 - 1 && !(await labels(p)).includes("PL RED") && /PL RED deleted/.test(await p.evaluate(() => document.querySelector(".dwundo").textContent)), "delete: the phase line goes, with Undo offered");
  await p.click(".dwundo button"); await p.waitForTimeout(200);
  ok((await recs(p)).length === n0 && (await labels(p)).includes("PL RED"), "delete: Undo brings it back");

  // My places, Plans, export
  const pl = await p.evaluate(() => { window.OSAP_PLACES.open(); const t = document.body.textContent; return /PL RED/.test(t) && /Phase line/.test(t) && /Sector of fire/.test(t); });
  ok(pl, "My places: drawings are listed with their type");
  const id = (await recs(p)).find((r) => r.t === "pl").id;
  await p.evaluate((id) => { const box = document.querySelector('[data-pli="dw:' + id + '"]'); box.click(); }, id); await p.waitForTimeout(300);
  ok(!(await labels(p)).includes("PL RED"), "My places: its on/off box hides the drawing");
  await p.evaluate((id) => { document.querySelector('[data-pli="dw:' + id + '"]').click(); window.OSAP_PLACES.close(); }, id); await p.waitForTimeout(300);
  ok((await labels(p)).includes("PL RED"), "My places: ticked again, it shows");
  await p.click('#atk-tools [data-atk="plans"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => /Map drawing/.test(document.getElementById("atk-pop").textContent) && !!document.querySelector('#atk-pop [data-pk="draw"]')), "Plans: lists Draw under Map drawing");
  await p.click('#atk-pop [data-pk="draw"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !document.getElementById("dw-card").hidden), "Plans > Draw opens the palette");
  await p.evaluate(() => window.OSAP_DRAW.palette(false));
  const kml = await p.evaluate(() => window.OSAP_WS.kml());
  ok(/Planning graphics \(Draw\)/.test(kml) && /PL RED/.test(kml) && /Sector of fire/.test(kml) && /<Polygon>/.test(kml), "export: the workspace KML carries the drawings in their own folder");
  ok(await p.evaluate(() => fetch("assets/osap-ws.js").then((r) => r.text()).then((t) => /"osap-draw"/.test(t))), "workspace: drawings are kept per workspace");

  // arrow azimuth (owner: "I want the option to have the arrow show its azimuth")
  await p.evaluate(() => { localStorage.removeItem("osap-draw-bu"); window.__asapMap.setMaxZoom(19); window.__asapMap.setView([14.7938, 100.6694], 16, { animate: false }); }); await p.waitForTimeout(200);
  const aid = await p.evaluate(() => window.OSAP_DRAW.add("arrow", [[14.7900, 100.6650], [14.8000, 100.6750]]));
  ok(!(await labels(p)).some((t) => /° T ·/.test(t)), "arrow: no azimuth label until it is switched on");
  await p.evaluate((id) => window.OSAP_DRAW.open(id), aid);
  ok(await p.evaluate(() => /Azimuth/.test(document.querySelector("#dwdlg .dwfacts").textContent)), "arrow: its details give the azimuth (true, magnetic, mils)");
  await p.check('#dwdlg [data-df="az"]'); await p.waitForTimeout(250);
  ok((await recs(p)).find((r) => r.id === aid).az === true && (await labels(p)).some((t) => /^04[45]° T · 1\.5\d km$/.test(t)), "arrow: Show azimuth puts e.g. 044° T · 1.54 km on the map");
  await p.click('#dwdlg [data-dbu="mils"]'); await p.waitForTimeout(250);
  ok((await labels(p)).some((t) => /^0\d{3} mils · /.test(t)), "arrow: bearings can be shown in mils");
  await p.click('#dwdlg [data-dbu="t"]'); await p.waitForTimeout(150);
  await p.evaluate(() => window.OSAP_DRAW.close());
  // sector of fire width and depth (owner: "I need to be able to adjust the width and depth of the sector of fire")
  await p.evaluate(() => window.__asapMap.setView([14.7938, 100.6694], 17, { animate: false })); await p.waitForTimeout(200);
  const fid = await p.evaluate(() => window.OSAP_DRAW.add("fan", [[14.7938, 100.6694], [14.7946, 100.6698], [14.7942, 100.6703]], { rng: 95 }));
  await p.evaluate((id) => window.OSAP_DRAW.open(id), fid);
  await p.fill('#dwdlg [data-df="fl"]', "20"); await p.press('#dwdlg [data-df="fl"]', "Enter"); await p.waitForTimeout(200);
  await p.fill('#dwdlg [data-df="fr"]', "80"); await p.press('#dwdlg [data-df="fr"]', "Enter"); await p.waitForTimeout(200);
  await p.fill('#dwdlg [data-df="rng"]', "150"); await p.press('#dwdlg [data-df="rng"]', "Enter"); await p.waitForTimeout(250);
  const ft2 = await p.evaluate(() => document.querySelector("#dwdlg .dwfacts").textContent);
  ok(/020°/.test(ft2) && /080°/.test(ft2) && /150 m/.test(ft2) && /60° wide/.test(ft2), "sector of fire: typed left 020°, right 080° and range 150 m set its width and depth");
  ok((await labels(p)).includes("L 020° T") && (await labels(p)).includes("R 080° T"), "sector of fire: the map labels follow");
  await p.fill('#dwdlg [data-df="fl"]', "abc"); await p.press('#dwdlg [data-df="fl"]', "Enter"); await p.waitForTimeout(200);
  ok((await labels(p)).includes("L 020° T"), "sector of fire: a typed limit that is not a bearing is refused");
  await p.click('#dwdlg [data-dx="edit"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelectorAll(".dwh.dwlim").length === 2 && !!document.querySelector(".dwh.dwdep")), "sector of fire: Edit points shows L, R and depth handles");
  const ctr = async () => p.evaluate(() => { const q = window.__asapMap.latLngToContainerPoint([14.7938, 100.6694]), m = document.getElementById("map").getBoundingClientRect(); return [m.left + q.x, m.top + q.y]; });
  const hpos = (sel) => p.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
  const dep = await hpos(".dwh.dwdep"), c0 = await ctr();
  await p.mouse.move(dep[0], dep[1]); await p.mouse.down(); await p.mouse.move(dep[0] + (dep[0] - c0[0]) * 0.5, dep[1] + (dep[1] - c0[1]) * 0.5, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(300);
  const rng2 = (await recs(p)).find((r) => r.id === fid).rng;
  ok(rng2 > 190 && rng2 < 280, "sector of fire: dragging the depth handle out makes it deeper (" + rng2 + " m)");
  const lh = await hpos(".dwh.dwlim");
  await p.mouse.move(lh[0], lh[1]); await p.mouse.down(); await p.mouse.move(lh[0] - 60, lh[1] + 10, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(300);
  const f3 = (await recs(p)).find((r) => r.id === fid);
  ok(Math.abs(f3.rng - rng2) < 1, "sector of fire: dragging L keeps the range");
  await p.click('#dw-card [data-dw-k="done"]'); await p.waitForTimeout(250);
  ok(await p.evaluate(() => +document.querySelector('#dwdlg [data-df="fl"]').value !== 20), "sector of fire: dragging L widened it (left limit moved)");
  if (OUT) await p.screenshot({ path: OUT + "/desktop-sector.png" });
  // zoomed far out the sector is tiny on screen, yet each handle can still be grabbed (none covers another)
  await p.evaluate((id) => { window.OSAP_DRAW.close(); window.__asapMap.setView([14.7938, 100.6694], 12, { animate: false }); window.OSAP_DRAW.edit(id); }, fid); await p.waitForTimeout(300);
  ok(await p.evaluate(() => [...document.querySelectorAll(".dwh.dwlim, .dwh.dwdep")].every((e) => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && t.closest(".dwh") === e; })), "sector of fire: zoomed out, the L, R and depth handles stay apart");
  const mvh = await hpos(".dwh.dwmv"), fpre = (await recs(p)).find((r) => r.id === fid);
  await p.mouse.move(mvh[0], mvh[1]); await p.mouse.down(); await p.mouse.move(mvh[0] + 40, mvh[1] - 30, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(300);
  const fmv = (await recs(p)).find((r) => r.id === fid);
  ok(fmv.pts[0][1] > fpre.pts[0][1] && Math.abs(fmv.rng - fpre.rng) < 1, "sector of fire: the move handle shifts it and keeps its range");
  await p.click('#dw-card [data-dw-k="done"]'); await p.waitForTimeout(200);
  await p.evaluate(() => { window.OSAP_DRAW.close(); window.__asapMap.setView([14.7938, 100.6694], 15, { animate: false }); }); await p.waitForTimeout(200);

  // ---- more options: palette, search, tactical tasks, fire control, freehand, rectangle, points, duplicate, turn, label options ----
  await p.evaluate(() => { window.OSAP_DRAW.close(); window.__asapMap.setView([14.7938, 100.6694], 15, { animate: false }); }); await p.waitForTimeout(200);
  await p.evaluate(() => window.OSAP_DRAW.palette(true)); await p.waitForTimeout(250);
  const pal2 = await p.evaluate(() => document.getElementById("dw-card").textContent);
  ok(["Tactical tasks", "Block", "Fix", "Seize", "Clear", "Destroy", "Attack by fire", "Support by fire", "Fire control", "No-fire area", "Restricted fire area", "Free fire area", "Coordinated fire line", "Final protective line",
    "Main supply route", "Alternate supply route", "Freehand line", "Rectangle", "Freehand area", "Landing zone", "Drop zone", "Pickup zone", "Casualty collection point", "Ambulance exchange point", "Waypoint", "Air control point", "Antitank mine"].every((t) => pal2.includes(t)), "palette: tactical tasks, fire control, routes, freehand, rectangle, zones and 32 control points are listed");
  ok(await p.evaluate(() => document.querySelectorAll("#dw-card [data-dw-p]").length === 32), "palette: 32 control measure points in groups");
  await p.fill("#dw-card .dwq", "nfa"); await p.waitForTimeout(150);
  ok(await p.evaluate(() => { const v = [...document.querySelectorAll("#dw-card .dwgrid button")].filter((b) => !b.hidden && !b.closest("[hidden]")); return v.length === 1 && /No-fire area/.test(v[0].textContent); }), "palette search: 'nfa' finds the no-fire area by its letters");
  await p.fill("#dw-card .dwq", "zzzz"); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !document.querySelector("#dw-card .dwnone").hidden), "palette search: no match says so");
  await p.fill("#dw-card .dwq", "seize"); await p.press("#dw-card .dwq", "Enter"); await p.waitForTimeout(150);
  ok(await p.evaluate(() => /Seize/.test(document.getElementById("dw-card").textContent) && window.OSAP_DRAW.placing() && window.OSAP_DRAW.placing().t === "seize"), "palette search: Enter starts the first match");
  await clickAt(p, [at(0.3, 0.6), at(0.45, 0.45)]); await p.waitForTimeout(300);
  const sz = (await recs(p)).find((r) => r.t === "seize");
  ok(sz && sz.pts.length === 2 && (await labels(p)).includes("S"), "seize: two taps place it, labelled S");
  await p.evaluate(() => window.OSAP_DRAW.close());
  const tk = await p.evaluate(() => { const D = window.OSAP_DRAW, ids = {}; [["block", 2], ["fix", 2], ["clear", 2], ["destroy", 2], ["abf", 2], ["sbf", 3]].forEach(([t, n]) => { ids[t] = D.add(t, [[14.790, 100.660], [14.792, 100.664], [14.796, 100.662]].slice(0, n)); }); return ids; });
  const tl = await labels(p);
  ok(Object.values(tk).every(Boolean) && ["B", "F", "C", "D", "ABF", "SBF"].every((t) => tl.includes(t)), "tactical tasks: block, fix, clear, destroy, attack by fire and support by fire draw with their letters");
  ok(await p.evaluate((id) => window.OSAP_DRAW.features(window.OSAP_DRAW.get(id)).length >= 3, tk.sbf), "tactical tasks: export as lines (support by fire: base and two arrows)");
  // rectangle: two corners make four
  await p.evaluate(() => window.OSAP_DRAW.start("rect")); await clickAt(p, [at(0.2, 0.25), at(0.35, 0.35)]); await p.waitForTimeout(300);
  const rc = (await recs(p)).find((r) => r.t === "rect");
  ok(rc && rc.pts.length === 4, "rectangle: two opposite corners make a four-corner area");
  await p.evaluate(() => window.OSAP_DRAW.close());
  // freehand line: press, drag, lift
  await p.evaluate(() => window.OSAP_DRAW.start("fhl")); await p.waitForTimeout(100);
  { const [x0, y0] = at(0.2, 0.7); await p.mouse.move(x0, y0); await p.mouse.down(); for (let i = 1; i <= 20; i++) await p.mouse.move(x0 + i * 10, y0 + Math.sin(i / 3) * 25); await p.mouse.up(); await p.waitForTimeout(300); }
  const fh = (await recs(p)).find((r) => r.t === "fhl");
  ok(fh && fh.pts.length >= 10, "freehand line: drawn by dragging (" + (fh ? fh.pts.length : 0) + " points)");
  ok(await p.evaluate(() => !window.OSAP_DRAW.placing() && window.__asapMap.dragging.enabled()), "freehand: the map pans again afterwards");
  await p.evaluate(() => window.OSAP_DRAW.close());
  // label options on an area: size, name off, area readout, fill
  const nfa = await p.evaluate(() => window.OSAP_DRAW.add("nfa", [[14.79, 100.66], [14.795, 100.66], [14.795, 100.665]]));
  await p.evaluate((id) => window.OSAP_DRAW.open(id), nfa);
  ok((await labels(p)).includes("NFA 1"), "no-fire area: labelled NFA 1");
  await p.evaluate(() => { const r = document.querySelector('#dwdlg [data-df="op"]'); r.value = "60"; r.dispatchEvent(new Event("change", { bubbles: true })); }); await p.waitForTimeout(200);
  await p.check('#dwdlg [data-df="meas"]'); await p.waitForTimeout(200);
  await p.click('#dwdlg [data-dts="l"]'); await p.waitForTimeout(200);
  const n1 = (await recs(p)).find((r) => r.id === nfa);
  ok(n1.op === 0.6 && n1.meas === true && n1.ts === "l" && (await p.evaluate(() => !!document.querySelector(".dwl.dwsz-l"))) && (await labels(p)).some((t) => /km²|ha|m²/.test(t)), "area: fill 60%, area readout and large label are kept per item");
  await p.uncheck('#dwdlg [data-df="lbl"]'); await p.waitForTimeout(200);
  ok(!(await labels(p)).includes("NFA 1") && (await recs(p)).find((r) => r.id === nfa).nolbl === true, "area: its name can be switched off the map");
  await p.click('#dwdlg [data-dx="dup"]'); await p.waitForTimeout(250);
  ok((await recs(p)).filter((r) => r.t === "nfa").length === 2 && (await recs(p)).some((r) => r.t === "nfa" && r.name === "2"), "Duplicate: makes NFA 2 beside the first, same style");
  await p.evaluate(() => window.OSAP_DRAW.close());
  // turn handle on a line
  await p.evaluate(() => window.__asapMap.setView([14.7930, 100.6690], 16, { animate: false })); await p.waitForTimeout(200);
  const rid = await p.evaluate(() => window.OSAP_DRAW.add("line", [[14.7930, 100.6680], [14.7930, 100.6700]]));
  await p.evaluate((id) => window.OSAP_DRAW.edit(id), rid); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !!document.querySelector(".dwh.dwrot")), "Edit points: a turn handle shows on a line");
  { const r0 = await p.evaluate(() => { const r = document.querySelector(".dwh.dwrot").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await p.mouse.move(r0[0], r0[1]); await p.mouse.down(); await p.mouse.move(r0[0] + 50, r0[1] + 60, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(300); }
  const rl = (await recs(p)).find((r) => r.id === rid).pts;
  ok(Math.abs(rl[0][0] - rl[1][0]) > 0.0003, "turn handle: the line was turned");
  await p.click('#dw-card [data-dw-k="done"]'); await p.waitForTimeout(200); await p.evaluate(() => window.OSAP_DRAW.close());
  // a 2525D control point from the new groups
  await p.evaluate(() => window.OSAP_DRAW.palette(true)); await p.waitForTimeout(150);
  await p.click('#dw-card [data-dw-p="ccp"]'); await clickAt(p, [at(0.5, 0.3)]); await p.waitForTimeout(400);
  ok(await p.evaluate(() => window.OSAP_ATAK.pts.all().some((x) => /^Casualty collection point \d+$/.test(x.n) && x.sym === "ms:10032500003205000000")), "points: a casualty collection point is saved with its 2525D symbol");
  await p.evaluate(() => { if (window.OSAP_POINTS && window.OSAP_POINTS.close) window.OSAP_POINTS.close(); document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); window.OSAP_DRAW.close(); window.OSAP_DRAW.palette(false); });
  if (OUT) { await p.evaluate(() => window.__asapMap.setView([14.7935, 100.6640], 15, { animate: false })); await p.waitForTimeout(300); await p.screenshot({ path: OUT + "/desktop-more.png" }); }

  // safety: a hostile name and broken records
  await p.evaluate(() => { const r = window.OSAP_DRAW.all()[0]; r.name = '<img src=x onerror="window.__xss=1">'; localStorage.setItem("osap-draw", JSON.stringify([r, { id: "bad" }, null, 7, { id: "dw-zzzz1", t: "pl", pts: [[999, 0], [1, 1]] }, { id: "dw-zzzz2", t: "__proto__", pts: [[1, 1], [2, 2]] }, { id: "dw-zzzz3", t: "rings", pts: [[1, 1]], r: ["x", -5, 1e9] }])); window.OSAP_DRAW.redraw(); window.OSAP_DRAW.open(r.id); });
  await p.waitForTimeout(300);
  ok(await p.evaluate(() => !window.__xss && !document.querySelector("#dwdlg img, .dwl img") && window.OSAP_DRAW.all().length === 2), "safety: a hostile name is shown as text and bad records are dropped");
  ok(await p.evaluate(() => window.OSAP_DRAW.all().find((r) => r.id === "dw-zzzz3").r.join() === "100,200,300"), "safety: rings with no usable distances fall back to 100, 200, 300 m");
  await p.evaluate(() => window.OSAP_DRAW.close());
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}

// ---------- phone: the palette docked at the bottom, a circle placed with a finger ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await p.evaluate(() => { const b = document.querySelector('#atk-tools [data-atk="draw"]'); b.scrollIntoView({ block: "nearest" }); });
  await p.tap('#atk-tools [data-atk="draw"]'); await p.waitForTimeout(250);
  ok(await p.evaluate(() => { const c = document.getElementById("dw-card"), r = c.getBoundingClientRect(); return !c.hidden && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.height < innerHeight * 0.6; }), "phone: the palette is docked on screen and leaves the map free");
  ok(await p.evaluate(() => { const c = document.getElementById("dw-card").getBoundingClientRect(), t = document.getElementById("atk-tools").getBoundingClientRect(); return c.right <= t.left; }), "phone: the palette stops short of the map toolbar");
  ok(await p.evaluate(() => [...document.querySelectorAll("#dw-card .dwgrid button")].slice(0, 8).every((b) => { const r = b.getBoundingClientRect(); return r.width >= 40 && r.height >= 44; })), "phone: palette buttons are big enough to tap");
  if (OUT) await p.screenshot({ path: OUT + "/phone-palette.png" });
  await p.tap('#dw-card [data-dw-t="circle"]'); await p.waitForTimeout(200);
  const [x, y] = await p.evaluate(() => { const r = document.getElementById("map").getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height * 0.3)]; });
  await p.touchscreen.tap(x, y); await p.waitForTimeout(200); await p.touchscreen.tap(x + 80, y); await p.waitForTimeout(400);
  const c = (await recs(p)).find((r) => r.t === "circle");
  ok(c && c.pts.length === 2, "phone: two taps place a circle");
  ok(await p.evaluate(() => { const b = document.querySelector("#dwdlg .cbox"), r = b && b.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth && /Radius/.test(b.textContent); }), "phone: its details fit the screen");
  ok(await p.evaluate(() => { const r = document.querySelector('#dwdlg [data-dx="remove"]').getBoundingClientRect(); return r.width >= 60 && r.height >= 40; }), "phone: Edit points, Zoom to, Duplicate, Copy and Delete are full-size buttons");
  if (OUT) await p.screenshot({ path: OUT + "/phone-circle.png" });
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
