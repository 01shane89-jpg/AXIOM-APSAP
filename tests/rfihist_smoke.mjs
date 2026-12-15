// Headless check of a possible radar emitter's History and patterns panel (assets/osap-rfihist.js, hist-v1, locked like the
// rest of the radar work): the emitter pop-up offers the button; the panel reads rfi-hist.json only when first opened and shows
// every pass by orbit and day, on and off spells, by weekday, by orbit with its UTC and local sun time, by satellite, and the
// activity nearby (another C-band emitter flagged on the same days, an L-band site at the same place); its shuffle check calls
// an orbit-only pattern very unlikely by chance; a nearby emitter's history opens from the list; Escape closes it; the panel is
// marked data-osap-locked (left out of QA screenshots); a missing history file is said plainly. Desktop and phone.
// Run from the repo root: node tests/rfihist_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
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

const NOW = Date.now(), DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 19) + "Z";
const D0 = new Date((Math.floor(NOW / DAY) - 90) * DAY).toISOString().slice(0, 10);
// A: a pass every 3 days, the two orbits taking turns; flagged on every rising pass (orbit 99) and never on a falling one
const lA = [], lB = [];
for (let i = 0; i < 30; i++) {
  const d = i * 3, rising = i % 2 === 0, c = rising ? "a" : "b";
  lA.push(d.toString(36).padStart(2, "0") + (rising ? c.toUpperCase() : c));
  // B, 60 km away: flagged on the same rising passes in the second half of the window only
  lB.push(d.toString(36).padStart(2, "0") + (rising && d >= 45 ? c.toUpperCase() : c));
}
const G = [["S1C", "A", 99, "11:05"], ["S1C", "D", 91, "23:10"]];
const HIST = { schema: "osap-rfi-hist/1", v: "hist-v1", rules: "rfi-v1", built: iso(NOW - 40 * 60e3), sites: { "rfi-A": { d: D0, g: G, l: lA.join("") }, "rfi-B": { d: D0, g: G, l: lB.join("") } } };
const pass = (d) => ({ t: iso(NOW - d * DAY), id: "S1C_IW_GRDH_1SDV_X" + d, path: "", sat: "S1C", dir: "A", rel: 99, sw: "IW1", psd: 40 });
const site = (id, la, lo, hits, looks) => ({ id, la, lo, r: 20, cells: 2, area: [[lo - 0.1, la - 0.1], [lo + 0.1, la - 0.1], [lo + 0.1, la + 0.1], [lo - 0.1, la + 0.1]], st: "recurring", hits, looks, days: hits, geo: 2,
  recent: [5, 10], base: [hits - 5, looks - 10], psd: 50, first: iso(NOW - 89 * DAY), last: iso(NOW - 3 * DAY), passes: [pass(3)], act: "x.o".repeat(30), sats: [["S1C", hits, looks]],
  cf: { g: "moderate", pts: 2, why: [[1, "geo2"], [1, "many"]], loc: "narrowed" } });
const FIX = { schema: "osap-rfi/1", rules: "rfi-v1", built: iso(NOW - 40 * 60e3),
  src: { name: "Copernicus Sentinel-1 RFI annotation (ESA)", host: "Microsoft Planetary Computer", lic: "Copernicus Sentinel data, free and open (credit required)", credit: "Contains modified Copernicus Sentinel data", nc: false },
  window: { days: 90, recent: 30, oldest: iso(NOW - 89 * DAY), newest: iso(NOW - DAY), complete: true, holes: [] },
  counts: { scenes: 84211, flagged: 20000, packets: 1500000, hits: 40000, sites: 3, new: 0, quiet: 0, fixed: 0, known: 0, back: 0, conf: { high: 0, moderate: 3, low: 0 } },
  sites: [site("rfi-A", 10.52, 103.62, 15, 30), site("rfi-B", 10.9, 104.05, 7, 30), site("rfi-C", 40.1, -79.9, 6, 12)] };
const NISAR = { schema: "osap-nisar/1", rules: "nisar-v1", built: iso(NOW - 3 * 36e5), window: { days: 48 }, counts: { sites: 1 },
  sites: [{ id: "n1", la: 10.7, lo: 103.5, r: 12, hits: 5, looks: 7, days: 5, first: iso(NOW - 30 * DAY).slice(0, 10), last: iso(NOW - 2 * DAY).slice(0, 10), mhz: [1240, 1294], cells: 2, g: 1 }] };

async function open(opts, mode = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [], got = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/live-rfi\/rfi-new\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ schema: "osap-rfi-new/1", sites: [] }) }));
  await ctx.route(/live-nisar\/nisar\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(NISAR) }));
  await ctx.route(/live-rfi\/rfi\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(FIX) }));
  await ctx.route(/live-rfi\/rfi-hist\.json/, (r) => { got.push("rfi-hist.json"); return mode.down ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(HIST) }); });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_RFI && window.OSAP_RFIHIST, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  await p.evaluate(() => { window.__asapMap.setView([10.6, 103.8], 8, { animate: false }); window.OSAP_RFI.set(true); });
  await p.waitForFunction(() => window.OSAP_RFI.data() && window.OSAP_RFI.layer() && window.OSAP_RFI.layer().getLayers().some((l) => l.rfi && /^site/.test(l.rfi)), null, { timeout: 30000 });
  await p.waitForTimeout(800);
  return { ctx, p, errors, got };
}
/* open site A's pop-up and press its History and patterns button */
async function histFromPopup(p) {
  const html = await p.evaluate(() => {
    const l = window.OSAP_RFI.layer().getLayers().find((x) => x.getPopup && x.getPopup() && /rfi-A/.test(String(typeof x.getPopup().getContent() === "function" ? x.getPopup().getContent()(x) : x.getPopup().getContent())));
    if (!l) return "";
    l.openPopup(); const c = l.getPopup().getContent(); return typeof c === "function" ? c(l) : c;
  });
  await p.waitForTimeout(600);
  const clicked = await p.evaluate(() => { const b = [...document.querySelectorAll('[data-rfihist="rfi-A"]')].find((e) => e.getClientRects().length); if (!b) return false; b.scrollIntoView({ block: "center" }); return true; });
  if (clicked) await p.locator('[data-rfihist="rfi-A"]').filter({ visible: true }).first().click();
  await p.waitForFunction(() => { const e = document.getElementById("rfihist"); return e && /Every pass, by orbit and day|not built yet/.test(e.textContent); }, null, { timeout: 15000 }).catch(() => {});
  return { html, clicked };
}
const txt = (p) => p.evaluate(() => (document.getElementById("rfihist") || {}).textContent || "");

