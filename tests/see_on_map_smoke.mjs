// Headless check of the "See on map" button on a Report (owner 2026-11-26: "I want a see on map button for the stories when
// viewing from the today window"). On a phone: a story opened from Today's Top stories shows the button; pressing it closes the
// report sheet, drops the panel to its bar, puts the story's point in the map that can be seen, rings it, and opens the small info
// box whose "Full details" brings the report back. A story with no place falls back to the country and says so. On a desktop the
// report stays open and the point comes to the middle of the map. External hosts are blocked. Run from the repo root:
// node tests/see_on_map_smoke.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, webkit } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = process.env.BROWSER === "webkit" ? await webkit.launch() : await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const SHOT = process.env.SHOT || "";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function open(phone, hash = "#th/timeline", vp) {
  const ctx = await browser.newContext(phone ? { serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: SHOT ? 2 : 1 }
    : { serviceWorkers: "block", viewport: vp || { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  /* Today as the start page (tips stay off under a test browser) */
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-today", "1"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + hash, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.records && window.TSAP.records.length > 0 && window.OSAP_TODAY, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  /* the ring is drawn on the map's canvas: count the circles in the See on map pane */
  await p.evaluate(() => { window.__seeRing = () => { let n = 0; __asapMap.eachLayer((l) => { if (l.options && l.options.pane === "seepane" && l.getRadius) n++; }); return n > 0; }; });
  return { ctx, p, errors };
}
/* Older reports load a few seconds after Today opens and can put another report of the same event in a story's place (28 Dec 2026:
   the story picked was gone before the click). Pick once they are in and Today has not changed for 3 s. A tap while they arrive is
   checked in today_hold_smoke.mjs. */
const listed = (p) => p.waitForFunction(() => {
  const b = document.querySelector("#td-body"), h = b && b.getAttribute("data-h"), w = window;
  if (!w.ASAP_HIST || !document.querySelector("#today .tdsth") || h !== w.__tdh) { w.__tdh = h; w.__tdt = Date.now(); return false; }
  return Date.now() - w.__tdt > 3000;
}, null, { timeout: 60000, polling: 200 });
/* a story Today lists with a place, or else any located record opened the way Today opens one */
const pickToday = () => {
  const by = {}; window.TSAP.records.forEach((r) => { by[r.id] = r; });
  const rows = Array.from(document.querySelectorAll("#today [data-rec]"));
  const row = rows.find((b) => { const r = by[b.getAttribute("data-rec")]; return r && r.lat != null && isFinite(r.lat); });
  if (row) { row.scrollIntoView({ block: "center" }); return { id: row.getAttribute("data-rec"), today: true }; }
  const r = window.TSAP.records.find((x) => x.lat != null && isFinite(x.lat));
  return r ? { id: r.id, today: false } : null;
};
async function openStory(p, s) {
  if (s.today) await p.click(`#today [data-rec="${s.id}"]`);
  else await p.evaluate((id) => { if (window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); window.TSAP.setView("timeline"); window.TSAP.select(id, true); }, s.id);
  await p.waitForTimeout(1200);
}
/* the story's point in the map: inside the map and above the sheet */
const inView = (id) => {
  const r = window.TSAP.records.find((x) => x.id === id), m = __asapMap, mr = m.getContainer().getBoundingClientRect(), rr = document.querySelector(".rail").getBoundingClientRect();
  const c = m.latLngToContainerPoint([r.lat, r.lon]), y = c.y + mr.top, bot = Math.min(mr.bottom, getComputedStyle(document.querySelector(".rail")).position === "fixed" ? rr.top : mr.bottom);
  return { x: c.x, y, bot, top: mr.top, w: mr.width, ok: c.x > 20 && c.x < mr.width - 20 && y > mr.top + 20 && y < bot - 10 };
};

{ /* phone, from Today */
  const { ctx, p, errors } = await open(true);
  ok(await p.evaluate(() => window.OSAP_TODAY.isOpen()), "phone: Today is open");
  await listed(p);
  const s = await p.evaluate(pickToday);
  ok(!!s, "phone: found a located story" + (s && !s.today ? " (not on Today, opened directly)" : " on Today"));
  if (s) {
    await openStory(p, s);
    /* from Today the report opens as Today's full report page (owner 2026-12-21), elsewhere as the phone's sheet */
    const btn = p.locator(".pkgsheet .pkghead [data-seemap], #td-page:not([hidden]) .pkghead [data-seemap]");
    ok(await btn.count() === 1, "phone: the report shows one See on map button");
    if (await btn.count()) {
      const order = await p.evaluate(() => Array.from(document.querySelector(".pkgsheet .pkghead, #td-page:not([hidden]) .pkghead").children).map((e) => e.className || e.tagName).join(","));
      ok(/pkgsee.*osh.*x/.test(order), "phone: header reads See on map, Share, Close (" + order + ")");
      const bb = await btn.boundingBox();
      ok(bb && bb.height >= 36 && bb.x + bb.width <= 390, `phone: the button is at least 36 px tall and on screen (${bb && Math.round(bb.height)} px)`);
      if (SHOT) await p.screenshot({ path: SHOT + "-phone-report.png" });
      await btn.tap(); await p.waitForTimeout(1500);
      ok(await p.evaluate(() => !document.querySelector(".pkgsheet:not([hidden]), #td-page:not([hidden])") && document.getElementById("pkg-back").hidden), "phone: the report (sheet or Today's report page) and its backdrop closed");
      ok(await p.evaluate(() => document.documentElement.getAttribute("data-sheet") === "bar"), "phone: the panel dropped to its bar");
      const v = await p.evaluate(inView, s.id);
      ok(v.ok, `phone: the story's point is in the map that can be seen (${Math.round(v.x)},${Math.round(v.y)}; map ${Math.round(v.top)}-${Math.round(v.bot)})`);
      ok(await p.evaluate(() => !!window.__seeRing()), "phone: the point is ringed");
      ok(await p.evaluate((id) => !!document.querySelector(`.leaflet-popup .qcard button[data-full="${id}"]`), s.id), "phone: the info box with Full details is open");
      if (SHOT) await p.screenshot({ path: SHOT + "-phone-map.png" });
      await p.tap(".leaflet-popup .qcard button[data-full]"); await p.waitForTimeout(1000);
      ok(await p.evaluate(() => !!document.querySelector(".pkgsheet:not([hidden]) [data-seemap]")), "phone: Full details opens the report again");
      await p.waitForTimeout(8000);
      ok(await p.evaluate(() => !window.__seeRing()), "phone: the ring fades after 8 seconds");
    }
  }
  /* a story with no place: the country instead */
  const nid = await p.evaluate(() => { const r = window.TSAP.records.find((x) => (x.lat == null || !isFinite(x.lat)) && !x.xcc); return r ? r.id : null; });
  if (nid) {
    await p.evaluate(() => { if (window.ASAP_PHONE) window.ASAP_PHONE.close(); });
    await p.evaluate((id) => window.TSAP.select(id, true), nid); await p.waitForTimeout(900);
    const nb = p.locator(".pkgsheet .pkghead [data-seemap]");
    ok(await nb.count() === 1, "phone: a story with no place still shows the button");
    if (await nb.count()) {
      ok(/No exact place/.test(await nb.getAttribute("title")), "phone: its title says it shows the country");
      await nb.tap(); await p.waitForTimeout(1500);
      ok(await p.evaluate(() => /No exact place given/.test((document.querySelector(".leaflet-popup .qcard") || {}).textContent || "")), "phone: the info box says no exact place, showing the country");
      ok(await p.evaluate(() => { const b = __asapMap.getBounds(); return b.contains([13.75, 100.5]); }), "phone: the map shows Thailand (Bangkok in view)");
    }
  } else console.log("SKIP phone: no record without a place in this build");
  ok(!errors.length, "phone: no page errors" + (errors.length ? ": " + errors[0] : ""));
  await ctx.close();
}
{ /* desktop: the report stays open beside the map */
  const { ctx, p, errors } = await open(false);
  await listed(p);
  const s = await p.evaluate(pickToday);
  if (s) {
    await openStory(p, s);
    /* from Today the report opens as Today's full report page first (owner 2026-12-21); its See on map moves it beside the map */
    if (s.today) {
      const pb = p.locator("#td-page:not([hidden]) .pkghead [data-seemap]");
      ok(await pb.count() === 1, "desktop: Today's report page shows the See on map button");
      if (await pb.count()) { await pb.click(); await p.waitForTimeout(1200); }
      ok(await p.evaluate(() => document.getElementById("td-page").hidden && !window.OSAP_TODAY.isOpen() && !document.getElementById("tl-pkg").hidden), "desktop: it leaves the report page for the map, the report beside it");
    }
    const btn = p.locator("#tl-pkg .pkghead [data-seemap]");
    ok(await btn.count() === 1, "desktop: the report shows the See on map button");
    if (await btn.count()) {
      await p.evaluate(() => __asapMap.setView([5, 120], 5, { animate: false }));
      await btn.click(); await p.waitForTimeout(1500);
      ok(await p.evaluate(() => !document.getElementById("tl-pkg").hidden), "desktop: the report stays open");
      const v = await p.evaluate(inView, s.id);
      ok(v.ok && Math.abs(v.x - v.w / 2) < 8, `desktop: the story's point is in the middle of the map (${Math.round(v.x)} vs ${Math.round(v.w / 2)})`);
      ok(await p.evaluate(() => __asapMap.getZoom() >= 9), "desktop: zoomed in to the story");
    }
  }
  ok(!errors.length, "desktop: no page errors" + (errors.length ? ": " + errors[0] : ""));
  await ctx.close();
}
{ /* World page, desktop (QA note 20 Dec 2026, World > Timeline on a 1280 x 551 Windows screen: "I clicked See on map and nothing
     happened"): a story there names no place but came from one country's coverage, so the map goes to that country and says so */
  const { ctx, p, errors } = await open(false, "#ww/timeline", { width: 1280, height: 551 });
  const s = await p.evaluate(() => { /* a country that spans the map (Russia, 23 Dec 2026) fits at the zoom this starts from, so it cannot show that the map moved */
    const wide = (cc) => { const w = window.ASAP_WORLD.find((x) => x.id === cc), b = w && w.bounds; return !!b && Math.abs(b[1][1] - b[0][1]) > 90; };
    const r = window.TSAP.records.find((x) => x.news && (x.lat == null || !isFinite(x.lat)) && x.scc && !wide(x.scc)); return r ? { id: r.id, cc: r.scc } : null; });
  ok(!!s, "world: a news story with no place carries its country" + (s ? " (" + s.cc + ")" : ""));
  if (s) {
    await p.evaluate((id) => { if (window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); window.TSAP.setView("timeline"); window.TSAP.select(id, true); }, s.id);
    await p.waitForTimeout(1200);
    const btn = p.locator("#tl-pkg .pkghead [data-seemap]");
    ok(await btn.count() === 1, "world: the report shows the See on map button");
    if (await btn.count()) {
      ok(/No exact place/.test(await btn.getAttribute("title")), "world: its title says it shows the story's country");
      const z0 = await p.evaluate(() => { __asapMap.setView([20, 0], 2, { animate: false }); return __asapMap.getZoom(); });
      await btn.click(); await p.waitForTimeout(1500);
      /* the basemap country list has no entry for some covered countries (21 Dec 2026: a Myanmar story, "mm", crashed the test on
         .bounds); then check against the info box the app opened over the country it chose */
      const v = await p.evaluate((cc) => { const w = window.ASAP_WORLD.find((x) => x.id === cc), q = __asapMap._popup && __asapMap._popup.getLatLng(), b = w && w.bounds,
          c = b ? [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2] : q ? [q.lat, q.lng] : [999, 999];
        const m = __asapMap.getCenter();
        return { inView: __asapMap.getBounds().contains(c), z: __asapMap.getZoom(), moved: Math.abs(m.lat - 20) + Math.abs(m.lng) > 5 }; }, s.cc);
      /* a very large country (23 Dec 2026: a Russia story, "ru", on a 1280 x 551 screen) already fits at zoom 2, so the map pans
         to it without zooming in; count a pan as moving too */
      ok(v.inView && (v.z > z0 || v.moved), `world: the map moved to the story's country (zoom ${z0} -> ${v.z}${v.moved ? ", panned" : ""})`);
      ok(await p.evaluate(() => /No exact place given/.test((document.querySelector(".leaflet-popup .qcard") || {}).textContent || "")), "world: the info box says no exact place, showing the country");
      ok(await p.evaluate(() => !document.getElementById("tl-pkg").hidden), "world: the report stays open");
    }
  }
  /* a World story with neither a place nor a country has nothing to show, so no button */
  ok(await p.evaluate(() => { const r = window.TSAP.records.find((x) => (x.lat == null || !isFinite(x.lat)) && !x.scc && !x.xcc); if (!r) return true;
    window.TSAP.select(r.id, true); return new Promise((res) => setTimeout(() => res(!document.querySelector("#tl-pkg:not([hidden]) .pkghead [data-seemap]")), 900)); }),
    "world: no See on map button when a story has no place and no country");
  ok(!errors.length, "world: no page errors" + (errors.length ? ": " + errors[0] : ""));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
