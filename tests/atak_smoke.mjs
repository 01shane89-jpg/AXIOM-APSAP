// Headless check of the ATAK-style map controls (assets/osap-atak.js) on a phone and a desktop: side toolbar in place of the
// old buttons, long-press / right-click radial menu and each of its actions, grid readout, Overlay Manager, Classic switch.
// Run from the repo root: node tests/atak_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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
const settle = (p, ms = 3500) => p.waitForTimeout(ms);
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  /* the classic desktop layout: the desktop layout's left column (assets/osap-desk.js) has its own test, tests/desk_layout_smoke.mjs */
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-desk", "off"); } catch (e) {} });
  const errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { if (localStorage.getItem("osap-medplan-open") === null) localStorage.setItem("osap-medplan-open", JSON.stringify({ conop: 1, pic: 1, val: 1, pst: 1, pstmore: 1, gh: 1, fac: 1, rt: 1, ems: 1, air: 1, oc: 1, thr: 1, wx: 1, unit: 1, src: 1 })); if (localStorage.getItem("osap-medplan-layers") === null) localStorage.setItem("osap-medplan-layers", "[\"oh\"]"); localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK, null, { timeout: 60000 }); await settle(p);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}
/* a touch long-press in the middle of the map: pointerdown, hold, pointerup */
async function longPress(p, dx = 0, dy = 0) {
  await p.evaluate(([dx, dy]) => {
    const m = document.getElementById("map"), r = m.getBoundingClientRect(), x = r.left + r.width / 2 + dx, y = r.top + r.height / 2 + dy;
    const t = document.elementFromPoint(x, y) || m;
    t.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, pointerId: 7 }));
  }, [dx, dy]);
  await p.waitForTimeout(750);
  await p.evaluate(() => { const m = document.getElementById("map"); m.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "touch", isPrimary: true, pointerId: 7 })); });
}
const ringBtn = (p, k) => p.click(`#atk-ring [data-rk="${k}"]`);

