// Headless check of how a map item and a story open on a desktop (QA notes, 28 Dec 2026: "the info box open and closes. then once i
// click it again it opens"; "when I click on the story the marker doesn't stay on the map, nor can I open the story to read";
// "clearing the map doesn't clear the reports it's already filtered"):
//   1. the Reports list folded to its strip: a map item's info box opens at the bottom of the map and stays
//   2. the Reports list open: the details move to it, and the box never shows and closes
//   3. Details folded: a report opens where it can be read, in the Reports list if that is open, else Details unfolds
//   4. See on map: the marker is still there after the ring has faded, a click on it opens the story, Clear map takes it off
//   5. a data set's list open: Clear map goes back to All reports, without a note asking to choose data sets
// External hosts are blocked. Run from the repo root: node tests/map_report_open_smoke.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml" };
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
async function open(stored) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1536, height: 834 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((s) => { try { localStorage.setItem("osap-home", "map"); Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v)); } catch (e) {} }, stored);
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#ec/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.records && window.TSAP.records.length > 0 && window.OSAP_TODAY && window.OSAP_COL && document.querySelector("#ml-ds [data-dsopen]"), null, { timeout: 90000 });
  await p.evaluate(() => { if (window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); });
  await p.waitForTimeout(2000);
  return { ctx, p, errors };
}
/* a planted map item with an info box, at the middle of the map, clicked with the real mouse; every frame the box can be seen is counted */
async function tapItem(p) {
  const at = await p.evaluate(() => {
    const m = window.__asapMap; m.closePopup();
    if (window.__item) m.removeLayer(window.__item);
    window.__item = L.marker(m.getCenter(), { icon: L.divIcon({ className: "", html: '<div style="width:22px;height:22px;background:#c00"></div>', iconSize: [22, 22] }), zIndexOffset: 9999 })
      .bindPopup('<div class="pop"><div class="tier">Test item</div><h3>Planted port</h3><p class="obs">USGS</p></div>').addTo(m);
    window.__seen = 0;
    m.once("popupopen", (e) => { const t0 = performance.now(), el = e.popup.getElement(); (function f() { if (el.isConnected && getComputedStyle(el).visibility !== "hidden") window.__seen++; if (performance.now() - t0 < 900) requestAnimationFrame(f); })(); });
    const c = m.latLngToContainerPoint(window.__item.getLatLng()), r = m.getContainer().getBoundingClientRect();
    return [r.left + c.x, r.top + c.y];
  });
  await p.mouse.click(at[0], at[1]); await p.waitForTimeout(1400);
  return p.evaluate(() => ({ box: !!document.querySelector("#popdock:not([hidden]) .leaflet-popup"), seen: window.__seen,
    panel: (() => { const k = document.getElementById("rv-pkg"); return !k.hidden && k.getClientRects().length > 0 && /Planted port/.test(k.textContent); })() }));
}
const readable = (p, id) => p.evaluate((id) => [...document.querySelectorAll("#tl-pkg,#rv-pkg,#cl-pkg")].filter((b) => !b.hidden && b.getBoundingClientRect().width > 150 && b.querySelector('code[data-fp="' + id + '"]')).map((b) => b.id).join(), id);
const cols = (p, rv, rail) => p.evaluate(([rv, rail]) => { window.OSAP_COL("rv", rv); window.OSAP_COL("rail", rail); }, [rv, rail]).then(() => p.waitForTimeout(500));
const located = (p) => p.evaluate(() => window.TSAP.records.find((r) => r.lat != null && isFinite(r.lat) && r.title).id);

{ /* 1 to 3 */
  const { ctx, p, errors } = await open({ "asap-rv-mode": "split", "asap-col-rv": "1" });
  for (const n of [1, 2]) { const a = await tapItem(p); ok(a.box && !a.panel, `list folded, click ${n}: the info box opens at the bottom of the map and stays ` + JSON.stringify(a)); }
  await cols(p, false, false);
  const b = await tapItem(p);
  ok(b.panel && !b.box && b.seen === 0, "list open: the details open in the list and the box never flashes on the map " + JSON.stringify(b));
  const id = await located(p);
  await cols(p, false, true);
  await p.evaluate((id) => window.TSAP.select(id, false), id); await p.waitForTimeout(600);
  ok(await readable(p, id) === "rv-pkg", "Details folded, list open: the report opens in the list (" + await readable(p, id) + ")");
  await p.evaluate(() => document.querySelector("#rv-pkg .pkghead .x").click());
  await cols(p, true, true);
  await p.evaluate((id) => window.TSAP.select(id, false), id); await p.waitForTimeout(600);
  ok(await readable(p, id) === "tl-pkg", "both folded: Details unfolds and shows the report (" + await readable(p, id) + ")");
  ok(!errors.length, "folded panels: no page errors " + errors.slice(0, 2).join(" | "));
  await ctx.close();
}
{ /* 4 and 5 */
  const { ctx, p, errors } = await open({ "asap-rv-mode": "map" });
  const id = await located(p);
  const at = () => p.evaluate((id) => { const r = window.TSAP.records.find((x) => x.id === id), m = window.__asapMap; let pin = false, ring = 0;
    m.eachLayer((l) => { if (!l.options || !l.getLatLng) return; if (l.options.pane === "seepane") ring++; if (l.options.pane === "tlpane" && l.getLatLng().distanceTo([r.lat, r.lon]) < 1) pin = true; });
    const c = m.latLngToContainerPoint([r.lat, r.lon]), b = m.getContainer().getBoundingClientRect(); return { pin, ring, x: b.left + c.x, y: b.top + c.y }; }, id);
  ok(!(await at()).pin, "no data set ticked: the story has no marker yet");
  await p.evaluate((id) => window.TSAP.select(id, false), id); await p.waitForTimeout(400);
  await p.click("#tl-pkg .pkghead [data-seemap]"); await p.waitForTimeout(9500);
  const a = await at();
  ok(a.pin && !a.ring, "See on map: the marker is still there after the ring has faded " + JSON.stringify(a));
  await p.evaluate(() => document.querySelector("#tl-pkg .pkghead .x").click()); await cols(p, true, true);
  const b = await at();
  await p.mouse.click(b.x, b.y); await p.waitForTimeout(800);
  ok(await readable(p, id) === "tl-pkg", "a click on the marker opens the story again, with Details folded (" + await readable(p, id) + ")");
  await p.evaluate(() => document.querySelector('#ml-ds [data-dsopen="hazards"]').click()); await p.waitForTimeout(1200);
  ok(await p.evaluate(() => document.documentElement.getAttribute("data-view")) === "hazards", "Earthquakes and hazards list open");
  ok(await p.evaluate(() => !document.querySelector('#ml-ds [data-dsall="0"]').disabled), "the marker counts as something to clear");
  await p.evaluate(() => document.querySelector('#ml-ds [data-dsall="0"]').click()); await p.waitForTimeout(1200);
  ok(!(await at()).pin, "Clear map takes the marker off");
  ok(await p.evaluate(() => document.documentElement.getAttribute("data-view")) === "timeline", "Clear map goes back to All reports");
  const note = await p.evaluate(() => { const h = document.querySelector(".dshint"); return h && !h.hidden ? h.textContent : ""; });
  ok(!note, "and no note asks to choose data sets" + (note ? " (" + note + ")" : ""));
  ok(!errors.length, "marker and Clear map: no page errors " + errors.slice(0, 2).join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
