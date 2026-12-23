// Headless check of "Traffic thinning" (assets/osap-thinning.js, rules thinning-v1, owner only, MASINT section). The two sealed
// files (locked/live-air/thinning.json, locked/live-ais/thinning.json) are replaced by made-up files built here (one area name
// carries markup); every other outside host is blocked.
//   - The row sits in Map overlays > MASINT with its own switch, off by default, and nothing is fetched until it is switched on.
//   - Switched on: both files load; the spell is listed with its numbers; the areas table shows this hour, usual and state;
//     markup in an area name is text; "Show" moves the map to the area.
//   - Pop-up line: OSAP_THINNING.lineFor gives a line for a thinning aircraft area, none for a usual one, none from a ship file
//     whose planted case did not fire.
//   - Files missing: the row says it could not load, and the page has no errors.
//   - Not the owner (the app file is a 404): no row, no errors.
// Run from the repo root: node tests/thinning_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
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
const REASONS = ["airspace or sea area closed or warned off", "traffic holding back", "weather", "a receiver gap in that one area"];
const A = (id, name, st, hm, u, bbox) => ({ kind: "air", id, name, bbox, sig: "adsb.fi+adsb.lol", looked: true, n: hm, hour_mean: hm, sweeps: 4, usual: u, basis: "same hour of the day, 9 days", net: 0.97, ratio: u ? Math.round(hm / u * 100) / 100 : null, state: st });
const AIR = JSON.stringify({ schema: "osap-thinning/1", rules: "thinning-v1", built: new Date().toISOString(), thin: 0.5, net_ok: 0.8, reasons: REASONS, proof: { ok: true },
  areas: [A("gulf", "Persian Gulf, Iraq and Iran", "thinning", 40, 120, [23, 43, 38, 63]), A("korea", "<img src=x onerror=alert(1)>", "usual", 90, 100, [33, 124, 43, 132.5]), A("scs", "South China Sea", "learning", 30, null, [5, 108, 20, 120])],
  events: [{ k: "thinning", kind: "air", id: "gulf", name: "Persian Gulf, Iraq and Iran", t: now - 5400, last: now - 300, end: null, usual: 120, low: 38, ratio: 0.32, net: 0.97, basis: "same hour of the day, 9 days" }],
  counts: { areas: 3, looked: 3, learning: 1, thinning: 1, network_dip: 0 }, note: "x" });
const SEA = JSON.stringify({ schema: "osap-thinning/1", rules: "thinning-v1", built: new Date().toISOString(), reasons: REASONS, proof: { ok: false },
  areas: [{ kind: "sea", id: "hormuz", name: "Strait of Hormuz", bbox: [24.5, 54.5, 27.5, 58.5], looked: true, hour_mean: 5, usual: 40, state: "thinning" }],
  events: [], counts: { areas: 1, looked: 1, learning: 0, thinning: 1, network_dip: 0 }, note: "x" });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function page(opts, serve) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const asked = [];
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base + "locked/live-air/thinning.json")) { asked.push(u); return serve === true ? r.fulfill({ status: 200, contentType: "application/json", body: AIR }) : r.fulfill({ status: 404, body: "" }); }
    if (u.startsWith(base + "locked/live-ais/thinning.json")) { asked.push(u); return serve === true ? r.fulfill({ status: 200, contentType: "application/json", body: SEA }) : r.fulfill({ status: 404, body: "" }); }
    if (serve === "notowner" && /\/assets\/osap-thinning\.js/.test(u)) return r.fulfill({ status: 404, body: "" });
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
  await p.waitForFunction(() => document.querySelector("#ml-locked-rows #ml-thinning"), null, { timeout: 30000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector("#ml-locked-rows #ml-thinning")), name + ": row sits in the MASINT section");
  ok(await p.evaluate(() => { const c = document.querySelector("#ml-thinning input[data-thon]"); return !!c && !c.checked; }), name + ": its own switch, off by default");
  ok(asked.length === 0, name + ": nothing fetched while off");
  await p.evaluate(() => window.OSAP_RADARHUB.open()); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector("#ml-thinning input[data-thon]").scrollIntoView({ block: "center" }));
  await p.click("#ml-thinning input[data-thon]");
  await p.waitForFunction(() => document.querySelector("#th-list .thtab"), null, { timeout: 15000 }).catch(() => {});
  const t = await p.evaluate(() => (document.getElementById("th-st").textContent + " " + document.getElementById("th-list").textContent).replace(/\s+/g, " "));
  ok(/Persian Gulf, Iraq and Iran \(aircraft\): thinning since/.test(t) && /down to 38 heard against a usual 120 \(32%\), other areas at 97%/.test(t), name + ": the spell is listed with its numbers");
  ok(/THINNING/.test(t) && /learning/.test(t) && /Strait of Hormuz/.test(t) && /planted case did not fire/.test(t), name + ": areas table with states; the ship file's failed planted case is named");
  ok(await p.evaluate(() => !document.querySelector("#th-list img")), name + ": markup in an area name is text");
  ok(/Possible reasons for thinning, not ranked/.test(t) && /pointer to look, not a finding/.test(await p.evaluate(() => document.getElementById("ml-thinning").textContent)), name + ": reasons not ranked and the caveat");
  await p.evaluate(() => document.querySelector('#th-list [data-thgo="air:0"]').scrollIntoView({ block: "center" }));
  await p.click('#th-list [data-thgo="air:0"]'); await p.waitForTimeout(800);
  ok(await p.evaluate(() => { const c = window.__asapMap.getCenter(); return c.lat > 23 && c.lat < 38 && c.lng > 43 && c.lng < 63; }), name + ": Show moves the map to the area");
  const lines = await p.evaluate(() => [window.OSAP_THINNING.lineFor("air", "gulf"), window.OSAP_THINNING.lineFor("air", "korea"), window.OSAP_THINNING.lineFor("sea", "hormuz")]);
  ok(/Traffic in this area/.test(lines[0]) && /32% of usual/.test(lines[0]) && lines[1] === "" && lines[2] === "", name + ": pop-up line for a thinning area; none for a usual area or a failed ship file");
  if (name === "phone") ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: nothing scrolls sideways");
  if (OUT) { await p.evaluate(() => document.querySelector("#ml-thinning").scrollIntoView({ block: "start" })); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/thinning-${name}.png` }); }
  ok(errs.length === 0, name + ": no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // files missing
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "missing");
  await p.evaluate(() => window.OSAP_THINNING.set(true)); await p.waitForTimeout(1500);
  ok(/could not load \(not published yet\)/.test(await p.evaluate(() => document.getElementById("th-st").textContent)), "files missing: the row says it could not load");
  ok(errs.length === 0, "files missing: no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // not the owner
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "notowner");
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !window.OSAP_THINNING && !document.getElementById("ml-thinning")), "not the owner: no row");
  ok(errs.length === 0, "not the owner: no page errors " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
