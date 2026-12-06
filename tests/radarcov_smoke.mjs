// Headless check of Radar coverage and blind spots (assets/osap-radarcov.js) on a desktop and a phone. Elevation tiles are
// made-up terrarium tiles: flat ground at 20 m round 13.75 N, 100.50 E with a 400 m high north-south ridge about 11 km east.
// Checks: long-press ring > Terrain lists "Radar coverage from here", which opens the panel at the point with its grid (MGRS);
// the sweep runs and draws the picture, range ring, horizon ring and site; at 100 m ground behind the ridge is blind, at 10 km
// nothing is; "Lowest height seen" repaints in bands; a tap behind the ridge gives the lowest height seen there; the result
// says computed geometry, not observed, with its inputs and what is not modelled; the KS-1C preset sets 70 km and cites its
// source; a possible radar emitter's pop-up (assets/osap-rfi.js) has "Radar coverage from here", which opens the panel at the
// marker with the position caveat; Close keeps a worked-out coverage on the map with a bar (Open, Turn off) and Turn off
// clears it; on a 390 px phone the panel fits, the coverage is fitted above the sheet, See on map drops the sheet to its Map
// stop (or closes a full window) and the sheet's x leaves the coverage drawn; no page errors.
// Run from the repo root: node tests/radarcov_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { deflateSync } from "node:zlib";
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

/* ---------- made-up elevation: terrarium PNG tiles ---------- */
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(b) { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(t, d) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); }
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const C0 = [13.75, 100.5], RIDGE = [100.600, 100.615];   /* about 10.8 to 12.4 km east */
function elev(lat, lon) { return lon >= RIDGE[0] && lon <= RIDGE[1] ? 400 : 20; }
function tile(z, x, y) {
  const n = 2 ** z, rgb = Buffer.alloc(256 * 256 * 3);
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const lon = (x + (i + 0.5) / 256) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + 0.5) / 256) / n))) * 180 / Math.PI;
    const v = elev(lat, lon) + 32768, k = (j * 256 + i) * 3;
    rgb[k] = Math.floor(v / 256); rgb[k + 1] = Math.floor(v) % 256; rgb[k + 2] = Math.round((v % 1) * 256) % 256;
  }
  return png(256, 256, rgb);
}
const NOW = Date.now(), iso = (t) => new Date(t).toISOString().slice(0, 19) + "Z", DAY = 864e5;
const RFI = { schema: "osap-rfi/1", rules: "rfi-v1", built: new Date(NOW - 40 * 60e3).toISOString(), window: { days: 90, recent: 30, oldest: iso(NOW - 89 * DAY), newest: iso(NOW - DAY), complete: true },
  counts: { scenes: 1000, sites: 1, new: 0, quiet: 0 },
  sites: [{ id: "rfi-test", la: 13.75, lo: 100.5, r: 9, cells: 3, area: [[100.45, 13.7], [100.55, 13.7], [100.55, 13.8], [100.45, 13.8]], st: "recurring", hits: 6, looks: 9, days: 6, geo: 2,
    recent: [2, 3], base: [4, 6], first: iso(NOW - 80 * DAY), last: iso(NOW - 3 * DAY), passes: [] }] };

async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const u = r.request().url();
    const m = u.match(/elevation-tiles-prod\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png/);
    if (m) return r.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: tile(+m[1], +m[2], +m[3]) });
    if (/live-rfi\/rfi\.json/.test(u)) return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(RFI) });
    return r.abort();
  });
  // owner-only data now comes from the site itself (/locked/live-rfi/rfi.json, netlify/edge-functions/osap-locked.js)
  await ctx.route(/\/locked\/live-rfi\/rfi\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(RFI) }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_TERRAIN_ANALYSIS && window.OSAP_RADARCOV, null, { timeout: 60000 }); await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}
