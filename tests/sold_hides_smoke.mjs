// What the sold version leaves out because it cannot work there or is not for customers (owner 2026-12-31): restricted airspace
// (OpenAIP is non-commercial), the radiation and pollution plume rows, and, while the site has no road router, the road modes,
// Navigate and the evacuation planner. Each comes back when the build says so, and the unsold app keeps them all. Writes nothing.
// Run from the repo root: node tests/sold_hides_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const SOLD_JS = readFileSync("assets/osap-sold.js", "utf8");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".css": "text/css", ".webmanifest": "application/manifest+json" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(process.cwd(), path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
let failed = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) failed++; };
async function run(sold, hosts) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, serviceWorkers: "block" }), page = await ctx.newPage(), errors = [], roads = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await page.route(/\/api\/route\//, (r) => { roads.push(r.request().url()); return r.fulfill({ status: 503, body: "{}" }); });
  await page.route("**/assets/osap-sold.js", (r) => r.fulfill({ contentType: "text/javascript", body: SOLD_JS.replace("window.OSAP_SOLD = false;", "window.OSAP_SOLD = " + sold + ";").replace("window.OSAP_SOLD_HOSTS = {};", "window.OSAP_SOLD_HOSTS = " + JSON.stringify(hosts || {}) + ";") }));
  /* a device that used them before: drive picked, the layers switched on */
  await page.addInitScript(() => { const s = (k, v) => localStorage.setItem(k, JSON.stringify(v)); s("osap-home", "map"); s("osap-route-prefs", { mode: "car" }); s("osap-rad", { on: true }); s("osap-plume", { on: true, gas: "no2" });
    s("osap-route-cur", { mode: "car", wps: [{ lat: 13.75, lon: 100.5, name: "A" }, { lat: 13.9, lon: 100.6, name: "B" }] }); });
  await page.goto(base + "#th");
  await page.waitForFunction(() => window.__asapMap && window.OSAP_ATAK && document.getElementById("ml-infra"), null, { timeout: 30000 });
  await page.waitForTimeout(3000);
  const a = await page.evaluate(() => ({ asp: !!document.getElementById("ml-asp"), rad: !!document.getElementById("ml-rad"), radOn: !!(window.OSAP_RAD && window.OSAP_RAD.on()), plume: !!document.getElementById("ml-plume"),
    evac: !document.querySelector('#atk-tools [data-atk="evac"]').hidden, menu: window.OSAP_ATAK.menuTools().some((t) => t.id === "evac"), guide: window.OSAP_GUIDE.sections().some((s) => s.id === "evac"),
    nav: /turn-by-turn|Truck/i.test(window.OSAP_GUIDE.content().find((s) => s.id === "route").html), cars: ["car", "truck", "foot"].map((m) => window.OSAP_ROADS(m)).join() }));
  await page.evaluate(() => document.querySelector('#atk-tools [data-atk="route"]').click());
  await page.waitForFunction(() => document.querySelector("#rt-modes button"), null, { timeout: 15000 });
  await page.waitForTimeout(2500);
  const b = await page.evaluate(() => ({ modes: [...document.querySelectorAll("#rt-modes button")].map((x) => x.dataset.mode).join(), on: (document.querySelector('#rt-modes [aria-pressed="true"]') || {}).dataset?.mode, evac: !document.getElementById("rt-evac").hidden,
    nav: !!document.querySelector('[data-rt="nav"]'), sum: document.getElementById("rt-sum").innerText }));
  if (process.env.OUT) await page.screenshot({ path: process.env.OUT + "/hides-" + (sold ? hosts ? "road" : "sold" : "free") + ".png" });
  await ctx.close();
  return { ...a, route: b, roads: roads.length, errors };
}
const [free, sold, road] = await Promise.all([run(false), run(true), run(true, { road: true })]);
ok(free.asp && free.rad && free.radOn && free.plume, "not sold: airspace, radiation and plumes are there and keep their saved state");
ok(!sold.asp && !sold.rad && !sold.radOn && !sold.plume, "sold: no airspace, radiation or plume row, and a saved radiation switch is off");
ok(free.evac && free.menu && free.guide && free.nav && free.route.evac && free.route.nav && free.route.modes === "car,truck,foot,bike,line", "not sold: road modes, Navigate and the evacuation planner are there (" + free.route.modes + ")");
ok(!sold.evac && !sold.menu && !sold.guide && !sold.nav && !sold.route.evac && !sold.route.nav, "sold, no router: no Navigate and no evacuation planner in the toolbar, Plans, Route or the guide");
ok(sold.route.modes === "line" && sold.route.on === "line" && sold.roads === 0 && /distance/i.test(sold.route.sum), "sold, no router: a saved drive opens as a straight line, with no road router asked (" + sold.route.modes + ", " + sold.roads + ")");
ok(road.cars === "true,false,false" && road.route.modes === "car,line" && road.route.on === "car" && road.route.nav && road.evac && road.menu && road.route.evac && road.guide, "sold with the routing key: Drive, Navigate and the evacuation planner are back (" + road.route.modes + ")");
for (const [n, x] of Object.entries({ free, sold, road })) ok(!x.errors.length, n + ": no page errors " + x.errors.slice(0, 2).join(" | "));
await browser.close(); server.close();
console.log(failed ? failed + " failed" : "all passed"); process.exit(failed ? 1 : 0);
