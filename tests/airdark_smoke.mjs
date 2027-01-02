// Headless check of aircraft gone quiet mid-flight (rules airdark-v3, tools/airdark_lib.mjs): in Map overlays > Live aircraft,
// "Aircraft gone quiet mid-flight" is off and fetches nothing until switched on; on, it reads dark.json (fixture, as on the
// live-air branch), counts the events, draws the hot-spot boxes, a marker per event with its flight and a dashed line, lists
// them, a row takes the map there and opens its pop-up (or the Details panel the page moves pop-ups into) that gives the gap, the caveats and no registration; works on a phone.
// The pop-up shows a picture of the aircraft's type, said to be the type; only the type is asked for, never the aircraft.
// Run from the repo root: node tests/airdark_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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

const nowS = Math.round(Date.now() / 1000);
const DARK = { schema: "osap-airdark/1", rules: "airdark-v3", built: new Date((nowS - 60) * 1000).toISOString(),
  boxes: [{ id: "gulf", name: "Persian Gulf, Iraq and Iran", bbox: [43, 23, 63, 38] }, { id: "baltic", name: "Baltic Sea and Kaliningrad", bbox: [12, 53.5, 30, 60.5] }],
  thresholds: {}, reasons: ["transponder switched off or set to stop broadcasting position", "transponder failure"],
  sources: [{ id: "fi", name: "adsb.fi", site: "https://adsb.fi/", licence: "adsb.fi open data terms", nc: true, track: "https://globe.adsb.fi/?icao={hex}" }],
  watching: 3,
  events: [
    { k: "quiet", hex: "73a001", cs: "IRA123", type: "B738", desc: null, mil: false, lat: 32.0, lon: 52.5, alt: 30000, gs: 420, trk: 90, sqk: "1000", last_t: nowS - 1500, t: nowS - 900,
      box: "gulf", field_nm: 80, misses: 4, dr: [32.0, 55.4], trail: [[nowS - 2700, 32, 51.5, 30000], [nowS - 2100, 32, 52, 30000], [nowS - 1500, 32, 52.5, 30000]], src: 0,
      dep: ["OIII", "Mehrabad International Airport", 2, nowS - 5400], chk: { t: nowS - 600, src: 0, state: "no_position", alt: 31000, nac_p: 0 }, dr_heard: false,
      assess: { v: "airdark-assess-v1", status: "proposed", grade: "Low", quiet_min: 25, extras: [], tests: { cov: ["fail", "only 1 other aircraft at or below its height heard: a receiver gap"], still: ["fail", "still transmitting without a position"], back: ["unknown", "not heard again yet"] },
        area: { kind: "fan", poly: [[32, 52.5], [33, 55], [32, 55.4], [31, 55]], radius_nm: 180, deg: 30, k: 1.05 } } },
    { k: "quiet", hex: "48c0de", cs: "LOT7", type: "E195", mil: false, lat: 55.5, lon: 19.5, alt: 34000, gs: 440, trk: 45, last_t: nowS - 7200, t: nowS - 6600,
      box: "baltic", field_nm: 40, misses: 3, dr: [56.2, 21.0], trail: [[nowS - 8400, 55, 18.5, 34000], [nowS - 7200, 55.5, 19.5, 34000]], src: 0,
      back: { t: nowS - 5400, lat: 56.4, lon: 21.6, alt: 33000, gap_min: 30, nm: 85 },
      assess: { v: "airdark-assess-v1", status: "proposed", grade: "High", quiet_min: 30, extras: ["call sign changed (LOT7 to LOT9)"], tests: { cov: ["pass", "4 and 3 other aircraft at or below its height heard"], back: ["pass", "heard again 85 nm on after 30 min: it kept flying"] },
        area: { kind: "corridor", poly: [[55.5, 19.5], [56.3, 20.2], [56.4, 21.6], [55.6, 20.9]], half_width_nm: 30, length_nm: 98, k: 1.05, likely_poly: [[55.5, 19.5], [56.0, 20.4], [56.4, 21.6], [55.9, 20.7]], likely_half_nm: 8 } } },
  ],
  cells: [[32, 52, 6, 1], [32, 55, 0, 0], [33, 55, 1, 0], [55, 19, 4, 1]] };
const HIST = { schema: "osap-airdark-history/1", rules: "airdark-v3", days: 7, events: { "73a001-1": DARK.events[0], "48c0de-1": DARK.events[1] }, sweeps: [[nowS - 300, 49, 900, 3, 1, 2], [nowS, 49, 910, 3, 1, 2]] };
let fetched = 0;
const picAsked = [], png = await readFile(join(root, "assets/logo-mark.png"));
const TYPEPIC = (t) => ({ found: true, basis: "type", id: t, name: "Boeing 737-800", thumb: "https://thumb.wikimedia.org/wikipedia/commons/thumb/0/02/T.jpg/960px-T.jpg", w: 640, h: 427, page: "https://commons.wikimedia.org/wiki/File:T.jpg",
  title: "T.jpg", author: "Type Photographer", licence: "CC BY 2.0", licenceUrl: "https://creativecommons.org/licenses/by/2.0", date: "2019" });
