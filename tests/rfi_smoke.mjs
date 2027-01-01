// Headless check of possible radar emitters (assets/osap-rfi.js, rules rfi-v1 in tools/rfi_lib.mjs): the switch sits in Map
// overlays > Infrastructure with the 5.4 GHz limit and the not-an-identification caveat; nothing is fetched while off; rfi.json
// (fixture, as on the live-rfi branch) draws a marker per site by status and a dashed outline for where it can be; the pop-up
// gives passes flagged of passes that listened, the grid, each pass with links to its scene and record, and the credit; a
// missing file is reported; works on a phone. Watch alerts: rfi-new.json is read only with the overlay on or a watch in the area,
// and a new site becomes an Infrastructure observation that an area watch round it matches. A triangulated site (fix-v1) sits at
// its fix with its error ellipse, and its crossing lines show while its report is open.
// Run from the repo root: node tests/rfi_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);


const NOW = Date.now(), iso = (t) => new Date(t).toISOString().slice(0, 19) + "Z", DAY = 864e5;
const pass = (d, dir, rel, sw) => ({ t: iso(NOW - d * DAY), id: "S1C_IW_GRDH_1SDV_X" + d, path: "", sat: "S1C", dir, rel, sw, psd: 40 });
const FIX = { schema: "osap-rfi/1", rules: "rfi-v1", built: new Date(NOW - 40 * 60e3).toISOString(),
  src: { name: "Copernicus Sentinel-1 RFI annotation (ESA)", host: "Microsoft Planetary Computer", lic: "Copernicus Sentinel data, free and open (credit required)", credit: "Contains modified Copernicus Sentinel data", nc: false },
  window: { days: 90, recent: 30, oldest: iso(NOW - 89 * DAY), newest: iso(NOW - DAY), complete: true, holes: ["2026-11-13", "2026-11-14"] },
  counts: { scenes: 84211, flagged: 20000, packets: 1500000, hits: 40000, sites: 3, new: 1, quiet: 1, fixed: 1, known: 1, back: 1, conf: { high: 1, moderate: 1, low: 1 } },
  // proof-v1 (tools/rfi_proof.mjs): the frozen known positive fired on this rebuild
  proof: { v: "proof-v1", st: "fired", ok: true, last: "2026-12-16T01:20:00.000Z", frozen: "2026-12-16T01:20:00.000Z", scenes: 120, km: 4 },
  // answer key (tools/rfi_refs.mjs): the scorecard drives the pop-up's accuracy line
  refs: { name: "WMO Radar Database (WRD)", host: "wrd.mgm.gov.tr", lic: "CC BY-SA 4.0", credit: "World Meteorological Organization (WMO)", fetched: "2026-11-30", af: "OurAirports (public domain)" },
  acc: { key: "WMO Radar Database (WRD)", fetched: "2026-11-30", km: 30, shift: 250, hear: [5373, 5437], groups: {
    in: { n: 3, hit: 2, chance: 0, radars: [["Weissfluhgipfel", "CH", 5433, 6], ["La Dôle", "CH", 5430, 3], ["Asunción", "PY", 5430, 169]] },
    edge: { n: 3, hit: 0, chance: 1, radars: [] }, out: { n: 754, hit: 50, chance: 26.5 }, unknown: { n: 301, hit: 32, chance: 16.5 } } },
  // cov-v1: passes looked at 5 to 15 N, 100 to 110 E only (10+ passes); everywhere else never
  cov: { v: "cov-v1", res: 0.5, w: 720, h: 360, few: 3, g: Array.from({ length: 720 * 360 }, (_, k) => { const la = -90 + Math.floor(k / 720) * 0.5, lo = -180 + (k % 720) * 0.5; return la >= 5 && la < 15 && lo >= 100 && lo < 110 ? "3" : "0"; }).join("") },
  // sea-v1: one flag over open water 2 days ago, AIS-checked: no ship in the strip though ships report round it
  seaRules: "sea-v1", aisSrc: { name: "Open Waters AIS", url: "https://openwaters.io/ais/", credit: "Vessel positions: Open Waters AIS (openwaters.io/ais/)", nc: true },
  sea: [{ t: iso(NOW - 2 * DAY), id: "S1C_IW_GRDH_1SDV_SEA", sat: "S1C", dir: "A", rel: 99, sw: "IW2", psd: 40, la: 9.6, lo: 102.9, q: [[102.6, 9.5], [103.3, 9.6], [103.27, 9.75], [102.57, 9.65]],
    ais: { at: iso(NOW - 2 * DAY + 3e6), cov: "ok", near: 41, cand: 3, govCand: 0, checked: 3, fixAt: 2, n: 0, mil: 0, le: 0, src: ["aishub"] } },
    { t: iso(NOW - 20 * DAY), id: "S1C_IW_GRDH_1SDV_OLDSEA", sat: "S1C", dir: "D", rel: 91, sw: "IW1", psd: 40, la: 9.2, lo: 103.2, q: [[102.9, 9.1], [103.6, 9.2], [103.57, 9.35], [102.87, 9.25]] }],
  sites: [
    { id: "rfi-2836-1005", la: 10.52, lo: 103.62, r: 9, cells: 3, area: [[103.55, 10.45], [103.7, 10.45], [103.7, 10.6], [103.55, 10.6]], st: "recurring", hits: 6, looks: 9, days: 6, geo: 2,
      recent: [2, 3], base: [4, 6], psd: 104.4, first: iso(NOW - 80 * DAY), last: iso(NOW - 3 * DAY), passes: [pass(3, "A", 99, "IW1"), pass(8, "D", 91, "IW2"), pass(15, "A", 99, "IW1")],
      // act-v1: flagged early, 5 quiet passes, flagged again lately
      act: "..........x.....x.....x.....x.....o.....o.....o.....o.....o-----...........x....x....x....", back: { t: iso(NOW - 15 * DAY), id: "S1C_IW_GRDH_1SDV_X15", gap: 50, quiet: 5 },
      // conf-v1: both satellites heard it, two orbits, well above the background
      sats: [["S1C", 3, 5], ["S1D", 3, 4]], cf: { g: "high", pts: 4, why: [[2, "sats"], [1, "geo2"], [1, "many"]], loc: "narrowed" } },
    { id: "rfi-1001-1300", la: 40.1, lo: -79.9, r: 44, cells: 30, area: [[-80.3, 39.7], [-79.5, 39.8], [-79.4, 40.4], [-80.2, 40.4]], st: "new", hits: 3, looks: 8, days: 3, geo: 1,
      recent: [3, 3], base: [0, 5], psd: 12, first: iso(NOW - 25 * DAY), last: iso(NOW - 2 * DAY), passes: [pass(2, "D", 33, "IW3"), pass(14, "D", 33, "IW3"), pass(25, "D", 33, "IW3")],
      sats: [["S1C", 3, 4], ["S1D", 0, 4]], cf: { g: "low", pts: -2, why: [[-1, "onesat"], [-1, "strip"]], loc: "strip" }, fd: { n: 0, per: {}, ang: null, spread: 0, why: "few" } },
    // triangulated (fix-v1): the marker moves to the fix, an ellipse replaces the outline, the crossing lines show with the pop-up
    { id: "rfi-2843-1009", la: 10.95, lo: 104.3, r: 30, cells: 4, area: [[104.2, 10.85], [104.4, 10.85], [104.4, 11.05], [104.2, 11.05]], st: "quiet", hits: 8, looks: 10, days: 8, geo: 3,
      recent: [0, 4], base: [8, 6], psd: 300, first: iso(NOW - 85 * DAY), last: iso(NOW - 40 * DAY), passes: [pass(40, "A", 99, "IW2")],
      act: "x.....x.....x..x...x....x...x...x.....o.....o.....o.....o...........................o.....", fix: { la: 10.9, lo: 104.1, a: 14, b: 5, az: 80, n: 12, g: 3, lines: [[103.7, 10.91, 104.5, 10.89], [104.5, 10.95, 103.7, 10.86], [103.8, 10.88, 104.4, 10.92]] },
        pl: [[103.7, 10.91, 104.5, 10.89, iso(NOW - 80 * DAY).slice(0, 16) + "Z", "S1C", "A99", 80], [104.5, 10.95, 103.7, 10.86, iso(NOW - 70 * DAY).slice(0, 16) + "Z", "S1C", "D91", 70],
          [103.8, 10.88, 104.4, 10.92, iso(NOW - 60 * DAY).slice(0, 16) + "Z", "S1D", "A12", 90], [103.7, 10.92, 104.5, 10.88, iso(NOW - 50 * DAY).slice(0, 16) + "Z", "S1C", "A99", 60],
          [104.5, 10.94, 103.7, 10.87, iso(NOW - 40 * DAY).slice(0, 16) + "Z", "S1D", "D91", 75]],
      kr: [["Test Radar <b>", "KH", 12, 5430, "in"], ["Far Radar", "KH", 41, 5625, "out"]], ka: ["Phnom Penh International Airport", "VDPP", 20, "L", 0],
      sats: [["S1C", 8, 10]], cf: { g: "moderate", pts: 3, why: [[2, "geo3"], [1, "fixed"]], loc: "placed" }, fd: { n: 12, per: { A99: 5, D91: 4, A12: 3 }, ang: 18, spread: 9, why: "ok", a: 14 } }] };

