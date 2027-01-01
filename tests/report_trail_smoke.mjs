// A single report's Go deeper (QA note 19 Dec 2026, Okinawa > Local news, iPhone: "I'm not able to check which stories are
// connected to this one or see the trail"). A news report opened on its own (Local news, Top stories, the map) whose link is one of
// a grouped story's reports (data/live/threads/<cc>.js, assets/osap-threads.js) shows "Part of a story ... Go deeper" in its
// package; the button opens that story's Go deeper view (trail, connections). A report in no grouped story still shows
// its own trail (owner 23 Dec 2026: "A user needs to be able to easily follow the trail on any report in OSAP"; assets/osap-followtrail.js).
// Runs on the United States with the stored files, at 390 px (phone) and 1400 px. The page throws nothing. External hosts are blocked.
// Run from the repo root: node tests/report_trail_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd(), SHOTS = process.env.SHOTS || "", CC = process.env.CC || "us";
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
const want = await readFile(join(root, `data/live/threads/${CC}.js`), "utf8").then((t) => { const w = {}; new Function("window", t)(w); return w.OSAP_THREADS; });
if (!want.threads.length) { console.log("SKIP no thread in the stored file"); process.exit(0); }
const inThread = {};
want.threads.forEach((t) => t.rows.forEach((row) => { if (!inThread[row[5]]) inThread[row[5]] = t; }));

for (const opts of [{ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, { viewport: { width: 1400, height: 900 } }]) {
  const w = opts.viewport.width;
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#" + CC + "/news", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.select && window.OSAP_THREADSQ && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); });
  const ids = await p.evaluate((links) => {
    const R = window.TSAP.records.filter((r) => r.news);
    const hit = R.find((r) => links.includes(r.url)), miss = R.find((r) => !links.includes(r.url));
    return { hit: hit && { id: hit.id, url: hit.url }, miss: miss && miss.url };
  }, Object.keys(inThread));
  ok(!!ids.hit, `${w}px: a news report that is one of a grouped story's reports is on the page`);
  if (ids.hit) {
    const t = inThread[ids.hit.url];
    // record ids are given again when the feed history arrives, so each report is found by its link just before it opens
    const pick = (u) => p.evaluate((u) => { const r = window.TSAP.records.find((x) => x.news && x.url === u); if (r) window.TSAP.select(r.id, true); return !!r; }, u);
    await pick(ids.hit.url);
    await p.waitForSelector("[data-pkgdeep]:not([hidden]) [data-pkgdeepgo]", { timeout: 20000 }).catch(() => {});
    const g = await p.evaluate(() => { const e = document.querySelector("[data-pkgdeep]:not([hidden])"), b = e && e.querySelector("[data-pkgdeepgo]"), r = b && b.getBoundingClientRect();
      return e ? { txt: e.textContent, id: b ? b.getAttribute("data-pkgdeepgo") : "", h: r ? Math.round(r.height) : 0 } : null; });
    ok(g && g.id === t.id, `${w}px: the report's package shows Go deeper for its story (${g ? g.txt.slice(0, 90) : "none"})`);
    ok(g && g.txt.includes(t.t), `${w}px: the line names the story`);
    if (w === 390) ok(g && g.h >= 44, `390px: the button is a full-size touch target (${g ? g.h : 0} px)`);
    if (SHOTS) await p.screenshot({ path: SHOTS + "/report-trail-" + w + ".png" });
    if (g) {
      await p.click("[data-pkgdeepgo]");
      await p.waitForSelector("#thv .thpart", { timeout: 15000 }).catch(() => {});
      const v = await p.evaluate(() => { const b = document.querySelector("#thv"), h = b && b.querySelector("h2"); return b ? { h: h ? h.textContent : "", sx: b.scrollWidth - b.clientWidth } : null; });
      ok(v && v.h.includes(t.t), `${w}px: Go deeper opens that story's trail (${v ? v.h.slice(0, 60) : "not open"})`);
      ok(v && v.sx <= 1, `${w}px: the trail view does not scroll sideways`);
      if (SHOTS) await p.screenshot({ path: SHOTS + "/report-trail-open-" + w + ".png" });
      await p.keyboard.press("Escape");
    }
  }
  if (ids.miss) {
    await p.evaluate((u) => { const r = window.TSAP.records.find((x) => x.news && x.url === u); if (r) window.TSAP.select(r.id, true); }, ids.miss);
    await p.waitForSelector("[data-pkgdeep] [data-flwno]", { timeout: 15000 }).catch(() => {});
    const no = await p.evaluate(() => { const e = [...document.querySelectorAll("[data-pkgdeep]")].find((x) => x.getClientRects().length); return e && { why: (e.querySelector("[data-flwno]") || {}).textContent || "", all: e.textContent, steps: e.querySelectorAll("[data-flwsteps] li").length, go: !!e.querySelector("[data-pkgdeepgo]"), src: !!e.querySelector("[data-flwsrc]") }; });
    ok(no && no.why && no.steps > 0 && !/No trail/i.test(no.all) && !no.go && no.src, `${w}px: a report in no grouped story still shows its own trail, never no trail, and offers the source document (${no ? no.why.slice(0, 70) : "none"})`);
  }
  ok(errors.length === 0, `${w}px: no page errors` + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