// planted case result (tools/airdark_proof.mjs): the desktop run gets one that fired, the phone run one that did not
const PROOF_OK = { schema: "osap-airdark-proof/1", rules: "airdark-v3", ran: "2026-12-16T03:01:00.000Z", ok: true, last_ok: "2026-12-16T03:01:00.000Z" };
const PROOF_RED = { ...PROOF_OK, ok: false, ran: "2026-12-17T03:01:00.000Z", why: "the rule did not flag the recorded flight" };
let PROOF = PROOF_OK;
async function open(opts, on, theme) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  const errors = [];
  await ctx.route(/live-air\/dark-proof\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PROOF) }));
  await ctx.route(/live-air\/dark\.json/, (r) => { fetched++; r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(DARK) }); });
  await ctx.route(/live-air\/dark-history\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HIST) }));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)(?!raw\.githubusercontent\.com\/.*\/live-air\/dark\.json)/, (r) => r.abort());
  await ctx.route(/thumb\.wikimedia\.org/, (r) => r.fulfill({ status: 200, contentType: "image/png", body: png }));
  await ctx.route(/\/api\/craft-photo\?/, (r) => { const u = new URL(r.request().url()); picAsked.push(u.search); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(TYPEPIC(u.searchParams.get("type"))) }); });
  await ctx.addInitScript(([on, theme]) => { try { localStorage.setItem("osap-home", "map"); if (theme) localStorage.setItem("tfw-theme", theme); if (on) localStorage.setItem("osap-airdark", JSON.stringify({ on: true })); } catch (e) {} }, [on, theme || ""]);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_AIRDARK && document.getElementById("ml-airdark"), null, { timeout: 60000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}
const layers = (p) => p.evaluate(() => { const c = {}; const g = window.OSAP_AIRDARK.layer(); if (g && window.__asapMap.hasLayer(g)) g.eachLayer((l) => { c[l.ad] = (c[l.ad] || 0) + 1; }); return c; });

