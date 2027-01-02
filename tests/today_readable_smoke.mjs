// Headless check of the subscription label on Today's Top stories, the full-page report and Story coverage (owner 2026-12-22, a
// story whose only link was behind a subscription; assets/osap-readable.js, osap-coverage.js subLine, osap-today.js subHtml). A
// story linked to a subscription site says "May need a subscription" and names an open outlet that carried it; a story on an open
// site says nothing; each outlet line under Who carried it is marked by its own link. Counts and order are not touched.
// The news is made up (tests/made_news.mjs): on 31 Dec 2026 the day's own stories failed this check on six pull requests.
// External hosts are blocked. Run from the repo root: node tests/today_readable_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { item, madeFile, madeNews } from "./made_news.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
/* eight stories of one report each: no grouping, so each record's own link is its story's */
const OUTLETS = ["Outlet A", "Outlet B", "Outlet C"];
const NEWS = ["Bridge collapse in Baltimore closes the harbor channel", "Wildfire near Sacramento forces thousands to evacuate", "Gunman kills three at a Denver warehouse", "Ransomware attack shuts hospital network in Ohio",
  "Chemical plant explosion injures twelve workers in Houston", "Tornado damages homes and a school in Oklahoma", "Coast Guard searches for missing crew off Alaska", "Federal agents seize fentanyl shipment in Tucson"].map((t, i) => item(t, 1 + i, OUTLETS[i % 3], "s" + i));
const MADE = madeNews("us", OUTLETS, NEWS);
// the day's Story coverage file is there and empty: the stories it should hold are planted below
MADE["data/live/stories/us.js"] = "window.OSAP_STORIES=" + JSON.stringify({ schema: "osap-stories/1", cc: "us", hours: 72, outlets: 0, reports: 0, asof: new Date().toISOString().slice(0, 16), sides: {}, stories: [] }) + ";";
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  const made = madeFile(MADE, path); if (made !== null) { res.writeHead(made ? 200 : 404, { "Content-Type": "text/javascript" }); return res.end(made); }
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

// a story on screen is given a Washington Post link, and Story coverage's file says who else carried it
const WP = "https://www.washingtonpost.com/a";
// and Today is drawn again without the day's own coverage before a story is picked: until then a grouped story reads "20 outlets", not
// "20 sources", and was picked by mistake on a slow machine (31 Dec 2026, a fixed 0.6 s wait)
await p.evaluate(() => { window.OSAP_STORIES = null; window.dispatchEvent(new Event("osap-trail-day")); });
await p.waitForFunction(() => {
  // the day's file came in late, or the feed history did, which gives every record a new id: draw the list again
  const ids = new Set(window.TSAP.records.map((r) => r.id)), stale = [...document.querySelectorAll(".tdnews .tdst [data-rec]")].some((b) => !ids.has(b.dataset.rec));
  if (window.OSAP_STORIES || stale) { window.OSAP_STORIES = null; window.dispatchEvent(new Event("osap-trail-day")); return false; }
  return document.querySelectorAll(".tdnews .tdst").length >= 5 && !document.querySelector(".tdnews .tdcovt");
}, null, { timeout: 20000 });
const picked = await p.evaluate((WP) => {
  // stories of one headline each, not the grouped ones at the top, so the record's own link is the story's
  const S = [...document.querySelectorAll(".tdnews .tdst")].filter((a) => !/ sources/.test(a.textContent) && window.OSAP_READABLE.words(a.querySelector(".tdsth").textContent).length >= 4).map((a) => a.querySelector("[data-rec]")).filter(Boolean), R = window.TSAP.records;
  const id = S[0].dataset.rec, r = R.find((x) => x.id === id), other = R.find((x) => x.id === S[1].dataset.rec), T = r.title;
  const now = Date.now(), d = new Date(now - 2 * 36e5).toISOString().slice(0, 16), cc = "us";
  const row = (o, u, h, kind = "other") => [o, kind, "dom", "us", d, u, h, 0, 0];
  window.OSAP_STORIES = { schema: "osap-stories/1", cc, hours: 72, outlets: 5, reports: 5, asof: d, sides: {}, stories: [
    { id: "s1", t: T, u: WP, s: "Washington Post", d0: d, d, n: 41, v: 4, vs: 1, k: { state: 1, public: 0, other: 40 }, o: { dom: 41, out: 0, unk: 0 },
      src: [row("Washington Post", WP, T), row("New York Times", "https://www.nytimes.com/a", T), row("State Wire", "https://state.example/a", T, "state"), row("Straits Times", "https://www.straitstimes.com/a", T + ", report says"), row("Outlet R", "https://outlet-r.example/a", "x")] },
    // the second story gets an open link too: the day's own second story can itself be on a subscription site
    { id: "s2", t: other.title, u: "https://open.example/a", s: "Open", d0: d, d, n: 2, v: 2, vs: 0, k: { state: 0, public: 0, other: 2 }, o: { dom: 2, out: 0, unk: 0 }, src: [row("Open", "https://open.example/a", other.title)] }] };
  r.url = WP; if (r.src) r.src.url = WP;
  other.url = "https://open.example/a"; if (other.src) other.src.url = other.url;
  return { id, cc };
}, WP);
await p.evaluate(() => window.dispatchEvent(new Event("osap-trail-day")));
// wait for the picked story's own label: the day's headlines can already hold another subscription link, whose label is there before the list is drawn again
await p.waitForFunction((u) => [...document.querySelectorAll(".tdnews .tdst")].some((x) => (x.querySelector(".tdsrcl") || {}).href === u && x.querySelector(".cvsubl")), WP, { timeout: 15000 }).catch(() => {});
const read = (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].map((x) => ({ tag: (x.querySelector(".cvsubl .cvsubt") || {}).textContent || "", open: (x.querySelector(".cvopen") || {}).textContent || "", href: (x.querySelector(".cvopen") || {}).href || "",
  src: (x.querySelector(".tdsrcl, a.tdsth, a.cvt") || {}).href || "", rel: (x.querySelector(".cvopen") || {}).rel || "" })), sel);
