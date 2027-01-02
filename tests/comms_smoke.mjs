// Headless check of the Comms tab (assets/osap-comms.js): the tab loads on demand, masts from a stand-in Overpass answer are
// sorted and drawn, measured coverage (a stand-in for data/comms/cov) draws, a place check answers from tests and terrain line of sight
// (stand-in flat terrain tiles), a line check colours the line, leaving the tab clears its layers, and it works on a phone.
// Run from the repo root: node tests/comms_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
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

// flat ground at 10 m as a terrarium PNG (red 128, green 10)
function png() {
  const chunk = (t, d) => { const b = Buffer.alloc(8 + d.length + 4); b.writeUInt32BE(d.length, 0); b.write(t, 4, "ascii"); d.copy(b, 8); b.writeUInt32BE(crc32(Buffer.concat([Buffer.from(t, "ascii"), d])) >>> 0, 8 + d.length); return b; };
  const hdr = Buffer.alloc(13); hdr.writeUInt32BE(256, 0); hdr.writeUInt32BE(256, 4); hdr[8] = 8; hdr[9] = 2;
  const raw = Buffer.alloc(256 * (1 + 256 * 3)); for (let y = 0; y < 256; y++) { const o = y * (1 + 768); for (let x = 0; x < 256; x++) { raw[o + 1 + x * 3] = 128; raw[o + 2 + x * 3] = 10; } }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", hdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const PNG = png();
// stand-in Overpass answer: masts around Bangkok, plus things the tab must leave out
const OSM = { elements: [
  { type: "node", id: 1, lat: 13.76, lon: 100.51, tags: { man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes", operator: "AIS", height: "40" } },
  { type: "node", id: 2, lat: 13.74, lon: 100.49, tags: { man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes", operator: "True" } },
  { type: "way", id: 3, center: { lat: 13.78, lon: 100.55 }, tags: { man_made: "tower", "tower:type": "broadcasting", name: "Test TV tower <b>x</b>", height: "150" } },
  { type: "node", id: 4, lat: 13.73, lon: 100.53, tags: { man_made: "mast", "tower:type": "communication" } },
  { type: "node", id: 5, lat: 13.75, lon: 100.52, tags: { man_made: "mast", "tower:type": "lighting" } }
] };
let overpassCalls = 0, remarkCalls = 0, keyFilter = 0, overpassDelay = 0;
const overpassSpans = [];

// stand-in stored country copy (data/comms/masts): masts across Thailand, two networks and one unmapped
const STORED = { cc: "th", at: "2026-10-03T02:00:00Z", base: "2026-10-03T01:58:00Z", m: [
  ["n101", 18.79, 98.98, { man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes", operator: "AIS" }],
  ["n102", 7.88, 98.39, { man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes", operator: "AIS" }],
  ["n103", 15.24, 104.85, { man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes", operator: "True" }],
  ["n104", 13.76, 100.51, { man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes", operator: "AIS;True", height: "40" }],
  ["w105", 16.43, 102.83, { man_made: "tower", "tower:type": "broadcasting", name: "Khon Kaen TV" }],
  ["n106", 12.57, 99.96, { man_made: "mast", "tower:type": "communication" }]
] };

/* stand-in measured coverage (data/comms/cov, the tools/build_comms_coverage.py layout): the real Ookla tiles are CC BY-NC-SA
   and the sold version takes them off main (tools/nc_strip.mjs), so the test makes its own: every zoom-14 cell in a box round
   Bangkok (13.3-14.2 N, 100.2-101.0 E) measured, band 3 (over 50 Mbps); nothing at sea */
const CZ = 14, SZ = 7, N14 = 1 << CZ, SS = 1 << (CZ - SZ);
const covCell = (lat, lon) => { const s = Math.sin(lat * Math.PI / 180); return [Math.floor((lon + 180) / 360 * N14), Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N14)]; };
const quadkey = (x, y, z) => { let q = ""; for (let i = z; i > 0; i--) { const m = 1 << (i - 1); q += ((x & m) ? 1 : 0) + ((y & m) ? 2 : 0); } return q; };
const COV = (() => {
  const [x0, y0] = covCell(14.2, 100.2), [x1, y1] = covCell(13.3, 101.0), shards = {};
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const q = quadkey(x >> (CZ - SZ), y >> (CZ - SZ), SZ), idx = (y % SS) * SS + (x % SS);
    (shards[q] || (shards[q] = [])).push(idx * 4 + 3);
  }
  const files = {}, n = {};
  for (const [q, codes] of Object.entries(shards)) { codes.sort((a, b) => a - b); n[q] = codes.length; files[q] = { q, d: codes.map((c, i) => (i ? c - codes[i - 1] : c)) }; }
  return { index: { v: 1, source: "test stand-in", licence: "CC BY-NC-SA 4.0", nc: true, periods: ["2026-Q2", "2026-Q3"], built: "2026-11-03", z: 14, shard: 7,
    bands: ["under 2 Mbps", "2 to 10 Mbps", "10 to 50 Mbps", "over 50 Mbps"], n }, files };
})();

/* stand-in cells by network (data/comms/cells, the tools/build_comms_cells.py layout): three Thai networks round Bangkok */
const CELLS = (() => {
  const SIDE = SS * 16, N = N14 * 16, files = {}, n = {};
  for (const [lat, lon, id] of [[13.731, 100.531, "520-1"], [13.757, 100.503, "520-1"], [13.732, 100.529, "520-5"], [13.745, 100.495, "520-5"], [13.765, 100.49, "520-4"], [13.761, 100.512, "520-4"]]) {
    const s = Math.sin(lat * Math.PI / 180), x = Math.floor((lon + 180) / 360 * N), y = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * N);
    const q = quadkey(Math.floor(x / SIDE), Math.floor(y / SIDE), SZ), f = files[q] || (files[q] = { q, c: {} });
    (f.c[id] || (f.c[id] = [])).push((y % SIDE) * SIDE + (x % SIDE)); n[q] = (n[q] || 0) + 1;
  }
  for (const f of Object.values(files)) for (const id in f.c) f.c[id] = f.c[id].sort((a, b) => a - b).map((v, i, l) => (i ? v - l[i - 1] : v));
  return { index: { v: 1, at: "2026-12-03", from: "2025-06-01", z: CZ, shard: SZ, sub: 16, n }, files };
})();
let cellReads = 0, cellsDown = false;

const SOLD_JS = readFileSync("assets/osap-sold.js", "utf8");
let covAsked = 0;
async function open(opts, stored, sold, cc = "th") {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  if (sold) await ctx.route(/\/assets\/osap-sold\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: SOLD_JS.replace("window.OSAP_SOLD = false;", "window.OSAP_SOLD = true;") }));
  await ctx.route(/\/data\/comms\/cov\//, (r) => {
    covAsked++;
    const m = /\/cov\/(index|[0-3]{7})\.json/.exec(r.request().url());
    if (m && m[1] === "index") return r.fulfill({ contentType: "application/json", body: JSON.stringify(COV.index) });
    if (m && COV.files[m[1]]) return r.fulfill({ contentType: "application/json", body: JSON.stringify(COV.files[m[1]]) });
    return r.fulfill({ status: 404, body: "" });
  });
  // the US section reads the real files; Thailand's checks need cells at known places
  if (cc === "th") await ctx.route(/\/data\/comms\/cells\//, (r) => {
    const m = /\/cells\/(index|[0-3]{7})\.json/.exec(r.request().url());
    if (cellsDown) return r.fulfill({ status: 503, body: "" });
    if (m && m[1] === "index") return r.fulfill({ contentType: "application/json", body: JSON.stringify(CELLS.index) });
    if (m && CELLS.files[m[1]]) { cellReads++; return r.fulfill({ contentType: "application/json", body: JSON.stringify(CELLS.files[m[1]]) }); }
    return r.fulfill({ status: 404, body: "" });
  });
  await ctx.route(/\/data\/comms\/masts\//, (r) => {
    if (!stored) return r.fulfill({ status: 404, body: "" });
    if (/index\.json/.test(r.request().url())) return r.fulfill({ contentType: "application/json", body: JSON.stringify({ v: 1, countries: { th: { at: STORED.at, base: STORED.base, n: { cell: 4, bcast: 1, comm: 1 } } } }) });
    if (/\/th\.json/.test(r.request().url())) return r.fulfill({ contentType: "application/json", body: JSON.stringify(STORED) });
    r.fulfill({ status: 404, body: "" });
  });
  const errors = [];
  // Postpass is down here (aborted with everything else), so the masts come from the Overpass servers
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/overpass|maps\.mail\.ru/, (r) => {
    overpassCalls++;
    const q = decodeURIComponent((r.request().postData() || "").replace(/^data=/, "").replace(/\+/g, " ")), bb = q.match(/\((-?[0-9.]+),(-?[0-9.]+),(-?[0-9.]+),(-?[0-9.]+)\)/);
    if (bb) overpassSpans.push(Math.max(bb[3] - bb[1], bb[4] - bb[2]));
    // the first server answers like a real overloaded Overpass: 200, no elements, an error remark
    const body = /overpass-api\.de/.test(r.request().url()) ? { elements: [], remark: "runtime error: Query ran out of memory in \"query\" at line 1. It would need at least 32 MB of RAM to continue." } : OSM;
    if (/overpass-api\.de/.test(r.request().url())) remarkCalls++;
    if (/\[~/.test(q)) keyFilter++;
    const send = () => r.fulfill({ contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(body) }).catch(() => {});
    if (overpassDelay) setTimeout(send, overpassDelay); else send();
  });
  await ctx.route(/elevation-tiles-prod\/terrarium/, (r) => r.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: PNG }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#" + cc + "/timeline", { waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.__asapMap, null, { timeout: 60000 }); await p.waitForTimeout(3000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}
const view = (p, v) => p.evaluate((v) => { document.querySelector('#view-seg [data-view="' + v + '"]').click(); }, v);
const st = (p) => p.evaluate(() => window.OSAP_COMMSTAB.state());

// ---------- desktop ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } });
  ok(await p.evaluate(() => !!document.querySelector('#view-seg [data-view="comms"]')), "Comms tab button is there");
  ok(!(await p.evaluate(() => !!window.OSAP_COMMSTAB)), "the Comms script is not loaded before the tab opens");
  await view(p, "comms");
  await p.waitForFunction(() => window.OSAP_COMMSTAB && document.querySelector("#com-tg input"), null, { timeout: 20000 });
  ok(true, "the tab loads its script on first open");
  ok(await p.evaluate(() => !document.querySelector('input[data-ds="comms"]') && !document.querySelector('[data-dsopen="comms"]') && !!document.querySelector('#ml-infra [data-infra-comms]')), "Comms is not a data set; it opens from Map overlays > Infrastructure");
  ok(/zoom in/i.test(await p.textContent("#com-st")) || (await p.evaluate(() => window.__asapMap.getZoom())) >= 9, "asks to zoom in when zoomed out");
  // country zoom: measured coverage shows, and a button on the map zooms in to the towers
  await p.evaluate(() => window.__asapMap.setView([13.5, 101], 6, { animate: false })); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => [...document.querySelectorAll(".leaflet-comcov-pane .leaflet-layer:not(.compcov) canvas")].some((c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; })), "country zoom: measured coverage is drawn");
  ok(await p.evaluate(() => { const b = document.querySelector(".comzoom"); return !!b && !b.hidden && b.getBoundingClientRect().height >= 32; }), "country zoom: a 'Zoom in to see towers' button is on the map");
  await p.click(".comzoom"); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => window.__asapMap.getZoom() === 10 && document.querySelector(".comzoom").hidden), "the button zooms in to tower level and hides");
  await p.evaluate(() => window.__asapMap.setView([13.755, 100.51], 12, { animate: false })); await p.waitForTimeout(2500);
  let s = await st(p);
  ok(s.masts === 4 && overpassCalls >= 1, "4 communication masts kept from the Overpass answer, the lighting mast left out (" + s.masts + ")");
  ok(keyFilter === 0, "the mast query has no key-pattern filter (that made the servers time out)");
  ok(remarkCalls >= 1, "an Overpass \"out of memory\" remark counts as a failure and the next server is asked");
  // hover card with the tower's data
  const pt = await p.evaluate(() => { const q = window.__asapMap.latLngToContainerPoint([13.76, 100.51]), r = document.getElementById("map").getBoundingClientRect(); return { x: r.left + q.x, y: r.top + q.y }; });
  await p.mouse.move(pt.x + 40, pt.y + 40); await p.mouse.move(pt.x, pt.y, { steps: 4 }); await p.waitForTimeout(300);
  const tip = await p.evaluate(() => (document.querySelector(".leaflet-tooltip.comtipw") || {}).textContent || "");
  ok(/Provider\s*AIS/.test(tip) && /Height\s*40 m \(mapped\)/.test(tip) && /Carries\s*mobile phone/.test(tip) && /Source\s*OpenStreetMap node\/1/.test(tip), "hovering a mast shows its data: " + tip.slice(0, 160));
  await p.mouse.move(5, 5);
  const counts = await p.evaluate(() => [...document.querySelectorAll("[data-comn]")].map((e) => e.getAttribute("data-comn") + e.textContent).join(" "));
  ok(/cell\(2 in view\)/.test(counts) && /bcast\(1 in view\)/.test(counts) && /comm\(1 in view\)/.test(counts), "counts by kind: " + counts);
  const provs = await p.evaluate(() => [...document.querySelectorAll("#com-ops [data-comprov]")].map((i) => i.getAttribute("data-comprov") + ":" + i.checked));
  ok(provs[0] === "ais:true" && provs.includes("true:true") && provs.includes("dtac:true") && provs[provs.length - 1] === "?:true", "the country's mobile networks listed with switches, AIS first, unmapped last: " + provs);
  ok(s.cov > 0 && await p.evaluate(() => document.querySelectorAll(".leaflet-comcov-pane .leaflet-layer:not(.compcov) canvas").length > 0), "measured coverage drawn from the data/comms/cov files (" + s.cov + " cells)");
  const before = overpassCalls;
  await p.evaluate(() => window.__asapMap.panBy([30, 20], { animate: false })); await p.waitForTimeout(1200);
  ok(overpassCalls === before, "a small pan inside loaded boxes asks Overpass nothing new");

  // tapping a mast opens its info and it stays open: the tap must not also start a place check that redraws the masts
  {
    const mp = await p.evaluate(() => { const q = window.__asapMap.latLngToContainerPoint([13.76, 100.51]), r = document.getElementById("map").getBoundingClientRect(); return { x: r.left + q.x, y: r.top + q.y }; });
    const rk = async () => { const r = (await st(p)).result; return r ? r.lat + "," + r.lon : ""; }, before = await rk();
    await p.mouse.click(mp.x, mp.y); await p.waitForTimeout(2500);
    const pop = await p.evaluate(() => (document.querySelector(".leaflet-popup-content") || {}).textContent || "");
    ok(/OpenStreetMap node\/1/.test(pop), "tapping a mast keeps its info box open");
    ok((await rk()) === before, "tapping a mast does not start a place check");
    await p.evaluate(() => window.__asapMap.panBy([0, 0], { animate: false }) || window.__asapMap.fire("moveend")); await p.waitForTimeout(800);
    ok(!!(await p.evaluate(() => document.querySelector(".leaflet-popup-content"))), "the info box survives the masts being redrawn after a map move");
    await p.evaluate(() => window.__asapMap.closePopup());
  }
  // place check in central Bangkok: tests in the spot and a phone mast in sight
  await p.evaluate(() => window.OSAP_COMMSTAB.check(13.7563, 100.5018));
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && !r.partial; }, null, { timeout: 20000 });
  s = await st(p);
  ok(s.result.v.level === 3 && s.result.meas.here >= 0, "central Bangkok: Likely coverage, measured in the spot");
  ok(s.result.rows.some((r) => r.kind === "cell" && r.clear === true), "flat ground: the nearest phone mast is in line of sight");
  const res = await p.textContent("#com-res");
  ok(/Likely coverage/.test(res) && /Radio and TV towers within 60 km/.test(res) && /Test TV tower <b>x<\/b>/.test(res), "result names the verdict, masts and the broadcast tower (OSM name shown as text)");
  ok(await p.evaluate(() => !document.querySelector("#com-res b b")), "OSM names are escaped");
  ok(await p.evaluate(() => document.querySelectorAll(".leaflet-comchk-pane .comv").length === 1 && document.querySelectorAll(".leaflet-comchk-pane path").length >= 2), "check pin and line-of-sight lines drawn");
  if (OUT) await p.screenshot({ path: OUT + "/comms-place.png" });
  // the sight lines explain themselves: a legend entry for each kind, and tapping one names the mast and the reason
  ok(await p.evaluate(() => /Mast in clear line of sight/.test(document.body.innerHTML) && /Terrain blocks the mast/.test(document.body.innerHTML)), "legend explains the green and red sight lines");
  const sight = await p.evaluate(() => { const l = document.querySelector(".leaflet-comchk-pane path.comsight"); if (!l) return ""; const b = l.getBoundingClientRect(); return JSON.stringify([b.left + b.width / 2, b.top + b.height / 2]); });
  ok(!!sight, "each sight line has a wide tap target");
  if (sight) {
    const [sx, sy] = JSON.parse(sight); await p.evaluate(() => window.__asapMap.closePopup());
    await p.evaluate(([x, y]) => { const l = document.querySelector(".leaflet-comchk-pane path.comsight"); l.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y })); }, [sx, sy]);
    await p.waitForTimeout(300);
    ok(/line of sight/.test(await p.evaluate(() => (document.querySelector(".leaflet-popup-content") || {}).textContent || "")), "tapping a sight line says which mast and whether terrain blocks it");
    ok((await st(p)).result && (await st(p)).result.v, "tapping a sight line does not start a new check");
    await p.evaluate(() => window.__asapMap.closePopup());
  }
  ok(await p.evaluate(() => !!document.querySelector(".leaflet-comchk-pane .comv svg")), "the checked place shows a phone icon, not a plain dot");

  // a place in the sea off the coast, far from any mast and with no tests
  await p.evaluate(() => window.OSAP_COMMSTAB.check(8.2, 101.9));
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && !r.partial && r.lat === 8.2; }, null, { timeout: 30000 });
  s = await st(p);
  ok(s.result.v.level === 1, "Gulf of Thailand far offshore: No sign of coverage");

  // line check by tapping the map
  await p.evaluate(() => window.__asapMap.setView([13.755, 100.51], 12, { animate: false })); await p.waitForTimeout(800);
  await p.click('[data-cmode="line"]');
  const box = await p.evaluate(() => { const r = window.__asapMap.getContainer().getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await p.mouse.click(box.x + box.w * 0.45, box.y + box.h * 0.4); await p.waitForTimeout(200);
  await p.mouse.click(box.x + box.w * 0.7, box.y + box.h * 0.65); await p.waitForTimeout(200);
  ok((await st(p)).line === 2, "two taps make a two-point line");
  await p.click('[data-comact="go"]');
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.line; }, null, { timeout: 30000 });
  s = await st(p);
  ok(s.result.samples.length >= 3 && /checked at/.test(await p.textContent("#com-res")), "line checked at " + s.result.samples.length + " points");
  ok(await p.evaluate(() => document.querySelectorAll(".leaflet-comchk-pane path").length >= 2), "line drawn in coverage colours");
  if (OUT) await p.screenshot({ path: OUT + "/comms-line.png" });

  // planned route with no route: says so
  await p.evaluate(() => { try { localStorage.removeItem("osap-route-cur"); } catch (e) {} });
  await p.click('[data-cmode="route"]'); await p.waitForTimeout(300);
  ok(/no planned route/i.test(await p.textContent("#com-res")), "no planned route: tells the user to plan one");
  await p.evaluate(() => localStorage.setItem("osap-route-cur", JSON.stringify({ wps: [{ lat: 13.75, lon: 100.5 }, { lat: 13.8, lon: 100.6 }] })));
  await p.click('[data-cmode="route"]');
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.line; }, null, { timeout: 30000 });
  ok(true, "planned route (kept waypoints) checked");

  // providers: switching AIS off hides its mast and leaves it out of the check
  await p.evaluate(() => window.OSAP_COMMSTAB.check(13.7563, 100.5018));
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && !r.partial && r.lat === 13.7563; }, null, { timeout: 20000 });
  let bp = (await st(p)).result.byProv.map((x) => x.name + "=" + x.level).join();
  ok(/AIS=3/.test(bp) && /True=3/.test(bp) && /Operator not mapped=2/.test(bp), "by provider: " + bp);
  ok(/By provider/.test(await p.textContent("#com-res")), "the answer lists each provider");
  if (OUT) await p.screenshot({ path: OUT + "/comms-providers.png", fullPage: true });
  const drawnAll = (await st(p)).drawn;
  // the provider and map switches live on the Comms planning > Networks tab (assets/osap-commsplan.js)
  ok(await p.evaluate(() => document.querySelector("#com-ops").getClientRects().length === 0 && document.querySelector(".combtns").getClientRects().length > 0), "Coverage tab: the provider switches are on the Networks tab, not here");
  await p.click('[data-cptab="networks"]');
  ok(await p.evaluate(() => document.querySelector("#com-ops").getClientRects().length > 0 && document.querySelector(".combtns").getClientRects().length === 0), "Networks tab: provider switches show, the signal check hides");
  await p.uncheck('#com-ops [data-comprov="ais"]'); await p.waitForTimeout(300);
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && !r.partial && r.offN === 1; }, null, { timeout: 20000 });
  s = await st(p);
  ok(s.drawn === drawnAll - 1 && s.off.ais === true, "AIS off: its mast leaves the map (" + drawnAll + " to " + s.drawn + ")");
  ok(!s.result.rows.some((r) => r.m.p.includes("ais")) && !s.result.byProv.some((x) => x.key === "ais"), "AIS off: the check leaves its masts out");
  ok(/1 switched off/.test(await p.textContent("#com-res")), "the answer says a provider is switched off");
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem("osap-comms-prov")).ais === true), "provider choice is remembered");
  await p.click('#com-ops [data-comprovall="0"]'); await p.waitForTimeout(300);
  ok((await st(p)).drawn === 1, "None: only the broadcast tower stays on the map");
  await p.click('#com-ops [data-comprovall="1"]'); await p.waitForTimeout(300);
  ok((await st(p)).drawn === drawnAll, "All: every mast back");

  // switches
  await p.uncheck('[data-comtg="cell"]'); await p.waitForTimeout(200);
  ok(!(await st(p)).on.cell && await p.evaluate(() => JSON.parse(localStorage.getItem("osap-comms")).cell === false), "switching phone masts off is remembered");
  await p.uncheck('[data-comtg="cov"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !document.querySelector(".leaflet-comcov-pane .leaflet-layer:not(.compcov) canvas")), "measured coverage switches off");
  await p.check('[data-comtg="cell"]'); await p.check('[data-comtg="cov"]');

  // a wide view at zoom 9 loads the middle in blocks of at most one degree and says so
  overpassSpans.length = 0;
  await p.evaluate(() => window.__asapMap.setView([18.79, 98.98], 9, { animate: false })); await p.waitForTimeout(3000);
  ok(overpassSpans.length >= 2 && overpassSpans.every((x) => x <= 1.0001), "zoom 9: masts load in one-degree blocks (" + overpassSpans.length + " blocks, widest " + Math.max(...overpassSpans).toFixed(2) + " deg)");
  ok((await st(p)).mastErr === "" && /middle of the map/.test(await p.textContent("#com-st")), "zoom 9 on a wide screen: says only the middle is loaded");

  // leaving the tab clears its layers
  await view(p, "news"); await p.waitForTimeout(800);
  ok(await p.evaluate(() => !document.querySelector(".leaflet-comcov-pane .leaflet-layer:not(.compcov) canvas") && !document.querySelector(".leaflet-comchk-pane .comv")), "leaving the tab clears its map layers");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}

