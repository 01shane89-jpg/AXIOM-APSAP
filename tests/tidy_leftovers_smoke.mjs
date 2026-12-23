// Leftovers the feature audit found (21 Dec 2026): the Area menu repeated three Plans tools that need no shape (Dive plan, Site
// survey, Drop zone), the folder tree's layer list carried the Tactical toolbar switch as if it were a map layer, and listed
// Power plants twice (Infrastructure's stand-in row and the power grid section's own switch).
// Run from the repo root: node tests/tidy_leftovers_smoke.mjs   (needs the playwright package and Chromium)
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
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
const p = await ctx.newPage();
const errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base, { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_PLACES, null, { timeout: 90000 });
await p.waitForTimeout(3000);
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) { const b = document.querySelector(".tdmap"); if (b) b.click(); } });
await p.waitForTimeout(400);
const menu = async (k) => { await p.click(`#atk-tools [data-atk="${k}"]`); await p.waitForTimeout(250); const ids = await p.$$eval("#atk-pop [data-pk]", (b) => b.map((x) => x.getAttribute("data-pk"))); await p.keyboard.press("Escape"); await p.waitForTimeout(150); return ids; };
const area = await menu("area"), plans = await menu("plans");
for (const k of ["dive", "survey", "dzso"]) {
  ok(!area.includes(k), `Area menu no longer repeats ${k}`);
  ok(plans.includes(k), `Plans menu still has ${k}`);
}
for (const k of ["lz", "satba", "wxbrief", "sum"]) ok(area.includes(k), `Area menu keeps ${k}, which works on the drawn area`);
ok(await p.evaluate(() => ["dive", "survey", "dzso"].every((k) => (window.OSAP_AREA_TOOLS || []).some((t) => t.id === k && t.point))), "the point tools stay registered (search and the Plans menu use them)");
const names = await p.evaluate(() => window.OSAP_PLACES.layers().map((x) => x.name));
ok(!names.includes("Tactical toolbar"), "the folder tree does not list the Tactical toolbar switch as a layer");
ok(names.filter((n) => n === "Power plants").length === 1, "the folder tree lists Power plants once (" + names.filter((n) => n === "Power plants").length + ")");
ok(names.length > 40, `the folder tree still lists the map layers (${names.length})`);
ok(!errors.length, "no page errors" + (errors.length ? " (" + errors[0] + ")" : ""));
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
