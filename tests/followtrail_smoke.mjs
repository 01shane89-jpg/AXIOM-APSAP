// Follow the trail on every report, and every source document in one place (assets/osap-followtrail.js, assets/osap-source-docs.js
// library) in a real browser. The threads, ledger and proposed documents of one country are fixtures; the reports are the page's own. Checks:
//   an open report carries the section; a report in a followed story offers Go deeper and its ledger; every other one shows the smaller
//   story it is in, or who published it and that no other outlet was matched, never "no trail"; files that could not be read say so; the button on lists and the phone's map card opens the same section;
//   a reading made for a report shows on it, in the library and in its story once one holds it; the library searches, says what is
//   a machine proposal and leads back to the report; on Free the trail is there and nothing paid opens; Escape closes one layer; printed reports carry no
//   button on paper; on a phone nothing runs off the side; page text is shown as text. OUT=dir saves screenshots.
// Run from the repo root: node tests/followtrail_smoke.mjs  (playwright, Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
const MK = createRequire(import.meta.url)("../assets/osap-followtrail.js").mark;
const OUT = process.env.OUT || "", root = process.cwd();
let fails = 0; function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const LID = "ldg-0123456789ab", TID = "9e7493c08f0c", U = (i) => "https://news.example.com/" + i, DAY = new Date().toISOString().slice(0, 10), DOCU = "https://records.example.gov/doc.pdf";
const HEADS = ["Nvidia cuts ties with Megaspeed after chip diversion claims", "Megaspeed helped move Nvidia chips to China, panel hears"];
/* who repeated whom (assets/osap-lineage.js): the second report gives Outlet 0 as its source, in the story and in the ledger */
const LIN = { rules: "lineage-v1", o: 2, k: [1, 0], a: [[1, "n", "Outlet 0", 0, "", ""]] };
const LEDGER = { schema: "osap-ledger/1", rules: "ledger-v1", asof: DAY + " 10:00Z", method: "fixture", cc: "us", days: 30, ledgers: [{ id: LID, t: HEADS[0], u: U(0), w: ["megaspe", "nvidia"], born: DAY + " 00:00Z", thread: TID, d0: DAY + "T01:18", d: DAY + "T03:13",
  n: 2, r: 2, k: { state: 0, public: 0, other: 2 }, countries: 1, nd: 0, no: 1, dn: 1, days: [[DAY, 2, 2, 1, 0]], rows: [0, 1, 7].map((i) => ["Outlet " + i, "other", "us", DAY + "T01:18", U(i), HEADS[i] || "Older headline kept by the ledger", 0, "f"]), figs: [], sensor: [], lin: LIN, fp: "0".repeat(64) }] };
const THREADS = { schema: "osap-threads/1", asof: DAY + " 10:00Z", method: "fixture", cc: "us", hours: 72, threads: [{ id: TID, t: HEADS[0], u: U(0), s: "Outlet 0", d0: DAY + "T01:18", d: DAY + "T03:13", n: 2, r: 2, k: { state: 0, public: 0, other: 2 }, o: { dom: 2, out: 0, unk: 0 }, w: ["megaspe"], fp: "0".repeat(64),
  rows: HEADS.map((h, i) => ["Outlet " + i, "other", "dom", "us", DAY + "T01:18", U(i), h, 0, 0]), parts: [], dev: [], names: [], links: [], lin: LIN }] };