// wz-v2 (tools/rfi_warzone.mjs): one site inside the Ukraine war zone, as the job sends it: a coarse ring, 30 days late, nothing that pins it
const WZFIX = { ...FIX, counts: { ...FIX.counts, sites: 4 }, warzone: { v: "wz-v2", delay: 30, ring: 15, asOf: iso(NOW - 30 * DAY).slice(0, 10), zones: [{ id: "ua", name: "Ukraine and the Russian border regions", since: "2022-02-24" }] },
  sites: FIX.sites.concat([{ id: "rfi-wz-ua-49.875_36.625", la: 49.875, lo: 36.625, r: 31, st: "recurring", hits: 6, looks: 9, days: 6, geo: 2, sats: [["S1C", 6, 9]],
    first: iso(NOW - 80 * DAY), last: iso(NOW - 35 * DAY), act: "x.....x.....x.....x.....x.....x.....o.....o....................................................",
    cf: { g: "moderate", pts: 2, why: [[1, "geo2"], [1, "many"]], loc: "narrowed" }, wz: { z: "ua", asOf: iso(NOW - 30 * DAY).slice(0, 10), delay: 30 } }]) };
const OSM = { elements: [
  { type: "way", id: 101, center: { lat: 10.93, lon: 104.12 }, tags: { man_made: "radome", name: "Dome A" } },
  { type: "node", id: 102, lat: 10.8, lon: 104.0, tags: { man_made: "tower", "tower:type": "radar" } },
  { type: "node", id: 103, lat: 10.9301, lon: 104.1201, tags: { man_made: "tower", "tower:construction": "dome" } }] }; // same place as Dome A: listed once

// rfi-new.json (tools/rfi_lib.mjs newSites): one new site at Phnom Penh, made a site 2 days ago
const NEWFIX = { schema: "osap-rfi-new/1", rules: "rfi-v1", built: new Date(NOW - 40 * 60e3).toISOString(), credit: "Contains modified Copernicus Sentinel data",
  sites: [{ id: "rfi-2806-1037", la: 11.56, lo: 104.92, r: 31, geo: 2, hits: 4, looks: 6, days: 4, first: iso(NOW - 20 * DAY), last: iso(NOW - DAY), since: { t: iso(NOW - 2 * DAY), id: "S1C_IW_GRDH_1SDV_NEW" } },
    // act-v1: a site flagged again after a quiet spell
    { id: "rfi-2806-1036", la: 11.5, lo: 104.85, r: 30, geo: 1, hits: 7, looks: 12, days: 7, first: iso(NOW - 80 * DAY), last: iso(NOW - DAY), kind: "back", since: { t: iso(NOW - 5 * DAY), id: "S1C_IW_GRDH_1SDV_BACK" }, gap: 40, quiet: 5 },
    // a standing-watch alert (tools/rfi_watch.mjs watchAlerts): a spot flagged on 3 days
    { id: "watch:border:11.45,104.80:repeat", kind: "watch", wk: "repeat", area: "Thailand-Cambodia border", la: 11.45, lo: 104.8, r: 25, geo: 2, hits: 3, looks: 9, days: 3, since: { t: iso(NOW - 3 * DAY), id: "S1C_IW_GRDH_1SDV_WATCH" } }] };
const NISARFIX = { schema: "osap-nisar/1", rules: "nisar-v1", built: new Date(NOW - 3 * 36e5).toISOString(), src: { credit: "Contains NISAR data (NASA/ISRO), distributed by the Alaska Satellite Facility DAAC" },
  window: { days: 48, oldest: iso(NOW - 40 * DAY).slice(0, 10), newest: iso(NOW - DAY).slice(0, 10), complete: false }, frames: 1830, refound: { n: 760, hit: 280, chance: 90, g: { n: 300, hit: 120, chance: 40 } }, grade: { v: "lgr-v2", days: 5, n: 1 },
  // lcov-v1: NISAR looked 10+ times at 10 to 12 N, 103 to 105 E, under 6 times at 12 to 14 N, never elsewhere
  cov: { v: "lcov-v1", res: 0.5, w: 720, h: 360, few: 6, g: Array.from({ length: 720 * 360 }, (_, k) => { const la = -90 + Math.floor(k / 720) * 0.5, lo = -180 + (k % 720) * 0.5; return lo >= 103 && lo < 105 ? (la >= 10 && la < 12 ? "3" : la >= 12 && la < 14 ? "1" : "0") : "0"; }).join("") },
  sites: [{ id: "n1", la: 10.7, lo: 103.5, r: 12, hits: 5, looks: 7, days: 5, first: iso(NOW - 30 * DAY).slice(0, 10), last: iso(NOW - 2 * DAY).slice(0, 10), isr: 42.5, mhz: [1240, 1294], cells: 2, g: 1, bn: ["PNH", "VOR-DME", 6, 1168] }], beacons: { v: "bcn-v1", km: 15, n: 4091, near: 96, chance: 57.5 } };
