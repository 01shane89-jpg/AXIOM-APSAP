// Headless check of the "No data sets on the map yet" note (index.html dsUi). Data sets stay unticked until the user ticks one, so
// All reports (the Timeline) opens with hundreds of reports in its list and nothing drawn: a first open looked broken (design
// review, 17 Nov 2026). On Thailand with nothing ticked the note shows, its button opens the data sets list, and its close button
// hides it for the tab; with a data set ticked there is no note (negative).
// Since 18 Dec 2026 the note is never over the map (owner: "This popup ... is annoying. Let's not have that type of popup on the
// map"): it sits at the top of the Details panel, which on a phone is the drag-up list sheet whose bar repeats it. Its phone buttons
// are at least 40 px tall. External hosts are blocked. Run from the repo root: node tests/empty_map_hint_smoke.mjs (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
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

async function open(opts, sets) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((s) => { try { localStorage.setItem("osap-home", "map"); if (s) localStorage.setItem("osap-mapsets-th", JSON.stringify(s)); } catch (e) {} }, sets || null);
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.records && window.TSAP.records.length > 0 && document.querySelector(".dshint"), null, { timeout: 60000 });
  await p.evaluate(() => { const T = window.OSAP_TODAY; if (T && T.isOpen && T.isOpen()) T.hide(); });
  await p.waitForTimeout(2500);
  return { p, ctx, errors };
}
const hint = () => { const e = document.querySelector(".dshint"); if (!e || e.hidden || getComputedStyle(e).display === "none") return null; const b = e.getBoundingClientRect();
  return { t: e.textContent, inMap: !!e.closest("#map, .leaflet-container"), inRail: !!e.closest(".rail"), btn: [...e.querySelectorAll("button")].map((x) => Math.round(x.getBoundingClientRect().height)) }; };
const inMap = () => !!window.__asapMap.getContainer().querySelector(".dshint");

{
  const { p, ctx, errors } = await open({ viewport: { width: 1440, height: 900 } });
  const h = await p.evaluate(hint);
  ok(h && /No data sets on the map yet/.test(h.t) && /Choose data sets/.test(h.t), "desktop, nothing ticked: the note says so (" + (h && h.t) + ")");
  ok(h && h.inRail && !h.inMap && !(await p.evaluate(inMap)), "desktop: the note is at the top of the Details panel, not over the map (negative: none in the map)");
  await p.evaluate(() => document.querySelector(".dshint [data-dspick]").click());
  await p.waitForTimeout(800);
  ok(await p.evaluate(() => { const o = document.getElementById("atk-om"); return !!o && !o.hidden && !!o.querySelector("[data-ds]"); }), "Choose data sets opens the data sets list with its ticks");
  await p.keyboard.press("Escape"); await p.waitForTimeout(600);
  // a pop-up that stays a pop-up (the terrain menu, data-keep-pop): the map-loading label steps aside, so it never takes the popup's clicks
  await p.evaluate(() => { const m = window.__asapMap; window.__pp = L.popup().setLatLng(m.getCenter()).setContent('<div data-keep-pop="1">Viewshed from here</div>').openOn(m); });
  ok(await p.evaluate(() => { const e = document.querySelector("#mload span"); return !e || getComputedStyle(e).visibility === "hidden" || !e.getClientRects().length; }), "a map popup open: the map-loading label steps aside (route_savedpts, area_shapes)");
  await p.evaluate(() => window.__asapMap.closePopup());
  await p.evaluate(() => document.querySelector(".dshint [data-dsgone]").click());
  await p.evaluate(() => window.OSAP_DATASETS && window.OSAP_DATASETS.refresh && window.OSAP_DATASETS.refresh());
  ok(!(await p.evaluate(hint)), "closing the note keeps it gone for this tab");
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  const { p, ctx } = await open({ viewport: { width: 1440, height: 900 } }, ["flood"]);
  ok(!(await p.evaluate(hint)), "a data set ticked: no note (negative)");
  await ctx.close();
}
{
  const { p, ctx, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.evaluate(() => window.ASAP_PHONE.setSheet("half")); await p.waitForTimeout(500);
  const h = await p.evaluate(hint);
  ok(!!h && h.inRail && !(await p.evaluate(inMap)), "phone, nothing ticked: the note shows in the list sheet, not over the map");
  ok(h && h.btn.every((x) => x >= 40), "phone: the note's buttons are at least 40 px tall (" + (h && h.btn) + ")");
  await p.evaluate(() => window.ASAP_PHONE.setSheet("bar")); await p.waitForTimeout(400);
  const bar = await p.evaluate(() => document.querySelector("#rail-handle .grab small").textContent);
  ok(/No data sets on the map yet/.test(bar) && /Choose data sets/.test(bar), "phone: the sheet bar repeats the note while the sheet is down: " + JSON.stringify(bar));
  // the "did not load" line is not cut with "..." on a phone (it drops the service names), so its Try again button stays on screen
  await p.waitForFunction(() => document.querySelector("#mload.err span button"), null, { timeout: 30000 }).catch(() => {});
  const tb = await p.evaluate(() => { const s = document.querySelector("#mload.err span"), b = s && s.querySelector("button"); if (!b) return null; const r = b.getBoundingClientRect(), q = s.getBoundingClientRect(); return { inside: r.width > 0 && r.left >= q.left - 1 && r.right <= q.right + 1 && r.bottom <= q.bottom + 1, onscreen: r.right <= innerWidth && r.left >= 0, cut: s.scrollWidth > s.clientWidth + 1 }; });
  ok(tb && tb.inside && tb.onscreen && !tb.cut, "phone: the map-loading failure line shows its Try again button in full " + JSON.stringify(tb));
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/empty-map-hint-phone.png" });
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
