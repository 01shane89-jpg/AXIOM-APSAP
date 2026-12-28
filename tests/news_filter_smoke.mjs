// Headless check of Sort and Filter in news search on Today (assets/osap-news.js, owner 2026-12-04: "Need a way to filter the
// data. Ie relevance, date, type etc"; his phone showed 34 headlines in no clear order with the same Taiwan MND line twice).
// On a stand-in index searched in every country: identical headlines fold into one line that names the other outlet, and the
// status says how many repeats were folded; Newest first is the default; Most relevant puts the headline holding the whole
// phrase first and is remembered after a reload; Oldest first reverses the dates; the Filter sheet (When, Source type, State
// media, Translation, Country, Data set) narrows the list with counts beside each choice and a badge on the Filter button;
// hiding state media keeps another outlet's copy of the same words; a filter that leaves nothing says so and Clear filters
// brings the list back; "Fold identical headlines" off shows both copies; tap targets on a phone are at least 40 px; no page
// errors; nothing is written but the sort choice; on a phone the sheet's Show headlines button stays in view.
// Run from the repo root: node tests/news_filter_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const row = (cc, d, title, outlet, link, flags, topics) => [cc, d, title, "", outlet, "https://e.x/" + link, "", flags || "", topics || "", ""];
// times are hours before now (not fixed clock hours), so "last 24 h" and the three days searched first hold at any time of day
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString().slice(0, 16);
const ROWS = [
  row("tw", ago(2), "Taiwan MND: 33 PLA aircraft detected around Taiwan", "Ministry of National Defense", "mnd", "g"),
  row("tw", ago(2), "Taiwan MND: 33 PLA aircraft detected around Taiwan", "Ministry of National Defense", "mnd", "g"),
  row("tw", ago(3), "Taiwan MND: 33 PLA aircraft detected around Taiwan", "Focus Taiwan", "ft"),
  row("us", ago(4), "Strike group drone drill ends off California", "Navy Times", "drill", "s"),
  row("lv", ago(30), "Drone breaches Latvian airspace, NATO jets scrambled", "UA.NEWS", "lv1", "s", "attacks"),
  row("lv", ago(31), "Latvia says drone came from Belarus", "LSM", "lv2", "", "attacks"),
  row("ua", ago(40), "Drone strike on Kyiv power plant cuts heat", "Ukrinform", "ua1", "m", "attacks"),
  row("th", ago(80), "Filler", "Nation", "old"),
  row("us", ago(100), "Filler two", "AP", "fill"),
];
const DAYS = {};
for (const r of ROWS) (DAYS[r[1].slice(0, 10)] ||= []).push(r);
const MAN = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z",
  days: Object.keys(DAYS).sort().reverse().map((d) => ({ d, n: DAYS[d].length })),
  fields: ["cc", "date", "title", "orig", "outlet", "link", "summary", "flags", "topics", "views"], flags: {},
  topics: [{ id: "attacks", name: "Bombings and attacks", words: ["drone", "strike", "attack"] }], views: [], relevance: { kept: 10, left_out: 0 } };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (/^data\/history\//.test(path)) { res.writeHead(404); return res.end(); }   // the country's own real headlines are searched too (tests/news_own_smoke.mjs)
  if (path === "data/live/news-index.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); return res.end("window.OSAP_NEWSIX=" + JSON.stringify(MAN) + ";"); }
  const m = path.match(/^data\/live\/news-index\/(\d{4}-\d{2}-\d{2})\.js$/);
  if (m) { if (!DAYS[m[1]]) { res.writeHead(404); return res.end(); }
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

async function open(vp, theme) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp, colorScheme: theme === "dark" ? "dark" : "light" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((theme) => { try { if (!sessionStorage.getItem("t-init")) { sessionStorage.setItem("t-init", "1"); localStorage.setItem("osap-home", "today"); localStorage.setItem("tfw-theme", theme); localStorage.setItem("osap-mycc", JSON.stringify({ pins: ["th"], role: "" })); localStorage.removeItem("osap-nq-sort"); } } catch (e) {} }, theme);
  const p = await ctx.newPage(); p.errors = []; p.on("pageerror", (e) => p.errors.push(e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_NEWSQ && window.OSAP_MYCC, null, { timeout: 60000 }); await p.waitForTimeout(2500);
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }); await p.waitForTimeout(800);
  if (await p.evaluate(() => (document.querySelector("#td-cc") || {}).value !== "th")) { await p.selectOption("#td-cc", "th", { force: true }); await p.waitForTimeout(1500); }
  await p.waitForSelector("#nq-q", { timeout: 15000 });
  return { ctx, p };
}
async function search(p, q) {
  await p.fill("#nq-q", q); await p.press("#nq-q", "Enter");
  await p.waitForFunction(() => /Searched \d+ of \d+ days/.test((document.querySelector(".nqobs") || {}).textContent || "") && !/reading the next day/.test(document.querySelector(".nqobs").textContent), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(300);
}

const read = (p) => p.evaluate(() => ({
  stat: (document.querySelector(".nqstat") || {}).textContent || "",
  heads: [...document.querySelectorAll(".nqrow .nqh")].map((a) => a.textContent),
  subs: [...document.querySelectorAll(".nqrow .nqsub")].map((a) => a.textContent),
  badge: (document.querySelector(".nqbadge") || {}).textContent || "",
  sort: (document.querySelector("#nq-sort") || {}).value || "",
  none: (document.querySelector(".nqnone") || {}).textContent || "" }));
async function every(p) { const b = await p.$('[data-nq="all"]'); if (b) { await b.click(); await p.waitForTimeout(300); } }
const opt = (g, v) => `[data-nqf="${g}"][data-v="${v}"]`;
async function sheet(p, open) { const on = await p.evaluate(() => !!document.querySelector("#nq-sheet")); if (on !== open) { await p.click(".nqfbtn"); await p.waitForTimeout(200); } }

const { ctx, p } = await open({ width: 390, height: 844 }, "dark");
await search(p, "aircraft"); await every(p);
let R = await read(p);
ok(R.heads.length === 1 && /also Focus Taiwan/.test(R.subs[0]), "fold: the MND line shows once and names Focus Taiwan: " + JSON.stringify(R.heads) + " " + R.subs[0]);
ok(/2 repeats folded/.test(R.stat), "fold: status counts the repeats: " + R.stat);

await search(p, "drone");
R = await read(p);
ok(R.sort === "new", "sort: newest first by default");
ok(JSON.stringify(R.heads) === JSON.stringify(["Strike group drone drill ends off California", "Drone breaches Latvian airspace, NATO jets scrambled", "Latvia says drone came from Belarus", "Drone strike on Kyiv power plant cuts heat"]), "sort newest: " + JSON.stringify(R.heads));
await p.selectOption("#nq-sort", "old"); await p.waitForTimeout(200);
R = await read(p);
ok(R.heads[0] === "Drone strike on Kyiv power plant cuts heat" && R.heads[3] === "Strike group drone drill ends off California", "sort oldest: " + JSON.stringify(R.heads));
await search(p, "drone strike");
await p.selectOption("#nq-sort", "rel"); await p.waitForTimeout(200);
R = await read(p);
ok(R.heads[0] === "Drone strike on Kyiv power plant cuts heat" && R.heads.length === 2, "sort relevant: the whole phrase first: " + JSON.stringify(R.heads));
await p.selectOption("#nq-sort", "new"); await p.waitForTimeout(200);
ok((await read(p)).heads[0] === "Strike group drone drill ends off California", "sort newest again: the newer search result first");
await p.selectOption("#nq-sort", "rel"); await p.waitForTimeout(200);

// filter sheet
await search(p, "drone");
await sheet(p, true);
const groups = await p.$$eval(".nqg .nqgt", (a) => a.map((x) => x.textContent));
ok(["When", "Source type", "State media", "Machine translation", "Country", "Data set", "Repeats"].every((g) => groups.includes(g)), "sheet: groups " + JSON.stringify(groups));
const feedN = await p.$eval(opt("src", "feed") + " .nqn", (e) => e.textContent);
ok(feedN === "2", "sheet: Outlet feeds count 2 (LSM, Ukrinform): " + feedN);
if (OUT) await p.screenshot({ path: OUT + "/news-filter-sheet-phone-dark.png", fullPage: false });
// the sheet is taller than a phone screen: "Show N headlines" stays pinned in view while choices are made (4 Dec nightly review)
{
  await p.evaluate(() => { const t = document.getElementById("today"); if (t) t.scrollTop = 0; }); await p.waitForTimeout(200);
  const g = await p.evaluate(() => { const s = document.querySelector("#nq-sheet").getBoundingClientRect(), d = document.querySelector('[data-fk="done"]').getBoundingClientRect(); return { sheetBottom: Math.round(s.bottom), doneTop: Math.round(d.top), doneBottom: Math.round(d.bottom), vh: innerHeight }; });
  ok(g.sheetBottom > g.vh && g.doneBottom <= g.vh && g.doneTop >= 0, "phone: the sheet runs past the screen and Show headlines stays in view " + JSON.stringify(g));
}
await p.click(opt("src", "feed")); await p.waitForTimeout(200);
R = await read(p);
ok(R.heads.length === 2 && R.badge === "1" && /^2 of 4 headlines/.test(R.stat), "filter outlet feeds: " + JSON.stringify(R.heads) + " badge " + R.badge + " " + R.stat);
await p.click(opt("cc", "ua")); await p.waitForTimeout(200);
R = await read(p);
ok(R.heads.length === 1 && R.heads[0].startsWith("Drone strike on Kyiv") && R.badge === "2", "filter + Ukraine: " + JSON.stringify(R.heads));
ok(await p.$eval(opt("mt", "hide"), (b) => b.disabled), "a choice that would leave nothing is off");
await search(p, "aircraft");   /* filters stay for the session: a new search under them can leave nothing */
R = await read(p);
ok(R.heads.length === 0 && /No headlines match these filters/.test(R.none) && !/No reporting on this/.test(R.none), "filters that leave nothing say so: " + R.none);
await p.click('.nqres [data-nq="clearf"]'); await p.waitForTimeout(200);
R = await read(p);
ok(R.heads.length === 1 && !R.badge, "Clear filters brings the MND line back: " + R.heads.length);
await search(p, "drone");
await sheet(p, true);
await p.click(opt("tp", "attacks")); await p.waitForTimeout(200);
ok((await read(p)).heads.length === 3, "data set filter: Bombings and attacks holds 3");
await p.click(opt("tp", "attacks")); await p.click(opt("when", "1")); await p.waitForTimeout(200);
R = await read(p);
ok(R.heads.length === 1 && R.heads[0].startsWith("Strike group"), "When last 24 h: " + JSON.stringify(R.heads));
await p.click(opt("when", "")); await p.waitForTimeout(100);

// state media hidden: Focus Taiwan's copy of the same words stays
await search(p, "aircraft");
await sheet(p, true);
await p.click(opt("state", "hide")); await p.waitForTimeout(200);
R = await read(p);
ok(R.heads.length === 1 && /^Focus Taiwan/.test(R.subs[0]), "hide state media keeps Focus Taiwan's copy: " + R.subs[0]);
await p.click(opt("state", "")); await p.click('[data-nq="fold"]'); await p.waitForTimeout(200);
R = await read(p);
ok(R.heads.length === 3, "fold off: all 3 copies show: " + R.heads.length);
await p.click('[data-nq="fold"]'); await p.waitForTimeout(100);

// tap targets on a phone
const small = await p.$$eval("#nq-sort, .nqfbtn, .nqsheet button", (bs) => bs.filter((b) => b.offsetParent).map((b) => [b.textContent.trim().slice(0, 20), Math.round(b.getBoundingClientRect().height)]).filter((x) => x[1] < 40));
ok(small.length === 0, "phone: controls are 40 px or taller " + JSON.stringify(small));
const wide = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
ok(wide, "phone: no sideways scroll");
await p.click('.nqsfoot [data-nq="sheet"]'); await p.waitForTimeout(200);
ok(!(await p.$("#nq-sheet")), "Show N headlines closes the sheet");

// the sort is remembered after a reload; filters are not
await p.reload({ waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_NEWSQ, null, { timeout: 60000 }); await p.waitForTimeout(2500);
await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }); await p.waitForTimeout(800);
await p.waitForSelector("#nq-q", { timeout: 15000 });
await search(p, "drone"); await every(p);
R = await read(p);
ok(R.sort === "rel" && !R.badge, "reload: Most relevant is remembered, no filters carried: " + R.sort);
if (OUT) { await p.evaluate(() => document.querySelector(".nqbar").scrollIntoView({ block: "start" })); await p.waitForTimeout(200); await p.screenshot({ path: OUT + "/news-filter-phone-dark.png", fullPage: false }); }
ok(p.errors.length === 0, "no page errors " + p.errors.join(" | "));
await ctx.close();

// desktop, light
{
  const { ctx, p } = await open({ width: 1280, height: 900 }, "light");
  await search(p, "drone"); await every(p); await sheet(p, true);
  if (OUT) await p.screenshot({ path: OUT + "/news-filter-desktop-light.png", fullPage: false });
  ok((await read(p)).heads.length === 4 && p.errors.length === 0, "desktop: 4 headlines, sheet open, no errors");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