// ---------- phone ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await view(p, "comms");
  await p.waitForFunction(() => window.OSAP_COMMSTAB && document.querySelector("#com-tg input"), null, { timeout: 20000 });
  await p.evaluate(() => window.__asapMap.setView([13.5, 101], 6, { animate: false })); await p.waitForTimeout(1500);
  ok(/Zoom in to see towers/.test(await p.evaluate(() => (document.querySelector(".grab small") || {}).textContent || "")), "phone, country zoom: the folded sheet says to zoom in");
  ok(await p.evaluate(() => { const b = document.querySelector(".comzoom"); if (!b || b.hidden) return false; const r = b.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.height >= 40; }), "phone, country zoom: the zoom-in button is on screen and tappable");
  await p.evaluate(() => { document.documentElement.setAttribute("data-sheet", "full"); }); await p.waitForTimeout(600);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok(wide, "phone: no sideways scroll");
  const hs = await p.evaluate(() => [...document.querySelectorAll(".combtns button")].map((b) => Math.round(b.getBoundingClientRect().height)));
  ok(hs.length === 3 && hs.every((h) => h >= 28), "phone: check buttons are tappable (" + hs + ")");
  if (OUT) await p.screenshot({ path: OUT + "/comms-phone.png" });
  await p.evaluate(() => document.documentElement.setAttribute("data-sheet", "bar"));
  await p.evaluate(() => window.OSAP_COMMSTAB.check(13.7563, 100.5018));
  await p.waitForFunction(() => /Likely coverage/.test((document.querySelector(".grab small") || {}).textContent || ""), null, { timeout: 20000 }).then(() => ok(true, "phone: the folded sheet shows the answer"), () => ok(false, "phone: the folded sheet shows the answer"));
  ok(!errors.length, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
// ---------- whole country from the stored copy ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, true);
  await view(p, "comms");
  await p.waitForFunction(() => window.OSAP_COMMSTAB, null, { timeout: 20000 });
  const calls0 = overpassCalls;
  await p.evaluate(() => window.__asapMap.setView([13.5, 101], 6, { animate: false })); await p.waitForTimeout(2500);
  let s = await st(p);
  ok(s.drawn === 6, "country zoom: every stored mast in Thailand is on the map (" + s.drawn + ")");
  ok(overpassCalls === calls0, "country zoom: no live Overpass request");
  ok(await p.evaluate(() => document.querySelector(".comzoom").hidden), "country zoom with a stored copy: no zoom-in button");
  ok(/stored OpenStreetMap copy of 2026-10-03/.test(await p.textContent("#com-st")), "the panel says the masts come from the stored copy and its date");
  const provs = await p.evaluate(() => [...document.querySelectorAll("#com-ops [data-comprov]")].map((e) => e.getAttribute("data-comprov") + ":" + e.parentNode.querySelector(".comsw").style.background));
  await p.click('[data-cptab="networks"]');
  ok(provs[0].startsWith("ais:") && provs.some((x) => x.startsWith("true:")) && provs[provs.length - 1].startsWith("?:") && new Set(provs.map((x) => x.split(":").slice(1).join(":"))).size === provs.length, "country zoom: providers listed with their own colours: " + provs.join(" | "));
  await p.uncheck('#com-ops [data-comprov="ais"]'); await p.waitForTimeout(300);
  ok((await st(p)).drawn === 4, "country zoom: AIS off leaves its own masts out, shared AIS;True stays (" + (await st(p)).drawn + ")");
  await p.check('#com-ops [data-comprov="ais"]'); await p.waitForTimeout(300);
  // inside the country at city zoom the stored copy answers; no live load
  await p.evaluate(() => window.__asapMap.setView([13.755, 100.51], 12, { animate: false })); await p.waitForTimeout(1500);
  ok(overpassCalls === calls0 && (await st(p)).drawn >= 1, "city zoom inside a stored country: no live Overpass request");
  // coverage by network: where phones picked up each network's cells (stand-in OpenCelliD), each network in its own colour
  await p.click('[data-cptab="networks"]');
  await p.waitForFunction(() => document.querySelectorAll(".compcov canvas").length > 0 && window.OSAP_COMMSTAB.state().cellsAt, null, { timeout: 15000 }).catch(() => {});
  ok(cellReads > 0, "coverage by network reads OSAP's own cell files (" + cellReads + ")");
  await p.waitForTimeout(800);
  const painted = (hex) => p.evaluate((hex) => {
    const t = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); let n = 0;
    document.querySelectorAll(".compcov canvas").forEach((c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40 && Math.abs(d[i] - t[0]) < 12 && Math.abs(d[i + 1] - t[1]) < 12 && Math.abs(d[i + 2] - t[2]) < 12) n++; });
    return n; }, hex);
  let pc = (await st(p)).pcol;
  ok((await st(p)).pcov && await p.isChecked('[data-comtg="pcov"]'), "coverage by network is on the map and its switch is ticked");
  const pa = await painted(pc.ais), pd = pc.dtac && await painted(pc.dtac), pt = await painted(pc.true);
  ok(pa > 0 && pd > 0 && pt > 0, "coverage by network: AIS, dtac and True cells each paint their own colour (" + pa + ", " + pd + ", " + pt + " px)");
  const plist = await p.evaluate(() => [...document.querySelectorAll("#com-ops [data-comprov]")].map((i) => i.parentNode.textContent.replace(/\s+/g, " ").trim()));
  ok(plist.some((x) => /^dtac \(network in Thailand\)/.test(x)) && plist.some((x) => /^AIS/.test(x)) && plist.some((x) => /^my by NT/.test(x)), "the networks list adds Thailand's mobile networks from the MCC-MNC list: " + plist.join(" | "));
  ok(!plist.some((x) => /AIS GSM 1800|WE PCT/.test(x)), "networks no longer operating are left out of the country list");
  ok(/picked up each network's cells \(OpenCelliD/.test(await p.textContent("#com-ops")) && /OpenCelliD/.test(await p.textContent("#com-src")), "the panel and sources say the coloured areas come from OpenCelliD cells");
  ok(/OpenCelliD, December 2026 copy/.test(await p.textContent("#com-ops")) && /made 2026-12-03, readings since 2025-06-01/.test(await p.textContent("#com-src")), "the date shown is the copy's own date");
  ok(!(await p.$('[data-comtg="fcc"]')) && (await st(p)).fcc === 0, "outside the US there is no FCC switch and no FCC structure");
  await p.uncheck('#com-ops [data-comprov="dtac"]'); await p.waitForTimeout(800);
  ok(await painted(pc.dtac) === 0 && await painted(pc.ais) > 0, "dtac off: its coloured area goes, AIS stays");
  await p.check('#com-ops [data-comprov="dtac"]'); await p.waitForTimeout(800);
  ok(await painted(pc.dtac) > 0, "dtac back on: its area returns");
  const near = await p.evaluate(() => window.OSAP_COMMSTAB.netsNear(13.73, 100.53));
  ok(near.length === 2 && near.some((x) => x.name === "AIS") && near.some((x) => x.name === "dtac"), "networks heard within 500 m of an unnamed mast: " + JSON.stringify(near));
  await p.evaluate(() => { const m = window.__asapMap; Object.values(m._layers).find((l) => l.options && /104$/.test(l.options.mid || "")).openPopup(); });
  const popTxt = await p.waitForFunction(() => { const e = document.querySelector(".leaflet-popup [data-comnear]"); return e && /Networks heard within 500 m/.test(e.textContent) && e.textContent; }, null, { timeout: 10000 }).then((h) => h.jsonValue(), () => "");
  ok(/True \(1 spot\)/.test(popTxt), "a mast's info box lists the networks phones heard within 500 m: " + popTxt.replace(/\s+/g, " ").slice(0, 160));
  await p.evaluate(() => window.__asapMap.closePopup());
  await p.uncheck('[data-comtg="pcov"]'); await p.waitForTimeout(300);
  ok(!(await st(p)).pcov && await p.evaluate(() => JSON.parse(localStorage.getItem("osap-comms")).pcov === false), "coverage by network switches off and that is remembered");
  await p.check('[data-comtg="pcov"]'); await p.waitForTimeout(300);
  ok((await st(p)).pcov, "coverage by network switches back on");
  await p.evaluate(() => window.__asapMap.setView([13.5, 101], 6, { animate: false })); await p.waitForTimeout(800);
  ok(/Zoom in to about city level to see coverage by network/.test(await p.textContent("#com-st")), "zoomed out past city level the panel says to zoom in for coverage by network");
  await p.evaluate(() => window.__asapMap.setView([13.755, 100.51], 12, { animate: false })); await p.waitForTimeout(800);
  // a tap on the map in a stored country: the place shows at once and the answer comes from the stored masts, no live read
  await p.click('[data-cptab="coverage"]'); await p.click('[data-cmode="place"]');
  const mb = await p.evaluate(() => { const r = window.__asapMap.getContainer().getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const t0 = Date.now();
  await p.mouse.click(mb.x + mb.w * 0.4, mb.y + mb.h * 0.45);
  ok(await p.evaluate(() => document.querySelectorAll(".leaflet-comchk-pane .comv").length === 1), "tap: the place is on the map straight away");
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && !r.partial; }, null, { timeout: 15000 });
  const took = Date.now() - t0;
  ok(took < 6000 && overpassCalls === calls0, "tap in a stored country: answered in " + took + " ms with no live Overpass request");
  ok(!errors.length, "stored: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  if (OUT) await p.evaluate(() => window.__asapMap.setView([13.5, 101], 6, { animate: false })), await p.waitForTimeout(800), await p.screenshot({ path: OUT + "/comms-country.png" });
  await ctx.close();
}
// ---------- cells cannot be read: said, and the mast box does not claim "none recorded" ----------
{
  cellsDown = true;
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, true);
  await view(p, "comms");
  await p.waitForFunction(() => window.OSAP_COMMSTAB && document.querySelector("#com-tg input"), null, { timeout: 20000 });
  await p.evaluate(() => { window.__asapMap.setView([13.755, 100.51], 12, { animate: false }); }); await p.waitForTimeout(2000);
  ok(/Some of the coverage by network did not load/.test(await p.textContent("#com-st")), "cells down: the panel says so");
  ok(await p.evaluate(() => window.OSAP_COMMSTAB.netsNear(13.73, 100.53).then(() => false, () => true)), "cells down: networks near a mast are reported as not read, not as none");
  ok(!errors.length, "cells down: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  cellsDown = false; await ctx.close();
}
// ---------- the US: structures on the FCC's register, from the real files ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, false, false, "us");
  await view(p, "comms");
  await p.waitForFunction(() => window.OSAP_COMMSTAB && document.querySelector('[data-comtg="fcc"]'), null, { timeout: 20000 });
  await p.click('[data-cptab="networks"]');
  await p.evaluate(() => { window.__asapMap.setView([40.72, -74.0], 6, { animate: false }); }); await p.waitForTimeout(900);
  ok((await st(p)).fcc === 0 && /zoom in to see them/.test(await p.textContent('[data-comn="fcc"]')), "US, zoomed out: no FCC structure drawn and the switch says to zoom in");
  await p.evaluate(() => { window.__asapMap.setView([40.72, -74.0], 12, { animate: false }); });
  await p.waitForFunction(() => window.OSAP_COMMSTAB.state().fcc > 0, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const n = (await st(p)).fcc;
  ok(n > 5, "US, city zoom: FCC structures on the map (" + n + ")");
  ok(/not a list of cell sites/.test(await p.textContent("#com-tg")), "US: the panel says the register is not a list of cell sites");
  ok(/copy of 20\d\d-\d\d-\d\d, constructed structures only/.test(await p.textContent("#com-src")), "US: the sources give the register's date");
  const uc = (await st(p)).pcol;
  ok(uc.verizon && uc.att && uc.t && new Set([uc.verizon, uc.att, uc.t]).size === 3, "US: Verizon, AT&T and T-Mobile each have their own color: " + [uc.verizon, uc.att, uc.t]);
  if (OUT) await p.screenshot({ path: OUT + "/comms-fcc-ny.png" });
  // a real click on a diamond opens its box and does not start a coverage check
  const at = await p.evaluate(() => { const m = window.__asapMap, r = m.getContainer().getBoundingClientRect();
    const all = Object.values(m._layers).filter((l) => l.options && l.options.mid).map((l) => ({ mid: l.options.mid, q: m.latLngToContainerPoint(l.getLatLng()) }));
    const c = all.filter((a) => /^fcc\//.test(a.mid) && a.q.x > r.width * 0.25 && a.q.x < r.width * 0.75 && a.q.y > r.height * 0.45 && a.q.y < r.height * 0.8 && all.every((b) => b === a || Math.hypot(a.q.x - b.q.x, a.q.y - b.q.y) > 25))[0];
    return c && { x: r.x + c.q.x, y: r.y + c.q.y, id: c.mid.slice(4) }; });
  ok(!!at, "US: a structure standing apart to click");
  if (at) {
    await p.mouse.click(at.x, at.y);
    const txt = await p.waitForFunction(() => { const e = document.querySelector(".leaflet-popup"); return e && /Networks heard within 500 m/.test(e.textContent) && e.textContent; }, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => "");
    ok(txt.includes("FCC registered structure " + at.id) && /does not say which networks are on this one/.test(txt) && /Owner/.test(txt), "US: the box names the registration and says what the register is not: " + txt.replace(/\s+/g, " ").slice(0, 200));
    ok(!(await st(p)).result, "US: the click does not start a coverage check");
    if (OUT) await p.screenshot({ path: OUT + "/comms-fcc-box.png" });
    await p.evaluate(() => { window.__asapMap.closePopup(); });
  }
  await p.evaluate(() => { window.OSAP_COMMSTAB.check(40.72, -74.0); });
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && !r.partial; }, null, { timeout: 30000 });
  ok((await st(p)).result.rows.every((x) => x.kind !== "fcc"), "US: the coverage check does not count FCC structures");
  await p.uncheck('[data-comtg="fcc"]'); await p.waitForTimeout(300);
  ok((await st(p)).fcc === 0 && await p.evaluate(() => JSON.parse(localStorage.getItem("osap-comms")).fcc === false), "US: the switch takes them off the map and is remembered");
  ok(!errors.length, "US: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
// ---------- governments' own site lists (France, Poland), from the real files ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, false, false, "fr");
  const ix = JSON.parse(readFileSync("data/comms/sites/index.json", "utf8")).countries;
  // a real site standing 150 m or more from any other in Reims, and two mapped masts on it: one unnamed (the same site) and one naming a network the list does not have there
  const all = JSON.parse(readFileSync("data/comms/sites/fr/" + quadkey(...covCell(49.2535, 4.03).map((v) => v >> (CZ - SZ)), SZ) + ".json", "utf8")).m;
  const m2 = (a, b) => Math.hypot((a[1] - b[1]) * 111320, (a[2] - b[2]) * 111320 * Math.cos(a[1] * Math.PI / 180));
  const site = all.filter((a) => m2(a, [0, 49.2535, 4.03]) < 2500 && a[3] && all.every((b) => b === a || m2(a, b) > 150)).sort((a, b) => m2(a, [0, 49.2535, 4.03]) - m2(b, [0, 49.2535, 4.03]))[0];
  OSM.elements.push({ type: "node", id: 901, lat: site[1] + 0.0002, lon: site[2], tags: { man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes" } },
    { type: "node", id: 902, lat: site[1] - 0.0002, lon: site[2], tags: { man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes", operator: "Some Tower Firm" } });
  await view(p, "comms");
  await p.waitForFunction(() => window.OSAP_COMMSTAB && document.querySelector('[data-comtg="gov"]'), null, { timeout: 20000 });
  await p.click('[data-cptab="networks"]');
  await p.evaluate((s) => { window.__asapMap.setView([s[1], s[2]], 6, { animate: false }); }, site); await p.waitForTimeout(900);
  ok((await st(p)).gov === 0 && (await st(p)).sites === 0 && /zoom in to see them/.test(await p.textContent('[data-comn="gov"]')), "France, zoomed out: no site read or drawn, and the switch says to zoom in");
  await p.evaluate((s) => { window.__asapMap.setView([s[1], s[2]], 14, { animate: false }); }, site);
  await p.waitForFunction(() => { const s = window.OSAP_COMMSTAB.state(); return s.gov > 0 && s.masts >= 2; }, null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1200);
  ok((await st(p)).gov > 5, "France, city zoom: sites on the government list are on the map (" + (await st(p)).gov + ")");
  const mids = await p.evaluate(() => Object.values(window.__asapMap._layers).filter((l) => l.options && l.options.mid).map((l) => l.options.mid));
  ok(!mids.includes("node/901") && mids.includes("node/902") && mids.includes("site/" + site[0]), "a mapped mast on a listed site is drawn once; one naming another operator is kept");
  ok(/Arcep and ANFR/.test(await p.textContent("#com-src")) && (await p.textContent("#com-src")).includes(ix.fr.at), "France: the sources credit the list and give its date");
  if (OUT) await p.screenshot({ path: OUT + "/comms-sites-fr.png" });
  const at = await p.evaluate((s) => { const m = window.__asapMap, r = m.getContainer().getBoundingClientRect(), q = m.latLngToContainerPoint([s[1], s[2]]); return { x: r.x + q.x, y: r.y + q.y }; }, site);
  await p.mouse.click(at.x, at.y);
  const txt = await p.waitForFunction(() => { const e = document.querySelector(".leaflet-popup"); return e && /Networks heard within 500 m/.test(e.textContent) && e.textContent; }, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => "");
  ok(/Mobile phone site/.test(txt) && /\((2G|3G|4G|5G)/.test(txt) && txt.includes(site[3] + " m") && /node\/901/.test(txt) && txt.includes("Arcep and ANFR, France, list of " + ix.fr.at), "France: a real click opens the site's networks, 2G to 5G, height, matching mapped mast and source: " + txt.replace(/\s+/g, " ").slice(0, 260));
  ok(!/azimuth|frequency|MHz|power|bearing/i.test(txt), "France: no antenna direction, frequency or power in the box");
  ok(!(await st(p)).result, "France: the click does not start a coverage check");
  if (OUT) await p.screenshot({ path: OUT + "/comms-sites-fr-box.png" });
  await p.evaluate(() => { window.__asapMap.closePopup(); });
  await p.evaluate((s) => { window.OSAP_COMMSTAB.check(s[1] + 0.004, s[2]); }, site);
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && !r.partial; }, null, { timeout: 30000 });
  let r = (await st(p)).result;
  ok(r.v.level === 3 && r.rows.some((x) => x.m.gov === "fr") && !r.rows.some((x) => x.m.id === "node/901"), "France: the coverage check counts the listed sites, each once");
  ok(["orange", "sfr", "bouygues", "free"].every((k) => r.byProv.some((x) => x.key === k)), "France: an answer for each of the four networks: " + r.byProv.map((x) => x.name + " " + x.level).join(", "));
  const n0 = (await st(p)).gov;
  await p.evaluate(() => { document.querySelector('[data-comprovall="0"]').click(); }); await p.waitForTimeout(400);
  ok((await st(p)).gov === 0, "France: networks switched off take their sites off the map (" + n0 + " to 0)");
  await p.evaluate(() => { document.querySelector('[data-comprovall="1"]').click(); }); await p.waitForTimeout(400);
  await p.uncheck('[data-comtg="gov"]'); await p.waitForTimeout(400);
  ok((await st(p)).gov === 0 && await p.evaluate(() => Object.values(window.__asapMap._layers).some((l) => l.options && l.options.mid === "node/901") && JSON.parse(localStorage.getItem("osap-comms")).gov === false), "France: the switch takes the list off, brings the mapped mast back and is remembered");
  ok(!errors.length, "France: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  OSM.elements.splice(-2); await ctx.close();
}
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, false, false, "pl");
  await view(p, "comms");
  await p.waitForFunction(() => window.OSAP_COMMSTAB && document.querySelector('[data-comtg="gov"]'), null, { timeout: 20000 });
  await p.evaluate(() => { window.__asapMap.setView([52.23, 21.01], 9, { animate: false }); });
  await p.waitForFunction(() => window.OSAP_COMMSTAB.state().gov > 0, null, { timeout: 20000 }).catch(() => {});
  ok((await st(p)).gov > 100, "Poland on a phone: sites on the map at zoom 9 (" + (await st(p)).gov + ")");
  ok(/not that it is on/.test(await p.textContent("#com-tg")) && /never likely/.test(await p.textContent("#com-tg")), "Poland: the panel says a permit does not show a station is on");
  if (OUT) await p.screenshot({ path: OUT + "/comms-sites-pl.png" });
  await p.evaluate(() => { window.OSAP_COMMSTAB.check(52.23, 21.01); });
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && !r.partial; }, null, { timeout: 30000 });
  const r = (await st(p)).result;
  ok(r.v.level === 2 && r.rows.some((x) => x.clear && x.m.permit) && /possible at most/.test(await p.textContent("#com-res")), "Poland: permits in clear sight count as possible, not likely, and the answer says why");
  ok(!errors.length, "Poland: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
// ---------- a slow mast server: the place and an early answer show at once, the check gives up waiting after 25 s ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } });
  await view(p, "comms");
  await p.waitForFunction(() => window.OSAP_COMMSTAB && document.querySelector(".combtns"), null, { timeout: 20000 });
  await p.evaluate(() => window.__asapMap.setView([13.755, 100.51], 8, { animate: false })); await p.waitForTimeout(1200);
  overpassDelay = 45000;
  const mb = await p.evaluate(() => { const r = window.__asapMap.getContainer().getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const t0 = Date.now();
  await p.mouse.click(mb.x + mb.w * 0.4, mb.y + mb.h * 0.45);
  ok(await p.evaluate(() => document.querySelectorAll(".leaflet-comchk-pane .comv").length === 1), "slow masts: the place is on the map straight away");
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && r.partial; }, null, { timeout: 8000 }).then(() => ok(true, "slow masts: an early answer from measured tests in " + (Date.now() - t0) + " ms"), () => ok(false, "slow masts: an early answer from measured tests"));
  ok(/Still checking/.test(await p.textContent("#com-res")) && /Loading the masts/.test(await p.textContent("#com-res")), "slow masts: the early answer says what is still being read");
  await p.waitForFunction(() => { const r = window.OSAP_COMMSTAB.state().result; return r && r.v && !r.partial; }, null, { timeout: 40000 });
  const took = Date.now() - t0;
  ok(took < 32000 && /mast server is slow/.test(await p.textContent("#com-res")), "slow masts: finishes in " + Math.round(took / 1000) + " s and says the mast server is slow");
  overpassDelay = 0;
  ok(!errors.length, "slow: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
// ---------- sold version: Ookla's non-commercial tiles are not asked for, and the switch is left out ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, true, true);
  covAsked = 0;
  await view(p, "comms");
  await p.waitForFunction(() => window.OSAP_COMMSTAB && document.querySelector("#com-tg input"), null, { timeout: 20000 });
  await p.evaluate(() => window.__asapMap.setView([13.755, 100.51], 12, { animate: false })); await p.waitForTimeout(2500);
  const stx = await p.textContent("#com-st"), src = await p.textContent("#com-src");
  ok(covAsked === 0 && (await st(p)).cov === 0, "sold: no measured-coverage file asked for (" + covAsked + "), no cells");
  ok(!/Measured/.test(stx) && !/Ookla/.test(src) && !(await p.evaluate(() => document.querySelector('#com-tg [data-comtg="cov"]'))), "sold: no measured-coverage switch, status or source line");
  ok(errors.length === 0, "sold: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