const top = await read(".tdnews .tdst"), g = top.filter((x) => x.src === WP);
ok(g.length === 1 && g[0].tag === "May need a subscription", "Top stories marks the story linked to a subscription site: " + JSON.stringify(g));
ok(g[0] && g[0].open === "Also at Straits Times ↗" && g[0].href === "https://www.straitstimes.com/a" && /noopener/.test(g[0].rel), "and names an open outlet, not the other subscription site or state media");
// which sites count is OSAP_READABLE's own list (checked by readable.test.mjs): a short copy here went red on days a story came from a site it left out
const openSites = await p.evaluate((us) => us.filter((u) => !window.OSAP_READABLE.gated(u)), top.map((x) => x.src)), o2 = top.filter((x) => x.src === "https://open.example/a");
ok(openSites.includes("https://open.example/a") && o2.every((x) => !x.tag) && top.every((x) => !x.tag || !openSites.includes(x.src)), "a story on an open site has no label");
if (process.env.SHOTS) { await p.evaluate(() => document.querySelector(".tdnews .cvsubl").scrollIntoView({ block: "center" })); await p.waitForTimeout(200); await p.screenshot({ path: process.env.SHOTS + "/readable-top.png" }); }
const sx = await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth; });
ok(sx <= 1, `nothing scrolls sideways on a phone (${sx} px)`);
// the full-page report
await p.evaluate((id) => document.querySelector('.tdnews .tdsth[data-rec="' + id + '"]').click(), picked.id);
await p.waitForFunction(() => document.querySelector("#td-page:not([hidden]) .tdpgtop .cvsubl"), null, { timeout: 8000 }).catch(() => {});
const pg = await p.evaluate(() => { const t = document.querySelector("#td-page .tdpgtop"); return { open: (t.querySelector(".cvopen") || {}).textContent || "", rows: [...t.querySelectorAll(".cvsrc li")].map((l) => [l.querySelector("a").textContent, !!l.querySelector(".cvsubt")]) }; });
ok(pg.open === "Also at Straits Times ↗", "the full-page report says the same: " + pg.open);
ok(JSON.stringify(pg.rows.map((r) => r[1])) === "[true,true,false,false,false]", "Who carried it marks only the subscription sites: " + JSON.stringify(pg.rows));
if (process.env.SHOTS) { await p.evaluate(() => { document.querySelector("#td-page .cvsrc").open = true; }); await p.screenshot({ path: process.env.SHOTS + "/readable-page.png" }); }
await p.click("#td-page [data-pgback]");
// Story coverage's own card (the threads list is put aside, so the stories above are listed)
await p.evaluate(() => { window.OSAP_THREADSQ = null; });
await p.waitForSelector("#td-cover [data-cvview]", { state: "attached", timeout: 15000 }).catch(() => {});
await p.evaluate(() => { const b = document.querySelector('#td-cover [data-cvview="top"]'); if (b) b.click(); });
const cv = await read("#td-cover .cvlist > li");
ok(cv.length === 2 && cv[0].tag === "May need a subscription" && cv[0].open === "Also at Straits Times ↗" && !cv[1].tag, "Story coverage marks its lead link and names an open outlet: " + JSON.stringify(cv));
if (process.env.SHOTS) { await p.evaluate(() => document.querySelector("#td-cover").scrollIntoView()); await p.waitForTimeout(200); await p.screenshot({ path: process.env.SHOTS + "/readable-coverage.png" }); }
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
