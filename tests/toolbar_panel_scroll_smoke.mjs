// Headless check that the toolbar's panels scroll with a real mouse wheel (QA note, 31 Dec 2026: "still unable to scroll down any
// further on the data set drop down than what is shown on the page"). The list sat in an inner scroll box that had nothing to
// scroll and kept the wheel to itself, so scrollTop set from a script worked while the wheel did nothing: only the mouse is used here.
//   1. Data sets, Weather and Overlays: when a panel is longer than the screen, the wheel reaches its last row
//   2. onboarding Day 2: wheel down to "Earthquakes and hazards", tick it, open its reports, wheel that list
//   3. the map does not zoom while a panel is being scrolled
//   4. phone and laptop: the find bar in Overlays scrolls away and never covers the layers
// External hosts are blocked. Run from the repo root: node tests/toolbar_panel_scroll_smoke.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml" };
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
const BODY = "#atk-om .atk-omb";
const at = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return { top: Math.round(e.scrollTop), end: e.scrollHeight - e.clientHeight }; }, sel);
async function wheel(p, sel, dy) { const r = await p.locator(sel).boundingBox(); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.wheel(0, dy); await p.waitForTimeout(400); }
const navGone = (p) => p.evaluate(() => { const b = document.querySelector("#atk-om .atk-omb"), n = b.querySelector(".mlnav"); b.scrollTop = n.offsetTop + n.offsetHeight + 40; const gone = n.offsetHeight > 0 && n.getBoundingClientRect().bottom <= b.getBoundingClientRect().top + 1; b.scrollTop = 200; return gone; });
const zoom = (p) => p.evaluate(() => window.__asapMap.getZoom());

/* the two laptop screens the notes came from */
await Promise.all([[1440, 778], [1374, 673]].map(async ([width, height]) => {
  const size = `${width}x${height}`;
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width, height } });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#ph/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.records && window.TSAP.records.length > 0 && window.OSAP_TODAY && document.querySelector("#ml-ds [data-dsopen]"), null, { timeout: 90000 });
  await p.evaluate(() => { if (window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); });
  await p.waitForTimeout(2000);
  const z = await zoom(p), press = async (name) => { const x = p.locator("#atk-om:not([hidden]) button").first(); if (await x.count() && await x.isVisible()) { await x.click(); await p.waitForTimeout(300); } await p.locator("#atk-tools button", { hasText: name }).first().click({ timeout: 8000 }); await p.waitForTimeout(600); };
  for (const name of ["Weather", "Overlays", "Data sets"]) {
    await press(name);
    const a = await at(p, BODY);
    ok(a.top === 0, `${size} ${name} opens at its top ` + JSON.stringify(a));
    if (name === "Data sets") ok(a.end > 300, `${size} Data sets is longer than the screen, so it has to scroll ` + JSON.stringify(a));
    await wheel(p, BODY, 200); const b = await at(p, BODY);
    ok(b.top >= Math.min(200, a.end) - 1, `${size} ${name}: the wheel scrolls the panel ` + JSON.stringify(b));
    if (name === "Overlays") ok(await navGone(p), `${size} Overlays: the find bar scrolls away with the list`);
    await wheel(p, BODY, 20000); const c = await at(p, BODY);
    ok(c.top >= c.end - 1, `${size} ${name}: the wheel reaches the last row ` + JSON.stringify(c));
  }
  /* Day 2: down to Earthquakes and hazards by wheel, then tick the box, then the words */
  await wheel(p, BODY, -20000);
  const row = p.locator("#ml-ds .dsrow, #ml-ds li, #ml-ds label, #ml-ds div").filter({ has: p.locator("[data-dsopen]", { hasText: "Earthquakes and hazards" }) }).last();
  const seen = () => row.evaluate((e) => { const r = e.getBoundingClientRect(), o = document.querySelector("#atk-om .atk-omb").getBoundingClientRect(); return r.top >= o.top && r.bottom <= o.bottom; });
  let n = 0; while (!(await seen()) && n++ < 40) await wheel(p, BODY, 120);
  ok(await seen(), `${size} Day 2: the wheel brings Earthquakes and hazards into view`);
  const hit = async (loc) => { const r = await loc.boundingBox(); await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await p.waitForTimeout(900); };
  const box = row.locator("input[type=checkbox]").first();
  await hit(box); ok(await box.isChecked(), `${size} Day 2: its box can be ticked`);
  await hit(row.locator("[data-dsopen]").first());
  await p.waitForFunction(() => /Reports: Earthquakes and hazards/.test(document.querySelector(".rail").textContent.replace(/\s+/g, " ")), null, { timeout: 15000 }).catch(() => {});
  const l = await at(p, ".rail"); await wheel(p, ".rail", 400); const m = await at(p, ".rail");
  ok(l.end > 0 && m.top > l.top, `${size} Day 2: the list of its reports opens on the right and the wheel scrolls it ` + JSON.stringify([l, m]));
  ok((await zoom(p)) === z, `${size} the map did not zoom while the panels were scrolled`);
  ok(!errors.length, `${size} no page errors ` + errors.join(" | "));
  if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}-${width}.png` });
  await ctx.close();
}));
{
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 797 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage();
  await p.goto(base + "#ph/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_ATAK && window.OSAP_TODAY && document.querySelector("#ml-ds [data-dsopen]"), null, { timeout: 90000 });
  await p.evaluate(() => { if (window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); }); await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="overlays"]').click()); await p.waitForTimeout(800);
  ok(await navGone(p), "phone Overlays: the find bar scrolls away with the list");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : "all passed"); process.exit(fails ? 1 : 0);
