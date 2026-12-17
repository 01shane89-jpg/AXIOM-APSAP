// Headless check of "GPS jammer locator" (assets/osap-jamloc.js, rules jamloc-v1, owner only, MASINT section). The sealed file
// (locked/live-air/jamloc.json) is replaced by a made-up file built here (one call sign carries markup); every other outside
// host is blocked.
//   - The row sits in Map overlays > MASINT with its own switch, off by default, and nothing is fetched until it is switched on.
//   - Switched on: areas listed with size, grade, counts and reach; rings drawn on the map (none for "no single place");
//     the event cue carries the Dark fleet button (stubbed popButton gets the event and source file); markup is text;
//     "Show" moves the map; switching off removes the rings.
//   - Pop-up line: OSAP_JAMLOC.lineFor gives a line for an aircraft with an event cue, none for another or for a ship.
//   - Planted case failed: no areas, no rings, no pop-up line, and the row says so.
//   - File missing: the row says it could not load. Not the owner (the app file is a 404): no row. No page errors anywhere.
// Run from the repo root: node tests/jamloc_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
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
const now = Math.floor(Date.now() / 1000);
const AREAS = [
  { centre: [55.1, 20.3], radius_nm: 35, quality: "tight", cover: 0.97, bad_ac: 120, bad_reports: 300, against: 4, reach_nm: 140, lowest_bad_ft: 4200, cells: 9, bbox: [54.5, 19.3, 55.7, 21.3], from: now - 3600, to: now - 60 },
  { centre: [34.5, 34.0], radius_nm: 120, quality: "rough", cover: 0.9, bad_ac: 40, bad_reports: 90, against: 2, reach_nm: 90, lowest_bad_ft: 9000, cells: 4, bbox: [32.5, 31.6, 36.5, 36.4], from: now - 3000, to: now - 100 },
  { centre: [10, 10], radius_nm: 200, quality: "no_single_place", cover: 0.5, bad_ac: 8, bad_reports: 10, against: 0, reach_nm: 50, lowest_bad_ft: 30000, cells: 1, bbox: [7, 7, 13, 13], from: now - 900, to: now - 200 }];