// ---------- phone ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  ok(await p.evaluate(() => document.documentElement.classList.contains("atak")), "phone: toolbar mode on by default");
  ok(await shown(p, "#atk-tools") && await shown(p, "#atk-bar"), "phone: side toolbar and grid readout shown");
  ok(!(await shown(p, "#watch-btn")) && !(await shown(p, ".tdctl")) && !(await shown(p, ".mlctl")) && !(await shown(p, "#meas-btn")), "phone: old map buttons out of sight");
  const tb = await p.evaluate(() => { const r = document.getElementById("atk-tools").getBoundingClientRect(), m = document.getElementById("map").getBoundingClientRect(); return { w: r.width, right: m.right - r.right, top: r.top - m.top, h: r.height, mh: m.height }; });
  ok(tb.w <= 56 && tb.right < 12, "phone: toolbar is slim and on the right edge " + JSON.stringify(tb));
  ok(tb.h <= tb.mh - 30, "phone: toolbar fits inside the map above the readout");
  // 9 Dec 2026: the toolbar's foot covered the map credits ("i") button on phones, so the map's licence credits could not be opened
  ok(await p.evaluate(() => { const a = document.querySelector("#map .leaflet-control-attribution"), t = document.getElementById("atk-tools").getBoundingClientRect();
    if (!a) return true; const r = a.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t.bottom <= r.top && !!e && !!e.closest(".leaflet-control-attribution"); }), "phone: the map credits button is clear of the toolbar and can be tapped");
  // and its pop-out menus were 94% opaque, so the data-set hint, legend and scale read through the menu text
  await p.click('#atk-tools [data-atk="view"]'); await p.waitForTimeout(150);
  ok(await shown(p, "#atk-pop") && await p.evaluate(() => /^rgb\(/.test(getComputedStyle(document.getElementById("atk-pop")).backgroundColor)), "phone: toolbar menus are solid, nothing reads through them");
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  const rd = await p.textContent("#atk-bar .atk-v");
  ok(/^\d{1,2}[C-X] [A-Z]{2} \d{5} \d{5}$/.test(rd), "phone: readout shows an MGRS grid: " + rd);
  // the local time and military zone letter at the grid, beside Zulu (assets/osap-zonetime.js): Thailand is G (UTC+7)
  await p.waitForFunction(() => window.OSAP_ZTIME && window.OSAP_ZTIME.ready(), null, { timeout: 15000 }).catch(() => {});
  /* the clock is read before the readout is painted (the map move below paints it) and after it is read, and either minute
     counts: on main 18 Nov 2026 the page painted 15:49 and the check ran at 15:50:00.2 (the readout also moves on at :00.5) */
  const tBefore = Date.now();
  await p.evaluate(() => window.__asapMap && window.__asapMap.setView([13.75, 100.5], 9, { animate: false })); await p.waitForTimeout(300);
  const tm = await p.evaluate(() => { const e = document.querySelector("#atk-bar .atk-tm"), b = document.getElementById("atk-bar").getBoundingClientRect(), r = e && e.getBoundingClientRect(); return e ? { lt: e.querySelector(".atk-lt").textContent, zt: e.querySelector(".atk-zt").textContent, title: e.title, inBar: r.width > 0 && r.right <= b.right + 1 } : null; });
  const tAfter = Date.now(), zts = [tBefore, tAfter].map((t) => new Date(t).toISOString().slice(11, 16)), lts = [tBefore, tAfter].map((t) => new Date(t + 7 * 3600e3).toISOString().slice(11, 16));
  const zt = zts[1], lt = lts[1];
  ok(tm && /^\d\d:\d\dG$/.test(tm.lt) && /^\d\d:\d\dZ$/.test(tm.zt) && tm.inBar, "phone: readout shows local G time and Zulu beside the grid: " + JSON.stringify(tm));
  ok(tm && (zts.some((z) => tm.zt === z + "Z") || lts.some((l) => tm.lt.slice(0, 5) === l)) && /Local time zone at this point: G \(UTC\+7\)/.test(tm.title), "phone: the times are right and the tooltip names the zone (" + lt + "G / " + zt + "Z)");
  await p.click('#atk-bar [data-sb="fmt"]'); ok(/°[NS] /.test(await p.textContent("#atk-bar .atk-v")), "phone: tap readout switches to degrees");
  await p.click('#atk-bar [data-sb="fmt"]'); await p.click('#atk-bar [data-sb="fmt"]');
  if (OUT) await p.screenshot({ path: OUT + "/phone-toolbar.png" });
  // fold and unfold, remembered
  await p.click("#atk-tools .atk-fold");
  ok(await p.evaluate(() => document.getElementById("atk-tools").classList.contains("folded") && localStorage.getItem("osap-atak-fold") === "1"), "phone: toolbar folds away and remembers");
  if (OUT) await p.screenshot({ path: OUT + "/phone-folded.png" });
  await p.click("#atk-tools .atk-fold");
  // long-press radial menu
  await longPress(p);
  ok(await shown(p, "#atk-ring"), "phone: long-press opens the radial menu");
  ok(await p.evaluate(() => document.querySelectorAll("#atk-ring [data-rk]").length) === 13, "phone: radial has 12 actions (Plans, Find LZ, Terrain, Satellite, History and Open in included) and close");
  // a long-press must not select map text (iPhone Copy / Look Up bubble over the radius "km"); fields and text outside the map still select
  ok(await p.evaluate(() => { const us = (e) => e && getComputedStyle(e).userSelect, sc = document.querySelector("#map .leaflet-control-scale-line");
    return us(document.querySelector("#atk-ring .atk-rr span:last-child")) === "none" && us(document.querySelector("#atk-ring [data-rk] span")) === "none" && (!sc || us(sc) === "none"); }), "phone: map labels (radius km, ring names, scale) are not selectable");
  ok(await p.evaluate(() => { const i = document.querySelector("#map input"), o = document.querySelector("header, .rail, #rv"); return (!i || getComputedStyle(i).userSelect !== "none") && !!o && getComputedStyle(o).userSelect !== "none"; }), "phone: map fields and text outside the map stay selectable");
  if (OUT) await p.screenshot({ path: OUT + "/phone-radial.png" });
  await ringBtn(p, "pin");
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem("osap-atak-pts") || "[]").length === 1 && document.querySelectorAll(".leaflet-atakpane-pane .atk-pt").length === 1), "phone: Drop point draws P1 and keeps it");
  ok(await shown(p, "#pt-ed"), "phone: a dropped point opens its name, note and photos sheet");
  await p.click('#pt-ed .pt-foot [data-pe="x"]');
  // measure from here
  await longPress(p, 20, 20); await ringBtn(p, "measure"); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.OSAP_MEASURE.state().pts.length === 1), "phone: Measure from here starts a measurement at the point");
  if (OUT) await p.screenshot({ path: OUT + "/phone-measure.png" });
  ok(await p.evaluate(() => { const c = document.getElementById("meas-card").getBoundingClientRect(), b = document.getElementById("atk-bar").getBoundingClientRect(); return c.bottom <= b.top + 1; }), "phone: the measure card sits above the grid readout");
  await p.evaluate(() => window.OSAP_MEASURE.on(false));
  // NAI/TAI from here: a circle becomes the drawn area and the save form opens
  await longPress(p, -30, 10); await p.click('#atk-ring [data-rr="5"]'); await ringBtn(p, "nai"); await p.waitForTimeout(400);
  ok(await p.evaluate(() => { const A = window.TSAP.areaApi.area(); return A && A.length === 32; }), "phone: NAI/TAI sets a 32-point circle as the drawn area");
  ok(await shown(p, "#aoidlg") && /Save the drawn area/.test(await p.textContent("#aoidlg")), "phone: NAI/TAI opens the save form");
  if (OUT) await p.screenshot({ path: OUT + "/phone-nai.png" });
  await p.fill("#aoi-name", "7"); await p.click('#aoi-form button[type="submit"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.OSAP_AOI.list(window.TSAP.country).length === 1), "phone: the NAI is saved");
  await p.evaluate(() => { const x = document.querySelector("#aoidlg [data-aoi-x]"); if (x) x.click(); });
  // watch from here
  await longPress(p, 40, -40); await ringBtn(p, "watch"); await p.waitForTimeout(500);
  ok(await p.evaluate(() => { const r = document.querySelector('[name="w-area"][value="drawn"]'); return !!r && r.checked; }), "phone: Watch opens the watch form with the area picked");
  await p.keyboard.press("Escape"); await p.evaluate(() => { const d = document.getElementById("watchdlg"); if (d) d.hidden = true; });
  // on a phone every tool shows its name under its icon, and a down arrow shows when more tools are below
  ok(await p.evaluate(() => { const l = document.querySelector('#atk-tools [data-atk="area"] .atk-l'); return !!l && getComputedStyle(l).display !== "none" && l.textContent === "Area"; }), "phone: toolbar buttons show their names");
  ok(await p.evaluate(() => { const l = document.querySelector("#atk-tools .atk-list"); return (l.scrollHeight > l.clientHeight + 4) === document.getElementById("atk-tools").classList.contains("more"); }), "phone: the more-below arrow matches whether the tools overflow");
  // right side toolbar opens the Overlay Manager with the Layers panel inside
  await p.click('#atk-tools [data-atk="overlays"]'); await p.waitForTimeout(200);
  ok(await shown(p, "#atk-om") && await p.evaluate(() => !!document.querySelector("#atk-om #ml-panel")), "phone: Overlay Manager opens holding the map layers");
  ok(await p.evaluate(() => { const d = document.querySelector("#atk-om #ml-ds"); return !d || d.offsetParent === null; }), "phone: Map overlays does not repeat the data sets");
  // Data sets is its own button: the list alone, no map layers or marks
  await p.click('#atk-tools [data-atk="datasets"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => [...document.querySelectorAll("#atk-om #ml-ds input")].filter((i) => i.offsetParent !== null).length > 3), "phone: Data sets lists the data sets");
  ok(await p.evaluate(() => { const g = document.querySelector("#atk-marks"); return g.offsetParent === null && ![...document.querySelectorAll("#atk-om #ml-panel > :not(#ml-ds)")].some((e) => e.offsetParent !== null); }), "phone: Data sets shows no map layers or marks");
  // natural disasters: flooding and fires are data sets, ticked here and cleared by Clear map (owner 2026-10-01)
  ok(await p.evaluate(() => { const t = document.querySelector("#atk-om #ml-ds").textContent; return /Natural disasters/.test(t) && /Flooding now/.test(t) && /Fires now/.test(t) && /Earthquakes and hazards/.test(t); }), "phone: Data sets > Natural disasters lists Flooding now, Fires now and earthquakes");
  await p.click('#atk-om #ml-ds .dsx:has([data-fx="now"])'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.querySelector('#ml-ds [data-fx="now"]').checked && /\b1\b/.test(document.querySelector("#ml-ds .dscount").textContent)), "phone: ticking Flooding now puts it on the map and counts it");
  await p.click("#atk-om #ml-ds .dsclear"); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.querySelector('#ml-ds [data-fx="now"]').checked && !JSON.parse(localStorage.getItem("asap-map-layers") || "{}").now), "phone: Clear map takes Flooding now off");
  // each button opens its own panel: no tabs leading to the other two, and the title says which one is open
  ok(await p.evaluate(() => !document.querySelector("#atk-om [data-omm], #atk-om [role=tab]") && document.querySelector("#atk-om h2").textContent === "Data sets" && document.querySelector("#atk-om h2").offsetParent !== null), "phone: Data sets panel has its own title and no tabs to the others");
  const via = async (k) => { await p.click('#atk-om [data-om="x"]'); await p.waitForTimeout(150); await p.click('#atk-tools [data-atk="' + k + '"]'); await p.waitForTimeout(200); };
  await via("overlays");
  ok(await p.evaluate(() => document.getElementById("atk-om").getAttribute("data-mode") === "overlays" && document.querySelector("#atk-om h2").textContent === "Map overlays"), "phone: the Overlays button opens Map overlays");
  ok(await p.evaluate(() => { const w = document.querySelector("#atk-om #ml-wx"); return !w || w.offsetParent === null; }), "phone: Map overlays does not hold the weather layers");
  ok(await p.evaluate(() => { const vis = [...document.querySelectorAll("#atk-om [data-fx]")].filter((i) => i.offsetParent !== null || i.closest("label")?.offsetParent); return !vis.length && !/Flooding/.test([...document.querySelectorAll("#atk-om .mlh")].filter((h) => h.offsetParent).map((h) => h.textContent).join()); }), "phone: Map overlays no longer holds flooding");
  ok(await p.evaluate(() => { const ids = [...document.querySelectorAll("#ml-panel > *")].map((c) => c.id || (c.querySelector(".mlh") || c).textContent.trim().slice(0, 7)); const at = (x) => ids.indexOf(x); return at("ml-infra") >= 0 && at("ml-infra") < at("ml-elev") && document.querySelector("#ml-infra > #ml-roads") && !document.getElementById("ml-infra").hidden; }), "phone: Map overlays open with Infrastructure, which holds roads");
  await via("weather");
  ok(await p.evaluate(() => { const w = document.querySelector("#atk-om #ml-wx"); return !!w && w.offsetParent !== null && document.querySelector("#atk-marks").offsetParent === null; }), "phone: Weather shows the weather layers alone");
  ok(await p.evaluate(() => { const o = document.getElementById("atk-om").getBoundingClientRect(), m = window.__asapMap.getContainer().getBoundingClientRect(); return o.height <= m.height * 0.56; }), "phone: the data sets sheet leaves the top half of the map in view");
  await via("overlays");
  ok(/P1/.test(await p.textContent("#atk-marks")) && /NAI/.test(await p.textContent("#atk-marks")), "phone: Overlay Manager lists your point and NAI");
  if (OUT) await p.screenshot({ path: OUT + "/phone-overlays.png" });
  await p.click('#atk-om [data-om="x"]');
  ok(await p.evaluate(() => !document.querySelector("#atk-om #ml-panel") && !!document.querySelector(".mlctl #ml-panel")), "phone: closing puts the Layers panel back");
  // toolbar buttons press the old controls
  await p.click("header .brand"); await p.waitForTimeout(400);
  ok(await p.evaluate(() => window.OSAP_TODAY && window.OSAP_TODAY.isOpen()), "phone: the OSAP logo opens Today");
  await p.evaluate(() => { const b = document.querySelector(".tdmap"); if (b) b.click(); }); await p.waitForTimeout(300);
  // conflict tabs keep the points pane
  ok(await p.evaluate(() => { document.documentElement.setAttribute("data-cf", "x"); const v = getComputedStyle(document.querySelector(".leaflet-atakpane-pane")).visibility; document.documentElement.removeAttribute("data-cf"); return v; }) !== "hidden", "phone: points pane stays on conflict tabs");
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- desktop ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1400, height: 900 } });
  ok(await shown(p, "#atk-tools") && await shown(p, ".leaflet-control-zoom"), "desktop: toolbar shown, zoom buttons kept for a mouse");
  const box = await p.evaluate(() => { const r = document.getElementById("map").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await p.mouse.move(box[0] - 100, box[1]); await p.waitForTimeout(100);
  ok(/Cursor/i.test(await p.textContent("#atk-bar .atk-k")), "desktop: readout follows the mouse");
  await p.mouse.click(box[0] - 100, box[1], { button: "right" }); await p.waitForTimeout(200);
  ok(await shown(p, "#atk-ring"), "desktop: right-click opens the radial menu");
  if (OUT) await p.screenshot({ path: OUT + "/desk-radial.png" });
  await p.keyboard.press("Escape"); ok(!(await shown(p, "#atk-ring")), "desktop: Escape closes it");
  /* Med plan in the ring plans from that point, with no drawn area */
  await p.evaluate(() => { window.__mp = null; window.OSAP_MEDPLAN.open = (o) => { window.__mp = o; }; });
  await p.mouse.click(box[0] - 100, box[1], { button: "right" }); await p.waitForTimeout(200);
  await ringBtn(p, "plans"); await p.waitForTimeout(150);
  ok(await shown(p, "#atk-pop") && /Med plan from here/.test(await p.textContent("#atk-pop")) && /Evacuate from here/.test(await p.textContent("#atk-pop")), "desktop: Plans in the radial menu lists Med plan and Evacuate from here");
  await p.click('#atk-pop [data-pk="medplan"]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !!(window.__mp && Array.isArray(window.__mp.at) && isFinite(window.__mp.at[0]) && Math.abs(window.__mp.at[1]) <= 180)), "desktop: Med plan from here opens the medical plan at that point");
  await p.click('#atk-tools [data-atk="area"]');
  ok(await shown(p, "#atk-pop") && /Lasso/.test(await p.textContent("#atk-pop")), "desktop: Area opens Lasso / Polygon");
  await p.click('#atk-pop [data-pk="poly"]'); await p.waitForTimeout(150);
  ok(await shown(p, "#area-ctl") && /corner/.test(await p.textContent("#area-ctl")), "desktop: drawing hint shows while drawing");
  await p.click('#area-ctl [data-area="cancel"]');
  await p.click('#atk-tools [data-atk="view"]'); await p.click('#atk-pop [data-pk="split"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => localStorage.getItem("asap-rv-mode")) === "split", "desktop: Layout sets Map and list");
  if (OUT) await p.screenshot({ path: OUT + "/desk-split.png" });
  // classic switch and back
  await p.click('#atk-tools [data-atk="overlays"]'); await p.check("#atk-classic"); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !document.documentElement.classList.contains("atak")) && await shown(p, "#watch-btn") && !(await shown(p, "#atk-tools")), "desktop: Classic controls brings the old buttons back");
  await p.click(".mlctl .mlbtn"); await p.check("#atk-back input"); await p.waitForTimeout(150);
  ok(await p.evaluate(() => document.documentElement.classList.contains("atak")), "desktop: Tactical toolbar in Layers turns it back on");
  // split view: Watch docks to the right of the map, the switch turns it back into a window, and the choice is kept
  await p.evaluate(() => { document.querySelectorAll("#atk-om .x, #atk-om [data-om=close]").forEach((x) => x.click()); localStorage.removeItem("osap.split"); });
  await p.click('#atk-tools [data-atk="watch"]'); await p.waitForTimeout(250);
  ok(await p.evaluate(() => { const w = document.getElementById("watchdlg"), b = w.querySelector(".cbox").getBoundingClientRect(), m = window.__asapMap.getContainer().getBoundingClientRect(); return w.classList.contains("osplit") && w.getAttribute("aria-modal") === "false" && Math.abs(b.right - innerWidth) < 2 && b.left >= m.right - 1; }), "desktop: Watch opens as a side panel beside the map");
  await p.click("#watchdlg [data-osplit]"); await p.waitForTimeout(150);
  ok(await p.evaluate(() => { const w = document.getElementById("watchdlg"); return !w.classList.contains("osplit") && w.getAttribute("aria-modal") === "true" && localStorage.getItem("osap.split") === "0" && w.querySelector("[data-osplit]").textContent === "Side panel"; }), "desktop: Full window makes Watch a window again and is remembered");
  await p.click("#watchdlg [data-osplit]"); await p.waitForTimeout(150);
  ok(await p.evaluate(() => document.getElementById("watchdlg").classList.contains("osplit") && localStorage.getItem("osap.split") === "1"), "desktop: Side panel docks it again");
  await p.click("#watchdlg .x"); await p.waitForTimeout(150);
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
