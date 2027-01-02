// Headless check that a daily summary built by rules never says "no AI" while it carries AI drafts, and that a source's AI digest
// with an older death toll is not printed under a headline that gives another (Indonesia, 1 Jan 2027: the PDF said "no AI" above AI
// digests, one of them saying one dead under a headline saying five). The summary is this test's own, served as Thailand's:
//  1. a day with a digest: the PDF and the tag name the AI parts; the clashing digest is left out, the agreeing one is printed.
//  2. a day with no digest and no AI watch line still says "built by rules, no AI".
// The page throws nothing. External hosts are blocked. Run from the repo root: node tests/daily_mixed_smoke.mjs  (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd(), now = Date.now(), stamp = (h) => new Date(now - h * 3600e3).toISOString().slice(0, 16) + "Z";
const ref = (n, title) => ({ outlet: "Example Times " + n, date: stamp(5), title, url: "https://example.org/" + n, flags: "" });
const ev = (text, n) => ({ text, refs: [n], where: "Example district", outlets: ["Example Times " + n], when: stamp(5) });
const DAY = { date: stamp(3).slice(0, 10), name: "Thailand", method: "rules", made: stamp(2), window: { from: stamp(27), to: stamp(3), hours: 24 }, basis: { reports: 3, outlets: 3 }, gaps: [], watch: [], fp: "test",
  bluf: [{ text: "Landslide kills five", refs: [1] }], events: [ev("Basarnas: Victims of Flood in Parigi Moutong Rise to 5, Ten Still Wanted", 1), ev("Floods leave 23 dead in the south", 2), ev("New bridge opens", 3)],
  refs: [ref(1, "Landslide kills five"), ref(2, "Floods leave 23 dead"), ref(3, "New bridge opens")] };
const DG = { "https://example.org/1": { what: "A flood hit three villages in Parigi Moutong, resulting in one death and 16 missing.", model: "Test model" }, "https://example.org/2": { what: "Twenty-three people died in flooding.", model: "Test model" } };
const CLASH = [["Landslide kills five in hill village", "One person died.", 1], ["Death toll from storms, floods in Paraguay rises to 28", "Storms killed 21 people.", 1], ["Floods in Ecuador and Kenya claim at least 237 lives", "Floods left 190 dead.", 1],
  ["Death toll from storms, floods in Paraguay rises to 28", "Twenty-eight people died in storms.", 0], ["Number of victims injured in blast rises to 12", "One person died and others were hurt.", 0], ["Injury toll in Kyiv strike rises to 11", "One person died.", 0], ["Scam victims rise to 40", "One victim died.", 0], ["Road toll rises to 90 baht", "A man died at the booth; the fee is 90 baht.", 0], ["Accidents rise 40 percent, deaths drop", "Six people died.", 0]];
let MODE = 1;
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  const js = (s) => { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(s); };
  if (path === "data/live/daily/th.js") return js('window.OSAP_DAILY=window.OSAP_DAILY||{};window.OSAP_DAILY["th"]=' + JSON.stringify({ days: [DAY] }) + ";");
  if (path === "data/live/digest.js") return js("window.OSAP_DIGEST=" + JSON.stringify({ label: "Draft, AI-generated, not analyst-approved", items: MODE === 1 ? DG : {} }) + ";");
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function look() {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1300, height: 860 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_DAILYQ && window.OSAP_PDF && window.TSAP, null, { timeout: 60000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => window.OSAP_DIGEST && document.querySelector("#td-daily .dlauto"), null, { timeout: 30000 });
  await p.waitForTimeout(500);
  const r = await p.evaluate((C) => {
    let ai = null; window.OSAP_PDF.print = (o) => { ai = o.ai; return Promise.resolve(); };
    const clash = C.map((c) => window.OSAP_DAILYQ._tollClash(c[0], c[1]));
    const tip = document.querySelector("#td-daily .dlauto").title, screen = document.querySelector("#td-daily").textContent;
    window.OSAP_DAILYQ.print(); return { clash, ai, tip, screen, pdf: document.getElementById("dl-print").textContent };
  }, CLASH);
  await ctx.close(); return { r, errors };
}
let { r, errors } = await look();
ok(!/no AI/.test(r.pdf) && /parts marked AI generated are AI drafts, not analyst-approved/.test(r.pdf) && r.ai === true, "the PDF with a digest names its AI parts: " + r.pdf.slice(0, 260));
ok(!/no AI/.test(r.tip) && /AI drafts/.test(r.tip), "so does the tag on screen");
ok(/Rise to 5/.test(r.pdf) && !/one death/.test(r.pdf + r.screen), "the real case: a digest saying one death is left out under \"Victims ... Rise to 5\"");
ok(r.clash.join() === CLASH.map((c) => !!c[2]).join(), "headline counts against digests, and victims who are not the dead: " + r.clash.join());
ok(/Twenty-three people died/.test(r.pdf) && /Twenty-three people died/.test(r.screen), "a digest whose toll agrees (23, in words) stays");
ok(!errors.length, "no page errors " + errors.join(" | "));
MODE = 2; ({ r, errors } = await look());
ok(/built by rules, no AI/.test(r.pdf) && /with no AI/.test(r.tip) && r.ai === false, "a day with no AI part still says so");
ok(!errors.length, "no page errors " + errors.join(" | "));
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "ALL PASSED");
process.exit(fails ? 1 : 0);
