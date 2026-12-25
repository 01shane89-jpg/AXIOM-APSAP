// Data health panel opened from the header badge stays ON TOP of the map's tool rail on a phone (owner, iPhone, 14 Dec 2026:
// "The info box is behind the map items"). The header is a stacking context (sticky, z-index 900) and #atk-tools sits at
// z-index 1000, so assets/osap-health.js lifts the header (class ohp-on) only while its panel is open. 390 px phone, map start
// screen, external hosts blocked. Run from the repo root: node tests/health_on_top_smoke.mjs   (SHOTS=dir saves a screenshot)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const T = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const b = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": T[extname(path)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const br = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const now = Date.now(), iso = (minAgo) => new Date(now - minAgo * 60000).toISOString().slice(0, 19) + "Z";
/* a long panel, so it reaches down past the rail */
const health = { v: 1, asof: iso(5), amberMin: 40, downMin: 60,
  feeds: Array.from({ length: 6 }, (_, i) => ({ id: "f" + i, name: "Feed number " + i + " with a long name", key: i < 2, maxMin: 30, asof: iso(120 + i) })),
  quiet: { n: 0, list: [] } };
const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
/* the map start screen (Today's footer): this test works on the map, and the app opens on Today since 2026-12-19 */
await ctx.addInitScript(() => { try { if (!localStorage.getItem("osap-home")) localStorage.setItem("osap-home", JSON.stringify("map")); } catch (e) {} });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.route(/\/data\/live\/health\.json(\?|$)/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(health) }));
const p = await ctx.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto(base, { waitUntil: "domcontentloaded" });
await p.waitForSelector("header #osap-health .ohb", { timeout: 30000 });
await p.waitForSelector("#atk-tools", { state: "attached", timeout: 30000 });
await p.waitForTimeout(1500);
await p.click("header #osap-health .ohb");
await p.waitForSelector("header .ohp", { timeout: 5000 });
await p.waitForTimeout(400);
const r = await p.evaluate(() => {
  const pn = document.querySelector("header .ohp"), rail = document.getElementById("atk-tools");
  const a = pn.getBoundingClientRect(), b = rail.getBoundingClientRect();
  const x0 = Math.max(a.left, b.left) + 2, x1 = Math.min(a.right, b.right) - 2, y0 = Math.max(a.top, b.top) + 2, y1 = Math.min(a.bottom, b.bottom) - 2;
  let pts = 0, under = 0;
  if (x1 > x0 && y1 > y0) for (let y = y0; y < y1; y += 24) for (let x = x0; x < x1; x += 12) { pts++; const e = document.elementFromPoint(x, y); if (!e || !pn.contains(e)) under++; }
  return { pts, under, lifted: document.querySelector("header").classList.contains("ohp-on") };
});
ok(r.pts > 20, "the panel overlaps the tool rail on a 390 px phone (" + r.pts + " points checked), so the test means something");
ok(r.under === 0, "every point where they overlap shows the panel, not the rail (" + r.under + " under)");
ok(r.lifted, "the header is lifted while its panel is open");
if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/health_on_top.png" });
await p.mouse.click(200, 800);
await p.waitForTimeout(300);
const after = await p.evaluate(() => ({ open: !!document.querySelector(".ohp"), lifted: document.querySelector("header").classList.contains("ohp-on") }));
ok(!after.open && !after.lifted, "a tap outside closes the panel and the header drops back to its usual layer");
ok(errs.length === 0, "no page errors" + (errs.length ? ": " + errs.join(" | ") : ""));
await br.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
