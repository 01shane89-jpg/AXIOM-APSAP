// Headless check of the Archive offer in news search on Today (assets/osap-news.js, owner 2027-01-02: when Search finds nothing in
// today's news it should point to the Archive). On a stand-in index of 5 days, with accounts answered by the real plan rules:
// a word found nowhere offers the Archive as soon as the first days are read, not only after all of them; a word with headlines
// does not. Free: the offer says the Archive comes with Full and was not searched, its button opens the plans with Full marked,
// and no search of the archive is ever sent. Full: the button opens the Archive and searches the same words, in a form the
// Archive's own parser (tools/news_wix_lib.mjs) takes: stems are written out, and no more than 12 words. Where there is no paywall the
// offer is the plain one. Fits a phone.
// Run from the repo root: node tests/news_archive_offer_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { rulesForPage } from "../tools/tiers.mjs";
import { parseQuery } from "../tools/news_wix_lib.mjs";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".webp": "image/webp" };
const root = process.cwd();
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const DAYS = Object.fromEntries([0, 1, 2, 3, 4].map((n) => [day(n), [["th", day(n) + "T01:00", "Police raid number " + n + " in Bangkok", "", "Outlet", "https://e.x/" + n, "", "", "", ""]]]));
const MAN = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z", days: Object.keys(DAYS).sort().reverse().map((d) => ({ d, n: 1 })),
  fields: ["cc", "date", "title", "orig", "outlet", "link", "summary", "flags", "topics", "views"], flags: {}, topics: [], views: [], relevance: { kept: 5, left_out: 0 } };