// off by default: nothing fetched, nothing drawn
{
  fetched = 0;
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, false);
  ok(fetched === 0 && !(await p.evaluate(() => window.OSAP_AIRDARK.on())), "off by default: dark.json not fetched");
  await p.evaluate(() => window.OSAP_ATAK.overlays("overlays")); await p.waitForTimeout(600);
  await p.evaluate(() => { const c = document.querySelector('#ml-airdark [data-airdark="on"]'); c.click(); }); await p.waitForTimeout(1200);
  ok(fetched === 1 && (await p.evaluate(() => window.OSAP_AIRDARK.on() && JSON.parse(localStorage.getItem("osap-airdark")).on === true)), "switching on loads the file and is remembered");
  ok(errors.length === 0, "off/on: no page errors " + errors.join(" | "));
  await ctx.close();
}
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  PROOF = name === "phone" ? PROOF_RED : PROOF_OK;
  const { ctx, p, errors } = await open(opts, true);
  await p.evaluate(() => window.OSAP_ATAK.overlays("overlays")); await p.waitForTimeout(1000);
  const st = await p.evaluate(() => document.getElementById("ad-st").textContent);
  const pf = await p.evaluate(() => document.getElementById("ad-proof").textContent);
  ok(name === "phone" ? /did not fire/.test(pf) && /broken rule/.test(pf) && /Last proved able to fire on/.test(pf) && /16 Dec/.test(pf)
    : /^Last proved able to fire on .*16 Dec/.test(pf) && !/did not fire/.test(pf) && /goes red/.test(pf), name + ": planted case line: " + pf.slice(0, 140));
  ok(/1<\/b>|\b1 gone quiet/.test(st) && /1 heard again/.test(st) && /3 being watched/.test(st) && !/Stale/.test(st), name + ": status counts the events: " + st);
  const c = await layers(p);
  ok(c.box === 2 && c.quiet === 1 && c.back === 1 && c.trail === 2 && c.dr === 1 && c.gap === 1 && c["gap-cell"] === 2 && c.area === 2 && c["area-likely"] === 1, name + ": boxes, markers, flights and dashed lines drawn " + JSON.stringify(c));
  const rows = await p.evaluate(() => [...document.querySelectorAll("#ad-list [data-adgo]")].map((b) => b.textContent));
  ok(rows.length === 2 && /Quiet since/.test(rows[0]) && /IRA123/.test(rows[0]) && /now in a receiver gap/.test(rows[0]) && /Back after 30 min/.test(rows[1]) && /LOT7/.test(rows[1]), name + ": list: " + JSON.stringify(rows));
  if (name === "phone") {
    const b = await p.evaluate(() => { const e = document.querySelector("#ad-list [data-adgo]"), r = e.getBoundingClientRect(); return { h: r.height, inside: r.right <= innerWidth + 1 }; });
    ok(b.h >= 44 && b.inside, "phone: rows tappable and inside the screen " + JSON.stringify(b));
  }
  await p.evaluate(() => window.__asapMap.setView([0, 0], 3, { animate: false }));
  await p.evaluate(() => document.querySelector('#ad-list [data-adhex="73a001"]').click()); await p.waitForTimeout(700);
  ok(await p.evaluate(() => { const c = window.__asapMap.getCenter(); return Math.abs(c.lat - 32) < 0.3 && Math.abs(c.lng - 52.5) < 0.3; }), name + ": a row takes the map there");
  const pop = await p.evaluate(() => { const e = document.querySelector(".leaflet-popup .adpop, #rv-pkg .adpop"); return e ? e.textContent.replace(/\s+/g, " ") : ""; });
  ok(/Gone quiet mid-flight: IRA123/.test(pop) && /Not heard for 25 min by 4 sweeps/.test(pop) && /dead reckoning/.test(pop) && /not proof|None of them is proof/.test(pop) && /Track on adsb\.fi/.test(pop) && /airdark-v3/.test(pop) && /Still transmitting, no position/.test(pop) && /Left from/.test(pop) && /Mehrabad/.test(pop) && /80 nm from the nearest airfield/.test(pop) && /receiver gap/.test(pop), name + ": pop-up gives the gap, the guess and the caveats (" + pop.slice(0, 160) + ")");
  ok(!/registration/i.test(pop.replace(/Registrations are not shown/i, "")), name + ": no registration in the pop-up");
  const pic = await p.evaluate(() => { const f = document.querySelector(".leaflet-popup .adpop .trpicf, #rv-pkg .adpop .trpicf"), i = f && f.querySelector("img"); return f ? { w: i.naturalWidth, cap: f.textContent } : null; });
  ok(pic && pic.w > 0 && /Same type, not this aircraft: Boeing 737-800/.test(pic.cap) && /Type Photographer/.test(pic.cap), name + ": a picture of the type, said to be the type " + JSON.stringify(pic));
  ok(picAsked.length > 0 && picAsked.every((q) => /^\?type=[A-Z0-9]{2,4}$/.test(q)), name + ": only the type is asked for, never the aircraft " + JSON.stringify(picAsked));
  ok(/Proposed grade Low/.test(pop) && /A proposal only/.test(pop) && /A receiver gap: fits/.test(pop) && /only its position lost \(GPS\): fits/.test(pop) && /within 180 nm of its last position/.test(pop), name + ": pop-up gives the proposed grade, each explanation tested and the area");
  ok(rows[0] && /proposed Low/.test(rows[0]) && /proposed High/.test(rows[1]), name + ": list shows each proposed grade");
  if (name === "desktop") {
    // owner deep-dive export: one JSON with the latest file and the seven-day history, made and saved in the browser
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 15000 }), p.evaluate(() => document.querySelector("#ml-airdark [data-adexport]").click())]);
    const txt = await (await import("node:fs/promises")).readFile(await dl.path(), "utf8"), j = JSON.parse(txt);
    ok(/^osap-airdark-export-\d{8}-\d{4}Z\.json$/.test(dl.suggestedFilename()) && j.schema === "osap-airdark-export/1" && j.latest.rules === "airdark-v3" && j.history.sweeps.length === 2 && Object.keys(j.history.events).length === 2, name + ": export saves the latest file and the history " + dl.suggestedFilename());
    ok(/2 flags, 2 sweeps/.test(await p.evaluate(() => document.getElementById("ad-exst").textContent)), name + ": export says what it saved");
  }
  if (OUT) await p.screenshot({ path: OUT + "/airdark-" + name + ".png" });
  await p.evaluate(() => window.OSAP_AIRDARK.set(false)); await p.waitForTimeout(300);
  ok(Object.keys(await layers(p)).length === 0, name + ": switching off clears the map");
  ok(errors.length === 0, name + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
// readable in every theme: list rows and the pop-up title are text-on-surface, not marker colours on white (dark mode had
// near-white text on a #fff row, and the purple title read at about 2:1 on the dark panel)
for (const theme of ["light", "grey", "dark"]) {
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, true, theme);
  await p.evaluate(() => window.OSAP_ATAK.overlays("overlays")); await p.waitForTimeout(1000);
  await p.evaluate(() => document.querySelector('#ad-list [data-adhex="48c0de"]').click()); await p.waitForTimeout(700);
  const r = await p.evaluate(() => {
    const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || (c.length === 4 && c[3] > 0.9)) return c; } return [255, 255, 255]; };
    const ratio = (el) => { const a = lum(rgb(getComputedStyle(el).color)), b = lum(bgOf(el)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
    const row = document.querySelector("#ad-list [data-adgo]"), h = document.querySelector(".leaflet-popup .adpop .adh, #rv-pkg .adpop .adh");
    return { row: row ? +ratio(row).toFixed(2) : 0, title: h ? +ratio(h).toFixed(2) : 0 };
  });
  ok(r.row >= 4.5 && r.title >= 4.5, theme + ": list rows and pop-up title read at 4.5:1 or better " + JSON.stringify(r));
  ok(errors.length === 0, theme + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