const EVENTS = [{ key: "air:abc123@" + (now - 1800), kind: "air", hex: "abc123", cs: "<img src=x onerror=alert(1)>", last_t: now - 1800, lat: 55.2, lon: 20.4, alt: 30000, nm: 7, area: [55.1, 20.3], area_r: 35, quality: "tight" }];
const file = (ok) => JSON.stringify({ schema: "osap-jamloc/1", rules: "jamloc-v1", built: new Date().toISOString(), window_s: 3600, proof: { ok }, inputs: {},
  areas: ok ? AREAS : [], spells: ok ? [{ id: "j1", first: now - 7200, last: now, runs: 12 }] : [], events: ok ? EVENTS : [],
  counts: { areas: 3, tight: 1, rough: 1, spread: 0, no_single_place: 1, events: 1 }, method: "made-up method", note: "x" });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function page(opts, serve) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {}
    window.__fleet = []; Object.defineProperty(window, "OSAP_DARKFLEET", { configurable: true, get() { return { popButton(ev, kind, o) { window.__fleet.push({ ev, kind, o }); return '<button type="button" class="dfbtn">Add to Dark fleet</button>'; } }; }, set() {} }); });
  const asked = [];
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base + "locked/live-air/jamloc.json")) { asked.push(u); return serve === true || serve === "failed" ? r.fulfill({ status: 200, contentType: "application/json", body: file(serve === true) }) : r.fulfill({ status: 404, body: "" }); }
    if (serve === "notowner" && /\/assets\/osap-jamloc\.js/.test(u)) return r.fulfill({ status: 404, body: "" });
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
const rings = (p) => p.evaluate(() => { let n = 0; window.__asapMap.eachLayer((l) => { if (l.options && l.options.className === "jlring") n++; }); return n; });
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const { ctx, p, errs, asked } = await page(opts, true);
  await p.waitForFunction(() => document.querySelector("#ml-locked-rows #ml-jamloc"), null, { timeout: 30000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector("#ml-locked-rows #ml-jamloc")), name + ": row sits in the MASINT section");
  ok(await p.evaluate(() => { const c = document.querySelector("#ml-jamloc input[data-jlon]"); return !!c && !c.checked; }), name + ": its own switch, off by default");
  ok(asked.length === 0, name + ": nothing fetched while off");
  await p.evaluate(() => window.OSAP_RADARHUB.open()); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector("#ml-jamloc input[data-jlon]").scrollIntoView({ block: "center" }));
  await p.click("#ml-jamloc input[data-jlon]");
  await p.waitForFunction(() => document.querySelector("#jl-list .jlrow"), null, { timeout: 15000 }).catch(() => {});
  const t = await p.evaluate(() => (document.getElementById("jl-st").textContent + " " + document.getElementById("jl-list").textContent).replace(/\s+/g, " "));
  ok(/3 areas from the last hour \(1 tight, 1 rough, 0 spread, 1 no single place\); 1 gone-quiet aircraft inside one/.test(t), name + ": status line with counts");
  ok(/Near 55\.10, 20\.30 · within 35 nm · tight area/.test(t) && /120 aircraft reporting poor GPS \(lowest at 4200 ft\), 4 with good GPS against, reach about 140 nm, 97% explained/.test(t), name + ": an area with its size, grade, counts and reach");
  ok(/no single place fits/.test(t) && /12 sweeps/.test(t), name + ": 'no single place' listed and the 24 h spells summarised");
  ok(await rings(p) === 2, name + ": two rings drawn (none for 'no single place')");
  ok(/7 nm from the centre of the area near 55\.10, 20\.30/.test(t) && await p.evaluate(() => !!document.querySelector("#jl-list .dfbtn") && window.__fleet.some((f) => f.kind === "air" && f.ev.hex === "abc123" && f.o.src.file === "live-air/jamloc.json")), name + ": event cue with the Dark fleet button, given the event and source file");
  ok(await p.evaluate(() => !document.querySelector("#jl-list img")), name + ": markup in a call sign is text");
  ok(/Not a finding that one is there/.test(await p.evaluate(() => document.getElementById("ml-jamloc").textContent)), name + ": the caveat is shown");
  await p.evaluate(() => document.querySelector('#jl-list [data-jlgo="1"]').scrollIntoView({ block: "center" }));
  await p.click('#jl-list [data-jlgo="1"]'); await p.waitForTimeout(800);
  ok(await p.evaluate(() => { const c = window.__asapMap.getCenter(); return c.lat > 32.5 && c.lat < 36.5 && c.lng > 31.6 && c.lng < 36.4; }), name + ": Show moves the map to the area");
  const lines = await p.evaluate((n) => [window.OSAP_JAMLOC.lineFor("air", { hex: "abc123", last_t: n - 1800 }), window.OSAP_JAMLOC.lineFor("air", { hex: "zzz", last_t: n }), window.OSAP_JAMLOC.lineFor("sea", { mmsi: "abc123" })], now);
  ok(/GPS jammer area/.test(lines[0]) && /7 nm/.test(lines[0]) && lines[1] === "" && lines[2] === "", name + ": pop-up line for an aircraft with an event cue, none for another or a ship");
  if (name === "phone") ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: nothing scrolls sideways");
  if (OUT) { await p.evaluate(() => document.querySelector("#ml-jamloc").scrollIntoView({ block: "start" })); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/jamloc-${name}.png` }); }
  await p.evaluate(() => window.OSAP_JAMLOC.set(false)); await p.waitForTimeout(300);
  ok(await rings(p) === 0, name + ": switching off removes the rings");
  ok(errs.length === 0, name + ": no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // planted case failed
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "failed");
  await p.evaluate(() => window.OSAP_JAMLOC.set(true)); await p.waitForTimeout(1500);
  const t = await p.evaluate(() => document.getElementById("jl-st").textContent + " " + document.getElementById("jl-list").textContent);
  ok(/planted case did not fire/.test(t) && !/Near 55/.test(t) && await rings(p) === 0, "planted case failed: no areas, no rings, row says so");
  ok(await p.evaluate(() => window.OSAP_JAMLOC.lineFor("air", { hex: "abc123", last_t: 1 }) === ""), "planted case failed: no pop-up line");
  ok(errs.length === 0, "planted case failed: no page errors " + errs.join(" | "));
  await p.evaluate(() => window.OSAP_JAMLOC.set(false));
  await ctx.close();
}
{ // file missing
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "missing");
  await p.evaluate(() => window.OSAP_JAMLOC.set(true)); await p.waitForTimeout(1500);
  ok(/Could not load \(not published yet\)/.test(await p.evaluate(() => document.getElementById("jl-st").textContent)), "file missing: the row says it could not load");
  ok(errs.length === 0, "file missing: no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // not the owner
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "notowner");
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !window.OSAP_JAMLOC && !document.getElementById("ml-jamloc")), "not the owner: no row");
  ok(errs.length === 0, "not the owner: no page errors " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
