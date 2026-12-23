// A tap is answered before the slow work (owner 2026-12-23: opening a Top story or an alert held a phone for 1.2 to 2.9 s and
// Local news for 2 to 2.9 s, because related reports and the news ranking were worked out before anything showed).
// Checks, on the United States (the most records): a report is on screen while its related list is still being looked for; the
// list then fills in and is the same as the one worked out in one go; its rows open; opening another report first never fills
// the wrong one; Share before the list is ready gets the whole list; Local news shows its headlines before its ranking, and
// the ranking then fills in. Checks the order of things, not milliseconds, so a slow test machine cannot fail it.
// Run from the repo root: node tests/report_first_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
const p = await ctx.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.OSAP_RELMATCH && window.TSAP.records.filter((r) => r.news).length > 100, null, { timeout: 90000 });
await p.waitForTimeout(3000);
const r = await p.evaluate(async () => {
  const nap = (n) => new Promise((z) => setTimeout(z, n)), box = document.getElementById("tl-pkg"), T = window.TSAP;
  const tab = () => box.querySelector('[data-pkgtab="rel"]').textContent, pane = () => box.querySelector('[data-pane="rel"]').innerHTML, title = () => box.querySelector(".pkgt").textContent;
  const done = async () => { for (let i = 0; i < 1500 && !/\(\d+\)/.test(tab()); i++) await nap(20); };
  const news = T.records.filter((x) => x.news), out = { same: 0, tried: 0 };
  T.select(news[0].id); out.title = title() === news[0].title; out.waiting = tab() === "Related reports" && /Looking for/.test(pane());
  await done(); out.filled = /\(\d+\)/.test(tab());
  for (const x of news.filter((_, i) => i % Math.ceil(news.length / 8) === 0)) {
    T.select(x.id); await done(); const later = tab() + pane();
    T.select(x.id); box.osapRelated(); out.tried++; if (tab() + pane() === later && /\(\d+\)/.test(tab())) out.same++;
  }
  /* two reports in a row: the second one's list, never the first's */
  T.select(news[1].id); await done(); const want = pane(); T.select(news[2].id); T.select(news[1].id); await done(); await nap(500); out.second = pane() === want && title() === news[1].title;
  /* a row in the filled list opens its report */
  let row = null; for (const x of news.slice(0, 40)) { T.select(x.id); box.osapRelated(); row = box.querySelector('[data-pane="rel"] button.tlrow[data-id]'); if (row) break; }
  if (row) { const id = row.getAttribute("data-id"); row.click(); out.row = title() === T.records.find((x) => x.id === id).title; }
  T.setView("news");
  out.list = document.querySelectorAll("#news-full .tlrow").length; out.ranking = !!document.querySelector("#news-rank [role=status]");
  for (let i = 0; i < 1500 && !document.querySelector("#news-top .tlrow"); i++) await nap(20);
  out.ranked = document.querySelectorAll("#news-top .tlrow").length; out.left = document.getElementById("news-left").textContent;
  const b = document.getElementById("news-all"), f = document.getElementById("news-full"), was = f.hidden; b.click(); out.opened = was && !f.hidden && /Hide/.test(b.textContent); b.click(); out.shut = f.hidden && /Show all/.test(b.textContent);
  out.kept = document.querySelectorAll("#news-top .tlrow").length === out.ranked;
  return out;
});
ok(r.title && r.waiting, "a report is on screen while its related reports are still being looked for");
ok(r.filled, "the related reports then fill in");
ok(r.tried > 0 && r.same === r.tried, `and are the same as when worked out in one go, which is what Share gets (${r.same} of ${r.tried} reports)`);
ok(r.second, "opening another report first never fills in the wrong list");
ok(r.row, "a related report opens from the filled-in list");
ok(r.list > 0 && r.ranking, `Local news has its headlines while Top stories are still being ranked (${r.list})`);
ok(r.ranked > 0 && /left out/.test(r.left), `then the ranking fills in (${r.ranked} stories)`);
ok(r.opened && r.shut && r.kept, "Show all and Hide open and close the full list without ranking again");
ok(!errs.length, "no page errors " + errs.join("; "));
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
