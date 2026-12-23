// Headless check of "Military aircraft, last 24 h" (assets/osap-trackday.js, trackday-v1, owner only, MASINT section). The
// live-air trackday.json is replaced by tests/fixtures/trackday/trackday.json (made-up: three aircraft, one call sign carrying
// markup, one track with a gap over 30 minutes, one aircraft heard once); every other outside host is blocked.
//   - The row sits in Map overlays > MASINT with its own switch, off by default, and nothing is fetched until it is switched on.
//   - Switched on: a line per track piece (a gap over 30 minutes breaks the line) and a dot at each last position; the row counts
//     the aircraft per area and offers the export; markup in a call sign is shown as text.
//   - File missing: the row says it could not load, and the page has no errors.
//   - Not the owner (the app file is a 404, tools/locked.mjs): no row, no errors.
// Run from the repo root: node tests/trackday_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const FIX = await readFile("tests/fixtures/trackday/trackday.json", "utf8");
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function page(opts, serve) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const asked = [];
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base + "locked/live-air/trackday.json")) { asked.push(u); return serve === true ? r.fulfill({ status: 200, contentType: "application/json", body: FIX }) : r.fulfill({ status: 404, body: "" }); }
    if (serve === "notowner" && /\/assets\/osap-trackday\.js/.test(u)) return r.fulfill({ status: 404, body: "" });
    if (u.startsWith(base)) return r.continue();
    return r.abort();
  });
  const p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(String(e.message || e)));
  p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && document.getElementById("ml-panel") && window.OSAP_RADARHUB, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errs, asked };
}
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const { ctx, p, errs, asked } = await page(opts, true);
  await p.waitForFunction(() => document.querySelector("#ml-locked-rows #ml-trackday"), null, { timeout: 30000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector("#ml-locked-rows #ml-trackday")), name + ": row sits in the MASINT section");
  ok(await p.evaluate(() => { const c = document.querySelector('#ml-trackday input[data-tdon]'); return !!c && !c.checked; }), name + ": its own switch, off by default");
  ok(asked.length === 0, name + ": nothing fetched while off");
  await p.evaluate(() => window.OSAP_RADARHUB.open()); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('#ml-trackday input[data-tdon]').scrollIntoView({ block: "center" }));
  await p.click('#ml-trackday input[data-tdon]'); await p.waitForTimeout(1200);
  ok(asked.length >= 1 && await p.evaluate(() => window.OSAP_TRACKDAY.on() && !!window.OSAP_TRACKDAY.data()), name + ": switched on, the file loads");
  // ae0001: two pieces (gap of 3400 s) -> 2 lines; ae0002: 1 line; ae0003: one point, no line; 3 last-position dots
  const n = await p.evaluate(() => { let lines = 0, dots = 0, rings = 0; window.OSAP_TRACKDAY.layer().eachLayer((l) => { if (l.tdOrbit) rings++; else if (l instanceof L.Polyline) lines++; else dots++; }); return [lines, dots, rings]; });
  ok(n[0] === 3 && n[1] === 3, name + ": three line pieces and three last-position dots (" + n.join("/") + ")");
  ok(n[2] === 1 && await p.evaluate(() => { let r = null; window.OSAP_TRACKDAY.layer().eachLayer((l) => { if (l.tdOrbit) r = l; }); return r.tdOrbit === "ae0002" && Math.round(r.getRadius()) === 140000; }), name + ": one dashed ring for the racetrack the orbit finder flagged");
  ok(await p.evaluate(() => /<b>1<\/b> flagged by the orbit finder/.test(document.getElementById("trackday-st").innerHTML)), name + ": the row counts aircraft the orbit finder flagged");
  ok(await p.evaluate(() => /1<\/b> military aircraft around Taiwan, <b>2<\/b> in the Gulf/.test(document.getElementById("trackday-st").innerHTML)), name + ": the row counts aircraft per area");
  ok(await p.evaluate(() => !document.getElementById("trackday-x").hidden), name + ": export button shown once loaded");
  if (OUT) await p.screenshot({ path: `${OUT}/trackday-${name}-row.png` });
  const pop = await p.evaluate(() => { let h = ""; window.OSAP_TRACKDAY.layer().eachLayer((m) => { if (!h && m.getLatLng && m.getLatLng().lat === 26.6) { m.openPopup(); h = document.querySelector(".leaflet-popup-content").innerHTML; } }); return h; });
  ok(/&lt;img/.test(pop) && !/<img/.test(pop), name + ": markup in a call sign is text");
  ok(/transponders off/.test(pop) && /trackday-v1/.test(pop), name + ": pop-up carries the caveat and rules");
  ok(/Flagged by the orbit finder/.test(pop) && /Long racetrack/.test(pop) && /within 140 km/.test(pop) && /not a mission/.test(pop) && /milpat-v2&lt;b&gt;/.test(pop), name + ": pop-up lists the racetrack flag, escaped, and says not a mission");
  if (OUT) await p.screenshot({ path: `${OUT}/trackday-${name}-pop.png` });
  await p.click('#ml-trackday input[data-tdon]').catch(() => p.evaluate(() => window.OSAP_TRACKDAY.set(false))); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !window.__asapMap.hasLayer(window.OSAP_TRACKDAY.layer())), name + ": switched off, the tracks leave the map");
  if (name === "phone") ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: nothing scrolls sideways");
  ok(errs.length === 0, name + ": no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // file missing
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, false);
  await p.waitForFunction(() => window.OSAP_TRACKDAY, null, { timeout: 30000 });
  await p.evaluate(() => window.OSAP_TRACKDAY.set(true)); await p.waitForTimeout(1200);
  ok(await p.evaluate(() => /Could not load/.test(document.getElementById("trackday-st").textContent)), "file missing: the row says it could not load");
  ok(errs.length === 0, "file missing: no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // not the owner
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "notowner");
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !window.OSAP_TRACKDAY && !document.getElementById("ml-trackday")), "not the owner: no layer, no row");
  ok(errs.length === 0, "not the owner: no page errors " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