/* the United States page's top story on 1 Jan 2027: OSAP holds its trail under Cuba */
const CU = "World leaders condemn Trump's strike on Cuba", CUBA = { ...THREADS, cc: "cu", threads: [{ ...THREADS.threads[0], id: "c0ba00000001", t: "World powers urge no fresh US attacks on Cuba", rows: [["CBS News", "other", "out", "us", DAY + "T01:18", U("cbs"), CU, 0, 0], ["Outlet 1", "other", "dom", "cu", DAY + "T02:18", U("cu1"), "World powers urge no fresh US attacks on Cuba", 0, 0]], lin: undefined }] };
/* where every other report's trail is: a smaller story of eight outlets, a report alone, one in a story filed under Cuba, and an older one */
const SM = Array.from({ length: 8 }, (_, i) => ["Paper " + i, "other", "dom", "us", DAY + "T0" + i + ":10", U("s" + i), "Bridge collapse in Ohio, report " + i, 0, 0]);
const TRAILS = { schema: "osap-trails/1", asof: DAY + " 10:00Z", cc: "us", hours: 72, n: 2503, at: { [MK(U("s3"))]: 0, [MK(U("far"))]: "cu:c0ba00000001" }, big: { "cu:c0ba00000001": [2, "World powers urge no fresh US attacks on Cuba", U("cu1"), 2] },
  g: [{ t: "Bridge collapse in Ohio", n: 8, r: 8, d0: DAY + "T00:10", d: DAY + "T07:10", rows: SM, lin: { rules: "lineage-v1", o: 8, k: [1, 0], a: [[3, "n", "Paper 0", 0, "", ""]] } }], one: MK(U("lone")), cite: { [MK(U("lone"))]: "Reuters" } };