let calls = [];
const js = (res, s) => { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(s); };
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path === "api/news-archive") {
    res.writeHead(200, { "Content-Type": "application/json" });
    if (!u.searchParams.get("q")) return res.end(JSON.stringify({ on: true, need: "full", first: "2013-04-01", last: day(30), days: 4976, n: 66881822, collections: {} }));
    calls.push(u.searchParams.get("q"));
    return res.end(JSON.stringify({ total: 0, exact: true, months: {}, results: [], next: null, held_back: 0, failed: [], not_indexed: [] }));
  }
  if (/^data\/history\//.test(path)) { res.writeHead(404); return res.end(); }
  if (path === "data/live/news-index.js") return js(res, "window.OSAP_NEWSIX=" + JSON.stringify(MAN) + ";");
  const m = path.match(/^data\/live\/news-index\/(\d{4}-\d{2}-\d{2})\.js$/);
  if (m) return js(res, "window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" + JSON.stringify(m[1]) + "]=" + JSON.stringify(DAYS[m[1]] || []) + ";");
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

async function open(tier, viewport) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport, deviceScaleFactor: OUT ? 2 : 1 });
  await ctx.addInitScript((signed) => { try {
    localStorage.setItem("osap-home", "today"); localStorage.setItem("osap-mycc", JSON.stringify({ pins: ["th"], role: "" }));
    if (signed) localStorage.setItem("osap-auth", JSON.stringify({ access_token: "tok", refresh_token: "tok", until: Date.now() + 36e5 }));
  } catch (e) {} }, !!tier);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  if (tier) {
    const acct = { gate: true, signedIn: true, uid: "u1", email: "tester@example.com", tier, owner: false, staff: null, qa: null, terms: { version: 999, accepted: true, at: "2026-12-21T00:00:00Z" }, rules: { ...rulesForPage(), course: null }, stripe: null };
    await ctx.route(/\/api\/osap-account/, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(acct) }));
    await ctx.route(/\/\.netlify\/identity\//, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ id: "u1", email: acct.email, app_metadata: { roles: [tier] }, access_token: "tok", refresh_token: "tok", expires_in: 3600 }) }));
  }
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction((t) => window.OSAP_TODAY && window.OSAP_NEWSQ && window.OSAP_ARCHIVE && window.OSAP_TIER && (!t || window.OSAP_TIER.on()), !!tier, { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForSelector("#nq-q", { timeout: 15000 });
  if (await p.evaluate(() => (document.querySelector("#td-cc") || {}).value !== "th")) { await p.selectOption("#td-cc", "th", { force: true }); await p.waitForTimeout(1500); }
  return { ctx, p, errors };
}
async function search(p, q) {
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.fill("#nq-q", q); await p.press("#nq-q", "Enter");
  await p.waitForFunction(() => /Searched \d+ of \d+ days(?! \(reading)/.test((document.querySelector(".nqobs") || {}).textContent || ""), null, { timeout: 20000 });
  await p.waitForTimeout(400);
}
const read = (p) => p.evaluate(() => ({ none: (document.querySelector(".nqnone") || {}).textContent || "", stat: (document.querySelector(".nqobs") || {}).textContent || "",
  btn: (document.querySelector('.nqnone [data-nq="arcopen"]') || {}).textContent || "", all: document.querySelectorAll('[data-nq="arcopen"]').length,
  wide: document.documentElement.scrollWidth - innerWidth }));
const shot = async (p, n) => { if (OUT) { await p.locator(".nqnone").scrollIntoViewIfNeeded(); await p.screenshot({ path: OUT + "/" + n + ".png" }); } };

/* Free, on a phone */
{
  const { ctx, p, errors } = await open("free", { width: 390, height: 844 });
  await search(p, "police");
  let R = await read(p);
  ok(!R.none && !R.btn, "a search with headlines makes no offer");
  await search(p, "qqnowhere");
  R = await read(p);
  ok(/Searched 3 of 5 days/.test(R.stat) && /Nothing on this in the last 3 days searched/.test(R.none), "nothing in the first days read: " + R.stat);
  ok(/Archive goes back to April 2013/.test(R.none) && /comes with the Full plan/.test(R.none) && /has not searched it/.test(R.none) && R.btn === "See what Full adds" && R.all === 1, "Free: the offer says what the Archive holds, that it comes with Full, and that it was not searched: " + R.none);
  ok(R.wide <= 0, "nothing runs off the side of a phone");
  await shot(p, "free-phone");
  await p.click('.nqnone [data-nq="arcopen"]'); await p.waitForTimeout(500);
  const S = await p.evaluate(() => { const d = document.querySelector("#tierdlg"); return { open: !!d && !d.hidden, text: d ? d.textContent : "", need: (document.querySelector("#tierdlg .trplan.need h3") || {}).textContent || "", arc: window.OSAP_ARCHIVE.isOpen() }; });
  ok(S.open && !S.arc && /The Archive needs the Full plan\./.test(S.text) && /^Full/.test(S.need), "its button opens the plans with Full marked, not the Archive: " + S.need);
  if (OUT) await p.screenshot({ path: OUT + "/free-plans-phone.png" });
  ok(calls.length === 0, "no search of the archive was sent for a Free account");
  ok(!errors.length, "no page errors " + JSON.stringify(errors));
  await ctx.close();
}
/* Full, on a desktop */
{
  const { ctx, p, errors } = await open("full", { width: 1280, height: 860 });
  await search(p, "qqnowhere");
  const R = await read(p);
  ok(R.btn === "Search the Archive" && R.all === 1 && !/Full plan/.test(R.none), "Full: the offer is the Archive itself: " + R.none);
  await shot(p, "full-desktop");
  const go = async (q) => { calls = []; await search(p, q); await p.click('.nqnone [data-nq="arcopen"]'); await p.waitForFunction(() => window.OSAP_ARCHIVE.isOpen(), null, { timeout: 5000 }); await p.waitForTimeout(400); const c = calls[0] || ""; await p.evaluate(() => window.OSAP_ARCHIVE.hide()); let t = null; try { t = parseQuery(c); } catch (e) { t = null; } return { c, t }; };
  let G = await go("qqnowhere");
  ok(G.c === "qqnowhere" && G.t, "its button searches the Archive for the same words: " + G.c);
  G = await go("Ukraine qqnowhere");
  ok(G.c === "(Ukraine OR Ukrainian OR Kyiv) AND qqnowhere" && G.t, "a stem from the word tables is written out, so the Archive finds Ukraine: " + G.c);
  G = await go('"night market" qqnowhere -police');
  ok(G.c === '"night market" AND qqnowhere NOT police' && G.t, "phrases and left-out words go with it: " + G.c);
  G = await go("Russia Ukraine China Iran Taiwan Israel qqnowhere");
  ok(G.c === "Russia AND Ukraine AND China AND Iran AND Taiwan AND Israel AND qqnowhere" && G.t, "more than the Archive's 12 words: only the typed ones: " + G.c);
  G = await go("(qqnowhere OR qqother) AND police");
  ok(G.c === "(qqnowhere OR qqother) AND police" && G.t, "typed Boolean goes as it is: " + G.c);
  ok(!errors.length, "no page errors " + JSON.stringify(errors));
  await ctx.close();
}
/* no paywall */
{
  const { ctx, p } = await open("", { width: 390, height: 844 });
  await search(p, "qqnowhere");
  const R = await read(p);
  ok(R.btn === "Search the Archive" && !/Full plan/.test(R.none), "where there is no paywall the offer is the plain one");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
