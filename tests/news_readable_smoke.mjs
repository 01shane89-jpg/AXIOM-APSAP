// Headless check of subscription-site rows in news search on Today (assets/osap-news.js + assets/osap-readable.js, owner 2026-12-22:
// a search for the Red Cross headquarters sale gave one Washington Post link he could not read). On a stand-in index: the Post
// row is marked "May need a subscription" and lists the open outlets with the same story, English first, translated ones labeled;
// a subscription row nothing matches says so and still offers a web search; an open row is not marked; an identical headline
// folded across sites leads with the open copy; phone tap targets, no sideways scroll, no page errors.
// Run from the repo root: node tests/news_readable_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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
const WP = "https://www.washingtonpost.com/";
const at = (r, link) => { r[5] = link; return r; };
const ROWS = [
  at(row("us", ago(3), "Trump administration signs deal to sell Red Cross headquarters to president’s library foundation", "The Washington Post", "x"), WP + "a"),
  at(row("nl", ago(2), "US government sells Red Cross building behind closed doors and far below market value to Trump Foundation", "AD", "x", "m"), "https://www.ad.nl/a"),
  at(row("us", ago(2), "Trump administration agrees to sell Red Cross HQ to Trump's library foundation, Washington Post reports", "The Straits Times (US news)", "x"), "https://www.straitstimes.com/a"),
  at(row("us", ago(5), "Red Cross volunteers honored at Ohio ceremony", "The Hill", "x"), "https://thehill.com/a"),
  at(row("us", ago(6), "Red Cross blood drive records reviewed after audit of regional centers", "The New York Times", "x"), "https://www.nytimes.com/a"),
  at(row("us", ago(7), "Senate confirms new harbor commissioner after long delay", "Bloomberg Politics", "x"), "https://www.bloomberg.com/a"),
  at(row("us", ago(8), "Senate confirms new harbor commissioner after long delay", "UPI", "x"), "https://www.upi.com/a"),
  ...Array.from({ length: 300 }, (_, i) => row("us", ago(1 + i % 60), ["Trump visits Ohio town", "Congress debates farm bill", "Police arrest port suspect", "President signs trade deal"][i % 4] + " no " + i, "Filler " + i, "f" + i)),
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

const alts = (p) => p.evaluate(() => [...document.querySelectorAll(".nqrow")].map((r) => ({ head: r.querySelector(".nqh").textContent, href: r.querySelector(".nqh").href,
  mark: !!r.querySelector(".nqsubt"), note: (r.querySelector(".nqaltl") || {}).textContent || "", alt: [...r.querySelectorAll(".nqalta")].map((a) => a.textContent), web: (r.querySelector(".nqaltw") || {}).href || "" })));
const settled = (p) => p.waitForFunction(() => !/Looking for other outlets/.test(document.querySelector(".nqres").textContent), null, { timeout: 15000 });

for (const [name, vp, theme] of [["phone-dark", { width: 390, height: 844 }, "dark"], ["desktop-light", { width: 1280, height: 900 }, "light"]]) {
  const { ctx, p } = await open(vp, theme);
  await search(p, "red cross"); await every(p); await settled(p);
  let A = await alts(p); const wp = A.find((x) => x.href.startsWith("https://www.washingtonpost.com")), hill = A.find((x) => /volunteers/.test(x.head)), nyt = A.find((x) => /blood drive/.test(x.head));
  ok(wp && wp.mark && /same story at other outlets/.test(wp.note), name + ": the Post row is marked and lists other outlets: " + JSON.stringify(wp));
  ok(wp && wp.alt.length === 2 && /^The Straits Times/.test(wp.alt[0]) && /^AD .*translated headline/.test(wp.alt[1]), name + ": English first, translated labeled");
  ok(wp && /^https:\/\/www\.bing\.com\/news\/search\?q=.*red.*cross/i.test(wp.web), name + ": a web search for the story: " + (wp && wp.web));
  ok(hill && !hill.mark && !hill.web, name + ": an open site is not marked");
  ok(nyt && nyt.mark && !nyt.alt.length && /No matching headline/.test(nyt.note) && !!nyt.web, name + ": nothing matched says so and still offers the web");
  if (OUT) { await p.evaluate(() => document.querySelector(".nqstat").scrollIntoView({ block: "start" })); await p.waitForTimeout(200); await p.screenshot({ path: OUT + "/readable-" + name + ".png" }); }
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), name + ": no sideways scroll");
  await search(p, "harbor commissioner"); await settled(p);
  A = await alts(p);
  ok(A.length === 1 && A[0].href === "https://www.upi.com/a" && !A[0].mark, name + ": a folded repeat leads with the open copy: " + JSON.stringify(A));
  ok((await read(p)).subs[0].includes("also Bloomberg Politics"), name + ": and still names the other outlet");
  ok(p.errors.length === 0, name + ": no page errors " + p.errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