for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { ...devices["iPhone 13"] }]]) {
  const { ctx, p, errors, got } = await open(opts);
  ok(got.length === 0, name + ": the history file is not read until the panel is opened");
  const { html, clicked } = await histFromPopup(p);
  ok(/data-rfihist="rfi-A"/.test(html) && /History and patterns/.test(html) && clicked, name + ": the emitter pop-up offers History and patterns");
  const t = await txt(p);
  ok(got.length === 1 && /15 of 30 passes that listened here were flagged/.test(t), name + ": the panel reads rfi-hist.json once and gives flagged of listened");
  ok(/Every pass, by orbit and day/.test(t) && /S1C rising, orbit 99/.test(t) && /S1C falling, orbit 91/.test(t), name + ": one row per orbit across the days");
  ok(/On and off spells/.test(t) && /Longest on/.test(t) && /Off at the latest passes|On at the latest passes/.test(t), name + ": on and off spells and where it stands now");
  ok(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].every((d) => t.includes(d)), name + ": a row for every weekday");
  ok(/11:05 UTC, about 17:59 local sun time \(evening pass\)/.test(t) && /23:10 UTC, about 06:04 local sun time \(morning pass\)/.test(t), name + ": each orbit's UTC time and local sun time (UTC + longitude / 15)");
  ok(/Very unlikely by chance/.test(t) && /time of day here means which passes heard it, not when a transmitter switched on/.test(t), name + ": flagged only on one orbit is very unlikely by chance, and the time-of-day caveat is said");
  const m = await p.evaluate(() => window.OSAP_RFIHIST.measure("rfi-A"));
  ok(m && m.m.looks === 30 && m.m.hits === 15 && m.m.pOrbit < 0.01 && m.m.orbits[0].hits === 15 && m.m.orbits[1].hits === 0 && m.m.spells.length === 30, name + ": the numbers behind it " + JSON.stringify(m && { looks: m.m.looks, hits: m.m.hits, pOrbit: m.m.pOrbit, spells: m.m.spells.length }));
  ok(m && m.near.c.length === 1 && m.near.c[0].id === "rfi-B" && m.near.c[0].same === 7 && m.near.c[0].km > 55 && m.near.c[0].km < 70 && m.near.l.length === 1, name + ": nearby: B 60 km off flagged on 7 of the same days, the L-band site at the same place " + JSON.stringify(m && m.near));
  ok(/C band, \d+ km/.test(t) && /7 same days flagged/.test(t) && /L band \(NISAR\)/.test(t) && /not an identification/.test(t), name + ": activity nearby in words, with the not-an-identification line");
  const box = await p.evaluate(() => { const e = document.getElementById("rfihist"), r = e.getBoundingClientRect(), b = e.querySelector(".rhh-body"); return { l: r.left, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, over: b.scrollWidth - b.clientWidth, locked: e.hasAttribute("data-osap-locked"), z: +getComputedStyle(e).zIndex }; });
  ok(box.locked && box.z >= 1200, name + ": the panel is marked locked (left out of QA screenshots) and sits above the map " + JSON.stringify(box));
  ok(name === "desktop" ? box.w === 440 && Math.round(box.l + box.w) === box.vw && box.h === box.vh : box.w === box.vw && box.h === box.vh, name + ": " + (name === "desktop" ? "a 440 px panel on the right" : "full screen on a phone"));
  ok(box.over <= 1, name + ": nothing runs off the side (" + box.over + " px)");
  const closeBox = await p.evaluate(() => { const r = document.querySelector("#rfihist [data-rhh-close]").getBoundingClientRect(); return [r.width, r.height]; });
  ok(closeBox[0] >= 44 && closeBox[1] >= 44, name + ": Close is a 44 px target " + closeBox);
  if (OUT) await p.screenshot({ path: OUT + "/rfihist-" + name + ".png" });
  if (OUT) { await p.evaluate(() => { document.querySelector("#rfihist .rhh-body").scrollTop = 9999; }); await p.waitForTimeout(200); await p.screenshot({ path: OUT + "/rfihist-" + name + "-end.png" }); }
  await p.locator('#rfihist [data-rfihist="rfi-B"]').click();
  await p.waitForFunction(() => /7 of 30 passes that listened here were flagged/.test(document.getElementById("rfihist").textContent), null, { timeout: 10000 }).catch(() => {});
  ok(/7 of 30 passes that listened here were flagged/.test(await txt(p)) && got.length === 1, name + ": a nearby emitter's history opens from the list, without reading the file again");
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById("rfihist") && !window.OSAP_RFIHIST.isOpen()), name + ": Escape closes it");
  ok(errors.length === 0, name + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, { down: true });
  await histFromPopup(p);
  ok(/not built yet: the next 3-hourly radar run writes it/.test(await txt(p)) && /Try again/.test(await txt(p)), "no history file yet: said plainly, with Try again");
  ok(errors.length === 0, "no history file: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