const PAST = { ...TRAILS, hours: 700, at: {}, big: {}, g: [], one: MK(U("older")), cite: {} };
const PAPERS = { us: { schema: "osap-papers/1", rules: "paper-v1", cc: "us", p: { [LID]: [["us-congress", "vote record", "Hearing <img src=x onerror=window.__xss=1> on chip exports", DOCU, DAY + "T12:00", 0, ["chip"], [], 1]] } } };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const b = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function start(opts, bad) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const js = (re, name, o) => ctx.route(re, (r) => (bad ? r.fulfill({ status: 500, body: "" }) : r.fulfill({ contentType: "text/javascript", body: "window." + name + "=" + JSON.stringify(o) + ";" })));
  // no other country holds a story or a ledger unless this test says so: the newest US report is a real one, and when its headline names a
  // country whose real file held its story (1 Jan 2027) it was rightly shown in that story, and the checks of a report in none failed
  await js(/\/data\/live\/threads\/[a-z]+\.js/, "OSAP_THREADS", { ...THREADS, cc: "", threads: [] }); await js(/\/data\/live\/ledger\/[a-z]+\.js/, "OSAP_LEDGER", { ...LEDGER, cc: "", ledgers: [] });
  await js(/\/data\/live\/ledger\/us\.js/, "OSAP_LEDGER", LEDGER); await js(/\/data\/live\/threads\/us\.js/, "OSAP_THREADS", THREADS); await js(/\/data\/live\/threads\/cu\.js/, "OSAP_THREADS", CUBA); await js(/\/data\/live\/trails\/us\.js/, "OSAP_TRAILS", TRAILS); await js(/\/data\/live\/trails\/ww\.js/, "OSAP_TRAILS", { ...TRAILS, cc: "ww", at: {}, g: [], one: "" }); await js(/\/data\/live\/trails-past\/us\.js/, "OSAP_TRAILS", PAST); await js(/\/data\/live\/papers\/us\.js/, "OSAP_PAPERS", PAPERS);
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#us/news", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_FOLLOW && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
  return { ctx, p, errors };
}
const until = (p, re, s) => p.waitForFunction(([q, r]) => new RegExp(r).test((document.querySelector(q) || {}).textContent || ""), [s, re], { timeout: 15000 }).then(() => true, () => false);
const text = (p, s) => p.evaluate((q) => (document.querySelector(q) || {}).textContent || "", s);
const shot = async (p, n) => { if (OUT) await p.screenshot({ path: join(OUT, n + ".png") }); };
const openNews = (p) => p.evaluate(() => { const r = window.TSAP.records.find((x) => x.news && x.url); window.TSAP.select(r.id, true); return r.url; });
const open = (p, o) => p.evaluate((x) => window.OSAP_FOLLOW.open(x), o);
const reading = (p, k, o) => p.evaluate(([k, o]) => { const s = JSON.parse(localStorage.getItem("osap-srcread") || "{}"); (s[k] = s[k] || []).push(o); localStorage.setItem("osap-srcread", JSON.stringify(s)); }, [k, o]);
const lineageShot = async (p, box, n) => { await p.evaluate((b) => { const h = [...document.querySelectorAll(b + " h3")].find((x) => /who repeated it/.test(x.textContent)); if (h) h.scrollIntoView({ block: "center" }); }, box); await shot(p, n); };
const SEC = "#tl-pkg [data-pkgdeep]";
{
  const { ctx, p, errors } = await start({ viewport: { width: 1300, height: 900 } });
  await openNews(p);
  ok(await until(p, "Who else carried it[\\s\\S]*the report OSAP holds[\\s\\S]*The document behind it[\\s\\S]*Follow it to the source", SEC) && !/No trail/i.test(await text(p, SEC)), "an open report carries the section, with who published it and when");
  await p.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center" }), SEC); await shot(p, "1-report");
  // the source step from a report no story holds
  await p.click(SEC + " [data-flwsrc]"); await p.waitForSelector("#srcv");
  // the day's first report decides the words, and one can be two letters long ("WH declassified documents...", 2 Jan 2027): what matters is that they are the report's own
  const srcQ = (await p.inputValue("#src-s")).trim(), srcT = await text(p, "#srcv .srcm");
  ok(srcQ && srcQ.split(/\s+/).every((w) => srcT.includes(w)) && await p.inputValue("#src-from") !== "", `the source step opens with the report's own words and dates (${srcQ})`); await p.keyboard.press("Escape");
  // a record that is a source's own, and one without a link
  await open(p, { u: "https://usgs.example.gov/q", t: "M 5.1", s: "USGS", d: DAY, c: "us", own: 1 }); ok(await until(p, "the source's own record", "#flwv"), "a source's own record says it has no chain of outlets"); await p.keyboard.press("Escape");
  await open(p, { u: "", t: "No link", c: "us" }); ok(await until(p, "published no web link", "#flwv") && await p.evaluate(() => !document.querySelector("#flwv .flwa")), "a report without a link says so"); await p.keyboard.press("Escape");
  await open(p, { u: U(3), t: "World story", c: "ww" }); ok(await until(p, "country by country", "#flwv"), "a report under no country says so"); await p.keyboard.press("Escape");
  // every other report: a smaller story, one outlet only, a story the files place under Cuba, an older report
  await open(p, { u: U("s3"), t: "Bridge collapse in Ohio, report 3", s: "Paper 3", d: DAY + "T03:10", c: "us" });
  ok(await until(p, "8 outlets carried this story[\\s\\S]*Gives Paper 0 as its source[\\s\\S]*Paper 0[\\s\\S]*earliest report OSAP holds[\\s\\S]*this report[\\s\\S]*Show 2 more[\\s\\S]*can be wrong", "#flwv"), "a smaller story is shown whole, earliest first, with whom this report repeats"); await shot(p, "1d-small"); await p.keyboard.press("Escape");
  await open(p, { u: U("lone"), t: "One outlet", s: "Gazette", d: DAY + "T03:10", c: "us" });
  ok(await until(p, "Gazette[\\s\\S]*the only report of this OSAP holds[\\s\\S]*gives Reuters as its source[\\s\\S]*2,503 headlines it holds about .{0,6}United States from the last 72 hours[\\s\\S]*may still have it", "#flwv"), "a report one outlet carried: who, when, whom it cites, and what it was compared with"); await shot(p, "1e-one"); await p.keyboard.press("Escape");
  await open(p, { u: U("far"), t: "Talks go on", s: "Gazette", d: DAY, c: "us" }); ok(await until(p, "2 outlets carried[\\s\\S]*World powers urge[\\s\\S]*files this story under.*Cuba", "#flwv") && !!(await p.$("#flwv [data-pkgdeepgo]")), "a story under a country the headline does not name is found too"); await p.keyboard.press("Escape");
  await open(p, { u: U("older"), t: "Older", s: "Gazette", d: "2026-12-10", c: "us" }); ok(await until(p, "only report of this OSAP holds[\\s\\S]*from the days around it", "#flwv"), "an older report has its trail from the older reports' file"); await p.keyboard.press("Escape");
  // a story OSAP files under another country, and a card whose outlets no story holds
  await open(p, { u: U("cbs"), t: CU, s: "CBS News", d: DAY + "T01:18", c: "us" });
  ok(await until(p, "2 outlets carried[\\s\\S]*World powers urge[\\s\\S]*files this story under.*Cuba", "#flwv") && !/No trail/.test(await text(p, "#flwv")), "a story OSAP files under another country is found from this one"); await shot(p, "1b-other-country");
  await p.click("#flwv [data-pkgdeepgo]"); ok(await until(p, "World powers urge no fresh US attacks", "#thv"), "its whole trail opens"); await p.keyboard.press("Escape");
  await open(p, { u: U("cbs"), t: CU, d: DAY, c: "ww" }); ok(await until(p, "2 outlets carried", "#flwv"), "and from the World page"); await p.keyboard.press("Escape");
  await open(p, { u: "https://a.example.com/1", t: "Three outlets, no story", d: DAY, c: "us", l: ["https://a.example.com/1", "https://www.b.example.com/2", "https://c.example.com/3"] });
  ok(await until(p, "Other outlets on this story[\\s\\S]*b\\.example\\.com[\\s\\S]*c\\.example\\.com[\\s\\S]*can be wrong", "#flwv") && !/No trail/.test(await text(p, "#flwv")), "a card with three outlets lists them and never says no trail"); await shot(p, "1c-card"); await p.keyboard.press("Escape");
  // a followed story
  await reading(p, "rp:" + U(1), { v: "diff", u: DOCU, t: "Hearing transcript", d: DAY, c: HEADS[1], q: "We <b>ended</b> the contract", n: "Differs on who acted", at: DAY + "T09:00:00Z", rep: { c: "us", u: U(1), t: HEADS[1], s: "Outlet 1", d: DAY } });
  await open(p, { u: U(1), t: HEADS[1], s: "Outlet 1", d: DAY + "T01:18", c: "us" });
  ok(await until(p, "2 outlets carried[\\s\\S]*Hearing transcript[\\s\\S]*Differs on who acted", "#flwv"), "a followed story: its size, and the document read for this report"); await shot(p, "2-sheet");
  ok(await until(p, "Gives Outlet 0 as its source", "#flwv") && await p.evaluate((u) => !!document.querySelector(`#flwv a[href="${u}"]`), U(0)), "the section says which outlet this report gives as its source, and links to it");
  ok(await p.evaluate((l) => { const s = JSON.parse(localStorage.getItem("osap-srcread")); return Object.keys(s).join() === l && s[l].length === 1; }, LID), "the reading moved to the story's ledger, once");
  ok(!(await p.$("#flwv [data-flwledger], #flwv [data-flwmap]")), "a grouped story has one way in, the whole trail"); await p.click("#flwv [data-pkgdeepgo]"); await p.click("#thv [data-thledger]"); ok(await until(p, "The source itself[\\s\\S]*Hearing transcript", "#ldv") && !(await p.$("#flwv")), "Claim ledger opens the ledger, with the reading"); ok(/Who reported it, who repeated it[\s\S]*not the same as original[\s\S]*1 gives another outlet as its source[\s\S]*Given as the source by Outlet 1/.test(await text(p, "#ldv")), "the ledger shows who repeats whom"); await lineageShot(p, "#ldv", "2b-ledger-lineage"); await p.keyboard.press("Escape");
  await open(p, { u: U(0), t: HEADS[0], c: "us" }); await p.click("#flwv [data-pkgdeepgo]"); ok(await until(p, "Nvidia cuts ties", "#thv"), "Go deeper opens the story");
  ok(/Of 2 outlets, 1 gives another outlet as its source\. See who repeats whom/.test(await text(p, "#thv .thtop")), "Go deeper says it in one line at the top"); await p.click("#thv .thtop .thm [data-thtab]");
  ok(await until(p, "Who reported it, who repeated it[\\s\\S]*Given as the source by Outlet 1[\\s\\S]*Gives Outlet 0 as its source", "#thv .thbody"), "the line opens All reports, with the list and a mark on the report"); await lineageShot(p, "#thv", "2c-deeper-lineage"); await p.keyboard.press("Escape");
  await open(p, { u: U(7), t: "Older", c: "us" }); ok(await until(p, "Part of a story", "#flwv") && await p.evaluate(() => !!document.querySelector("#flwv [data-flwledger]") && !document.querySelector("#flwv [data-pkgdeepgo]")), "a report past 72 hours is still found in its ledger");
  // the library
  await p.click("#flwv [data-flwlib]"); ok(await until(p, "Hearing transcript[\\s\\S]*on chip exports", "#srclib") && !(await p.$("#flwv")), "All source documents lists the one read and the one OSAP proposes");
  let t = await text(p, "#srclib"); ok(/machine proposal/i.test(t) && /<b>ended<\/b>/.test(t) && !(await p.$("#srclib img")) && !(await p.evaluate(() => window.__xss)), "a proposal is called one, and markup in a document is shown as text"); await shot(p, "3-library");
  await p.fill("#srclib-q", "who acted"); t = await text(p, "#srclib .srclist"); ok(/1 of 1/.test(t) && !/on chip exports/.test(t), "search looks in the notes"); await p.fill("#srclib-q", "zzz"); ok(/None of them matches/.test(await text(p, "#srclib .srclist")), "no match says so"); await p.fill("#srclib-q", "");
  await p.click("#srclib [data-libgo]"); ok(await until(p, "Megaspeed helped move[\\s\\S]*Hearing transcript", "#flwv"), "Open its trail goes back to the report"); await p.keyboard.press("Escape");
  await p.evaluate(() => window.OSAP_FOLLOW.library()); await p.waitForSelector("#srclib [data-liblg]"); await p.click("#srclib [data-liblg]"); ok(await until(p, "Nvidia cuts ties", "#ldv"), "a proposed document opens the ledger it sits beside"); await p.keyboard.press("Escape");
  ok((await readFile("assets/osap-reports.js", "utf8")).includes(`["sources", "Country", "Source documents"`), "Reports has Source documents");
  // a list row's button opens the section and nothing else
  await p.evaluate(() => { const d = document.createElement("div"); d.id = "row"; d.style.cssText = "position:fixed;top:0;left:0;z-index:99999;background:#fff"; d.innerHTML = window.OSAP_FOLLOW.btn({ u: "javascript:alert(1)", t: '"><img src=x onerror=window.__xss=1>', s: "X", d: "2026-12-01", c: "us" }); d.addEventListener("click", () => { window.__row = 1; }); document.body.appendChild(d); });
  await p.click("#row [data-follow]"); ok(await until(p, "published no web link", "#flwv") && !(await p.evaluate(() => window.__xss || window.__row)), "a list button opens only the section, and a bad link or markup does nothing"); await p.keyboard.press("Escape");
  await p.emulateMedia({ media: "print" }); ok(await p.evaluate(() => getComputedStyle(document.querySelector("#row [data-follow]")).display === "none"), "on paper the button is not printed"); await p.emulateMedia({ media: "screen" }); await p.evaluate(() => document.getElementById("row").remove());
  // over a view that covers the page, Go deeper comes up on top
  await p.evaluate((u) => { const d = document.createElement("div"); d.id = "cover"; d.style.cssText = "position:fixed;inset:0;z-index:100001;background:#fff"; d.innerHTML = window.OSAP_FOLLOW.btn({ u, t: "x", c: "us" }); document.body.appendChild(d); }, U(0));
  await p.click("#cover [data-follow]"); await p.waitForSelector("#flwv [data-pkgdeepgo]"); await p.click("#flwv [data-pkgdeepgo]");
  ok(await p.evaluate(() => !!document.elementFromPoint(650, 100).closest("#thv")), "from a report that covers the page, Go deeper opens above it"); await p.keyboard.press("Escape"); await p.evaluate(() => document.getElementById("cover").remove());
  // Free: the trail answers as on every plan, the source step says Full, and nothing paid opens
  await p.evaluate(() => { window.__plans = 0; window.OSAP_TIER = { on: () => true, allows: (t) => t === "free", open: () => { window.__plans++; } }; });
  await open(p, { u: U(9), t: "Another", d: DAY, c: "us" }); ok(await until(p, "Follow it to the sourceFull", "#flwv") && !/part of the (Mid|Full) plan/.test(await text(p, "#flwv .flwbody")), "on Free a recent report gets its trail answer, and only the source step says Full");
  await p.click("#flwv [data-flwsrc]"); ok(await p.evaluate(() => window.__plans === 1 && !document.getElementById("srcv")), "on Free the source step opens the plans");
  await p.evaluate(() => window.OSAP_FOLLOW.library()); ok(await until(p, "Hearing transcript[\\s\\S]*Part of the Full plan", "#srclib") && !/on chip exports/.test(await text(p, "#srclib")), "on Free the library keeps your own documents and names the Full part"); await p.keyboard.press("Escape");
  ok(!errors.length, "no page errors " + JSON.stringify(errors)); await ctx.close();
}
{
  const { ctx, p, errors } = await start({ viewport: { width: 1300, height: 900 } }, true);
  await openNews(p); ok(await until(p, "could not read its comparison of reports just now[\\s\\S]*does not mean nobody did", SEC) && !/No trail/.test(await text(p, SEC)), "a story file that could not be read is not called no trail");
  await p.evaluate(() => window.OSAP_FOLLOW.library()); ok(await until(p, "None yet[\\s\\S]*holds no list of proposed documents", "#srclib"), "an empty library says how to add a document");
  ok(!errors.length, "unread files: no page errors " + JSON.stringify(errors)); await ctx.close();
}
{
  const { ctx, p, errors } = await start({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const card = await p.evaluate(() => { const r = window.TSAP.records.find((x) => x.news && x.lat != null); if (!r) return "none"; window.TSAP.select(r.id, false); return document.querySelector(".qcard [data-follow]") ? "yes" : document.querySelector(".qcard") ? "no" : "not on the map"; });
  ok(card !== "no", "phone: the map card has the button (" + card + ")");
  await openNews(p); await until(p, "The document behind it", SEC); await p.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center" }), SEC); await shot(p, "p1-report");
  await reading(p, "rp:" + U(1), { v: "same", u: "https://records.example.gov/" + "long".repeat(40), t: "Statement " + "W".repeat(90), c: HEADS[1], at: DAY, rep: { c: "us", u: U(1), t: HEADS[1] } });
  await open(p, { u: U(1), t: HEADS[1], s: "Outlet 1", d: DAY + "T01:18", c: "us" }); await until(p, "Statement", "#flwv"); await shot(p, "p2-sheet");
  const fit = (s) => p.evaluate((q) => { const b = document.querySelector(q); return [b.scrollWidth - b.clientWidth, Math.min(...[...b.querySelectorAll("button")].map((x) => x.getBoundingClientRect().height)), document.documentElement.scrollWidth]; }, s);
  let f = await fit("#flwv .flwbody"); ok(f[0] <= 0 && f[1] >= 44 && f[2] <= 390, "phone: the sheet fits " + JSON.stringify(f));
  await p.click("#flwv [data-flwlib]"); await until(p, "on chip exports", "#srclib"); await shot(p, "p3-library"); f = await fit("#srclib .srcbody"); ok(f[0] <= 0 && f[1] >= 36 && f[2] <= 390, "phone: the library fits " + JSON.stringify(f));
  ok(!errors.length, "phone: no page errors " + JSON.stringify(errors)); await ctx.close();
}
await browser.close(); server.close(); console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
