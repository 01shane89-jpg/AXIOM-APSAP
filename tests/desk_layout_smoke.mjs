// Headless check of the desktop layout's left column (assets/osap-desk.js, owner 13 Dec 2026): on a wide desktop the column sits
// left of the map with three cards (Saved data layers = the My places tree, Map layers, Data sets); the toolbar's Data sets button
// opens the column, not the sheet; a folder made with Add layers holds map layers and a data set, its box turns all of them on or
// off and shows a dash when only some are on; a layer's box in the column and in Map overlays stay in step; the satellite flood
// pictures are listed with the map layers, not the data sets; each card folds and is remembered; the whole column folds to a
// strip and back; the View menu turns it off (the data set list goes back to Map overlays) and on; the column stays when another
// tab (Route) opens. From 768 to 1199 px (a narrow desktop window, an iPad either way up, touch or not) the column starts
// folded to its strip and the side panels sit beside the map; opened by hand it stays open. On a phone there is no column. With the locked files refused (the edge gate's answer to
// anyone but the owner), nothing owner-only is in the column or the tree's JSON even when a locked layer was filed.
// Run from the repo root: node tests/desk_layout_smoke.mjs   (needs playwright + Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { config as LOCKED } from "../netlify/edge-functions/osap-locked.js";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
let refuseLocked = false;
const lockedPath = (p) => LOCKED.path.some((x) => (x.endsWith("/*") ? ("/" + p).startsWith(x.slice(0, -1)) : "/" + p === x));
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (refuseLocked && lockedPath(path)) { res.writeHead(404); res.end(); return; }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);
const wait = (p, ms) => p.waitForTimeout(ms);

async function open(ctx) {
  const errors = [];
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_PLACES && window.OSAP_DESK, null, { timeout: 60000 }); await wait(p, 2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await wait(p, 400);
  return { p, errors };
}
async function context(vp) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  return ctx;
}
const box = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right }; }, s);
/* the first two plain map layers a Free account can switch, and one data set */
const pick = (p) => p.evaluate(() => {
  const L = window.OSAP_PLACES.layers().filter((x) => !x.locked && !x.off && !x.on && !/^ly:fx-/.test(x.key) && x.section !== "Map overlays");
  const D = window.OSAP_DATASETS.list().filter((x) => x.id !== "timeline" && !x.on);
  return { a: L[0], b: L[1], ds: D[0] };
});
const lyOn = (p, k) => p.evaluate((k) => { const x = window.OSAP_PLACES.layers().filter((r) => r.key === k)[0]; return x ? x.on : null; }, k);

