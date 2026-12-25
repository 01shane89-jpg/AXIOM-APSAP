// Headless check of the archive in news search on Today (assets/osap-news.js -> netlify/functions/osap-news-archive.mjs, rules
// newsarc-v1). On a stand-in index of 2 days and a stand-in archive API: a word found nowhere in the index offers "Search older
// reports in the archive" only once every index day is searched; the archive shows matches with outlet, date, "Archived report"
// and the record's SHA-256, pages back with "Search further back" (the cursor goes with the next call), switches to "the earliest
// report OSAP holds first" (order=oldest), sends the country searched, and a Free or signed-out account is told it needs the Full
// plan. The button shows only once every index day is searched. A new search hides the old archive results. Markup in an archived headline stays text.
// Run from the repo root: node tests/news_archive_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const row = (cc, d, title, link) => [cc, d + "T08:00", title, "", "Outlet", "https://e.x/" + link, "", "", "", ""];
const DAYS = { [day(0)]: [row("th", day(0), "Police raid in Bangkok", "a")], [day(-1)]: [row("th", day(-1), "Police raid in Pattaya", "b")] };
const MAN = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z", days: Object.keys(DAYS).sort().reverse().map((d) => ({ d, n: 1 })),
  fields: ["cc", "date", "title", "orig", "outlet", "link", "summary", "flags", "topics", "views"], flags: {}, topics: [], views: [], relevance: { kept: 2, left_out: 0 } };
const res1 = (i, title, extra = {}) => ({ cc: ["th"], date: "2026-10-0" + i + "T09:15", title, orig: "", outlet: "Archive Outlet " + i, link: "https://old.example/" + i, flags: "", topics: [],
  day: "2026-10-0" + i, archived_at: "2026-11-0" + i + "T00:10:00Z", source: "git-history", sha256: String(i).repeat(64), ...extra });
