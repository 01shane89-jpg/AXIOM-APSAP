// Heat detections by date (assets/osap-heatdates.js; asked for by a daily geolocator, 29 Dec 2026: "choose dates, browse history, see
// exact detection time and satellite"), on a computer and a phone, with two real NASA squares played back:
// - switching it on opens a card on today; a day picked there asks NASA for that day only, and each detection is a dot
// - a dot opens with its UTC and local time, satellite, confidence and position
// - an old day uses the satellites that flew then; the confidence choice hides without asking again
// - a dot's box names the known volcanoes and oil and gas fields within 10 km with a link to each record, and says so plainly when
//   there is none, when the list did not load, and that near is not the cause
// - a satellite that does not answer, or a day NASA does not hold, is named, never shown as an all clear
// Run from the repo root: node tests/heatdates_smoke.mjs   (needs playwright + Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "ok   " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };


const n20 = await readFile("tests/fixtures/heat/n20.mvt"), aqua = await readFile("tests/fixtures/heat/aqua2010.mvt");
for (const phone of [false, true]) {
  const at = phone ? "phone: " : "computer: ", asked = []; let down = "", gap = "", list = "none";
  const p = await (await browser.newContext({ serviceWorkers: "block", viewport: phone ? { width: 390, height: 844 } : { width: 1400, height: 900 }, hasTouch: phone, isMobile: phone })).newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(String(e)));
  await p.addInitScript(() => localStorage.setItem("osap-home", "map"));
  await p.route((u) => u.hostname !== "127.0.0.1", (r) => {
    const m = /epsg4326\/best\/(\w+?)_Thermal_Anomalies\w*\/default\/([\d-]+)\/\w+\/(\S+)\.mvt/.exec(r.request().url());
    if (!m) return r.abort();
    asked.push(m[1] + " " + m[2]);
    const h = { "Access-Control-Allow-Origin": "*" };
    if (m[1] === down) return r.fulfill({ status: 503, headers: h, body: "" });
    if (m[1] === gap) return r.fulfill({ status: 400, headers: h, body: '<Exception exceptionCode="InvalidParameterValue">The requested TIME does not exist for this layer</Exception>' });
    const here = m[3] === "6/16/62", b = here && m[1] === "VIIRS_NOAA20" && m[2] === "2026-12-20" ? n20 : here && m[1] === "MODIS_Aqua" && m[2] === "2010-03-01" ? aqua : Buffer.alloc(0);
    return r.fulfill({ status: 200, contentType: "application/vnd.mapbox-vector-tile", headers: h, body: b });
  });
  /* made-up places round the first detection (15.49081, 100.54045), or none near, or a failed read */
  const KINDS = { v: "Volcano", o: "Oil field", g: "Gas field", b: "Oil and gas field" }, PL = { none: [["v", "Elsewhere", -40, 10, "111111"]],
    near: [["v", "Test Peak", 15.5088, 100.54045, "123456"], ["g", "Test <b>Field", 15.49081, 100.5871, "Q5"], ["o", "Too Far", 15.6, 100.54045, "Q6"]] };
  await p.route("**/data/places/heat-places.json", async (r) => { if (list === "slow") await new Promise((d) => setTimeout(d, 2500)); return list === "down" ? r.fulfill({ status: 503, body: "" }) : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ v: 1, at: "2027-01-02", kinds: KINDS, zones: [], items: PL[list === "slow" ? "near" : list] }) }); });
  list = phone ? "down" : "near";
  await p.goto(`http://127.0.0.1:${server.address().port}/#th/timeline`, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && window.OSAP_DISASTERX && window.OSAP_LEGEND && window.OSAP_ZTIME, null, { timeout: 60000 });
  await p.evaluate(() => window.__asapMap.setView([14.7, 100.4], 8, { animate: false }));
  const idle = () => p.waitForFunction(() => { const c = document.querySelector(".hdcard"); return c && !c.hasAttribute("aria-busy") && !/^Reading/.test(c.querySelector(".hd-n").textContent); }, null, { timeout: 20000 });
  const note = () => p.locator(".hdcard .hd-n").textContent();
  const st = () => p.evaluate(() => window.OSAP_HEATDATES.state());
  const pick = async (d) => { await p.locator(".hdcard input[type=date]").fill(d); await p.locator(".hdcard input[type=date]").dispatchEvent("change"); await idle(); };

  await p.evaluate(() => window.OSAP_DISASTERX.set("heat", true)); await idle();
  const today = new Date().toISOString().slice(0, 10);
  ok((await st()).d === today && asked.some((a) => a.endsWith(today)), at + "it opens on today", await st());
  ok(await p.locator('.hdcard [data-hd="next"]').isDisabled(), at + "no day after today");
  ok(/^Checked|No heat detection in this map view/.test(await note()) && /Cloud hides fires/.test(await note()), at + "an empty view says what was checked and that cloud hides fires", await note());

  if (phone) {
    const h = (await p.locator(".hdcard").boundingBox()).height; ok(h < 260 && await p.locator(".hdcard .hd-o").isHidden(), at + "the card is folded, so the map stays in view", h);
    await p.locator('.hdcard [data-hd="more"]').click();
  }
  asked.length = 0; await p.locator('.hdcard [data-hdi="n"]').selectOption("1"); await idle(); await pick("2026-12-20");
  let s = await st();
  ok(s.d === "2026-12-20" && s.dots === 39 && s.drawn > 0, at + "a picked day draws its detections", s);
  ok(asked.filter((a) => !a.endsWith(today)).every((a) => a.endsWith("2026-12-20")) && !asked.some((a) => /MODIS|SNPP/.test(a)), at + "it asks only for that day, from the sharper satellites that flew", asked);
  ok(/detections in view: NOAA-20 \d+\. Newest 20 Dec 2026 \d\d:\d\dZ, NOAA-20/.test(await note()), at + "the card counts them by satellite and gives the newest time", await note());
  const all = s.drawn; asked.length = 0;
  await p.locator('.hdcard [data-hdi="c"]').selectOption("3"); s = await st();
  ok(s.drawn < all && asked.length === 0, at + "high confidence only hides the rest without asking NASA again", s);
  await p.locator('.hdcard [data-hdi="c"]').selectOption("1");

  if (phone) await p.locator('.hdcard [data-hd="more"]').click();
  /* tap the first detection in the file: 15.49081, 100.54045 at 07:07Z */
  const xy = await p.evaluate(() => { const m = window.__asapMap; m.setView([15.49081, 100.54045], 15, { animate: false }); const r = m.getContainer().getBoundingClientRect(), q = m.latLngToContainerPoint([15.49081, 100.54045]); return [r.left + q.x, r.top + q.y]; });
  await p.waitForTimeout(500); await idle();
  if (phone) await p.touchscreen.tap(xy[0], xy[1]); else await p.mouse.click(xy[0], xy[1]);
  const said = await p.waitForFunction(() => { const e = [...document.querySelectorAll("table")].find((t) => /Heat output/.test(t.textContent) && t.offsetParent); return e && e.textContent; }, null, { timeout: 8000 }).then((h) => h.jsonValue(), () => "");
  ok(/20 Dec 2026 07:07Z/.test(said) && /14:07 local \(UTC\+7/.test(said), at + "a dot opens with its exact time, UTC and local", said);
  ok(/NOAA-20 \(VIIRS, 375 m\)/.test(said) && /Nominal/.test(said) && /2\.7 MW/.test(said), at + "and its satellite, confidence and heat output", said);

  const box0 = () => p.evaluate(() => { const e = [...document.querySelectorAll(".hd-k")].find((x) => x.getClientRects().length); return e ? { t: e.textContent, a: [...e.querySelectorAll("a")].map((a) => [a.textContent, a.href]), seen: e.scrollWidth <= e.clientWidth + 1 } : null; });
  let k = await box0();
  if (phone) {
    ok(k && /did not load, so nothing was checked/.test(k.t) && !/None in/.test(k.t), at + "a list that did not load is said, never shown as nothing there", k);
    list = "slow"; await p.evaluate(() => { const n = Date.now; Date.now = () => n() + 31e3; }); await p.locator("#rv-pkg .pkghead .x").click(); await p.waitForTimeout(700); await idle();
    const again = await p.evaluate(() => { const m = window.__asapMap, r = m.getContainer().getBoundingClientRect(), q = m.latLngToContainerPoint([15.49081, 100.54045]); return [r.left + q.x, r.top + q.y]; });   /* opening the box may have moved the map */
    await p.touchscreen.tap(again[0], again[1]); await p.waitForFunction(() => [...document.querySelectorAll(".hd-k")].some((e) => /Reading the list/.test(e.textContent) && e.getClientRects().length), null, { timeout: 8000 }).catch(() => 0); k = await box0();
    ok(k && /Reading the list/.test(k.t), at + "half a minute later the next dot opened asks for the list again", k);
    await p.waitForFunction(() => [...document.querySelectorAll(".hd-k")].some((e) => /Test Peak/.test(e.textContent) && e.getClientRects().length), null, { timeout: 8000 }).catch(() => 0); k = await box0();   /* with no second tap */
  }
  ok(k && /Volcano: Test Peak, 2\.0 km N/.test(k.t) && /Gas field: Test <b>Field, 5\.0 km E/.test(k.t) && !/Too Far/.test(k.t), at + "the box names the known places within 10 km, nearest first", k);
  ok(k && k.a.map((a) => a[1]).join() === "https://volcano.si.edu/volcano.cfm?vn=123456,https://www.wikidata.org/wiki/Q5", at + "each with a link to its record", k);
  ok(k && /not what caused the heat/.test(k.t) && k.seen, at + "it says near is not the cause, and fits the box", k);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + (phone ? "-phone" : "-desk") + "-box.png" });

  await p.evaluate(() => { window.__asapMap.panBy([6, 0], { animate: false }); }); await p.waitForTimeout(1200);
  ok(await p.evaluate(() => [...document.querySelectorAll("table")].some((t) => /Heat output/.test(t.textContent) && t.getClientRects().length)), at + "and it stays open when the map moves a little");
  await p.keyboard.press("Escape"); await p.evaluate(() => { window.__asapMap.closePopup(); window.__asapMap.setView([14.7, 100.4], 8, { animate: false }); });
  asked.length = 0; await pick("2010-03-01"); s = await st();
  ok(s.dots === 105 && asked.every((a) => /^MODIS_(Aqua|Terra) 2010-03-01$/.test(a)), at + "in 2010 it uses the satellites that flew then", { s, asked });
  down = "VIIRS_NOAA20"; gap = "VIIRS_NOAA21"; await pick("2026-12-01"); s = await st();
  ok(s.bad.join() === "NOAA-20, 1 Dec 2026" && s.gap.join() === "NOAA-21, 1 Dec 2026", at + "a failed read and a missing day are told apart", s);
  ok(/NOAA-20, 1 Dec 2026/.test(await note()) && !/^No heat/.test(await note()) && !/Checked: /.test(await note()), at + "and named, not shown as an all clear", await note());
  down = gap = "";
  await p.evaluate(() => window.__asapMap.setView([14.7, 100.4], 3, { animate: false })); await p.waitForTimeout(500);
  ok(/^Zoom in/.test(await note()) && (await st()).drawn === 0, at + "zoomed out it asks for a closer view", await note());
  await p.evaluate(() => window.__asapMap.setView([14.7, 100.4], 8, { animate: false })); await p.waitForTimeout(500); await idle();
  await p.locator('.hdcard [data-hd="now"]').click(); await idle();
  const box = await p.locator(".hdcard").boundingBox(), bar = await p.evaluate(() => { const c = document.querySelector(".hdcard"), r = c.getBoundingClientRect(); return [[r.left + 12, r.top + 12], [r.right - 16, r.top + 16], [r.left + 12, r.bottom - 8], [r.right - 12, r.bottom - 8]].map(([x, y]) => c.contains(document.elementFromPoint(x, y))); });
  ok(box.x >= 0 && box.x + box.width <= (phone ? 390 : 1400) && bar.every(Boolean), at + "the card is on screen and nothing covers it", { box, bar });
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + (phone ? "-phone" : "-desk") + ".png" });
  await p.locator('.hdcard [data-hd="x"]').click();
  ok(await p.evaluate(() => !document.querySelector(".hdcard") && !window.OSAP_DISASTERX.list().find((x) => x.id === "heat").on && !window.OSAP_HEATDATES.state().on), at + "closing the card switches the layer off");
  ok(!errs.length, at + "no page errors", errs);
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
