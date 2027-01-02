// Headless check of the coverage bar on Today's Top stories (owner 2026-12-21, Today step two; assets/osap-today.js covMap).
// When Story coverage's file for the open country is in (window.OSAP_STORIES, data/live/stories/<cc>.js), a Top story whose link
// is one of a coverage story's links shows that story's bar: how many outlets carried it, at most how many separate voices,
// the state / public / private split, and the earliest report OSAP holds (a date-only time says so). The most-carried story
// leads, even when its newest report is over a day old and a 2-outlet story is fresher (owner 2026-12-21, Okinawa: a 2-outlet story
// led over 10- and 7-outlet ones); a story with no match keeps its plain line. Nothing scrolls sideways on a phone and the
// page throws nothing. External hosts are blocked. Run from the repo root: node tests/today_coverage_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
// a real story breaking today would lead the planted ones (tests/today_breaking_smoke.mjs checks that)
await ctx.route(/\/data\/live\/breaking\.js/, (r) => r.fulfill({ status: 404, body: "" }));
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst").length >= 5, null, { timeout: 30000 });
await p.waitForTimeout(1500);

// Story coverage's file, as the refresh job writes it, for the third and fourth stories on screen
const picked = await p.evaluate(() => {
  const S = [...document.querySelectorAll(".tdnews .tdst")].map((a) => ({ t: a.querySelector(".tdsth").textContent, id: (a.querySelector("[data-rec]") || {}).dataset ? a.querySelector("[data-rec]").dataset.rec : "" }));
  const R = window.TSAP.records, url = (id) => (R.find((r) => r.id === id) || {}).url || "";
  const third = S[2], fourth = S[3], fifth = S[4], now = Date.now(), iso = (ms) => new Date(ms).toISOString().slice(0, 16);
  const cc = window.OSAP_STORIES && window.OSAP_STORIES.cc || (location.hash.match(/^#([a-z]{2,3})/) || [])[1];
  window.OSAP_STORIES = { schema: "osap-stories/1", cc, hours: 72, stories: [
    { id: "t1", t: third.t, u: url(third.id), s: "Outlet A", d0: iso(now - 50 * 36e5), d: iso(now - 30 * 36e5), n: 40, v: 25, vs: 1, k: { state: 1, public: 2, other: 37 }, o: { dom: 6, out: 6, unk: 0 }, src: [] },
    { id: "t2", t: fourth.t, u: "https://elsewhere.test/a", s: "Outlet B", d0: iso(now - 30 * 36e5).slice(0, 10) + "T00:00", d: iso(now - 2 * 36e5), n: 4, v: 4, vs: 0, k: { state: 0, public: 0, other: 4 }, o: { dom: 4, out: 0, unk: 0 },
      src: [["Outlet B", "other", "dom", "", iso(now - 2 * 36e5), url(fourth.id), fourth.t, 0, 0]] },
    { id: "t3", t: fifth.t, u: url(fifth.id), s: "Outlet C", d0: iso(now - 6 * 36e5), d: iso(now - 6 * 36e5), n: 2, v: 1, vs: 0, k: { state: 0, public: 0, other: 2 }, o: { dom: 2, out: 0, unk: 0 }, src: [] }] };
  return { third: third.t, fourth: fourth.t, fifth: fifth.t, n: S.length };
});
await p.waitForFunction((t) => (document.querySelector(".tdnews .tdst .tdsth") || {}).textContent === t, picked.third, { timeout: 8000 }).catch(() => {});
const g = await p.evaluate(() => [...document.querySelectorAll(".tdnews .tdst")].map((a) => ({ t: a.querySelector(".tdsth").textContent, lead: a.classList.contains("tdlead"),
  cov: (a.querySelector(".tdcov .tdcovt") || {}).textContent || "", sub: (a.querySelector(".tdsub") || {}).textContent || "", segs: a.querySelectorAll(".tdcovb i").length })));
ok(g[0].t === picked.third && g[0].lead, `the most-carried story leads, though its newest report is 30 h old (${g[0].t.slice(0, 50)})`);
const i4 = g.findIndex((x) => x.t === picked.fourth), i5 = g.findIndex((x) => x.t === picked.fifth);
ok(i4 > 0 && i5 > i4, `the 4-outlet story sits above the fresher 2-outlet one (${i4}, ${i5})`);
const cnt = g.map((x, i) => +((x.cov.match(/^(\d+) outlets/) || x.sub.match(/^(\d+) sources/) || [0, 1])[1]));
ok(cnt.every((c, i) => !i || cnt[i - 1] >= c), `every story sits below the ones carried by more outlets (${cnt.join(" ")})`);
ok(/40 outlets/.test(g[0].cov) && /at most 25 separate voices/.test(g[0].cov), `its bar says how many outlets and at most how many separate voices ("${g[0].cov.slice(0, 80)}")`);
ok(/1 state media, 2 public, 37 private or independent/.test(g[0].cov) && g[0].segs === 3, "and the state / public / private split, drawn as three segments");
ok(/earliest report OSAP holds/.test(g[0].cov) && !/date only/.test(g[0].cov), "and the earliest report OSAP holds, with its time");
const f = g.find((x) => x.t === picked.fourth);
ok(f && /4 outlets/.test(f.cov) && /\(date only\)/.test(f.cov), `a story matched by any of its outlets' links gets the bar; a date-only earliest report says so (${f ? f.cov.slice(-60) : "missing"})`);
ok(f && /at most 4 separate voices/.test(f.cov), "separate voices are always an upper bound (at most), even where nothing folded");
ok(g.filter((x) => x.cov).length === 3, `stories with no match keep their plain line (${g.filter((x) => !x.cov).length} without a bar)`);
const sx = await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth; });
ok(sx <= 1, `nothing scrolls sideways on a phone (${sx} px)`);
// four grouped stories for three places: the one Story coverage counts 34 outlets for is kept, though the page itself holds only two of its
// reports and five to seven of each other story's (owner 2027-01-01, Indonesia: an earthquake left the list once the neighbours' news came in)
await p.evaluate(() => {
  const now = Date.now(), iso = (ms) => new Date(ms).toISOString().slice(0, 16), S = window.OSAP_STORIES;
  const ev = (name, n, h) => { const reports = Array.from({ length: n }, (_, i) => ({ url: `https://group.test/${name}/${i}`, source: `${name} outlet ${i}`, title: `Group ${name} in the United States`, status: "Reported" }));
    return { title: `Group ${name} in the United States`, url: reports[0].url, reports, all: reports.map((r) => r.url), to: now - h * 36e5, sev: 1 }; };
  window.OSAP_EVENTS.lines = () => [ev("seven", 7, 1), ev("six", 6, 1), ev("five", 5, 1), ev("quake", 2, 30)];
  window.OSAP_STORIES = { ...S, stories: [{ id: "q", t: "Group quake in the United States", u: "https://group.test/quake/0", s: "quake outlet 0", d0: iso(now - 40 * 36e5), d: iso(now - 30 * 36e5), n: 34, v: 20, vs: 0,
    k: { state: 0, public: 0, other: 34 }, o: { dom: 34, out: 0, unk: 0 }, src: [] }] };
  window.OSAP_TODAY.hide(); window.OSAP_TODAY.show();
});
await p.waitForFunction(() => /^Group/.test((document.querySelector(".tdnews .tdst .tdsth") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
const q = await p.evaluate(() => [...document.querySelectorAll(".tdnews .tdst .tdsth")].map((x) => x.textContent).filter((t) => /^Group/.test(t)).map((t) => t.split(" ")[1]));
ok(q.join(" ") === "quake seven six", `the three grouped stories kept are the most carried by Story coverage's count, not the page's own (${q.join(" ")})`);
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
if (process.env.SHOTS) { await p.evaluate(() => { const t = document.getElementById("today"); t.scrollTop = t.querySelector(".tdnews").offsetTop - 8; }); await p.screenshot({ path: process.env.SHOTS + "/today-coverage-bar.png" }); }
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
