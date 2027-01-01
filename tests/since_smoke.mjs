// Headless check of Today > Since when? (assets/osap-since.js). On a made-up data/live/since.js: the claims whose outlets give
// different years come first with a bar a side, the plain note on why years can differ and the words only one side uses; headlines
// open at the outlet, a machine translated one shows its original, and text from the data is escaped; an opened row stays open when
// more claims are shown; Look for one in between hands the Archive the claim's words and the years it says were empty. A Free plan
// sees the Full lock, a file that will not load says so, and on a 390 px phone nothing scrolls sideways. External hosts are blocked.
// Writes screenshots to SHOTS (default: none). Run from the repo root: node tests/since_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd(), SHOTS = process.env.SHOTS || "";
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch (e) { res.writeHead(404); res.end(); }
});
server.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const r = (o, t, say, orig) => [o, "2026-12-24T10:00", t, "https://example.org/" + encodeURIComponent(o), say].concat(orig ? [orig] : []);
const agree = (i, cc) => ({ id: "sin-a" + i, cc: [cc], kind: "first", d0: "2026-12-20T10:00", d: "2026-12-21T10:00", n: 2, differ: false, q: ["visit", "port"], s: [{ lo: 1960, hi: 1962, n: 2, only: [], r: [r("Paper " + i, "Agreed claim " + i + " first in 65 years", "in 65 years"), r("Other " + i, "Agreed claim " + i + " since 1961", "since 1961")] }] });
const FIX = { schema: "osap-since/1", rules: "since-v1", asof: new Date().toISOString().slice(0, 16) + "Z", days: 14, read: 15, unread: 0, claims: [
  { id: "sin-1", cc: ["gr", "it"], kind: "low", d0: "2026-12-23T10:00", d: "2026-12-25T10:00", n: 4, differ: true, q: ["sydney", "coldest", "christma", "usa"], s: [
    { lo: 2012, hi: 2012, n: 2, only: ["degrees<img src=x onerror=window.__xss=1>"], r: [r("Paper A", "Sydney set for coldest Christmas in 14 years <b>x</b>", "in 14 years"), r("Paper B", "Coldest since 2012", "since 2012")] },
    { lo: 2007, hi: 2007, n: 2, only: [], r: [r("Paper C", "Coldest Christmas since 2007", "since 2007", "Τα πιο κρύα Χριστούγεννα"), r("Paper D", "Coldest in almost 20 years", "in almost 20 years")] }] },
  agree(1, "au"), ...Array.from({ length: 7 }, (_, i) => agree(i + 2, "xx"))] };
const FIXJS = "window.OSAP_SINCE=" + JSON.stringify(FIX) + ";\n";