/* ---------- 1. a wide desktop (the owner's view locally: locked files are served) ---------- */
{
  const ctx = await context({ width: 1600, height: 900 });
  let { p, errors } = await open(ctx);
  ok(await p.evaluate(() => document.documentElement.classList.contains("desk") && window.OSAP_DESK.on()), "1600: the desktop layout is on by default");
  const col = await box(p, "#deskl"), mapB = await box(p, "#map");
  ok(col && mapB && col.r <= mapB.x + 2 && col.w >= 280 && col.w <= 330, "1600: the column sits left of the map, about 310 px wide " + JSON.stringify(col));
  /* owner 17 Dec 2026: "let's revert back to those features staying on the toolbar": Map layers and Data sets left the column */
  /* owner 21 Dec 2026 (the Google Earth left panel): Layers sits under the tree; the data set list stays on the toolbar */
  ok(await p.evaluate(() => !!document.querySelector("#deskl #desk-tree #plc") && !!document.querySelector("#deskl .dklylist") && !document.querySelector("#deskl #ml-ds") && !!document.querySelector("#ml-panel #ml-ds")),
    "1600: the column holds the folder tree and Layers; the data set list stays in the toolbar's panel");
  ok(await p.evaluate(() => [...document.querySelectorAll("#deskl .dksec h2")].map((h) => h.textContent).join("|") === "Saved data layers|Layers"), "1600: the column has Saved data layers over Layers (no Data sets card)");
  // map layers vs data sets: each item in one panel
  ok(await p.evaluate(() => window.OSAP_PLACES.layers().filter((x) => /^ly:fx-/.test(x.key)).every((x) => x.section === "Satellite imagery")), "the satellite flood pictures are map layers (Satellite imagery)");
  // a clean column (owner 13 Dec 2026): with nothing saved, no controls that would do nothing
  ok(await p.evaluate(() => /^No folders yet\.$/.test(document.querySelector("#deskl .pltree").textContent.trim()) && ["[data-pl=all1]", "[data-pl=all0]", "#plc-q", ".plio"].every((s) => { const e = document.querySelector("#deskl #plc " + s); return !e || e.getClientRects().length === 0; })),
    "empty tree: one short line, no Show all / Hide all / find / export");
  // the toolbar's Data sets and Overlays buttons open their own sheet with the column on
  await p.evaluate(() => window.OSAP_DESK.set(true));
  await p.click('#atk-tools [data-atk="datasets"]'); await wait(p, 500);
  ok(await shown(p, "#atk-om #ml-ds"), "toolbar Data sets opens the data set list in its sheet");
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="overlays"]').click()); await wait(p, 500);
  ok(await shown(p, "#atk-om") && await p.evaluate(() => document.getElementById("atk-om").getAttribute("data-mode") === "overlays"), "toolbar Overlays opens the map layers in its sheet");
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="overlays"]').click()); await wait(p, 300);
  ok(!(await shown(p, "#atk-om")), "pressed again, Overlays closes its sheet");
  const pk = await pick(p);
  ok(!!(pk.a && pk.b && pk.ds), "there are map layers and a data set to file " + JSON.stringify([pk.a && pk.a.key, pk.b && pk.b.key, pk.ds && pk.ds.id]));
  // a folder: Add layers picker
  await p.click("#deskl #plc [data-pladd]"); await wait(p, 300);
  ok(await shown(p, "#plcadd"), "Add layers opens the picker");
  for (const k of [pk.a.key, pk.b.key, "ds:" + pk.ds.id]) await p.evaluate((k) => { const c = document.querySelector(`#plcadd [data-pla="${k}"]`); if (c && !c.checked) c.click(); }, k);
  await wait(p, 300);
  const filed = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("osap-places") || "{}"); return Object.keys(s.of || {}); });
  ok([pk.a.key, pk.b.key, "ds:" + pk.ds.id].every((k) => filed.includes(k)), "the two layers and the data set are filed " + filed.join(","));
  await p.keyboard.press("Escape"); await wait(p, 200);
  await p.evaluate(() => { const x = document.querySelector("#plcadd [data-plclose], #plcadd .plcx"); if (x) x.click(); });
  // the folder's box turns all on, then off
  const fbox = "#deskl #plc .plf > .plr input[data-plf]";
  ok(await p.evaluate((s) => !!document.querySelector(s), fbox), "the folder has its own box");
  await p.evaluate((s) => { const c = document.querySelector(s); if (c.checked) c.click(); }, fbox); await wait(p, 900);
  await p.evaluate((s) => document.querySelector(s).click(), fbox); await wait(p, 1200);
  ok(await lyOn(p, pk.a.key) && await lyOn(p, pk.b.key) && await p.evaluate((id) => window.OSAP_DATASETS.list().some((x) => x.id === id && x.on), pk.ds.id),
    "ticking the folder turns on both layers and the data set");
  await p.evaluate((k) => window.OSAP_PLACES.setLayer(k, false), pk.b.key); await wait(p, 800);
  ok(await p.evaluate((s) => { const c = document.querySelector(s); return !!c && c.indeterminate && c.getAttribute("aria-checked") === "mixed"; }, fbox), "with only some on, the folder box shows a dash (mixed)");
  await p.evaluate((s) => { const c = document.querySelector(s); if (!c.checked) c.click(); c.click(); }, fbox); await wait(p, 1200);
  ok(!(await lyOn(p, pk.a.key)) && !(await lyOn(p, pk.b.key)), "unticking the folder turns its layers off");
  // an item's own box
  await p.evaluate((k) => { const c = document.querySelector(`#deskl #plc input[data-pli="${k}"]`); if (c) c.click(); }, pk.a.key); await wait(p, 700);
  ok(await lyOn(p, pk.a.key) === true, "a filed layer's own box turns just that layer on");
  // satellite pictures from Map layers
  await p.evaluate(() => window.OSAP_PLACES.setLayer("ly:fx-now", true)); await wait(p, 900);
  ok(await p.evaluate(() => window.OSAP_DISASTERX.list().some((x) => x.id === "now" && x.on)), "Flooding now turns on from Map layers");
  await p.evaluate(() => window.OSAP_PLACES.setLayer("ly:fx-now", false)); await wait(p, 600);
  // cards fold and are remembered
  await p.evaluate(() => localStorage.removeItem("osap-desk-cards"));
  await p.evaluate(() => window.OSAP_DESK.set(false)); await p.evaluate(() => window.OSAP_DESK.set(true)); await wait(p, 300);
  await p.click('#deskl [data-dkcard="tree"]'); await wait(p, 200);
  ok(await p.evaluate(() => document.querySelector("#deskl .dktree").classList.contains("dkshut")), "Saved data layers folds to its heading");
  if (OUT) await p.screenshot({ path: OUT + "/desk-1600.png" });
  // the whole column folds to a strip
  await p.click("#deskh"); await wait(p, 400);
  const sw = await box(p, "#deskl");
  ok(await p.evaluate(() => document.documentElement.classList.contains("deskfold")) && sw.w < 60, "the map-edge handle folds the column to a strip " + sw.w);
  await p.click("#deskl .dkstrip"); await wait(p, 400);
  ok(!(await p.evaluate(() => document.documentElement.classList.contains("deskfold"))), "the strip opens it again");
  // a reload keeps the folders and card states
  ({ p, errors } = await (async () => { const e0 = errors; await p.close(); const o = await open(ctx); o.errors.unshift(...e0); return o; })());
  ok(await p.evaluate(() => document.querySelector("#deskl .dktree").classList.contains("dkshut")), "after a reload Saved data layers is still folded");
  await p.click('#deskl [data-dkcard="tree"]'); await wait(p, 200);
  ok(await p.evaluate((k) => { const s = JSON.parse(localStorage.getItem("osap-places") || "{}"); return !!(s.of || {})[k] && !!document.querySelector("#deskl #plc .plf"); }, pk.b.key), "after a reload the folder still holds its layers");
  // another tab keeps the column
  await p.evaluate(() => { const b = document.querySelector('#view-seg button[data-view="route"]'); if (b) b.click(); }); await wait(p, 1200);
  ok(await shown(p, "#deskl"), "the column stays when the Route tab opens");
  await p.evaluate(() => { const b = document.querySelector('#view-seg button[data-view="timeline"]'); if (b) b.click(); }); await wait(p, 800);
  // View menu off: the data set list goes back to Map overlays, and the toolbar's Data sets opens the sheet
  await p.evaluate(() => window.OSAP_DESK.set(false)); await wait(p, 400);
  ok(!(await p.evaluate(() => !!document.getElementById("deskl"))) && await p.evaluate(() => !!document.querySelector("#ml-panel #ml-ds")), "turned off, the column goes and the data set list is back in Map overlays");
  await p.click('#atk-tools [data-atk="datasets"]'); await wait(p, 500);
  ok(await shown(p, "#ml-ds"), "turned off, toolbar Data sets shows the list in the sheet");
  await p.keyboard.press("Escape");
  await p.evaluate(() => window.OSAP_DESK.set(true)); await wait(p, 400);
  ok(await shown(p, "#deskl") && await p.evaluate(() => !!document.querySelector("#ml-panel #ml-ds")), "turned on again, the column is back and the data set list stays in the toolbar's panel");
  ok(errors.length === 0, "1600: no page errors " + errors.join(" | "));
  await ctx.close();
}

