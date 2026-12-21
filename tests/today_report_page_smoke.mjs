// Headless check of the full-page report opened from Today (owner 2026-12-21: "when i click on a report from the today page, I
// want it to take me to a full page report with all the options available on that page. currently it brings me to the map";
// assets/osap-today.js pageOpen). A Top story's title opens its report as a full page over Today, not the map: the report's
// title, picture, details, See on map and Share, with the story's coverage bar and tools above. Back and Escape return to
// Today where it was; See on map leaves for the map. On a phone the report stays in the page (no bottom sheet). No sideways
// scroll, no page errors. External hosts are blocked. Run from the repo root: node tests/today_report_page_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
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

async function run(label, opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst button.tdsth").length >= 3 && document.querySelector(".tdnews [data-tdtool]"), null, { timeout: 60000 }).catch(() => {});
  /* the stories settle as the news, Story coverage and Go deeper's files finish loading: wait for two reads 2 s apart to match */
  let last = "";
  for (let i = 0; i < 15; i++) { const now = await p.evaluate(() => [...document.querySelectorAll(".tdnews .tdsth")].map((x) => x.textContent).join("|") + document.querySelectorAll(".tdnews [data-tdtool]").length); if (now === last) break; last = now; await p.waitForTimeout(2000); }
  // the first story whose tools show, so the page carries them too
  const pick = await p.evaluate(() => { const a = [...document.querySelectorAll(".tdnews .tdst")].find((x) => x.querySelector("button.tdsth") && x.querySelector("[data-tdtool]")) || [...document.querySelectorAll(".tdnews .tdst")].find((x) => x.querySelector("button.tdsth"));
    const b = a.querySelector("button.tdsth"); document.getElementById("today").scrollTop = 200; return { t: b.textContent, tools: !!a.querySelector("[data-tdtool]") }; });
  const pickBtn = () => p.locator(".tdnews button.tdsth", { hasText: pick.t.trim().slice(0, 60) }).first();
  await pickBtn().click();
  await p.waitForSelector("#td-page:not([hidden]) #td-rp .pkgt", { timeout: 10000 }).catch(() => {});
  const pg = await p.evaluate(() => { const g = document.getElementById("td-page"), r = g && g.getBoundingClientRect(), rp = document.getElementById("td-rp");
    return g && { shown: !g.hidden, full: r.width >= innerWidth - 1 && r.height >= innerHeight - 1, title: ((g.querySelector(".tdpgh") || rp.querySelector(".pkgt")) || {}).textContent || "", see: !!rp.querySelector("[data-seemap]"), share: /Share/.test(rp.textContent),
      tools: g.querySelectorAll(".tdpgtop [data-tdtool]").length, inPage: rp.parentNode && rp.closest("#td-page") === g, sheet: rp.classList.contains("pkgsheet"), today: window.OSAP_TODAY.isOpen(), back: document.activeElement && document.activeElement.hasAttribute("data-pgback") }; });
  ok(pg && pg.shown && pg.full, `${label}: a Top story opens as a full page, not the map`);
  ok(pg && pg.title.trim() === pick.t.trim(), `${label}: the page is that story's report ("${pg ? pg.title.slice(0, 50) : ""}")`);
  ok(pg && pg.see && pg.share, `${label}: with the report's own options (See on map, Share)`);
  ok(!pick.tools || (pg && pg.tools >= 3), `${label}: and the story's tools above it (${pg ? pg.tools : 0})`);
  ok(pg && pg.inPage && !pg.sheet, `${label}: the report stays in the page (no bottom sheet)`);
  ok(pg && pg.today && pg.back, `${label}: Today stays open behind it, and focus is on Back`);
  const sx = await p.evaluate(() => { const g = document.getElementById("td-page"); return g.scrollWidth - g.clientWidth; });
  ok(sx <= 1, `${label}: nothing scrolls sideways (${sx} px)`);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/today-report-page-${label}.png` });
  await p.click("[data-pgback]");
  const bk = await p.evaluate(() => ({ hidden: document.getElementById("td-page").hidden, today: window.OSAP_TODAY.isOpen(), y: document.getElementById("today").scrollTop }));
  ok(bk.hidden && bk.today && bk.y === 200, `${label}: Back returns to Today where it was (${bk.y} px)`);
  await pickBtn().click(); await p.waitForSelector("#td-page:not([hidden])", { timeout: 5000 }).catch(() => {});
  await p.keyboard.press("Escape");
  ok(await p.evaluate(() => document.getElementById("td-page").hidden && window.OSAP_TODAY.isOpen()), `${label}: Escape closes the page, Today stays`);
  await pickBtn().click(); await p.waitForSelector("#td-page:not([hidden]) #td-rp [data-seemap]", { timeout: 5000 }).catch(() => {});
  if (await p.$("#td-rp [data-seemap]")) {
    await p.click("#td-rp [data-seemap]"); await p.waitForTimeout(400);
    ok(await p.evaluate(() => document.getElementById("td-page").hidden && !window.OSAP_TODAY.isOpen()), `${label}: See on map leaves for the map`);
  }
  ok(errors.length === 0, `${label}: no page errors` + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await run("desktop", { viewport: { width: 1440, height: 900 } });
await run("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