async function open(cc, opts, body = FIXJS, before = "") {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (x) => x.abort());
  if (body !== null) await ctx.route(/\/data\/live\/since\.js/, (x) => (body ? x.fulfill({ status: 200, contentType: "text/javascript", body }) : x.fulfill({ status: 404, body: "" })));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + `#${cc}/timeline`, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_SINCEQ && window.TSAP, null, { timeout: 60000 });
  if (before) await p.evaluate(before);
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  // a view of Story coverage; a country with no coverage file shows it under the line that says so
  await p.waitForFunction(() => document.querySelector('#td-cover [data-cvview=since], #td-since'), null, { timeout: 30000 });
  await p.evaluate(() => { const b = document.querySelector('#td-cover [data-cvview=since]'); if (b) b.click(); });
  await p.waitForFunction(() => { const e = document.getElementById("td-since"); return e && !e.hidden && !/Loading/.test(e.textContent); }, null, { timeout: 30000 });
  return { p, ctx, errors };
}
{
  const { p, ctx, errors } = await open("au", { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  const c = await p.evaluate(() => { const e = document.getElementById("td-since"), a = e.querySelector("li.snrow");
    return { h: [...e.querySelectorAll("h3")].map((x) => x.textContent), t: a.textContent, bars: [...a.querySelectorAll(".snbar")].map((x) => parseFloat(x.style.width)), rows: e.querySelectorAll("li.snrow").length, html: a.innerHTML, xss: !!window.__xss }; });
  ok(/differ on the year \(1\)/.test(c.h[0]) && /In the news filed under .+, same year \(1\)/.test(c.h[1]) && /More claims, same year \(7\)/.test(c.h[2]), "differing years first, then this country's, then the rest " + JSON.stringify(c.h));
  ok(/since 2012/.test(c.t) && /since 2007/.test(c.t) && c.bars.length === 2 && c.bars[1] === 100 && c.bars[0] < 100 && c.bars[0] > 50, "a bar a side, the longer look-back the longer bar " + c.bars);
  ok(/may be counting different things/.test(c.t) && /Words only one side uses: “degrees/.test(c.t) && !c.xss && !/<img|<b>x/.test(c.html), "why years can differ is said, and data text is escaped");
  await p.click("#td-since li.snrow summary");
  const o = await p.evaluate(() => { const d = document.querySelector("#td-since li.snrow details"), a = d.querySelector("a"); return { open: d.open, href: a.href, target: a.target, rel: a.rel, t: d.textContent, follow: d.querySelectorAll("[data-follow]").length }; });
  ok(o.open && /^https:\/\/example\.org\//.test(o.href) && o.target === "_blank" && /noopener/.test(o.rel) && /machine translated/.test(o.t) && /Χριστούγεννα/.test(o.t) && o.follow === 4, "headlines open at the outlet, with the original and Follow the trail");
  if (SHOTS) await p.locator("#td-since").screenshot({ path: SHOTS + "/since-fixture.png" });
  // the same claim shows in its story's own trail (Check it), found by the story's report links, and nowhere else
  const st = await p.evaluate((h) => [window.OSAP_SINCEQ.forStory([h]), window.OSAP_SINCEQ.forStory(["https://x.invalid/none"])], o.href);
  ok(/Since when\?/.test(st[0]) && /OSAP does not say which year is right/.test(st[0]) && st[1] === "", "a story's trail shows the claims its own headlines make");
  await p.click("#td-since [data-snmore]");
  const m = await p.evaluate(() => ({ rows: document.querySelectorAll("#td-since li.snrow").length, open: document.querySelector("#td-since li.snrow details").open }));
  ok(m.rows === 9 && m.rows > c.rows && m.open, "Show more adds claims and keeps the opened row open");
  const g = await p.evaluate(() => { const keep = window.OSAP_ARCHIVE.show; let got = null; window.OSAP_ARCHIVE.show = (q, d) => { got = { q, d }; }; document.querySelector("#td-since [data-sngap]").click(); window.OSAP_ARCHIVE.show = keep; return got; });
  ok(g && g.q === "sydney* coldest* christma*" && g.d.from === "2013-01-01" && g.d.to === "2026-12-16" || g && g.d.from === "" && g.d.to === "2026-12-16", "the Archive gets the words and the empty years " + JSON.stringify(g));
  await p.evaluate(() => window.OSAP_ARCHIVE.show("sydney*", { from: "2015-01-01", to: "2026-12-16" }));
  ok(await p.evaluate(() => window.OSAP_ARCHIVE.isOpen() && document.getElementById("arc-from").value === "2015-01-01" && document.getElementById("arc-to").value === "2026-12-16"), "the Archive opens with those dates filled in");
  ok(!errors.length, "no page errors " + errors.slice(0, 2)); await ctx.close();
}
{
  const { p, ctx } = await open("au", { viewport: { width: 1280, height: 900 } }, "", "window.OSAP_TIER=Object.assign({},window.OSAP_TIER,{on:()=>true,allows:()=>false,open:()=>{window.__plans=1}})");
  await p.evaluate(() => window.OSAP_SINCEQ.mount(document.getElementById("td-since"), "au", "Australia"));
  await p.click("#td-since [data-snplans]", { timeout: 5000 });
  ok(await p.evaluate(() => window.__plans === 1 && /part of the Full plan/.test(document.getElementById("td-since").textContent)), "a Free plan sees the lock, which opens the plans"); await ctx.close();
}
{
  const { p, ctx } = await open("au", { viewport: { width: 1280, height: 900 } }, "");
  ok(await p.evaluate(() => !!document.querySelector('#td-since [data-empty="down"]')), "a file that will not load is a fault, not an empty list"); await ctx.close();
}
{
  // the stored file, or the made-up one while no build has stored it yet
  const { p, ctx, errors } = await open("au", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, existsSync("data/live/since.js") ? null : FIXJS);
  const c = await p.evaluate(() => { const e = document.getElementById("td-since"); return { w: document.documentElement.scrollWidth, over: [...e.querySelectorAll("*")].some((x) => x.getBoundingClientRect().right > 391), rows: e.querySelectorAll("li.snrow").length }; });
  ok(c.w <= 390 && !c.over && c.rows > 0, "a phone shows it without sideways scrolling " + JSON.stringify(c));
  if (SHOTS) await p.locator("#td-since").screenshot({ path: SHOTS + "/since-phone.png" });
  ok(!errors.length, "no page errors on a phone " + errors.slice(0, 2)); await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("since smoke: all passed");
