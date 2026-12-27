// Headless check of news search on Today (assets/osap-news.js) for a story whose headlines use other words, and on a slow
// connection (owner 2026-12-27: "Trump call Taiwan china" in Taiwan read "0 headlines filed under Taiwan" and "Nothing filed
// under Taiwan in the last 1 day searched" while two of the three days were still downloading; the day's Trump, China and
// Taiwan stories did not say "call"). On a stand-in index whose older days are held back: while days are still being read the
// count says "so far" and nothing is called absent; once they are read the verdict is given. Headlines with all but one of the
// words are listed apart as close matches, each naming the word it lacks, never counted as matches; a -word still removes; the
// open country's name need not be in a headline filed under it; two words give no close matches; 3 or more matches give none.
// Run from the repo root: node tests/news_near_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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
  [day(0)]: [row("kr", 0, "Trump: China attack on Taiwan inevitable, may call it World War III", "all"), row("us", 0, "Trump warns China chip ban endangers Taiwan", "nocall"),
    row("tw", 0, "Trump reverses course: China chip control bill to be signed", "local"), row("tw", 0, "China calls drills routine", "notrump"),
    row("us", 0, "Trump golf weekend in Florida", "far"), row("tw", 0, "Typhoon damage closes Hualien road", "road")],
  [day(-1)]: [row("tw", -1, "Police raid in Taipei", "p1"), row("tw", -1, "Trump call with China leader ends", "own")],
  [day(-2)]: [row("tw", -2, "Police raid in Tainan", "p2"), row("tw", -2, "Police raid in Taichung", "p3")],
  [day(-3)]: [row("us", -3, "Filler", "fill")],
};
const MAN = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z", days: Object.keys(DAYS).sort().reverse().map((d) => ({ d, n: DAYS[d].length })),
  fields: [], flags: {}, topics: [], views: [], relevance: { kept: 10, left_out: 0 } };
let open; const gate = new Promise((r) => (open = r));   // the older days wait until the test lets them through
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (/^data\/history\//.test(path)) { res.writeHead(404); return res.end(); }   // the country's own real headlines are searched too (tests/news_own_smoke.mjs)
  const js = (t) => { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(t); };
  if (path === "data/live/news-index.js") return js("window.OSAP_NEWSIX=" + JSON.stringify(MAN) + ";");
  const m = path.match(/^data\/live\/news-index\/(\d{4}-\d{2}-\d{2})\.js$/);
  if (m) { if (!DAYS[m[1]]) { res.writeHead(404); return res.end(); }
    if (m[1] !== day(0)) await gate;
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
  const t = (s) => (document.querySelector(s) || {}).textContent || "", rows = [...document.querySelectorAll(".nqrow")];
  return { stat: t(".nqstat"), wide: t(".nqwide:not(.nqnear) .nqwh"), none: t(".nqnone"), near: t(".nqnear"), older: !!document.querySelector('[data-nq="older"]'),
    real: rows.filter((r) => !r.querySelector(".nqmiss")).map((r) => r.querySelector(".nqh").textContent),
    close: rows.filter((r) => r.querySelector(".nqmiss")).map((r) => [r.querySelector(".nqh").textContent, r.querySelector(".nqmiss").textContent]) };
});
const Q = "Trump call Taiwan china";

/* one of three days read */
await type(Q); await p.waitForFunction(() => /Searched 1 of 4 days/.test((document.querySelector(".nqobs") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
let R = await read();
ok(/0 headlines filed under Taiwan so far/.test(R.stat) && /reading the next day/.test(R.stat), "still reading: the count says so far: " + R.stat);
ok(/^Still searching Taiwan\./.test(R.wide) && !/Nothing filed/.test(R.wide), "still reading: Taiwan is not called empty: " + R.wide);
ok(!R.older, "still reading: older days are not offered yet");
if (OUT) await p.screenshot({ path: OUT + "/near-reading.png" });
await type("zzqq"); R = await read();
ok(/^Still searching\./.test(R.none) && !/Nothing on this in the last/.test(R.none), "still reading, no match anywhere: no verdict yet: " + R.none);

/* all three read */
open(); await type(Q);
await p.waitForFunction(() => /Searched 3 of 4 days/.test((document.querySelector(".nqobs") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
R = await read();
ok(/^0 headlines filed under Taiwan(?! so far)/.test(R.stat) && /Nothing filed under Taiwan in the last 3 days searched/.test(R.wide), "read: the verdict covers 3 days: " + R.wide);
ok(R.real.length === 1 && /World War III/.test(R.real[0]), "one headline has every word: " + JSON.stringify(R.real));
const miss = Object.fromEntries(R.close.map(([t, w]) => [t, w]));
ok(R.close.length === 4 && /^Close matches: 4 headlines/.test(R.near), "four close matches, apart from the count: " + JSON.stringify(R.close));
ok(/“call”/.test(miss["Trump warns China chip ban endangers Taiwan"]) && /“call”/.test(miss["Trump reverses course: China chip control bill to be signed"]), "each names the word it lacks; a headline filed under Taiwan need not say Taiwan");
ok(/“Taiwan”/.test(miss["Trump call with China leader ends"]), "one lacking only the country's own name says so");
ok(!R.close.some(([t]) => /golf|Hualien/.test(t)), "a headline lacking two words is not a close match");
if (OUT) { await p.evaluate(() => document.querySelector(".nqstat").scrollIntoView()); await p.screenshot({ path: OUT + "/near-read.png" }); }
await type(Q + " -chip"); R = await read();
ok(R.close.length === 2 && !R.close.some(([t]) => /chip/.test(t)), "-chip removes close matches with that word: " + JSON.stringify(R.close));
await type("Trump typhoon"); R = await read();
ok(!R.close.length && /Nothing on this in the last 3 days searched/.test(R.none), "two words: no close matches, the usual empty state");
await type("typhoon damage zzqq"); R = await read();
ok(R.close.length === 1 && /No headline has all these words in the last 3 days searched/.test(R.none), "none with every word: says so, then the close one: " + R.none);
await type("police raid tai"); R = await read();
ok(R.real.length === 3 && !R.close.length, "three matches in Taiwan: no close matches");
ok(!errors.length, "no page errors " + JSON.stringify(errors));
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("news close-match smoke ok");
