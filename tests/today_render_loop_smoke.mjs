// Headless check that Today settles once it is drawn (owner 2026-12-21, on a phone: "The app on a phone is unresponsive after
// loading", "No buttons work at all"). Today asked Go deeper's and the claim ledgers' files for the open country on every draw,
// and the answer for a file already in came back at once with a request to draw again, so Today drew itself every 60 ms for as
// long as it was open on any country but World: a fast PC stayed half busy, a phone had no time left to answer a tap.
// Here Today opens on a country (United States) at a phone's size with a 4x slower processor, its stories and their tools come
// in, and then over 5 s Today must change at most a few times (it redrew about 80 times), the page must spend under a third of that time
// busy, and a tap on Settings must open it within a second. World (which loads those files per story) is checked the same way.
// External hosts are blocked. Run from the repo root: node tests/today_render_loop_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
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

async function run(cc, label) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#" + cc + "/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst").length >= 3, null, { timeout: 60000 }).catch(() => {});
  if (cc !== "ww") await p.waitForFunction(() => document.querySelector(".tdnews [data-tdtool]"), null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(3000); // the last files (news pictures, weather) settle
  const cdp = await ctx.newCDPSession(p); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const m = await p.evaluate(() => new Promise((done) => {
    let draws = 0, busy = 0;
    const mo = new MutationObserver((l) => { if (l.some((r) => r.type === "childList" && r.addedNodes.length)) draws++; });
    mo.observe(document.getElementById("today"), { childList: true, subtree: true });
    let po = null; try { po = new PerformanceObserver((l) => { for (const e of l.getEntries()) busy += e.duration; }); po.observe({ type: "longtask" }); } catch (e) {}
    setTimeout(() => { mo.disconnect(); if (po) po.disconnect(); done({ draws, busy: Math.round(busy) }); }, 5000);
  }));
  ok(m.draws <= 6, `${label}: Today settles once drawn (${m.draws} changes in 5 s)`);
  ok(m.busy < 1700, `${label}: the page is mostly free once Today is drawn (${m.busy} ms of long tasks in 5 s on a 4x slower processor)`);
  // a tap is answered: Today's Settings button opens its menu within a second
  const box = await p.evaluate(() => { const b = document.querySelector("#today [data-tdset]"); if (b) b.scrollIntoView({ block: "center" });
    if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  if (box) {
    const t0 = Date.now(); await p.touchscreen.tap(box.x, box.y);
    const shown = await p.waitForFunction(() => window.OSAP_TIDY && window.OSAP_TIDY.isOpen() || (document.querySelector("#today [data-tdset]") || {}).getAttribute?.("aria-expanded") === "true", null, { timeout: 4000 }).then(() => true).catch(() => false);
    const ms = Date.now() - t0;
    ok(shown && ms < 1000, `${label}: a tap on Settings opens it in ${ms} ms`);
  } else ok(false, `${label}: a Settings button is on screen`);
  ok(!errors.length, `${label}: no page errors ${errors.slice(0, 2).join(" | ")}`);
  await ctx.close();
}
await run("us", "United States");
await run("ww", "World");
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
