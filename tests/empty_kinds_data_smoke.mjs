// Headless check that the news, social, conflict, sanctions, economy, risk, power and daily summary screens say which kind of empty
// they are (owner 2026-12-25; assets/osap-empty.js). One page on Kiribati; each data file is served as asked by the case:
// missing (404), refused (500), or read and empty. A failed read must never be shown as "we looked and found nothing".
// External hosts are blocked. Run from the repo root: node tests/empty_kinds_data_smoke.mjs   (SHOTS=dir saves pictures)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd(), NOW = Date.now(), SHOTS = process.env.SHOTS;
const st = (min) => new Date(NOW - min * 6e4).toISOString().slice(0, 16).replace("T", " ") + "Z";
const DAYS = Array.from({ length: 10 }, (_, i) => new Date(NOW - i * 864e5).toISOString().slice(0, 10));
let MODE = {}; // path prefix -> status, or a body
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname).slice(1) || "index.html";
  const k = Object.keys(MODE).filter((x) => path.startsWith(x)).sort((a, b) => b.length - a.length)[0];
  if (k) { const v = MODE[k]; if (typeof v === "number") { res.writeHead(v); return res.end(); } res.writeHead(200, { "Content-Type": TYPES[extname(path)] }); return res.end(v); }
  try { const body = await readFile(join(root, normalize(path))); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1 });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