const done = (p) => p.waitForFunction(() => { const s = window.OSAP_RADARCOV.state(); return !s.busy && (s.result || s.err); }, null, { timeout: 90000 });
const state = (p) => p.evaluate(() => window.OSAP_RADARCOV.state());
const text = (p) => p.evaluate(() => document.getElementById("radarcov").textContent);

/* ---------- desktop ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 1366, height: 860 } });
  await p.evaluate(() => window.OSAP_RADARCOV.set({ ant: 10, km: 40, k: 0.25, h: 100, view: "one", pre: "own" }));
  await p.evaluate((c) => { window.__asapMap.setView(c, 10); window.OSAP_ATAK.ring(c[0], c[1]); }, C0); await p.waitForTimeout(200);
  await p.click('#atk-ring [data-rk="terrain"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => /Radar coverage from here/.test((document.querySelector(".leaflet-popup .vsmenu") || {}).textContent || "")), "desktop: long-press Terrain lists Radar coverage from here");
  await p.evaluate(() => [...document.querySelectorAll(".vsmenu [data-vm]")].find((b) => /Radar coverage/.test(b.textContent)).click()); await p.waitForTimeout(400);
  let t = await text(p);
  ok(await p.evaluate(() => { const e = document.getElementById("radarcov"); return !!e && !e.hidden; }) && /Radar coverage/.test(t) && /47P PR \d{5} \d{5}/.test(t), "desktop: the panel opens at the point with its MGRS grid");
  ok(/Computed geometry, not an observation/.test(t), "desktop: says computed geometry before any result");
  await p.waitForFunction(() => /Ground there: 20 m/.test(document.getElementById("radarcov").textContent), null, { timeout: 20000 }).catch(() => {});
  ok(/Ground there: 20 m above sea level/.test(await text(p)), "desktop: ground height at the site");
  await p.click('#radarcov [data-rc="run"]');
  await done(p);
  let s = await state(p);
  ok(!s.err && s.result && s.result.radius_m === 40000 && s.result.res_m <= 60, "desktop: swept 40 km (" + JSON.stringify(s.result && { n: s.result.n, res: s.result.res_m }) + (s.err || "") + ")");
  ok(s.result.tally.blind > 0 && s.result.tally.seen_pct > 50 && s.result.tally.unknown === 0, "desktop: at 100 m some ground is blind (behind the ridge), most is seen (" + s.result.tally.seen_pct.toFixed(1) + "% seen)");
  await p.waitForTimeout(500);
  s = await state(p);
  ok(s.result.img && s.layers.filter((x) => x === "ring").length === 1 && s.result.horizon_m > 60000, "desktop: 100 m target: horizon (" + Math.round(s.result.horizon_m / 1000) + " km) past the range, so only the range ring");
  await p.click('#radarcov [data-h="30"]'); await p.waitForTimeout(400);
  s = await state(p);
  ok(s.result.img && s.layers.filter((x) => x === "ring").length === 2 && s.layers.filter((x) => x === "site").length === 2, "desktop: picture, range ring, horizon ring and site drawn " + JSON.stringify(s.layers));
  t = await text(p);
  ok(/% seen/.test(t) && /Smooth-Earth radar horizon for that height/.test(t) && /Computed geometry, not observed/.test(t) && /INFORMATION ONLY/.test(t), "desktop: result line, horizon, computed-geometry label");
  ok(/Inputs:.*antenna 10 m above the ground; worked out to 40 km; refraction Standard radar \(4\/3 Earth\) \(k = 0\.25/.test(t) && /Not modelled:/.test(t) && /power, beam/.test(t), "desktop: inputs stated, what is not modelled");
  await p.click('#radarcov [data-h="100"]'); await p.waitForTimeout(300);
  await p.click('#radarcov [data-h="10000"]'); await p.waitForTimeout(300);
  s = await state(p);
  ok(s.result.tally.blind === 0 && s.result.tally.seen_pct > 99.9, "desktop: at 10 km nothing within 40 km is blind");
  await p.click('#radarcov [data-h="30"]'); await p.waitForTimeout(300);
  const b30 = (await state(p)).result.tally.blind;
  ok(b30 > s.result.tally.blind, "desktop: at 30 m more ground is blind than at 10 km (" + b30 + " cells)");
  /* a tap 20 km east, behind the ridge: radar at 30 m MSL over a 400 m ridge 11 km out: lowest height seen there well above 100 m */
  const behind = await p.evaluate(() => { const ll = window.__asapMap.containerPointToLatLng(window.__asapMap.latLngToContainerPoint([13.75, 100.685])); window.__asapMap.fire("click", { latlng: ll }); return window.OSAP_RADARCOV.state().tap; });
  const mh = +((behind || "").match(/from ([\d,]+) m above/) || [0, "0"])[1].replace(/,/g, "");
  ok(/47P/.test(behind) && mh > 300 && mh < 1000, "desktop: tap behind the ridge gives the lowest height seen (" + behind + ")");
  ok(await p.evaluate(() => /line of sight from/.test((document.querySelector(".leaflet-popup .rcpop") || {}).textContent || "")), "desktop: the tap shows a pop-up at the spot");
  const front = await p.evaluate(() => window.OSAP_RADARCOV.readout(13.75, 100.45));
  ok(/from 0 m above the ground \(ground level\)/.test(front), "desktop: 5 km west, seen at ground level (" + front + ")");
  await p.fill("#rc-ant", "25"); await p.dispatchEvent("#rc-ant", "change"); await p.waitForTimeout(200);
  ok(/Inputs changed since this was worked out/.test(await text(p)), "desktop: a changed input says the map shows the earlier inputs");
  await p.fill("#rc-ant", "10"); await p.dispatchEvent("#rc-ant", "change"); await p.waitForTimeout(200);
  ok(!/Inputs changed/.test(await text(p)), "desktop: back to the worked-out inputs, no warning");
  await p.click('#radarcov [data-view="low"]'); await p.waitForTimeout(400);
  t = await text(p);
  ok(await p.evaluate(() => /Radar coverage \(computed\)/.test(document.body.innerHTML)), "desktop: map legend entry");
  ok(/The lowest a target can be/.test(t) && /under 30 m/.test(t) && /over 10 km/.test(t) && (await state(p)).layers.filter((x) => x === "ring").length === 1, "desktop: Lowest height seen shows the bands, no horizon ring");
  await p.selectOption("#rc-pre", "ks1c"); await p.waitForTimeout(200);
  t = await text(p);
  ok((await state(p)).settings.km === 70 && /5 to 70 km range, 300 m to 27 km altitude/.test(t) && /Antenna height is not published/.test(t) && await p.evaluate(() => /armyrecognition\.com/.test(document.querySelector("#radarcov .g a").href)), "desktop: KS-1C preset: 70 km, published envelope, source link");
  await p.selectOption("#rc-pre", "giraffeambd"); await p.waitForTimeout(200);
  let sg = (await state(p)).settings;
  ok(sg.km === 250 && sg.ant === 16 && /16 m above the ground/.test(await text(p)) && await p.evaluate(() => /saab\.com/.test(document.querySelector("#radarcov .g a").href)), "desktop: Giraffe AMB D preset: 250 km, 16 m mast, Saab source");
  await p.selectOption("#rc-pre", "giraffe4a"); await p.waitForTimeout(200);
  ok((await state(p)).settings.km === 400 && (await state(p)).settings.ant === 16, "desktop: Giraffe 4A: 400 km, keeps the antenna height (not published)");
  ok(await p.evaluate(() => [...document.querySelectorAll("#rc-pre optgroup")].map((g) => g.label).join("|") === "Air defense|Air surveillance"), "desktop: presets grouped by role");
  ok(await p.evaluate(() => [...document.querySelectorAll("#rc-pre option")].length >= 6), "desktop: at least five published presets");
  if (OUT) await p.screenshot({ path: OUT + "/radarcov-desktop.png" });
  await p.click('#radarcov [data-rc="close"]'); await p.waitForTimeout(200);
  let sc = await state(p);
  ok(!sc.open && sc.result && sc.result.img && sc.layers.includes("site") && sc.bar && await p.evaluate(() => /Radar coverage/.test(document.getElementById("rc-onmap").textContent)), "desktop: Close keeps the coverage on the map with its bar " + JSON.stringify(sc.layers));
  await p.click('#rc-onmap [data-rcm="open"]'); await p.waitForTimeout(200);
  sc = await state(p);
  ok(sc.open && !sc.bar && sc.result, "desktop: the bar's Open brings the panel back with the result");
  await p.click('#radarcov [data-rc="close"]'); await p.waitForTimeout(200);
  await p.click('#rc-onmap [data-rcm="off"]'); await p.waitForTimeout(200);
  sc = await state(p);
  ok(sc.layers.length === 0 && !sc.result && !sc.bar && await p.evaluate(() => document.getElementById("radarcov").hidden && !/Radar coverage \(computed\)/.test(document.body.innerHTML)), "desktop: the bar's Turn off clears the map, the bar and the legend");
  await p.evaluate(() => window.OSAP_RADARCOV.open(13.75, 100.5)); await p.waitForTimeout(200);
  await p.click('#radarcov [data-rc="close"]'); await p.waitForTimeout(200);
  sc = await state(p);
  ok(sc.layers.length === 0 && !sc.bar, "desktop: Close with nothing worked out clears the site too (no empty bar)");

  /* the possible radar emitter pop-up */
  await p.evaluate(() => window.OSAP_RFI.set(true));
  await p.waitForFunction(() => window.OSAP_RFI.data(), null, { timeout: 20000 });
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 8, { animate: false }); }); await p.waitForTimeout(500);
  await p.evaluate(() => { const l = window.OSAP_RFI.layer().getLayers().find((x) => /^site/.test(x.rfi)); l.openPopup(); }); await p.waitForTimeout(400);
  ok(await p.evaluate(() => !!document.querySelector("[data-radarcov]")), "desktop: the emitter pop-up has Radar coverage from here");
  await p.evaluate(() => document.querySelector("[data-radarcov]").click()); await p.waitForTimeout(400);
  t = await text(p);
  ok(/From a possible radar emitter/.test(t) && /about 9 km/.test(t) && /47P PR \d{3} \d{3}/.test(t), "desktop: opened at the marker with the position caveat and a 100 m grid");
  ok(errors.length === 0, "desktop: no page errors " + JSON.stringify(errors.slice(0, 3)));
  await ctx.close();
}

