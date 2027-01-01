// Headless check of "Clear the search" in news search on Today (assets/osap-news.js, owner 2027-01-01: a long list of headlines
// reads as a different page): the button is there only while a search or a data set is on, beside the box; far down a long list
// the same button with the searched words stays on screen; one tap empties the box, the results, the "Go to" row, the data set and
// the filters and goes back to the top of Today. On a computer and on a phone.
// Run from the repo root: node tests/news_clear_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const at = (n, hh) => day(n) + "T" + hh;
const row = (cc, d, title, outlet, link) => [cc, d, title, "", outlet, "https://e.x/" + link, "", "", "", ""];
const DAYS = {
  [day(0)]: Array.from({ length: 12 }, (_, i) => row("us", at(0, "00:0" + (i % 10)), "New Mexico outage report number " + i, "AP", "a" + i)),
  [day(-1)]: Array.from({ length: 28 }, (_, i) => row("us", at(-1, "10:" + (10 + i)), "Outage in New Mexico town " + i, "UPI", "b" + i)),
  [day(-2)]: [row("us", at(-2, "18:00"), "Quiet day", "UPI", "c")],
};
for (const d in DAYS) DAYS[d].forEach((r) => { r[8] = "power"; });
const MAN = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z",
  days: Object.keys(DAYS).sort().reverse().map((d) => ({ d, n: DAYS[d].length })),
  fields: ["cc", "date", "title", "orig", "outlet", "link", "summary", "flags", "topics", "views"], flags: {}, topics: [{ id: "power", name: "Power cuts", words: ["outage"] }], views: [], relevance: { kept: 10, left_out: 0 } };
const asked = [];
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (/^data\/history\//.test(path)) { res.writeHead(404); return res.end(); }   // the country's own real headlines are searched too (tests/news_own_smoke.mjs)
  if (path === "data/live/news-index.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); return res.end("window.OSAP_NEWSIX=" + JSON.stringify(MAN) + ";"); }
  const m = path.match(/^data\/live\/news-index\/(\d{4}-\d{2}-\d{2})\.js$/);
  if (m) { asked.push(m[1]); if (!DAYS[m[1]]) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/javascript" });
    return res.end("window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" + JSON.stringify(m[1]) + "]=" + JSON.stringify(DAYS[m[1]]) + ";"); }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const state = (p) => p.evaluate(() => {
  const vis = (e) => { if (!e || !e.getClientRects().length) return false; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; };
  const top = (e) => { if (!vis(e)) return false; const r = e.getBoundingClientRect(); return [0.08, 0.5, 0.92].every((k) => e.contains(document.elementFromPoint(r.left + r.width * k, r.top + r.height / 2))); };   // all of it: nothing lies over it
  const q = (s) => document.querySelector(s);
  return { box: q("#nq-q").value, rows: document.querySelectorAll(".nqrow").length, by: top(q(".nqform .nqcs")), bar: top(q(".nqfloat .nqcs")) && top(q(".nqfw")), words: q(".nqfw").textContent,
    h: Math.round(q(".nqfloat .nqcs").getBoundingClientRect().height), scroll: q("#today").scrollTop, hints: (q(".fa-hints") || { hidden: true }).hidden, chip: document.querySelectorAll('.nqchips [aria-pressed="true"]').length,
    res: q(".nqres").textContent.trim(), focus: document.activeElement && document.activeElement.id, wide: q("#today").scrollWidth > q("#today").clientWidth, open: window.OSAP_TODAY.isOpen(), badge: !!q(".nqbadge"), url: location.href };
});
async function walk(name, opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("t-init")) { sessionStorage.setItem("t-init", "1"); localStorage.setItem("osap-home", "today"); } } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_NEWSQ, null, { timeout: 60000 }); await p.waitForTimeout(2500);
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }); await p.waitForTimeout(800);
  await p.selectOption("#td-cc", "us", { force: true }); await p.waitForTimeout(1500);
  await p.waitForSelector("#nq-q", { timeout: 15000 });
  const shot = async (n) => { if (OUT) await p.screenshot({ path: OUT + "/clear-" + name + "-" + n + ".png" }); };
  let R = await state(p); const url = R.url;
  ok(!R.by && !R.bar && !R.rows, name + ": no button before a search");
  const search = async () => { await p.fill("#nq-q", "new mexico"); await p.press("#nq-q", "Enter"); await p.waitForFunction(() => document.querySelectorAll(".nqrow").length > 20, null, { timeout: 20000 }); await p.waitForTimeout(500); };
  await search(); R = await state(p); await shot("1-results");
  ok(R.by && !R.bar && R.rows === 30 && !R.hints, name + ": the button is beside the box with the results, only once: " + JSON.stringify(R).slice(0, 160));
  await p.click(".nqform .nqcs"); await p.waitForTimeout(400); R = await state(p); await shot("2-cleared");
  const clean = (R) => R.box === "" && !R.rows && !R.res && !R.by && !R.bar && R.hints && !R.chip && !R.badge && R.scroll === 0 && R.open && R.url === url;
  ok(clean(R), name + ": one tap and Today is as it opened: " + JSON.stringify(R));
  ok(opts.hasTouch ? R.focus !== "nq-q" : R.focus === "nq-q", name + ": focus " + (opts.hasTouch ? "leaves the box, so no keyboard opens" : "is back in the box") + ": " + R.focus);
  // far down the list, with a filter on
  await search(); R = await state(p);
  ok(/filed under United States/.test(R.res), name + ": the next search is still of the open country: " + R.res.slice(0, 60));
  await p.click('[data-nq="more"]'); await p.click(".nqfbtn"); await p.click('[data-nqf="src"][data-v="feed"]'); await p.click(".nqfbtn"); await p.waitForTimeout(300);
  await p.evaluate(() => { const r = [...document.querySelectorAll(".nqrow")]; r[Math.floor(r.length / 2) - 3].scrollIntoView({ block: "end" }); }); await p.waitForTimeout(500);
  R = await state(p); await shot("3-far-down");
  ok(R.scroll > 300 && !R.by && R.bar && R.h >= 40 && /Results: new mexico/.test(R.words) && !R.wide && R.badge, name + ": far down the list it stays on screen with the words: " + JSON.stringify(R).slice(0, 200));
  await p.click(".nqfloat .nqcs"); await p.waitForTimeout(400); R = await state(p);
  ok(clean(R), name + ": from there too, back at the top of Today, filter gone: " + JSON.stringify(R));
  // a data set with no words
  await p.click('[data-nqt="power"]'); await p.waitForTimeout(500); R = await state(p);
  ok(R.by && R.rows > 20 && /Power cuts/.test(R.words), name + ": a data set alone can be cleared as well: " + R.words);
  await p.click(".nqform .nqcs"); await p.waitForTimeout(400); R = await state(p);
  ok(clean(R), name + ": the data set is off");
  // emptied by hand (the box's own x does the same)
  await search(); await p.fill("#nq-q", ""); await p.waitForTimeout(600); R = await state(p);
  ok(!R.by && !R.rows, name + ": emptying the box by hand takes the button away");
  ok(!errors.length, name + ": no page errors " + JSON.stringify(errors));
  await ctx.close();
}
await Promise.all([walk("computer", { viewport: { width: 1440, height: 900 } }), walk("phone", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })]);
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("news clear smoke ok");