async function open() {
  await p.goto(base + "?n=" + (++opened) + "#ki/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_EMPTY && window.OSAP_ECON && window.OSAP_RISK && window.OSAP_POWER && window.OSAP_CF_PANELS && window.OSAP_SPIKESQ, null, { timeout: 90000 });
  await p.waitForTimeout(4000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
}
let opened = 0;
await open();
const flat = (s) => String(s || "").replace(/\s+/g, " ").trim();
const read = (html) => p.evaluate((h) => { const d = document.createElement("div"); d.innerHTML = h; const w = d.querySelector(".oe-why"); return { kind: w ? w.getAttribute("data-empty") : "", text: w ? w.textContent : d.textContent.slice(0, 160) }; }, html);

// one file per country: none made yet, a refused read, a plan that does not have it
for (const [mod, dir, topic, none] of [["OSAP_ECON", "econ", "Economic figures", /No economic figures are held for this country yet/], ["OSAP_RISK", "risk", "The risk rating", /No risk rating is held for this country yet/]]) {
  for (const [cc, code, want] of [["ki", 404, none], ["to", 500, /could not be read just now \(HTTP 500\)/]]) {
    MODE = { ["data/live/" + dir + "/" + cc + ".json"]: code };
    const html = await p.evaluate(({ mod, cc }) => new Promise((r) => window[mod].load(cc, () => r(window[mod].cardHtml(cc, "Test")))), { mod, cc });
    const g = await read(html);
    ok(g.kind === "down" && want.test(g.text), `${topic}, HTTP ${code}: ${flat(g.text).slice(0, 130)}`);
    if (code === 500) ok(!none.test(g.text), topic + ": a refused read is not called missing data");
  }
}
const plan = await p.evaluate(() => { const D = window.OSAP_DATA, k = { ok: D.ok, need: D.need, dark: D.dark }; Object.assign(D, { ok: () => false, need: () => "full", dark: () => false });
  const h = window.OSAP_EMPTY.held("data/live/econ/ki.json", "Economic figures", "HTTP 404", "None yet."); Object.assign(D, k); return h; });
ok((await read(plan)).kind === "locked", "a plan without the file says so, not that none is held");

// outage headlines: every day read, some days refused, all refused
const power = async (mode) => { // a finished read is kept until the page is opened again, so each case opens it
  MODE = mode; await open();
  await p.evaluate(() => { window.OSAP_NEWSIX = null; window.OSAP_NEWSIX_DAY = {}; window.OSAP_POWER.news(); });
  await p.waitForFunction(() => { const n = document.querySelector("[data-pwrnews]"); return n && !/Reading/.test(n.textContent); }, null, { timeout: 20000 }).catch(() => {});
  return p.evaluate(() => { const n = document.querySelector("[data-pwrnews]"), w = n && n.querySelector(".oe-why"); return { kind: w ? w.getAttribute("data-empty") : "", text: n ? n.textContent : "no box" }; });
};
const ix = "window.OSAP_NEWSIX=" + JSON.stringify({ asof: st(20), days: DAYS.map((d) => ({ d, n: 1 })) }), empty = "window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};";
let g = await power({ "data/live/news-index.js": ix, "data/live/news-index/": empty });
ok(g.kind === "none" && /not power meters/.test(g.text), "power: every day read, no outage headline: " + flat(g.text).slice(0, 120));
g = await power({ "data/live/news-index.js": ix, "data/live/news-index/": empty, ["data/live/news-index/" + DAYS[1]]: 500 });
ok(g.kind === "down" && /1 of \d+ days that did not load/.test(g.text), "power: a day that failed is named: " + flat(g.text).slice(0, 160));
g = await power({ "data/live/news-index.js": ix, "data/live/news-index/": 500 });
ok(g.kind === "down" && !/found nothing/.test(g.text), "power: no day read: " + flat(g.text).slice(0, 120));
g = await power({ "data/live/news-index.js": 500 });
ok(g.kind === "down" && /news index could not be read/.test(g.text), "power: the index itself refused");

// Ukraine's air-raid alerts: an old read is not "no region is under alert"
const raid = (min) => p.evaluate(async (read) => {
  window.OSAP_CF_EXTRA = { "russia-ukraine": { id: "russia-ukraine", asof: read, sources: [], alerts: { source: "s", home: "https://example.org", claim: "c", read, regions: [], log: [] }, heat: null, losses: null, moc_summary: null, claims: [] } };
  const b = document.createElement("div"); document.body.appendChild(b); window.OSAP_CF_PANELS["russia-ukraine"](b, {}, null);
  for (let i = 0; i < 50 && /Loading/.test(b.textContent); i++) await new Promise((r) => setTimeout(r, 100));
  const w = b.querySelector(".oe-why"), o = { kind: w ? w.getAttribute("data-empty") : "", text: w ? w.textContent : b.textContent.slice(0, 200) }; b.remove(); return o;
}, st(min));
MODE = { "data/live/conflicts/extras/": "" };
g = await raid(10); ok(g.kind === "none" && /region under an air-raid alert/.test(g.text), "air-raid alerts read 10 minutes ago: " + flat(g.text).slice(0, 120));
g = await raid(2000); ok(g.kind === "down", "air-raid alerts read over a day ago: not an all clear (" + flat(g.text).slice(0, 120) + ")");

// the News and Social media views
const view = async (v, key, w) => p.evaluate(async ({ v, key, w }) => {
  if (w) window[key] = w; else delete window[key];
  const go = (x) => document.querySelector('button[role=tab][data-view="' + x + '"]').click(); go("timeline"); await new Promise((r) => setTimeout(r, 300)); go(v); await new Promise((r) => setTimeout(r, 400));
  const e = [...document.querySelectorAll(".rail .oe-why")].filter((x) => x.offsetParent)[0]; return { kind: e ? e.getAttribute("data-empty") : "", text: e ? e.textContent : "" };
}, { v, key, w });
// opened with nothing saved for Kiribati: no news, posts, transcripts or earlier items
MODE = { "data/live/news/ki.js": "", "data/live/social/ki.js": "", "data/history/ki.js": "", "data/live/transcripts": "" };
await open();
for (const [v, key, what] of [["news", "ASAP_NEWS", "headline"], ["social", "ASAP_SOCIAL", "post"]]) {
  if (!(await p.evaluate((x) => !!document.querySelector('button[role=tab][data-view="' + x + '"]'), v))) { ok(false, v + ": the view is there"); continue; }
  const src = (good) => [{ cc: "ki", source: "Radio Kiribati", platform: "RSS", ok: good, n: 0 }];
  const nil = await view(v, key, { asof: st(5), items: {}, sources: src(true) });
  ok(nil.kind === "none" && nil.text.includes(what), `${v}: read, nothing there: ${flat(nil.text).slice(0, 110)}`);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${v}.png` });
  const bad = await view(v, key, { asof: st(5), items: {}, sources: src(false) });
  ok(bad.kind === "down", `${v}: the source failed: ${flat(bad.text).slice(0, 110)}`);
  ok(!(await p.evaluate(() => /has filed a headline|found nothing/.test(document.querySelector(".rail").innerText))), v + ": nothing on the screen claims the outlets were silent");
  const gone = await view(v, key, null);
  ok(gone.kind === "down", `${v}: the file is missing: ${flat(gone.text).slice(0, 110)}`);
}
// sanctions: the stamp file without the country's own list is not "0 listed" (last: it swaps the page's lists)
const sanc = (cc) => p.evaluate(async ({ cc, asof }) => {
  window.ASAP_SANC = { asof, split: true, entries: [], counts: {} }; if (cc) window.ASAP_SANC_CC = { items: [] }; else delete window.ASAP_SANC_CC;
  const go = (x) => document.querySelector('button[role=tab][data-view="' + x + '"]').click(); go("timeline"); await new Promise((r) => setTimeout(r, 300)); go("sanctions"); await new Promise((r) => setTimeout(r, 400));
  const e = [...document.querySelectorAll(".rail .sec")].filter((x) => x.offsetParent && /OFAC SDN/.test(x.textContent))[0], w = e && e.querySelector(".oe-why");
  return { kind: w ? w.getAttribute("data-empty") : "", text: e ? e.textContent : "" };
}, { cc, asof: st(60) });
g = await sanc(true); ok(g.kind === "none" && /0 listed/.test(g.text), "sanctions: list read, nobody listed, no name match: " + flat(g.text).slice(0, 160));
g = await sanc(false); ok(g.kind === "down" && !/0 listed/.test(g.text), "sanctions: the country's list is missing: " + flat(g.text).slice(0, 160));
// maritime incident records: each reporting list says whether its last read worked
MODE = { "data/live/incidents/maritime.js": 404 };
const inc = (R) => p.evaluate(async (R) => {
  if (!window.OSAP_INCLINKS) await new Promise((r) => { const s = document.createElement("script"); s.src = "assets/osap-incident-links.js"; s.onload = r; document.head.appendChild(s); });
  await new Promise((r) => window.OSAP_INCLINKS.load(r)); if (R) window.OSAP_INCIDENTS = R;
  return window.OSAP_INCLINKS.incidentsHtml(["ir"], { days: 30 });
}, R);
g = await read(await inc(null)); ok(g.kind === "down" && !/Loading/.test(g.text), "incident records: the file is missing, not loading for ever (" + flat(g.text).slice(0, 110) + ")");
const reg = (nga, rows) => ({ asof: st(20), lists_asof: st(20), sources: [], incidents: rows || [], lists: [{ source: "NGA ASAM", ok: nga, n: 0 }, { source: "UKMTO", ok: true, n: 5 }] });
g = await read(await inc(reg(true))); ok(g.kind === "none" && /UKMTO/.test(g.text), "incident records: every list read, none in these waters");
g = await read(await inc(reg(false))); ok(g.kind === "down" && /Not checked: NGA ASAM/.test(g.text), "incident records: the list that failed is named");

// the UFO and UAP tab
const rail = (v, set) => p.evaluate(async ({ v, set }) => {
  for (const [k, x] of Object.entries(set)) { if (x) window[k] = x; else delete window[k]; }
  const go = (x) => document.querySelector('button[role=tab][data-view="' + x + '"]').click(); go("timeline"); await new Promise((r) => setTimeout(r, 300)); go(v); await new Promise((r) => setTimeout(r, 900));
  return [...document.querySelectorAll(".rail .sec")].filter((x) => x.offsetParent).map((x) => { const w = x.querySelector(".oe-why"); return { h: (x.querySelector("h2") || {}).textContent || "", kind: w ? w.getAttribute("data-empty") : "", text: w ? w.textContent : "" }; });
}, { v, set });
const et = (good) => ({ asof: st(5), news: [], official: [], cases: [], links: [], sources: [{ id: "news", name: "News pool", ok: good }, { id: "war", name: "War Department", ok: true }] });
for (const [good, want] of [[true, "none"], [false, "down"]]) {
  const s = (await rail("et", { OSAP_ET: et(good) })).find((x) => /Reports in the news/.test(x.h));
  ok(s && s.kind === want, `UFO and UAP headlines, pool ${good ? "read" : "failed"}: ${s ? s.kind : "no section"}`);
}
ok(!errors.length, "no page errors" + (errors.length ? ": " + errors[0] : ""));
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