/* ---------- phone ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await p.evaluate(() => window.OSAP_RADARCOV.set({ ant: 10, km: 30, k: 0.25, h: 100, view: "one", pre: "own" }));
  await p.evaluate((c) => { window.__asapMap.setView(c, 10); window.OSAP_RADARCOV.open(c[0], c[1], { run: true }); }, C0);
  await done(p);
  const s = await state(p);
  ok(!s.err && s.result && s.result.tally.blind > 0, "phone: coverage worked out");
  const fit = await p.evaluate(() => { const b = document.querySelector("#radarcov .cbox").getBoundingClientRect(); return { r: Math.round(b.right), w: innerWidth, sw: document.documentElement.scrollWidth }; });
  ok(fit.r <= fit.w && fit.sw <= fit.w, "phone: the panel fits the width " + JSON.stringify(fit));
  const small = await p.evaluate(() => [...document.querySelectorAll("#radarcov .cbox button, #radarcov .cbox select, #radarcov .cbox input")].filter((e) => !e.closest("[data-osheet-go]") && !e.hasAttribute("data-osheet-go") && e.getClientRects().length && e.getBoundingClientRect().height < 40).map((e) => e.outerHTML.slice(0, 60) + " " + Math.round(e.getBoundingClientRect().height)));
  ok(small.length === 0, "phone: controls at least 40 px high (" + small + " smaller)");
  if (OUT) await p.screenshot({ path: OUT + "/radarcov-phone.png" });
  /* the whole coverage in the map the sheet leaves clear: the circle's box against the map minus the docked sheet */
  const inView = () => p.evaluate(() => {
    const m = window.__asapMap, r = window.OSAP_RADARCOV.state().result, s = window.OSAP_RADARCOV.state().site; if (!r) return null;
    const c = L.latLng(s.lat, s.lon), b = c.toBounds(2 * r.radius_m), mr = m.getContainer().getBoundingClientRect();
    const nw = m.latLngToContainerPoint(b.getNorthWest()), se = m.latLngToContainerPoint(b.getSouthEast());
    const sh = document.getElementById("radarcov"), shTop = sh.hidden ? mr.bottom : sh.getBoundingClientRect().top;
    const tl = document.getElementById("atk-tools").getBoundingClientRect().left - mr.left;
    return { top: Math.round(nw.y), bottom: Math.round(se.y + mr.top), left: Math.round(nw.x), right: Math.round(se.x), w: Math.round(tl), clearBottom: Math.round(Math.min(mr.bottom, shTop)) };
  });
  let v = await inView();
  ok(v && v.top >= 0 && v.bottom <= v.clearBottom && v.left >= 0 && v.right <= v.w, "phone: after the sweep the whole coverage sits in the map above the sheet " + JSON.stringify(v));
  ok(await p.evaluate(() => /% seen at 100 m/.test(document.querySelector("#radarcov .osheet-h .osh-s").textContent)), "phone: the sheet's handle says what is drawn");
  await p.click('#radarcov [data-rc="see"]'); await p.waitForTimeout(400);
  v = await inView();
  ok(await p.evaluate(() => document.getElementById("radarcov").getAttribute("data-osheet")) === "min" && v.bottom <= v.clearBottom && v.top >= 0, "phone: See on map drops the sheet to its Map stop and fits the coverage " + JSON.stringify(v));
  if (OUT) await p.screenshot({ path: OUT + "/radarcov-phone-seeonmap.png" });
  await p.click('#radarcov .osheet-h [data-osheet-go="close"]'); await p.waitForTimeout(300);
  let sp = await state(p);
  ok(!sp.open && sp.result && sp.result.img && sp.layers.includes("ring") && sp.bar, "phone: the sheet's x closes the panel and leaves the coverage on the map " + JSON.stringify(sp.layers));
  const bb = await p.evaluate(() => { const b = document.getElementById("rc-onmap").getBoundingClientRect(); const t = document.getElementById("atk-tools").getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(t.left), btn: Math.min(...[...document.querySelectorAll("#rc-onmap button")].map((x) => x.getBoundingClientRect().height)) }; });
  ok(bb.l >= 0 && bb.r <= bb.w && bb.btn >= 40, "phone: the bar fits left of the map tools with 40 px buttons " + JSON.stringify(bb));
  if (OUT) await p.screenshot({ path: OUT + "/radarcov-phone-closed.png" });
  await p.click('#rc-onmap [data-rcm="off"]'); await p.waitForTimeout(200);
  sp = await state(p);
  ok(sp.layers.length === 0 && !sp.bar, "phone: Turn off clears it");
  /* split view off (full window): Close is the only way out, and it keeps the coverage */
  await p.evaluate(() => { window.OSAP_SPLIT.set(false); window.OSAP_RADARCOV.open(13.75, 100.5, { run: true }); });
  await done(p); await p.waitForTimeout(300);
  await p.click('#radarcov [data-rc="see"]'); await p.waitForTimeout(300);
  sp = await state(p); v = await inView();
  ok(!sp.open && sp.bar && sp.result && v.top >= 0 && v.bottom <= v.clearBottom, "phone, full window: See on map closes the window, keeps and fits the coverage " + JSON.stringify(v));
  await p.evaluate(() => window.OSAP_SPLIT.set(true));
  ok(errors.length === 0, "phone: no page errors " + JSON.stringify(errors.slice(0, 3)));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
