// Headless check that news search on Today (assets/osap-news.js) answers for the open country before the large day files arrive
// (2026-12-28: a day of every country is 3 to 6 MB on the wire, so a phone on a weak signal waited for its own country's news).
// The page already loads the country's own headlines (data/history/<cc>.js); with every day file held back, a search in Taiwan
// finds them, says how far back they go and calls nothing absent; a headline also in a day file is listed once, then with its
// other countries; a data set picked searches only the day files; when the history cannot be read, search works from the day files as before; a
// history that arrives after the search still fills in.
// Run from the repo root: node tests/news_own_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const row = (cc, n, title, link) => [cc, day(n) + "T01:00", title, "", "Outlet " + link, "https://e.x/" + link, "", "", "", ""];
const DAYS = {
  [day(0)]: [["tw,jp", day(0) + "T01:00", "Coast guard ship nears Kinmen", "", "CNA", "https://e.x/dup", "", "", "sea", ""], row("us", 0, "Coast guard budget passes", "us1")],
  [day(-1)]: [row("us", -1, "Filler", "f1")], [day(-2)]: [row("us", -2, "Filler", "f2")], [day(-3)]: [row("us", -3, "Filler", "f3")],
};
const old = (n, title, link) => ({ title: "原文 " + link, title_en: title, date: day(n) + "T02:00", link: "https://e.x/" + link, outlet: "CNA", via: "RSS", mt: "m", state: false });
const HIST = { news: [{ ...old(0, "Coast guard ship nears Kinmen", "dup"), date: day(0) + "T01:00" }, old(-6, "Coast guard expels boats", "own6"), old(40, "Coast guard misdated", "bad")], updated: "" };
let histMode = "ok", histOpen; const histGate = new Promise((r) => (histOpen = r));
const MAN = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z", days: Object.keys(DAYS).sort().reverse().map((d) => ({ d, n: DAYS[d].length })),
  fields: [], flags: {}, topics: [{ id: "sea", name: "Sea", words: ["coast guard"], n: 1 }], views: [], relevance: { kept: 10, left_out: 0 } };
let open; const gate = new Promise((r) => (open = r));   // the older days wait until the test lets them through
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  const js = (t) => { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(t); };
  if (path === "data/history/tw.js") { if (histMode === "late") await histGate; if (histMode === "fail") { res.writeHead(404); return res.end(); }
    return js("window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST.tw=" + JSON.stringify(HIST) + ";"); }
  if (path === "data/live/news-index.js") return js("window.OSAP_NEWSIX=" + JSON.stringify(MAN) + ";");
  const m = path.match(/^data\/live\/news-index\/(\d{4}-\d{2}-\d{2})\.js$/);
  if (m) { if (!DAYS[m[1]]) { res.writeHead(404); return res.end(); }
    await gate;
    return js("window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" + JSON.stringify(m[1]) + "]=" + JSON.stringify(DAYS[m[1]]) + ";"); }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); localStorage.setItem("osap-mycc", JSON.stringify({ pins: ["tw"], role: "" })); } catch (e) {} });
const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
const go = async () => {
  await p.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_NEWSQ && window.OSAP_MYCC, null, { timeout: 60000 }); await p.waitForTimeout(2500);
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }); await p.waitForTimeout(800);
  if (await p.evaluate(() => (document.querySelector("#td-cc") || {}).value !== "tw")) { await p.selectOption("#td-cc", "tw", { force: true }); await p.waitForTimeout(1500); }
  await p.waitForSelector("#nq-q", { timeout: 15000 });
};
await go();
const type = async (q) => { await p.fill("#nq-q", q); await p.press("#nq-q", "Enter"); await p.waitForTimeout(500); };
const read = () => p.evaluate(() => {
  const t = (s) => (document.querySelector(s) || {}).textContent || "", rows = [...document.querySelectorAll(".nqrow")];
  return { stat: t(".nqstat"), wide: t(".nqwide:not(.nqnear) .nqwh"), none: t(".nqnone"), near: t(".nqnear"), older: !!document.querySelector('[data-nq="older"]'),
    real: rows.filter((r) => !r.querySelector(".nqmiss")).map((r) => r.querySelector(".nqh").textContent),
    close: rows.filter((r) => r.querySelector(".nqmiss")).map((r) => [r.querySelector(".nqh").textContent, r.querySelector(".nqmiss").textContent]) };
});
const near = (re) => p.waitForFunction((s) => new RegExp(s).test((document.querySelector(".nqstat") || {}).textContent || ""), re, { timeout: 15000 }).catch(() => {});
await p.waitForFunction(() => window.ASAP_HIST && window.ASAP_HIST.tw, null, { timeout: 20000 });

/* no day file has arrived */
await type("coast guard"); let R = await read();
ok(/^2 headlines filed under Taiwan so far/.test(R.stat) && R.real.length === 2, "before any day file: both of Taiwan's own headlines, the misdated one left out: " + R.stat + " " + JSON.stringify(R.real));
ok(/Taiwan back to \d+ [A-Z][a-z][a-z]/.test(R.stat), "it says how far back they go");
await type("zzqq"); R = await read();
ok(!/Nothing (on|filed)|No reporting/.test(R.none + R.wide), "nothing is called absent before the days are read");
await type("coast guard"); open(); await near("Searched 3 of 4"); await p.waitForTimeout(300); R = await read();
ok(/^2 headlines filed under Taiwan(?! so far)/.test(R.stat) && R.real.filter((t) => /Kinmen/.test(t)).length === 1, "after the day files: the headline in both is listed once: " + JSON.stringify(R.real));
ok(await p.evaluate(() => /Japan/.test([...document.querySelectorAll(".nqrow")].find((r) => /Kinmen/.test(r.textContent)).textContent)), "and now names its other country");
await p.click('[data-nqt="sea"]'); await p.waitForTimeout(300); R = await read();
ok(R.real.some((t) => /Kinmen/.test(t)) && !/back to/.test(R.stat), "a data set takes the day file's tags and claims no longer reach: " + R.stat);

/* the history cannot be read */
histMode = "fail"; await go(); await type("coast guard"); await near("Searched 3 of 4"); await p.waitForTimeout(300); R = await read();
ok(/^1 headline filed under Taiwan/.test(R.stat) && !/back to/.test(R.stat), "no history: the day files alone, and no claim to go further back: " + R.stat);
/* the history arrives after the search */
histMode = "late"; await go(); await type("coast guard"); await near("Searched 3 of 4"); histOpen(); await near("^2 headlines"); R = await read();
ok(/^2 headlines filed under Taiwan/.test(R.stat) && R.real.filter((t) => /Kinmen/.test(t)).length === 1, "a history that arrives late fills in, without repeats: " + R.stat);
ok(!errors.length, "no page errors " + JSON.stringify(errors));
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("news own-country smoke ok");