/* ---------- 2. 1440: the design's width; Details still on the right ---------- */
{
  const ctx = await context({ width: 1440, height: 900 });
  const { p, errors } = await open(ctx);
  const col = await box(p, "#deskl"), rail = await box(p, "aside.rail"), mapB = await box(p, "#map");
  ok(col && col.w >= 300 && col.w <= 320, "1440: the column is about 310 px (the design's width) " + (col && col.w));
  ok(rail && mapB && rail.x >= mapB.r - 2, "1440: Details stays right of the map");
  ok(mapB && mapB.w >= 600, "1440: the map keeps the middle (" + (mapB && Math.round(mapB.w)) + " px)");
  if (OUT) await p.screenshot({ path: OUT + "/desk-1440.png" });
  // the Reports list starts folded here; opening a report in it opens the list (report_builder/rfi found it hidden)
  ok(await p.evaluate(() => document.querySelector(".shell").classList.contains("rv-col")), "1440: the Reports list starts folded to its strip");
  await p.evaluate(() => { const r = window.TSAP.records.find((x) => x.title); if (r) window.TSAP.select(r.id, true, "rv-pkg"); }); await wait(p, 800);
  ok(await p.evaluate(() => !document.querySelector(".shell").classList.contains("rv-col")) && await shown(p, "#rv-pkg"), "1440: a report opened in the list unfolds it");
  ok(await p.evaluate(() => document.querySelector(".shell").classList.contains("rail-col")) && (await box(p, "#map")).w >= 600, "1440: Details folds in its place, so the map keeps its width");
  // Save to folder (owner 13 Dec 2026: "how do we save a report to add it to the file tree on the left?")
  await p.evaluate(() => { const s = { v: 1, folders: [{ id: "fbriefs1", name: "Briefs", parent: "" }, { id: "fwatch01", name: "Watch", parent: "" }], of: {}, off: {}, hide: {}, open: {} }; localStorage.setItem("osap-places", JSON.stringify(s)); window.OSAP_DESK.set(false); window.OSAP_DESK.set(true); });
  await wait(p, 500);
  const pick = await p.evaluate(() => { const sel = document.querySelector("#rv-pkg .wkpkg select.wkfold"); return sel ? [...sel.options].map((o) => o.textContent.trim()) : null; });
  ok(!!pick && pick[0] === "Save to folder" && pick.includes("Briefs") && pick.includes("Watch") && pick.includes("New folder"), "the open report has Save to folder with the folders " + JSON.stringify(pick));
  const rid = await p.evaluate(() => document.querySelector("#rv-pkg code[data-fp]").getAttribute("data-fp"));
  await p.selectOption("#rv-pkg .wkpkg select.wkfold", "fbriefs1"); await wait(p, 600);
  const filed1 = await p.evaluate((rid) => { const r = window.TSAP.records.find((x) => String(x.id) === rid), k = window.OSAP_WORK.keyOf(r); return { saved: !!(window.OSAP_WORK.items()[k] || {}).saved, in: window.OSAP_PLACES.foldersOf("rp:" + k), row: !!document.querySelector(`#deskl #plc li.plf[data-f="fbriefs1"] [data-plrp="${k}"]`) }; }, rid);
  ok(filed1.saved && filed1.in.includes("fbriefs1") && filed1.row, "choosing a folder saves the report and lists it in that folder " + JSON.stringify(filed1));
  ok(await p.evaluate(() => /^In Briefs$/.test(document.querySelector("#rv-pkg .wkpkg select.wkfold").options[0].textContent.trim())), "the picker then says which folder it is in");
  // drag a report card from the list onto another folder
  const card = await p.evaluate(() => { const c = document.querySelector("#rv-list .rvcard[data-rv][draggable=true]"); return c ? { id: c.getAttribute("data-rv"), drag: c.draggable } : null; });
  ok(!!card && card.drag, "report cards can be dragged");
  ok(await p.evaluate(() => [...document.querySelectorAll('#rv-list .rvcard[data-rv^="ev-"]')].every((c) => !c.draggable)), "grouped incident cards are not draggable (one report at a time)");
  const dropped = await p.evaluate((id) => {
    const c = document.querySelector(`#rv-list .rvcard[data-rv="${id}"]`), row = document.querySelector('#deskl #plc li.plf[data-f="fwatch01"] > .plr'), dt = new DataTransfer();
    c.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
    const over = new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }); row.dispatchEvent(over);
    row.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
    const r = window.TSAP.records.find((x) => String(x.id) === id), k = window.OSAP_WORK.keyOf(r);
    return { accepted: over.defaultPrevented, in: window.OSAP_PLACES.foldersOf("rp:" + k), saved: !!(window.OSAP_WORK.items()[k] || {}).saved };
  }, card.id);
  ok(dropped.accepted && dropped.in.includes("fwatch01") && dropped.saved, "dropping a report card on a folder saves and files it " + JSON.stringify(dropped));
  ok(errors.length === 0, "1440: no page errors " + errors.join(" | "));
  await ctx.close();
}