let mode = "full";
const calls = [];
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path === "api/news-archive") {
    calls.push(Object.fromEntries(u.searchParams));
    res.writeHead(mode === "full" ? 200 : 402, { "Content-Type": "application/json" });
    if (mode !== "full") return res.end(JSON.stringify({ error: "Searching the archive needs the full plan.", need: "full" }));
    const p = u.searchParams, old = p.get("order") === "oldest";
    const body = !p.get("cursor")
      ? { results: old ? [res1(1, "Earliest qqarc report")] : [res1(5, "Newest qqarc report"), res1(4, 'qqarc <img src=x onerror="window.__x=1">', { source: "gdelt", flags: "xu", via: { name: "The GDELT Project", url: "https://www.gdeltproject.org/" }, wayback: "https://web.archive.org/web/202610040915/https://old.example/4" })], searched: ["d1", "d2"], failed: [], held_back: 0, next: "2026-10-03", archive: { first: "2026-09-28", last: "2026-11-14", days: 48, n: 9 } }
      : { results: [res1(2, "Older qqarc report")], searched: ["d3"], failed: [], held_back: 1, next: null, archive: { first: "2026-09-28", last: "2026-11-14", days: 48, n: 9 } };
    return res.end(JSON.stringify(body));
  }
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

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("t-init")) { sessionStorage.setItem("t-init", "1"); localStorage.setItem("osap-home", "today"); localStorage.setItem("osap-mycc", JSON.stringify({ pins: ["th"], role: "" })); } } catch (e) {} });
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
await p.goto(base, { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_NEWSQ && window.OSAP_MYCC, null, { timeout: 60000 }); await p.waitForTimeout(2500);
await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }); await p.waitForTimeout(800);
if (await p.evaluate(() => (document.querySelector("#td-cc") || {}).value !== "th")) { await p.selectOption("#td-cc", "th", { force: true }); await p.waitForTimeout(1500); }
await p.waitForSelector("#nq-q", { timeout: 15000 });
async function search(q) {
  await p.fill("#nq-q", q); await p.press("#nq-q", "Enter");
  await p.waitForFunction(() => /Searched (\d+) of \1 days/.test((document.querySelector(".nqobs") || {}).textContent || ""), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(300);
}
const arcBtn = () => p.evaluate(() => document.querySelectorAll('[data-nq="arc"]').length);
const read = () => p.evaluate(() => ({ sec: (document.querySelector(".nqarc") || {}).textContent || "",
  heads: [...document.querySelectorAll(".nqarc ~ .nqrow .nqh")].map((a) => a.textContent),
  subs: [...document.querySelectorAll(".nqarc ~ .nqrow .nqsub")].map((a) => a.textContent),
  tags: [...document.querySelectorAll(".nqarc ~ .nqrow .nqtags")].map((a) => a.textContent),
  links: [...document.querySelectorAll(".nqarc ~ .nqrow .nqh")].map((a) => a.getAttribute("href")),
  more: (document.querySelector('[data-nq="arcmore"]') || {}).textContent || "", flip: (document.querySelector('[data-nq="arcold"]') || {}).textContent || "" }));
const wait = () => p.waitForFunction(() => !/Searching/.test((document.querySelector(".nqarc") || {}).textContent || "x"), null, { timeout: 10000 }).catch(() => {});

await search("police");
ok((await arcBtn()) === 1, "a search with headlines in the index also offers the archive once every index day is searched (older reporting on the same story)");
await search("qqarc");
ok((await arcBtn()) === 1, "a word found nowhere in the index, every day searched: 'Search older reports in the archive' is offered");
await p.click('[data-nq="arc"]'); await wait();
let R = await read();
ok(calls.length === 1 && calls[0].q === "qqarc" && calls[0].order === "newest" && calls[0].cc === "th" && !calls[0].cursor, "the archive is asked for the words, newest first, in the country searched: " + JSON.stringify(calls[0]));
ok(/Older reports in the archive \(2026-09-28 to 2026-11-14\)/.test(R.sec) && /2 matches in 2 days searched/.test(R.sec), "it says what the archive spans and how much was searched: " + R.sec);
ok(R.heads[0] === "Newest qqarc report" && R.links[0] === "https://old.example/5", "archived headlines link to the original report");
ok(/Archive Outlet 5/.test(R.subs[0]) && /2026-10-05 09:15 UTC/.test(R.subs[0]) && /Archived report/.test(R.tags[0]) && /#5555555555/.test(R.tags[0]), "each shows outlet, date, 'Archived report' and its SHA-256: " + R.subs[0] + " | " + R.tags[0]);
ok(await p.evaluate(() => !window.__x && !document.querySelector(".nqres img")), "markup in an archived headline stays text");
ok(/Link list: The GDELT Project/.test(R.tags[1]) && /Headline from the link/.test(R.tags[1]) && !/GDELT/.test(R.tags[0]), "a GDELT row names GDELT and says its headline is from the link; OSAP's own row does not: " + R.tags[1]);
ok(await p.evaluate(() => [...document.querySelectorAll(".nqarc ~ .nqrow .nqtags a")].some((a) => a.textContent === "Archived copy" && a.href === "https://web.archive.org/web/202610040915/https://old.example/4")), "each archived report links an archived copy in the Wayback Machine");
ok(R.more === "Search further back" && /earliest report OSAP holds first/.test(R.flip), "it offers to search further back and the earliest report first");
if (OUT) await p.screenshot({ path: OUT + "/news-archive-phone.png", fullPage: true });
await p.click('[data-nq="arcmore"]'); await p.waitForTimeout(400); await wait(); R = await read();
if (!R.sec.includes("every day")) console.log("debug", JSON.stringify(R), JSON.stringify(calls));
ok(calls[1].cursor === "2026-10-03" && R.heads.length === 3 && R.heads[2] === "Older qqarc report" && !R.more && /every day searched/.test(R.sec), "further back sends the cursor, adds the older matches, and ends when no days remain");
ok(/1 from sources the paid version cannot show were left out/.test(R.sec), "rows held back in paid mode are counted, not hidden silently");
await p.click('[data-nq="arcold"]'); await p.waitForTimeout(400); await wait(); R = await read();
ok(calls[2].order === "oldest" && R.heads[0] === "Earliest qqarc report" && /Earliest report OSAP holds first/.test(R.sec), "earliest first asks order=oldest and shows the earliest report OSAP holds");
await search("qqnew");
ok(!(await p.evaluate(() => document.querySelector(".nqarc"))) && (await arcBtn()) === 1, "new words: the old archive results go and the button comes back");
mode = "free";
await p.click('[data-nq="arc"]'); await wait(); R = await read();
ok(/needs the Full plan/.test(R.sec) && !R.heads.length, "a Free account is told searching the archive needs the Full plan: " + R.sec);
ok(!errors.length, "no page errors " + JSON.stringify(errors));
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
