// An issue data set's panel (Thailand > Scam centers; tools/issue_sets.json, index.html showCurated, addLayerFeed): machine-filed
// reports sit apart from the researched record, never count, never clear STALE; an empty period says nothing was collected instead
// of showing zeros; a failed or late check is on the page; and the live gauge refresh no longer removes automatic reports.
// The layer and feed files are planted, so the test does not depend on today's data.
// Run from the repo root: node tests/issue_sets_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const root = process.cwd(), DAY = 864e5, iso = (d) => new Date(Date.now() - d * DAY).toISOString();
const cfg = JSON.parse(await readFile(join(root, "source/thailand/scam.cfg.json"), "utf8"));
const ev = (id, days, kind) => ({ id, date: iso(days).slice(0, 10), kind, title: "Researched " + id, detail: "", src: "https://example.org/" + id, srcname: "Example", lat: 16.7, lon: 98.5, prec: "approx", place: "Mae Sot", prov: "Tak", people: 5 });
const layer = "window.TSAP_DATA=window.TSAP_DATA||{};window.TSAP_DATA[\"scam\"]=" + JSON.stringify({ ...cfg, asof: iso(80).slice(0, 10), from: iso(200).slice(0, 10), events: [ev("a", 85, "raid"), ev("b", 100, "sanction")] }) + ";";
let state = "ok", asofMin = 5;
const feed = () => "window.OSAP_LAYERFEED=" + JSON.stringify({ cc: "th", asof: new Date(Date.now() - asofMin * 6e4).toISOString().slice(0, 16).replace("T", " ") + "Z", days: 30, setsok: state === "ok" ? ["scam"] : [],
  sets: { scam: { name: "Scam compounds", days: 90, from: ["th", "mm"], state, read: 321, n: 35, newest: iso(0.1).slice(0, 16) } },
  items: Array.from({ length: 35 }, (_, i) => ({ l: "scam", q: 1, d: iso(0.1 + i).slice(0, 16), t: "Planted report " + i, s: "Outlet", u: "https://example.org/r" + i, ...(i ? {} : { c: "mm" }) })) }) + ";";
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  const planted = path === "data/layers/th/scam.js" ? layer : path === "data/live/layerfeed/th.js" ? feed() : null;
  try { const body = planted || await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function open(period, w = 1400) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: w, height: 900 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((p) => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("asap-period", JSON.stringify({ p })); } catch (e) {} }, period);
  const p = await ctx.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.setView && window.TSAP_liveRefreshed, null, { timeout: 60000 }); await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); window.TSAP.setView("scam"); });
  await p.waitForFunction(() => document.querySelector("#rail-curated .kpis"), null, { timeout: 10000 });
  const o = await p.evaluate(() => { const c = document.getElementById("rail-curated"), t = (s) => (c.querySelector(s) || { textContent: "" }).textContent;
    return { kpi: [...c.querySelectorAll(".kpi .v")].map((x) => x.textContent), text: c.textContent, none: t("#cl-none"), issue: t("#cl-issue"), stale: [...c.querySelectorAll(".badge")].map((b) => b.textContent),
      list: c.querySelectorAll("#cl-list .tlrow").length, auto: c.querySelectorAll("#cl-auto .tlrow").length, shown: [...c.querySelectorAll("#cl-auto .tlrow")].filter((x) => !x.hidden).length, first: t("#cl-auto .tlrow"), bars: c.querySelectorAll(".mbars").length }; });
  return { p, ctx, o };
}
// 1. a period with no researched record
let { p, ctx, o } = await open("30");
ok(o.kpi.length === 4 && o.kpi.every((v) => v === "\u2013"), "no zeros for a period with no researched record (" + o.kpi.join(" ") + ")");
ok(/Nothing collected in this period/.test(o.none) && /does not mean nothing happened/.test(o.none) && !o.bars, "it says nothing was collected, and draws no empty chart");
ok(o.stale.includes("STALE"), "today's automatic reports do not clear STALE");
ok(o.list === 0 && o.auto > 25, "the reports are listed apart from the researched record (" + o.auto + ")");
ok(/0 of 2 researched records/.test(o.text) && /reported, not yet checked \(never in the counts\)/.test(o.text), "the two are counted apart");
ok(/Outlet/.test(o.first) && /Myanmar/.test(o.first), "a report shows its outlet, and the country when it is a neighbor's");
ok(/Last checked/.test(o.issue) && /321 headlines read from Thailand and Myanmar/.test(o.issue) && !/NOT WORKING|CHECK LATE/.test(o.issue), "the panel says when it last checked and what it read");
// 2. the live gauge refresh rebuilds only its own records
const n = await p.evaluate(() => { const c = () => window.TSAP.records.filter((r) => r.lf).length, a = c(), news = window.TSAP.records.filter((r) => r.live && !r.fl).length; window.TSAP_liveRefreshed(); return [a, c(), news, window.TSAP.records.filter((r) => r.live && !r.fl).length]; });
ok(n[0] > 0 && n[0] === n[1] && n[2] === n[3], "a gauge refresh keeps the automatic reports and every other live record (" + n.join(", ") + ")");
ok(!p.errs.length, "no page errors " + p.errs.join("; ")); await ctx.close();
// 3. all dates: the researched numbers are the researched records' own
({ p, ctx, o } = await open("all"));
ok(o.kpi.join() === "0,1,0,1" && o.list === 2, "with records in the period the counts are theirs alone (" + o.kpi.join() + ")");
ok(o.auto === 35 && o.shown === 30, "a long list opens at 30");
await p.click("#rail-curated .sec:has(#cl-auto) > button.refresh");
ok(await p.evaluate(() => [...document.querySelectorAll("#cl-auto .tlrow")].every((x) => !x.hidden)), "and shows the rest on a tap"); await ctx.close();
// 4. a check that failed, read nothing, or stopped running
for (const [st, min, badge, say] of [["failed", 5, "NOT WORKING", /could not run/], ["noinput", 5, "NOT WORKING", /no headlines to read/], ["ok", 400, "CHECK LATE", /No check has finished/]]) {
  state = st; asofMin = min; ({ p, ctx, o } = await open("30"));
  ok(o.issue.includes(badge) && say.test(o.issue), "a check that is " + (min > 60 ? "late" : st) + " says so"); await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