/* ---------- 3. tablet and narrow desktop (768 to 1199 px, touch or not): the column, folded to its strip; a phone: none ---------- */
/* owner 21 Dec 2026: an iPad gets the desktop layout and panels, touch or not; touch only makes buttons bigger */
for (const vp of [{ width: 1100, height: 800, tag: "1100" }, { width: 810, height: 1080, tag: "iPad portrait", mobile: true }, { width: 1080, height: 810, tag: "iPad landscape", mobile: true }]) {
  const ctx = await context(vp);
  const { p, errors } = await open(ctx);
  const g = await p.evaluate(() => { const c = document.documentElement.classList, sh = document.querySelector(".shell"), m = document.getElementById("map"), r = document.querySelector(".rail");
    const mb = m.getBoundingClientRect(), rb = r ? r.getBoundingClientRect() : null;
    return { desk: c.contains("desk"), fold: c.contains("deskfold"), phone: c.contains("phone"), cols: getComputedStyle(sh).gridTemplateColumns.split(" ").length,
      side: !!rb && rb.left >= mb.right - 2, mapW: Math.round(mb.width), zoom: !!document.querySelector("#map .leaflet-control-zoom") && getComputedStyle(document.querySelector("#map .leaflet-control-zoom")).display !== "none" }; });
  ok(g.desk && g.fold && !g.phone, vp.tag + ": the left column is there, folded to its strip " + JSON.stringify(g));
  ok(g.side && g.cols > 1, vp.tag + ": the side panels sit beside the map, not under it " + JSON.stringify(g));
  ok(g.mapW >= 380, vp.tag + ": the map keeps at least 380 px (" + g.mapW + ")");
  ok(g.zoom, vp.tag + ": the zoom buttons show, as on the desktop");
  // opened by hand it stays open (kept on this device), folded again it stays folded
  await p.click("#deskl .dkstrip"); await wait(p, 400);
  ok(await p.evaluate(() => !document.documentElement.classList.contains("deskfold") && localStorage.getItem("osap-desk") === "open"), vp.tag + ": opened from the strip, kept open");
  await p.evaluate(() => window.OSAP_DESK.fold(true)); await wait(p, 300);
  ok(await p.evaluate(() => document.documentElement.classList.contains("deskfold") && localStorage.getItem("osap-desk") === "fold"), vp.tag + ": folded again, kept folded");
  ok(errors.length === 0, vp.tag + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
for (const vp of [{ width: 390, height: 844, tag: "phone", mobile: true }]) {
  const ctx = await context(vp);
  const { p, errors } = await open(ctx);
  ok(!(await p.evaluate(() => !!document.getElementById("deskl") || document.documentElement.classList.contains("desk"))), vp.tag + ": no left column");
  ok(await p.evaluate(() => !!document.querySelector("#ml-panel #ml-ds")), vp.tag + ": the data set list stays in Map overlays");
  ok(await p.evaluate(() => { const z = document.querySelector("#map .leaflet-control-zoom"); return !z || getComputedStyle(z).display === "none"; }), vp.tag + ": no zoom buttons (pinch)");
  ok(errors.length === 0, vp.tag + ": no page errors " + errors.join(" | "));
  await ctx.close();
}

/* ---------- 4. not the owner: the locked files are refused ---------- */
{
  refuseLocked = true;
  const ctx = await context({ width: 1600, height: 900 });
  // a tree saved where the locked layers once showed (another device, an import) with a radar layer filed in it
  await ctx.addInitScript(() => {
    try {
      if (sessionStorage.getItem("seeded")) return; sessionStorage.setItem("seeded", "1");
      localStorage.setItem("osap-places", JSON.stringify({ v: 1, folders: [{ id: "fwatch1", name: "Watch box", parent: "" }], of: { "ly:rfi-on": "fwatch1", "ly:gnss-on": "fwatch1" }, hide: {} }));
    } catch (e) {}
  });
  const { p, errors } = await open(ctx);
  await wait(p, 800);
  const txt = await p.evaluate(() => document.getElementById("deskl").innerText);
  ok(!/radar emitter|GPS interference|gone quiet|UGF|Nobody's reporting/i.test(txt), "not owner: nothing owner-only is named in the column");
  ok(await p.evaluate(() => window.OSAP_PLACES.layers().every((x) => !x.locked)), "not owner: no locked layer rows exist on the page");
  ok(await p.evaluate(() => !document.querySelector('#deskl [data-pli^="ly:rfi"], #deskl [data-pli^="ly:gnss"]')), "not owner: the filed radar layer is not listed in the folder");
  const json = await p.evaluate(async () => { const P = window.OSAP_PLACES; return P.treeJson ? JSON.stringify(P.treeJson()) : (P.exportJson ? String(P.exportJson()) : ""); });
  ok(!/rfi|gnss/.test(json), "not owner: the tree's JSON export carries no locked layer");
  ok(errors.length === 0, "not owner: no page errors " + errors.join(" | "));
  await ctx.close();
  refuseLocked = false;
}

await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
