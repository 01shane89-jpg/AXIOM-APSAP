// Headless check that the phone's drag-up list sheet follows the last tool used, and that the data sets note is never over the map.
// owner, 18 Dec 2026 (phone, Taiwan, Social media open, NAI 1 drawn): "The drag up info panel is reading social media data but that
// was a few tools ago. The drag up panel should always be the latest tool I was using." and, of the "Social media is not on the
// map / Show on map" banner: "This popup ... is annoying. Let's not have that type of popup on the map".
// Phone: with Social media open the bar names Social media; pressing Area puts the Area card in the sheet and the bar names Area;
// drawing a shape shows its size and the Area menu's choices; Delete runs through the toolbar's own code; Back, or opening a data
// set, gives the data set back. A shape put back on page load does not take the sheet (negative). Desktop: the Details panel
// follows Area the same way. The note: none inside the map at any width; it sits at the top of the list and the phone bar repeats it.
// External hosts are blocked. Run from the repo root: node tests/sheet_last_tool_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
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

async function open(opts, { hash = "#tw/timeline", area = null } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((a) => { try { localStorage.setItem("osap-home", "map"); if (a) localStorage.setItem("asap-area-tw", JSON.stringify(a)); } catch (e) {} }, area);
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + hash, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_RAILFEAT && window.OSAP_AREAFEAT && window.OSAP_ATAK && window.TSAP && window.TSAP.areaApi && window.TSAP.records.length > 0, null, { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { const T = window.OSAP_TODAY; if (T && T.isOpen && T.isOpen()) T.hide(); }); await p.waitForTimeout(400);
  /* Social media opened from its tab, as owner had it */
  await p.evaluate(() => document.querySelector('#view-seg button[data-view="social"]').click()); await p.waitForTimeout(1200);
  return { ctx, p, errors };
}
const st = (p) => p.evaluate(() => {
  const g = (s) => { const e = document.querySelector(s); return e ? e.textContent : ""; }, f = document.getElementById("rail-feat");
  const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0;
  const note = document.querySelector(".rail > .dshint");
  return { bar: g("#rail-handle .grab b"), small: g("#rail-handle .grab small"), view: document.documentElement.getAttribute("data-view"),
    card: vis(f), feat: f ? f.getAttribute("data-feat") : "", text: f && vis(f) ? f.innerText : "", back: g("#rail-feat .rfback"),
    mapNote: !!window.__asapMap.getContainer().querySelector(".dshint"), note: note && !note.hidden ? note.textContent : "", sheet: document.documentElement.getAttribute("data-sheet") };
});
const shape = (p) => p.evaluate(() => { const c = window.__asapMap.getCenter(); window.TSAP.areaApi.setArea([[c.lat - 0.3, c.lng - 0.3], [c.lat + 0.3, c.lng - 0.3], [c.lat + 0.3, c.lng + 0.3], [c.lat - 0.3, c.lng + 0.3]]); });

// ---------- phone ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  let s = await st(p);
  ok(s.view === "social" && /^Social media/.test(s.bar) && !s.card, "phone: Social media open, the sheet bar names it " + JSON.stringify({ view: s.view, bar: s.bar }));
  ok(!s.mapNote, "phone: no data sets note over the map (negative)");
  ok(/Social media is not on the map/.test(s.note) && /Show on map/.test(s.note), "phone: the note sits at the top of the list: " + JSON.stringify(s.note));
  ok(/not on the map/.test(s.small) && /Show on map/.test(s.small), "phone: the sheet bar repeats it: " + JSON.stringify(s.small));
  await p.tap('#atk-tools [data-atk="area"]'); await p.waitForTimeout(600);
  s = await st(p);
  ok(s.card && s.feat === "area" && /^Area/.test(s.bar), "phone: pressing Area puts the Area card in the sheet and the bar names Area " + JSON.stringify({ bar: s.bar, feat: s.feat }));
  ok(/No area drawn yet/.test(s.text) && /Lasso/.test(s.text), "phone: with no shape the card offers the ways to draw one");
  ok(!/not on the map/.test(s.small), "phone: the bar no longer talks about the data set");
  await p.keyboard.press("Escape"); await p.evaluate(() => document.body.click());
  await shape(p); await p.waitForTimeout(600);
  s = await st(p);
  ok(/^Area · .*km/.test(s.bar), "phone: a shape drawn: the bar gives its size " + JSON.stringify(s.bar));
  ok(/Drawn area/.test(s.text) && /Summarize area/.test(s.text) && /Delete shape/.test(s.text) && /Save/.test(s.text), "phone: the card lists the Area menu's choices");
  ok(/Back to Social media/.test(s.back), "phone: Back names the data set under it: " + JSON.stringify(s.back));
  await p.evaluate(() => window.ASAP_PHONE.setSheet("half")); await p.waitForTimeout(400);
  if (OUT) await p.screenshot({ path: OUT + "/sheet-area-phone.png" });
  // the card's Delete runs through the toolbar's own Area menu code: the shape goes and the card goes back to the draw choices
  await p.evaluate(() => document.querySelector('#rail-feat [data-af="clear"]').click()); await p.waitForTimeout(700);
  s = await st(p);
  ok(!(await p.evaluate(() => window.TSAP.areaApi.area())) && s.card && /No area drawn yet/.test(s.text), "phone: Delete shape removes the shape and the card offers drawing again");
  await p.evaluate(() => document.querySelector("#rail-feat .rfback").click()); await p.waitForTimeout(500);
  s = await st(p);
  ok(!s.card && /^Social media/.test(s.bar), "phone: Back gives the sheet back to Social media " + JSON.stringify(s.bar));
  // a later tool, then another data set: the newest choice wins each time
  await p.tap('#atk-tools [data-atk="area"]'); await p.waitForTimeout(400); await p.keyboard.press("Escape");
  ok((await st(p)).feat === "area", "phone: Area pressed again takes the sheet");
  await p.evaluate(() => document.querySelector('#view-seg button[data-view="news"]').click()); await p.waitForTimeout(800);
  s = await st(p);
  ok(!s.card && s.view === "news" && !/^Area/.test(s.bar), "phone: opening another data set after the tool shows that data set " + JSON.stringify({ bar: s.bar, view: s.view }));
  ok(!s.mapNote, "phone: still no note over the map");
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- phone: a shape put back from the last visit does not take the sheet (negative) ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, { area: [[23.6, 120.8], [24.0, 120.8], [24.0, 121.2], [23.6, 121.2]] });
  const s = await st(p);
  ok(!s.card && /^Social media/.test(s.bar), "phone: a shape restored on load leaves the sheet on Social media " + JSON.stringify({ bar: s.bar, card: s.card }));
  ok(errors.length === 0, "phone restore: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- desktop ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1440, height: 900 } });
  let s = await st(p);
  ok(!s.mapNote && /Social media is not on the map/.test(s.note), "desktop: the note is at the top of the Details panel, not over the map");
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="area"]').click()); await p.waitForTimeout(400); await p.keyboard.press("Escape");
  await shape(p); await p.waitForTimeout(500);
  s = await st(p);
  ok(s.card && s.feat === "area" && /Drawn area/.test(s.text), "desktop: the Details panel follows the Area tool");
  ok(await p.evaluate(() => getComputedStyle(document.querySelector(".rail > .dshint")).display === "none"), "desktop: the data set's note steps aside with the rest of its panel");
  if (OUT) await p.screenshot({ path: OUT + "/sheet-area-desktop.png" });
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