async function open(opts, mode = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  const errors = [], got = [];
  await ctx.route(/live-rfi\/rfi-new\.json/, (r) => { got.push("rfi-new.json"); return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(NEWFIX) }); });
  if (mode.init) await ctx.addInitScript(mode.init);
  // nisar-v1 (tools/refresh_nisar.py): one possible L-band emitter, only when a test asks for it
  if (mode.nisar) await ctx.route(/live-nisar\/nisar\.json/, (r) => { got.push("nisar.json"); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(NISARFIX) }); });
  await ctx.route(/live-rfi\/rfi\.json/, (r) => { got.push("rfi.json"); return mode.down ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(mode.wz ? WZFIX : FIX) }); });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)(?!raw\.githubusercontent\.com\/01shane89-jpg\/AXIOM-APSAP\/live-rfi\/)/, (r) => r.abort());
  // (registered after the catch-all, so they win) the area check's OpenStreetMap query (Overpass): a radome and a radar tower near the triangulated site, the first server busy
  await ctx.route(/overpass-api\.de\/api\/interpreter/, (r) => { got.push("overpass-1"); return r.fulfill({ status: 429, body: "" }); });
  // the second of the pair answers 200 with an HTML "runtime error" page (as two mirrors did on 3 Dec 2026): that is a failure too
  await ctx.route(/maps\.mail\.ru\/osm\/tools\/overpass\/api\/interpreter/, (r) => { got.push("overpass-mailru"); return r.fulfill({ status: 200, contentType: "text/html", headers: { "access-control-allow-origin": "*" }, body: "<html><body><p><strong>Error</strong>: runtime error: open64: 2 No such file or directory</p></body></html>" }); });
  await ctx.route(/overpass\.private\.coffee\/api\/interpreter/, (r) => { got.push("overpass-2"); got.q = r.request().postData(); return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(OSM) }); });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + (mode.hash || ""), { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_RFI && document.getElementById("ml-rfi"), null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors, got };
}
const om = (p) => p.evaluate(() => window.OSAP_ATAK.overlays("overlays"));
const kinds = (p) => p.evaluate(() => window.OSAP_RFI.layer().getLayers().map((l) => l.rfi));
const popOf = (p, k) => p.evaluate((k) => { const l = window.OSAP_RFI.layer().getLayers().find((x) => x.rfi === k); if (!l) return ""; const c = l.getPopup().getContent(); return typeof c === "function" ? c(l) : c; }, k);
const txt = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
{
  const { ctx, p, errors, got } = await open({ viewport: { width: 1360, height: 860 } });
  await om(p); await p.waitForTimeout(400);
  await p.evaluate(() => document.getElementById("ml-rfi").scrollIntoView());
  ok(await shown(p, '#ml-rfi input[data-rfi="on"]'), "desktop: switch in Overlays > Infrastructure");
  const intro = await p.evaluate(() => document.getElementById("ml-rfi").textContent);
  ok(/Possible radar emitters \(C band Sentinel-1 \+ L band NISAR\)/.test(intro) && /Bands ?C band and L band/.test(intro) && /near 5\.4 GHz/.test(intro) && /not an identification/.test(intro) && /single flag is common and never shown/.test(intro), "desktop: row, 5.4 GHz limit, caveat, single-flag rule");
  ok(got.length === 0, "desktop: nothing fetched while off");
  await p.evaluate(() => { window.__asapMap.setView([25, 20], 3, { animate: false }); }); await p.waitForTimeout(300);
  await p.check('#ml-rfi input[data-rfi="on"]'); await p.waitForTimeout(1500);
  ok((await kinds(p)).filter((x) => x === "area").length === 0, "desktop: zoomed out, markers only (no outlines)");
  ok(await p.evaluate(() => { const ls = window.OSAP_RFI.layer().getLayers(); const n = ls.find((x) => x.rfi === "site:new"), b = ls.find((x) => x.rfi === "site:back"); return n.options.fillOpacity === 0.45 && b.options.fillOpacity === 0.95 && !n.unfixed && !n.options.dashArray; }), "desktop: zoomed out, solid dots; a low-confidence one is paler, same shape");
  await p.evaluate(() => { window.__asapMap.setView([10.5, 103.6], 7, { animate: false }); }); await p.waitForTimeout(600);
  const k = await kinds(p);
  ok(got.includes("rfi.json") && k.filter((x) => x === "area").length === 2 && k.includes("site:back") && k.includes("site:new"), "desktop: two markers by status and two outlines: " + k.join(","));
  const st = await p.evaluate(() => document.getElementById("rfi-st").textContent);
  ok(/from 84,211 passes/.test(st) && /3 possible emitters, 1 new, 1 active again, 1 quiet lately\. Sentinel-1 data still missing on 2 days \(being read again\)\. 1 triangulated from crossing passes\. Confidence: 1 high, 1 moderate, 1 low\. Last proved able to fire on 2026-12-16: a known weather radar's saved passes still raise a marker\./.test(st) && !/Still filling/.test(st), "desktop: status: " + st);
  let pop = await popOf(p, "site:back"), t = txt(pop);
  ok(/Possible emitter/.test(t) && /C band, about 5\.4 GHz/.test(t) && /Active again: flagged lately after a quiet spell/.test(t) && /Flagged on 6 of 9 Sentinel-1 passes that listened here, on 6 days/.test(t), "desktop: pop-up counts (" + t.slice(0, 220) + ")");
  ok(/Activity , last 90 days \(one bar a day\): \d+ \w+ \d+ \w+ Active again since \d+ \w+, after 50 days in which 5 passes listened and heard nothing\. A transmitter switched back on, or one Sentinel-1 missed for a while\. Tall bar: flagged\. Short: listened, heard nothing\. Blank: no pass\. Hatched: Sentinel-1 data missing that day\./.test(t) &&
    (pop.match(/<rect [^>]*height="16" fill="#2e7d32"/g) || []).length === 7 && (pop.match(/<rect [^>]*y="10"/g) || []).length === 5 && (pop.match(/url\(#rfihatch\)"\/>/g) || []).length === 5 && /role="img" aria-label="Flagged on 7 of 12 days/.test(pop),
    "desktop: activity strip, one bar a day (7 flagged, 5 quiet, 5 days missing), and what the pattern says: " + (t.match(/Activity.{0,160}/) || [""])[0]);
  // conf-v1: the grade, its reasons and the placement
  ok(/Confidence a transmitter is really here: High \. Placement: narrowed where crossing orbits agree\. \+ Both satellites heard it on their own: Sentinel-1C on 3 of 5 passes, Sentinel-1D on 3 of 4 passes \+ Heard from 2 different orbits \+ Flagged on 6 passes The grade says how often it repeats/.test(t) &&
    t.indexOf("Confidence a transmitter") < t.indexOf("Activity"), "desktop: pop-up grade with reasons, before the activity strip (" + (t.match(/Confidence a transmitter.{0,240}/) || [""])[0] + ")");
  const lowT = txt(await popOf(p, "site:new"));
  ok(/really here: Low \. Placement: one flagged strip only/.test(lowT) && /− Sentinel-1D listened here 4 times and never heard it − Heard from one orbit only/.test(lowT), "desktop: a low grade says what counts against it");
  ok(/really here: Moderate \. Placement: triangulated by crossing passes\. \+ Heard from 3 different orbits and look directions/.test(txt(await popOf(p, "site:quiet"))), "desktop: moderate, triangulated");
  ok(await p.evaluate(() => { const ls = window.OSAP_RFI.layer().getLayers(); const n = ls.find((x) => x.rfi === "site:new"), b = ls.find((x) => x.rfi === "site:back"), q = ls.find((x) => x.rfi === "site:quiet"); return n.unfixed && b.unfixed && n.options.fillOpacity === 0 && b.options.fillOpacity === 0 && n.options.dashArray && b.options.dashArray && !q.unfixed && !q.options.dashArray; }), "desktop: zoomed in, untriangulated sites lose the solid dot (hollow dashed ring), the triangulated one keeps it");
  ok(/Why no fix : no pass here reported where along the track the interference came in/.test(txt(await popOf(p, "site:new"))) && /How this fix was made : 12 pass lines from 3 looks \(5, 4, 3 per look\)\. .*95% ellipse came to 14 by 5 km .* cross at only about 18°/.test(txt(await popOf(p, "site:quiet"))), "desktop: pop-up says why a site has no fix, or how its fix was made");
  ok(/no point to show: it can be anywhere in the dashed outline/.test(txt(await popOf(p, "site:new"))) && !/no point to show/.test(txt(await popOf(p, "site:quiet"))), "desktop: pop-up says an untriangulated site has no point");
  const q2 = txt(await popOf(p, "site:quiet"));
  ok(/Not heard lately: switched off, moved, or pointing away\./.test(q2) && !/Hatched/.test(q2), "desktop: a quiet site's pattern line; no hatch note without missing days");
  ok(!/Activity/.test(txt(await popOf(p, "site:new"))), "desktop: a site without a history string shows no strip");
  const tip = await p.evaluate(() => { const l = window.OSAP_RFI.layer().getLayers().find((x) => x.rfi === "site:back"); return l && l.getTooltip().getContent(); });
  ok(/^Active again · Possible emitter · 6 of 9 passes · high confidence · last/.test(tip || ""), "desktop: an active-again marker says so on hover, with its grade: " + tip);
  ok(/Last 30 days: 2 of 3 passes\. Before that: 4 of 6/.test(t) && /Grid 48P US \d\d \d\d ?\./.test(t) && /strips from 2 different orbits cross: within about 9 km/.test(t), "desktop: recent vs before, grid, position from crossing orbits");
  ok((pop.match(/browser\.dataspace\.copernicus\.eu\/\?zoom=9&amp;lat=10\.52&amp;lng=103\.62&amp;datasetId=S1_CDAS_IW_VVVH/g) || []).length === 3 && (pop.match(/sentinel-1-grd\/items\/S1C_IW_GRDH_1SDV_X/g) || []).length === 3 && /descending, orbit 91, IW2/.test(t), "desktop: each pass links its scene and record");
  ok(/not an identification/.test(t) && /near 5\.4 GHz/.test(t) && /Contains modified Copernicus Sentinel data \d{4}/.test(t) && /rfi-v1/.test(t), "desktop: caveat, limit, Copernicus credit, rules");
  t = txt(await popOf(p, "site:new"));
  ok(/New: flagged lately, never in earlier looks/.test(t) && /one orbit only/.test(t) && /up to about 44 km/.test(t), "desktop: a one-orbit site says it lies along the strip");
  ok(k.filter((x) => x === "ellipse").length === 1, "desktop: the triangulated site draws its error ellipse, not an outline: " + k.join(","));
  const mp = await p.evaluate(() => { const l = window.OSAP_RFI.layer().getLayers().find((x) => x.rfi === "site:quiet"); return l && l.getLatLng(); });
  ok(mp && mp.lat === 10.9 && mp.lng === 104.1, "desktop: its marker sits at the fix, not the strip crossing");
  t = txt(await popOf(p, "site:quiet"));
  ok(/Triangulated where 12 passes from 3 look directions cross \(the lines on the map\): within about 14 km along the long axis of the ellipse and 5 km across it \(95 %\)/.test(t) && /Grid 48P [A-Z]{2} \d\d \d\d/.test(t), "desktop: pop-up says how it was placed and how well (" + (t.match(/Triangulated[^.]*\./) || [""])[0] + ")");
  ok(/Checked against 1061 working weather radars in the WMO list \(2026-11-30\): Sentinel-1 can hear only 3 of them, and 2 have a marker within 30 km \(0 by chance\)\. Nearest marker: Weissfluhgipfel 6 km, La Dôle 3 km, Asunción 169 km\./.test(t) &&
    /markers turn up 1\.9 times as often as chance/.test(t), "desktop: the accuracy line comes from the answer-key scorecard (" + (t.match(/Checked against[^.]*\./) || [""])[0] + ")");
  ok(/Known nearby , context only, not an identification: Weather radar Test Radar &lt;b&gt; \(KH\) · 12 km · 5\.430 GHz: inside the band Sentinel-1 hears: a possible source Weather radar Far Radar \(KH\) · 41 km · 5\.625 GHz: outside the band Sentinel-1 hears: unlikely to be this signal Large airport Phnom Penh International Airport \(VDPP\) · 20 km: aircraft radars and beacons use the band Sentinel-1 hears \(5350-5470 MHz is set aside for airborne radars\), so aircraft on the ground or close in are a likely source/.test(t) &&
    /Radars: WMO Radar Database \(WRD\), World Meteorological Organization \(WMO\), CC BY-SA 4\.0\. Airfields: OurAirports\./.test(t), "desktop: known radars and the nearest big airfield are listed as context, with whether Sentinel-1 could hear each, names escaped: " + (t.match(/Known nearby.{0,620}/) || [""])[0]);
  ok(!/Known nearby/.test(txt(await popOf(p, "site:new"))), "desktop: a site with nothing known near shows no Known nearby block");
  // sea-v1
  const ks = await kinds(p);
  ok(ks.filter((x) => x === "sea").length === 1 && ks.filter((x) => x === "seastrip").length === 1, "desktop: radar heard at sea in the last 7 days: one diamond and its strip (the 20-day-old one is not shown): " + ks.filter((x) => /sea/.test(x)).join(","));
  const sp = txt(await popOf(p, "sea"));
  ok(/Radar heard at sea one pass, C band, about 5\.4 GHz/.test(sp) && /S1C ascending, orbit 99, IW2\) flagged a transmitter in its band/.test(sp) && /over open water at least 25 km from land/.test(sp) && /about 17 km along the pass and 78 km across it/.test(sp) && /may have been moving/.test(sp),
    "desktop: sea pop-up says when, which pass, the strip and that it may move: " + sp.slice(0, 260));
  ok(/AIS: no ship position put a ship inside the strip at the time \(2 of the 3 ships that could have been there had a position then, none in it\)\. If a ship carried the transmitter, its AIS was off or not heard there; an aircraft or a platform is also possible\./.test(sp) &&
    /Vessel positions: Open Waters AIS \(openwaters\.io\/ais\/\)/.test(sp) && /not an identification/.test(sp), "desktop: the AIS line is hedged and the Open Waters credit shows");
  ok(/1 heard at sea in the last 7 days \(single passes\)/.test(await p.evaluate(() => document.getElementById("rfi-st").textContent)), "desktop: status counts the sea flags");
  await p.evaluate(() => { const c = document.querySelector('#ml-rfi [data-rfi="sea"]'); c.click(); }); await p.waitForTimeout(300);
  ok(!(await kinds(p)).some((x) => /sea/.test(x)) && JSON.parse(await p.evaluate(() => localStorage.getItem("osap-rfi"))).sea === false, "desktop: the at-sea switch hides them and is remembered");
  await p.evaluate(() => { const c = document.querySelector('#ml-rfi [data-rfi="sea"]'); c.click(); }); await p.waitForTimeout(300);
  // where Sentinel-1 never looked: off by default, then grey outside the looked-at box, clear inside it, remembered
  const covOn = () => p.evaluate(() => { let on = false; window.__asapMap.eachLayer((x) => { if (x.rfi === "cov") on = true; }); return on; });
  ok(!(await covOn()) && await p.evaluate(() => !!document.querySelector('#ml-rfi [data-rfi="cov"]')), "desktop: Shade where Sentinel-1 never looked is offered, off at first");
  await p.evaluate(() => { const c = document.querySelector('#ml-rfi [data-rfi="cov"]'); c.click(); }); await p.waitForTimeout(800);
  ok(await covOn() && JSON.parse(await p.evaluate(() => localStorage.getItem("osap-rfi"))).cov === true && /Not looked at: no Sentinel-1 pass in 90 days/.test(await p.evaluate(() => [...document.querySelectorAll('[data-lg="rfi"]')].map((x) => x.textContent).join(" "))), "desktop: switched on, the shading shows with its legend line and is remembered");
  const px = await p.evaluate(async () => {
    const m = window.__asapMap; m.setView([10, 105], 5, { animate: false }); await new Promise((r) => setTimeout(r, 700));
    const tiles = [...document.querySelectorAll(".leaflet-pane canvas.leaflet-tile")].filter((c) => c.width === 256);
    const at = (la, lo) => { const pt = m.latLngToContainerPoint([la, lo]); for (const c of tiles) { const r = c.getBoundingClientRect(), mr = m.getContainer().getBoundingClientRect(); const x = pt.x + mr.left - r.left, y = pt.y + mr.top - r.top; if (x >= 0 && y >= 0 && x < r.width && y < r.height) return c.getContext("2d").getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3]; } return -1; };
    return { inside: at(10, 105), outside: at(10, 113), n: tiles.length };
  });
  ok(px.inside === 0 && px.outside > 0, "desktop: grey where no pass looked (South China Sea side), clear where passes did " + JSON.stringify(px));
  await p.evaluate(() => { const c = document.querySelector('#ml-rfi [data-rfi="cov"]'); c.click(); }); await p.waitForTimeout(300);
  ok(!(await covOn()), "desktop: switched off, the shading goes");
  const nLines = () => p.evaluate(() => { let n = 0; window.__asapMap.eachLayer((x) => { if (x.rfi === "line") n++; }); return n; });
  await p.evaluate(() => { window.OSAP_RFI.layer().getLayers().find((x) => x.rfi === "site:quiet").openPopup(); }); await p.waitForTimeout(500);
  ok((await nLines()) === 3, "desktop: opening it draws the 3 crossing lines, and they stay while its report shows");
  await p.evaluate(() => { const x = document.querySelector("#rv-pkg .pkghead .x"); if (x) x.click(); else window.__asapMap.closePopup(); }); await p.waitForTimeout(400);
  ok((await nLines()) === 0, "desktop: closing its report removes them");
  // pass by pass: Show the pass lines draws them one look colour each, stepped in time order, with controls on the map to step and play
  await p.evaluate(() => { window.OSAP_RFI.layer().getLayers().find((x) => x.rfi === "site:quiet").openPopup(); }); await p.waitForTimeout(500);
  ok(await p.evaluate(() => /Show the pass lines \(5\)/.test((document.querySelector("[data-rfipl]") || {}).textContent || "")), "desktop: a placed site's report offers Show the pass lines (5)");
  await p.evaluate(() => document.querySelector("[data-rfipl]").click()); await p.waitForTimeout(500);
  const plState = () => p.evaluate(() => window.OSAP_RFI.passLines());
  const plLeg = () => p.evaluate(() => (document.querySelector(".rfiplbar") || {}).textContent || "");
  let ps = await plState(), lg = await plLeg();
  ok(ps && ps.n === 5 && ps.k === 1 && ps.drawn === 1 && /Pass 1 of 5/.test(lg) && /S1C ascending, orbit 99/.test(lg) && /descending, orbit 91 \(2\)/.test(lg) && /not a bearing to a known radar/.test(lg), "desktop: it starts at the first pass, with its time, satellite and look, a colour key per look (" + lg.slice(0, 140) + ")");
  ok(await p.evaluate(() => { const b = window.__asapMap.getBounds(); return b.contains([10.9, 104.1]) && window.__asapMap.getZoom() >= 8; }), "desktop: the map goes to the lines");
  await p.evaluate(() => document.querySelector('[data-rfipl-do="next"]').click()); await p.evaluate(() => document.querySelector('[data-rfipl-do="next"]').click()); await p.waitForTimeout(200);
  ps = await plState();
  ok(ps.k === 3 && ps.drawn === 3 && /Pass 3 of 5/.test(await plLeg()) && /S1D ascending, orbit 12/.test(await plLeg()), "desktop: Next adds the passes one by one (3 of 5 drawn)");
  ok(await p.evaluate(() => { const w = []; window.__asapMap.eachLayer((x) => { if (x.rfi === "pl" && x.getLatLngs) w.push([x.options.weight, x.options.color]); }); return w.length === 3 && w.filter((q) => q[0] === 3).length === 1 && w.filter((q) => q[0] === 1.5).length === 2 && new Set(w.map((q) => q[1])).size === 3; }), "desktop: thin lines, the newest pass shown a little bolder, one colour per look");
  await p.evaluate(() => { const r = document.querySelector("[data-rfipl-k]"); r.value = "5"; r.dispatchEvent(new Event("input", { bubbles: true })); }); await p.waitForTimeout(200);
  ok((await plState()).drawn === 5, "desktop: the slider shows every pass up to the one picked");
  ps = await plState(); lg = await plLeg();
  ok(ps.agree && ps.agree.looks === 3 && ps.agree.of === 3 && ps.agree.km2 > 0 && ps.agree.ang < 40 && /Best agreement \(yellow\): lines from 3 of 3 looks overlap over about \d+ km²/.test(lg) && /cross at only about \d+°/.test(lg) && /its faint band is its error, about 6 km either side/.test(lg), "desktop: best-agreement zone and plain agreement text (" + JSON.stringify(ps.agree) + ")");
  if (OUT) await p.screenshot({ path: OUT + "/rfi-passlines.png" });
  ok(await p.evaluate(() => { const k = {}; window.__asapMap.eachLayer((x) => { if (/^pl/.test(x.rfi || "")) k[x.rfi] = (k[x.rfi] || 0) + 1; }); const P = window.__asapMap; let far = 0; P.eachLayer((x) => { if (x.rfi === "pl" && x.getLatLngs) x.getLatLngs().forEach((q) => { if (P.distance(q, [10.9, 104.1]) > 25500) far++; }); }); return k.plzone === 1 && k.plring === 1 && k.plband === 5 && far === 0; }), "desktop: one zone, the cut circle, a faint band per line, and no line runs past the circle");
  await p.evaluate(() => document.querySelector('[data-rfipl-do="play"]').click()); await p.waitForTimeout(150);
  ps = await plState();
  ok(ps.playing && ps.k === 1, "desktop: Play starts again from the first pass");
  await p.waitForTimeout(5200);
  ps = await plState();
  ok(!ps.playing && ps.k === 5 && ps.drawn === 5, "desktop: Play steps through every pass and stops on the last");
  await p.evaluate(() => document.querySelector('[data-rfipl-do="hide"]').click()); await p.waitForTimeout(200);
  ok((await plState()) === null && (await plLeg()) === "" && !(await p.evaluate(() => { let n = 0; window.__asapMap.eachLayer((x) => { if (x.rfi === "pl") n++; }); return n; })), "desktop: Hide removes the lines and the controls");
  // the area check: nothing asked of OpenStreetMap before a tap; then radar structures within the ellipse, listed and drawn
  ok(!got.some((x) => /overpass/.test(x)), "desktop: the area check fetches nothing before a tap");
  t = txt(await popOf(p, "site:quiet"));
  ok(/Check the area within about 14 km/.test(t) && /before the first flag/.test(t) && /radar vehicle is a pixel or two/.test(t), "desktop: pop-up offers the area check with its radius and the 10 m limit");
  const s2 = (await popOf(p, "site:quiet")).match(/datasetId=S2_L2A_CDAS&amp;fromTime=(\d{4}-\d\d-\d\d)/g) || [];
  ok(s2.length === 2, "desktop: two Sentinel-2 links (before the first flag, last 30 days)");
  await p.evaluate(() => { window.OSAP_RFI.layer().getLayers().find((x) => x.rfi === "site:quiet").openPopup(); }); await p.waitForTimeout(500);
  await p.click("#rv-pkg [data-rfiscan]"); await p.waitForTimeout(1500);
  const out = await p.evaluate(() => (document.querySelector("#rv-pkg .rfiscanout") || {}).textContent || "");
  ok(/2 mapped within 14 km, nearest first/.test(out) && /Radome · Dome A · 4 km/.test(out) && /Radar tower · 16 km/.test(out) && /never an identification/.test(out) && /OpenStreetMap contributors/.test(out), "desktop: two mapped structures, nearest first, the dome counted once, hedged and credited (" + out.slice(0, 160) + ")");
  ok(got.includes("overpass-1") && got.includes("overpass-mailru") && got.includes("overpass-2") && got.indexOf("overpass-2") > got.indexOf("overpass-mailru") && /around%3A14000%2C10\.9000%2C104\.1000/.test(got.q || "") && /timeout%3A40/.test(got.q || ""),
    "desktop: the first two servers are asked together; busy (429) and an HTML error page both fall through to the next mirror; the query is round the fix, 14 km, 40 s server limit");
  ok((await p.evaluate(() => { let n = 0; window.__asapMap.eachLayer((x) => { if (x.rfi === "scan") n++; }); return n; })) === 2, "desktop: both drawn on the map");
  await p.click("#rv-pkg [data-rfisat]"); await p.waitForTimeout(800);
  ok(await p.evaluate(() => { let ring = 0; window.__asapMap.eachLayer((x) => { if (x instanceof L.Circle && x.options.dashArray === "6 6") ring = Math.round(x.getRadius()); }); const c = window.__asapMap.getCenter();
    return window.OSAP_BASEMAP.get() === "sat" && window.__asapMap.getZoom() >= 12 && ring === 14000 && Math.abs(c.lat - 10.9) < 0.01 && Math.abs(c.lng - 104.1) < 0.01; }), "desktop: Aerial photos here switches to the Satellite map, centred on the fix, with the 14 km search ring");
  await p.evaluate(() => { window.OSAP_BASEMAP.set("grey"); const x = document.querySelector("#rv-pkg .pkghead .x"); if (x) x.click(); window.__asapMap.setView([10.5, 103.6], 7, { animate: false }); }); await p.waitForTimeout(500);
  await p.selectOption("#rfi-show", "change"); await p.waitForTimeout(300);
  let k2 = await kinds(p);
  ok(k2.includes("site:new") && k2.includes("site:quiet") && k2.includes("site:back") && /Showing 3 of them/.test(await p.evaluate(() => document.getElementById("rfi-st").textContent)), "desktop: Show only changes (new, active again, quiet lately): " + k2.join(","));
  await p.selectOption("#rfi-show", "half"); await p.waitForTimeout(300);
  k2 = await kinds(p);
  ok(k2.includes("site:back") && !k2.includes("site:new"), "desktop: Show flagged on half or more (6 of 9 yes, 3 of 8 no): " + k2.join(","));
  await p.selectOption("#rfi-show", "mod"); await p.waitForTimeout(300);
  k2 = await kinds(p);
  ok(k2.includes("site:back") && k2.includes("site:quiet") && !k2.includes("site:new") && /Showing 2 of them/.test(await p.evaluate(() => document.getElementById("rfi-st").textContent)), "desktop: Show moderate or high confidence hides the low one: " + k2.join(","));
  await p.selectOption("#rfi-show", "high"); await p.waitForTimeout(300);
  k2 = await kinds(p);
  ok(k2.filter((x) => /^site:/.test(x)).join() === "site:back" && JSON.parse(await p.evaluate(() => localStorage.getItem("osap-rfi"))).show === "high", "desktop: Show high confidence only, remembered: " + k2.join(","));
  await p.selectOption("#rfi-show", "all"); await p.waitForTimeout(300);
  await p.uncheck('#ml-rfi input[data-rfi="on"]'); await p.waitForTimeout(300);
  ok(!(await p.evaluate(() => window.__asapMap.hasLayer(window.OSAP_RFI.layer()))), "desktop: switching off removes the layer");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, { down: true });
  await om(p); await p.check('#ml-rfi input[data-rfi="on"]'); await p.waitForTimeout(1200);
  const st = await p.evaluate(() => document.getElementById("rfi-st").textContent);
  ok(/Could not load the file \(not published yet\)/.test(st), "down: says it could not load: " + st);
  ok(errors.length === 0, "down: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await om(p); await p.waitForTimeout(400);
  await p.evaluate(() => document.getElementById("ml-rfi").scrollIntoView());
  ok(await shown(p, '#ml-rfi input[data-rfi="on"]'), "phone: switch reachable in Overlays");
  if (OUT) await p.screenshot({ path: OUT + "/rfi-phone-panel.png" });
  await p.check('#ml-rfi input[data-rfi="on"]'); await p.waitForTimeout(1500);
  await p.evaluate(() => { window.__asapMap.setView([10.5, 103.6], 7, { animate: false }); }); await p.waitForTimeout(600);
  ok((await kinds(p)).length === 8, "phone: drawn (3 markers, 2 outlines, 1 ellipse, 1 sea flag and its strip)");
  await p.evaluate(() => { const ov = document.querySelector(".atk-sheet .atk-x, [data-atk-close], [data-om=x]"); if (ov) ov.click(); });
  await p.evaluate(() => { const l = window.OSAP_RFI.layer().getLayers().find((x) => x.rfi === "site:back"); window.__asapMap.setView(l.getLatLng(), 9, { animate: false }); l.openPopup(); }); await p.waitForTimeout(800);
  if (OUT) await p.screenshot({ path: OUT + "/rfi-phone.png" });
  ok(await p.evaluate(() => { const tb = document.querySelector(".rfipop .rfil"); if (!tb) return false; const r = tb.getBoundingClientRect(); return r.right <= innerWidth + 1 && r.width > 200; }), "phone: the passes list fits the screen");
  // Aerial photos here on a phone: the report sheet covered the map, so the switch happened unseen (owner, 3 Dec 2026)
  await p.evaluate(() => { window.__asapMap.setView([10.5, 103.6], 7, { animate: false }); document.querySelector(".rfipop [data-rfisat]").click(); }); await p.waitForTimeout(900);
  const aer = await p.evaluate(() => { const sheet = [...document.querySelectorAll(".pkgsheet")].some((x) => { const r = x.getBoundingClientRect(), cs = getComputedStyle(x); return !x.hidden && cs.display !== "none" && cs.visibility !== "hidden" && r.height > 200 && r.top < innerHeight * 0.6; });
    const m = window.__asapMap.getContainer().getBoundingClientRect(); return { sat: window.OSAP_BASEMAP.get() === "sat", z: window.__asapMap.getZoom(), sheet, mapH: Math.round(m.height) }; });
  if (OUT) await p.screenshot({ path: OUT + "/rfi-phone-aerial.png" });
  ok(aer.sat && aer.z >= 12 && !aer.sheet && aer.mapH > 300, "phone: Aerial photos here closes the report and shows the Satellite map zoomed in " + JSON.stringify(aer));
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p } = await open({ viewport: { width: 1360, height: 860 } });
  await p.evaluate(() => window.OSAP_RFI.set(true)); await p.waitForTimeout(1500);
  await p.evaluate(() => { const l = window.OSAP_RFI.layer().getLayers().find((x) => x.rfi === "site:back"); window.__asapMap.setView(l.getLatLng(), 9, { animate: false }); l.openPopup(); }); await p.waitForTimeout(800);
  if (OUT) await p.screenshot({ path: OUT + "/rfi-desktop.png" });
  await ctx.close();
}
{
  // Watch alerts: no overlay and no watch, no request; with a watch on this area, the new site is an Infrastructure observation
  // that an area watch round it matches and one elsewhere does not
  const a = await open({ viewport: { width: 1360, height: 860 } }, { hash: "#kh/timeline" });
  await a.p.waitForTimeout(3500);
  const cc = await a.p.evaluate(() => window.OSAP_WATCH && window.OSAP_WATCH.country);
  ok(!a.got.includes("rfi-new.json") && (await a.p.evaluate(() => window.TSAP.records.filter((r) => r.rfi).length)) === 0, "alerts: no overlay and no watch, rfi-new.json is not read");
  await a.ctx.close();
  const sq = (la, lo, d) => [[la - d, lo - d], [la - d, lo + d], [la + d, lo + d], [la + d, lo - d]];
  const init = new Function("try { localStorage.setItem('asap-watches', JSON.stringify([{ id: 'w-rfi', cc: " + JSON.stringify(cc) + ", name: 'Phnom Penh', on: true, area: " + JSON.stringify(sq(11.56, 104.92, 0.3)) + " }])); } catch (e) {}");
  const w = await open({ viewport: { width: 1360, height: 860 } }, { init, hash: "#kh/timeline" });
  await w.p.waitForFunction(() => window.TSAP.records.some((r) => r.rfi), null, { timeout: 30000 }).catch(() => {});
  const rec = await w.p.evaluate(() => { const r = window.TSAP.records.find((x) => x.rfi && /^New/.test(x.title)); return r && { layer: r.layer, type: r.type, title: r.title, detail: r.detail, ts: r.ts, url: r.url, src: r.src && r.src.name, lat: r.lat, sev: r.sev }; });
  ok(w.got.includes("rfi-new.json") && rec && rec.layer === "infra" && rec.type === "observation" && rec.sev === 1, "alerts: with a watch here, the new site is an Infrastructure observation " + JSON.stringify(rec && { layer: rec.layer, type: rec.type, title: rec.title }));
  ok(rec && /^New possible radar emitter near grid \S/.test(rec.title) && /not an identification/.test(rec.detail) && /5\.38 to 5\.43 GHz/.test(rec.detail) && /4 of 6 passes/.test(rec.detail), "alerts: hedged title and text, the band limit, passes flagged of passes that listened");
  ok(rec && rec.ts === new Date(NOW - 2 * DAY).toISOString().slice(0, 16) && /sentinel-1-grd\/items\/S1C_IW_GRDH_1SDV_NEW$/.test(rec.url) && /Sentinel-1/.test(rec.src), "alerts: dated at since, linked to that pass's record, Sentinel-1 source");
  const hit = await w.p.evaluate((a) => window.OSAP_WATCH.matches({ area: a }).filter((m) => m.layer === "infra" && /radar emitter/.test(m.t)).length, sq(11.56, 104.92, 0.3));
  const miss = await w.p.evaluate((a) => window.OSAP_WATCH.matches({ area: a }).filter((m) => /radar emitter/.test(m.t)).length, sq(13.36, 103.86, 0.3));
  const lay = await w.p.evaluate(() => window.OSAP_WATCH.matches({ layers: ["infra"] }).filter((m) => /radar emitter/.test(m.t)).length);
  const bk = await w.p.evaluate(() => { const r = window.TSAP.records.find((x) => x.rfi && /active again/.test(x.title)); return r && { title: r.title, detail: r.detail, ts: r.ts, url: r.url }; });
  ok(bk && /^Possible radar emitter active again near grid \S/.test(bk.title) && /again from \d{4}-\d\d-\d\d, after 40 days in which 5 passes listened and heard nothing/.test(bk.detail) && /missed for a while/.test(bk.detail) && /not an identification/.test(bk.detail) &&
    bk.ts === new Date(NOW - 5 * DAY).toISOString().slice(0, 16) && /S1C_IW_GRDH_1SDV_BACK$/.test(bk.url), "alerts: a site active again is its own alert, dated at the switch-on, hedged " + JSON.stringify(bk && bk.title));
  const wa = await w.p.evaluate(() => { const r = window.TSAP.records.find((x) => x.rfi && /^Watch:/.test(x.title)); return r && { title: r.title, detail: r.detail, ts: r.ts, url: r.url }; });
  ok(wa && /^Watch: possible radar emitter flagged again \(Thailand-Cambodia border\) near grid \S/.test(wa.title) && /on 3 different days, on 3 of 9 passes that listened/.test(wa.detail) && /not an identification/.test(wa.detail) &&
    wa.ts === new Date(NOW - 3 * DAY).toISOString().slice(0, 16) && /S1C_IW_GRDH_1SDV_WATCH$/.test(wa.url), "alerts: a standing-watch alert, hedged, dated at the latest flagged pass " + JSON.stringify(wa && wa.title));
  ok(hit === 3 && miss === 0 && lay === 3, "alerts: an area watch round them matches all three, one elsewhere does not, an Infrastructure watch does " + JSON.stringify({ hit, miss, lay }));
  ok(w.errors.length === 0, "alerts: no page errors " + w.errors.join(" | "));
  await w.ctx.close();
}
{
  // nisar-v1: L-band squares from NISAR, their pop-up, the status line, and the switch
  const n = await open({ viewport: { width: 1360, height: 860 } }, { nisar: true });
  await om(n.p); await n.p.waitForTimeout(300);
  await n.p.evaluate(() => { window.__asapMap.setView([10.6, 103.6], 7, { animate: false }); }); await n.p.waitForTimeout(300);
  await n.p.check('#ml-rfi input[data-rfi="on"]'); await n.p.waitForTimeout(1800);
  const k = await kinds(n.p);
  ok(n.got.includes("nisar.json") && k.filter((x) => x === "lband").length === 1 && k.filter((x) => x === "lbarea").length === 1, "L band: one square and its dotted circle at zoom 7 " + JSON.stringify(k));
  const lp = txt(await popOf(n.p, "lband"));
  ok(/Possible L-band emitter L band, about 1\.24 and 1\.29 GHz/.test(lp) && /on 5 of 7 passes that looked, on 5 days/.test(lp) && /Placed to about 12 km/.test(lp) && /not a bearing/.test(lp) &&
    /found again on even days 37% of the time, against 12% by chance/.test(lp) && /not an identification/.test(lp) && /NISAR data \(NASA\/ISRO\)/.test(lp), "L band: pop-up gives band, passes, placement, the check and the caveat: " + lp.slice(0, 200));
  // lgr-v2: the grade and its own held-out check
  ok(/Stronger : heard on 5 days \(5 or more\)\. Checked: stronger sites from odd days were found again on even days 40% of the time, against 13% by chance/.test(lp), "L band: stronger grade with its held-out check: " + lp.slice(0, 260));
  ok(/Aviation beacon nearby : VOR-DME PNH, 6 km \(replies on 1168 MHz\)\. These beacons transmit just below NISAR's band and are a likely source: 96 L-band sites sit within 15 km of one, against 57\.5 by chance/.test(txt(lp)), "L band: a nearby DME/TACAN beacon is named as a likely source, with the count against chance");
  // lb-tools-v1: the area tools a C-band site has, on the L-band circle, with why there is no fix
  const lh = await popOf(n.p, "lband"), has = await n.p.evaluate(() => ({ rc: !!window.OSAP_RADARCOV, rs: !!window.OSAP_RADARSITE }));
  ok(/Why no fix ?: NISAR does not give pass lines that cross/.test(lp) && /Check the area within about 12 km/.test(lp) && /data-rfiscan="n1"/.test(lh) && /data-rfisat="n1"/.test(lh) &&
    (!has.rc || /data-radarcov="10\.7,103\.5,12"/.test(lh)) && (!has.rs || /data-radarsite="10\.7,103\.5,12"/.test(lh)), "L band: why no fix, Check the area, coverage and terrain search on its circle " + JSON.stringify(has));
  // lcov-v1: the shading switch also marks where NISAR looked too little, with its own legend line
  await n.p.evaluate(() => { document.querySelector('#ml-rfi [data-rfi="cov"]').click(); }); await n.p.waitForTimeout(600);
  const lg = await n.p.evaluate(() => [...document.querySelectorAll('[data-lg="rfi"]')].map((x) => x.textContent).join(" "));
  ok(/L band: fewer than 6 NISAR passes so far, too few to judge/.test(lg) && (await kinds(n.p)).length >= 0 && await n.p.evaluate(() => { let on = false; window.__asapMap.eachLayer((x) => { if (x.rfi === "cov") on = true; }); return on; }), "L band: thin-coverage hatch and legend line with the shading on: " + lg.slice(0, 160));
  await n.p.evaluate(() => { document.querySelector('#ml-rfi [data-rfi="cov"]').click(); }); await n.p.waitForTimeout(300);
  const stt = await n.p.evaluate(() => document.getElementById("rfi-st").textContent);
  ok(/L band \(NISAR\): 1 possible emitter from 1,830 passes, still filling 48 days\./.test(stt), "L band: status line counts them " + stt.slice(-120));
  // bands-v1: the band picker; L only hides C-band sites and keeps the L squares, C only hides the L squares; remembered
  await n.p.selectOption("#rfi-band", "l"); await n.p.waitForTimeout(300);
  const kl = await kinds(n.p);
  ok(kl.includes("lband") && !kl.some((x) => /^site:/.test(x)) && JSON.parse(await n.p.evaluate(() => localStorage.getItem("osap-rfi"))).band === "l", "bands: L only shows the L squares, no C-band sites " + JSON.stringify(kl));
  await n.p.selectOption("#rfi-band", "c"); await n.p.waitForTimeout(300);
  ok(!(await kinds(n.p)).some((x) => /lb/.test(x)) && JSON.parse(await n.p.evaluate(() => localStorage.getItem("osap-rfi"))).lb === false, "L band: C only hides them and is remembered");
  ok(n.errors.length === 0, "L band: no page errors " + n.errors.join(" | "));
  await n.ctx.close();
}
{
  // wz-v1: inside the war zone a coarse ring, the pop-up says why, and none of the pinpointing tools (here or in the terrain tools)
  const z = await open({ viewport: { width: 1360, height: 860 } }, { wz: true });
  await om(z.p); await z.p.waitForTimeout(300);
  await z.p.evaluate(() => { window.__asapMap.setView([49.9, 36.6], 7, { animate: false }); }); await z.p.waitForTimeout(300);
  await z.p.check('#ml-rfi input[data-rfi="on"]'); await z.p.waitForTimeout(1800);
  const k = await kinds(z.p);
  ok(k.filter((x) => x === "wzring").length === 1 && k.includes("site:recurring"), "war zone: one coarse ring at zoom 7 " + JSON.stringify(k));
  const zp = await z.p.evaluate(() => { const l = window.OSAP_RFI.layer().getLayers().find((x) => x.site === "rfi-wz-ua-49.875_36.625"); const c = l.getPopup().getContent(); return { pop: typeof c === "function" ? c(l) : c, tip: l.getTooltip().getContent() }; });
  const zt = txt(zp.pop);
  ok(/Inside an active war zone \(Ukraine and the Russian border regions\)\. Shown as it was on/.test(zt) && /30 days late, as a ring of 31 km round a grid point/.test(zt) && /not target lists/.test(zt) && /somewhere within about 31 km/.test(zt), "war zone: the pop-up says why: " + zt.slice(0, 260));
  ok(!/data-radarsite|data-radarcov|data-rfipl|data-rfiscan|data-rfisat/.test(zp.pop) && !/Flagged passes/.test(zt) && /war zone, as of/.test(zp.tip), "war zone: no terrain search, coverage, pass lines, area check or pass list; tooltip says war zone");
  const rs = await z.p.evaluate(async () => { if (!window.OSAP_RADARSITE) return null; const r = await window.OSAP_RADARSITE.best(49.9, 36.6); const st = window.OSAP_RADARSITE.state(); const n = await window.OSAP_RADARSITE.narrow({ la: 49.9, lo: 36.6, r: 31 }); return { r, n, err: st.err, out: !!window.OSAP_RADARSITE.warZoneAt(13.7, 100.5) }; });
  ok(rs && rs.r === null && rs.n === null && /Not offered inside an active war zone/.test(rs.err) && rs.out === false, "war zone: best spots and narrow the search refuse inside it, not outside: " + JSON.stringify(rs));
  ok(z.errors.length === 0, "war zone: no page errors " + z.errors.join(" | "));
  await z.ctx.close();
}
// the switch lasts for this visit only (owner 2026-12-07: a fresh open landed with the radar emitters already on): a reload in the
// same tab (as a country change does) keeps it on; a fresh open (a new tab, no sessionStorage) starts with it off, settings kept
{
  const o = await open({ viewport: { width: 1360, height: 860 } });
  await om(o.p); await o.p.waitForTimeout(400);
  await o.p.check('#ml-rfi input[data-rfi="on"]'); await o.p.waitForTimeout(800);
  await o.p.evaluate(() => { const v = JSON.parse(localStorage.getItem("osap-rfi")); v.show = "high"; localStorage.setItem("osap-rfi", JSON.stringify(v)); });
  await o.p.reload({ waitUntil: "domcontentloaded" });
  await o.p.waitForFunction(() => window.OSAP_RFI, null, { timeout: 90000 }); await o.p.waitForTimeout(800);
  ok(await o.p.evaluate(() => window.OSAP_RFI.on()), "visit: a reload in the same tab keeps the layer on");
  const p2 = await o.ctx.newPage(); p2.on("pageerror", (e) => o.errors.push(e.message));
  await p2.goto(base, { waitUntil: "domcontentloaded" });
  await p2.waitForFunction(() => window.OSAP_RFI, null, { timeout: 90000 }); await p2.waitForTimeout(800);
  const s2 = await p2.evaluate(() => ({ on: window.OSAP_RFI.on(), show: JSON.parse(localStorage.getItem("osap-rfi")).show }));
  ok(s2.on === false && s2.show === "high", "fresh open: the layer starts off, its settings are kept " + JSON.stringify(s2));
  ok(o.errors.length === 0, "visit: no page errors " + o.errors.join(" | "));
  await o.ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
