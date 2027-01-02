// Headless check of the Boolean search OSAP writes for plain words on Today (assets/osap-news.js, auto() in assets/osap-boolq.js;
// owner 2026-12-28, "have a search automatically apply Boolean"). On a stand-in index: "Trump call Taiwan china" is searched as
// Trump AND (Taiwan OR Taipei) AND (China OR Chinese OR Beijing), shown with an Edit button; "call" only ranks; newer headlines
// from other countries about the open country lead the older ones filed under it; a typed Boolean is followed exactly, and one
// that cannot be read says why. Run from the repo root: node tests/news_bool_smoke.mjs   (needs playwright; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const row = (cc, n, title, link) => [cc, day(n) + "T01:00", title, "", "Outlet " + link, "https://e.x/" + link, "", "", "", ""];
const DAYS = {
  [day(0)]: [row("us", 0, "Trump warns Beijing: attack on Taiwan inevitable", "beijing"), row("kr", 0, "Trump on China and Taiwan: may call it World War III", "call"),
    row("jo", 0, "Trump: chip limits on China could start a world war", "notaiwan"), row("us", 0, "Trump golf weekend in Florida", "far"), row("us", 0, "Xi speaks on Taiwan", "xi")],
  [day(-1)]: [row("tw", -1, "Police raid in Taipei", "p1")],
  [day(-2)]: [row("tw", -2, "Trump says Taiwan chips are made in China", "t1"), row("tw", -2, "Trump remark on Taiwan and China denied", "t2"), row("tw", -2, "Taipei answers Trump on China chips", "t3")],
  [day(-3)]: [row("us", -3, "Filler", "fill")],
};
const MAN = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z", days: Object.keys(DAYS).sort().reverse().map((d) => ({ d, n: DAYS[d].length })),
  fields: [], flags: {}, topics: [], views: [], relevance: { kept: 10, left_out: 0 } };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (/^data\/history\//.test(path)) { res.writeHead(404); return res.end(); }   // the country's own real headlines are searched too (tests/news_own_smoke.mjs)
  const js = (t) => { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(t); };
  if (path === "data/live/news-index.js") return js("window.OSAP_NEWSIX=" + JSON.stringify(MAN) + ";");
  const m = path.match(/^data\/live\/news-index\/(\d{4}-\d{2}-\d{2})\.js$/);
  if (m) { if (!DAYS[m[1]]) { res.writeHead(404); return res.end(); }
    return js("window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" + JSON.stringify(m[1]) + "]=" + JSON.stringify(DAYS[m[1]]) + ";"); }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, deviceScaleFactor: OUT ? 2 : 1 });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); localStorage.setItem("osap-mycc", JSON.stringify({ pins: ["tw"], role: "" })); } catch (e) {} });
const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_NEWSQ && window.OSAP_MYCC, null, { timeout: 60000 }); await p.waitForTimeout(2500);
await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }); await p.waitForTimeout(800);
if (await p.evaluate(() => (document.querySelector("#td-cc") || {}).value !== "tw")) { await p.selectOption("#td-cc", "tw", { force: true }); await p.waitForTimeout(1500); }
await p.waitForSelector("#nq-q", { timeout: 15000 });
const type = async (q) => { await p.fill("#nq-q", q); await p.press("#nq-q", "Enter"); await p.waitForTimeout(500); };
const read = () => p.evaluate(() => {
  const t = (s) => (document.querySelector(s) || {}).textContent || "";
  return { stat: t(".nqstat"), bool: t(".nqbq"), line: t(".nqbool"), bad: t(".nqbad"), fresh: t(".nqnew"), sort: (document.querySelector("#nq-sort") || {}).value, box: document.querySelector("#nq-q").value,
    rows: [...document.querySelectorAll(".nqrow")].map((r) => r.querySelector(".nqh").textContent), miss: [...document.querySelectorAll(".nqmiss")].map((e) => e.textContent) };
});
const Q = "Trump call Taiwan china", BQ = "Trump AND (Taiwan OR Taipei) AND (China OR Chinese OR Beijing)";

/* plain words: the Boolean is written, shown and explained */
await type(Q); await p.waitForFunction(() => /Searched 3 of 4 days/.test((document.querySelector(".nqobs") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
let R = await read();
ok(R.bool === BQ, "the search written for plain words is shown: " + R.bool);
ok(/“call” only moves a headline up/.test(R.line), "the word that only ranks is named");
ok(/^3 headlines filed under Taiwan/.test(R.stat), "three filed under Taiwan, the Taipei one too: " + R.stat);
ok(/Newer from other countries: 2 headlines/.test(R.fresh) && /call it World War III/.test(R.rows[0]) && /Beijing/.test(R.rows[1]), "newer headlines from abroad lead, the one that says call first: " + JSON.stringify(R.rows));
ok(R.rows.indexOf("Trump: chip limits on China could start a world war") > 4 && R.miss.includes("Without “Taiwan”"), "one that never names Taiwan is a close match, after the real ones");
ok(R.sort === "rel", "best first when a word only ranks");
if (OUT) { await p.evaluate(() => document.querySelector(".nqstat").scrollIntoView()); await p.screenshot({ path: OUT + "/bool.png" }); }

/* Edit puts the Boolean in the box; what is typed is then followed exactly */
await p.click('[data-nq="edit"]'); await p.waitForTimeout(400); R = await read();
ok(R.box === BQ, "Edit puts the Boolean in the box: " + R.box);
await p.press("#nq-q", "Enter"); await p.waitForTimeout(400); R = await read();
ok(/followed exactly/.test(R.line) && !R.miss.length && /^3 headlines/.test(R.stat), "an edited search is followed exactly, with no close matches: " + R.line);
await type("Xi OR golf"); await p.click('[data-nq="all"]').catch(() => {}); await p.waitForTimeout(400); R = await read();
ok(R.rows.length === 2 && R.rows.every((t) => /Xi|golf/.test(t)), "OR finds either: " + JSON.stringify(R.rows));
await type("Trump AND Taiwan NOT chips"); R = await read();
ok(R.rows.length === 3 && !R.rows.some((t) => /chips/i.test(t)), "NOT leaves out: " + JSON.stringify(R.rows));
await type("Trump AND (Taiwan"); R = await read();
ok(/cannot run this Boolean search yet/.test(R.bad) && !R.rows.length, "an unfinished Boolean says what is wrong: " + R.bad);
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "no sideways scroll on a phone");
ok(!errors.length, "no page errors " + JSON.stringify(errors));
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("news Boolean smoke ok");
