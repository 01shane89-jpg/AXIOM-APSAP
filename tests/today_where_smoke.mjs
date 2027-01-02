// Headless check that Today's stories say where they are (onboarding note 29 Dec 2026: "just about all of them didn't have a where";
// index.html whereOf, assets/osap-today.js whereTxt, tools/story_place.mjs). World's list is planted: a story with its own town, one
// placed by other outlets' headlines, one whose headline names only countries, and one that names nowhere. The card and the
// report's Where row must agree, and a story that names nowhere must say so, never the country it is filed under.
// Run from the repo root: node tests/today_where_smoke.mjs   (needs playwright)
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

const now = new Date(), at = new Date(now - 36e5).toISOString().slice(0, 16), stamp = now.toISOString().slice(0, 16).replace("T", " ") + "Z";
const PLANT = [
  { t: "Crews search rubble after Mocha strike", cc: "ye", geo: { n: "Mocha", la: 13.32, lo: 43.25, p: "approx" }, want: /^Mocha$/, sub: /may be about somewhere else/ },
  { t: "Two dead, 11 missing after apartment building collapses in Germany", cc: "de", geo: { n: "Leverkusen", la: 51.03, lo: 6.98, p: "approx", o: 17 }, want: /^Leverkusen$/, sub: /somewhere else/, why: /17 outlets' headlines on the same story name it/ },
  { t: "South Sudan and U.S. sign border security agreement", cc: "ss", want: /^South Sudan, United States$/, sub: /Countries named in the headline; no town given/ },
  { t: "Truck crash kills at least 41 in Nigeria", cc: "ng", want: /^Nigeria$/, sub: /Country named in the headline/ },
  { t: "Cargo helicopter crashes in the mountains, police say", cc: "np", want: /^No place named$/, sub: /names no town or country/ },
].map((x, i) => ({ ...x, u: "https://example.org/where-" + i }));
const NEWS = "window.ASAP_NEWS=" + JSON.stringify({ asof: stamp, sources: [], coverage: { countries: 5, world: true }, items: { ww: PLANT.map((x) => ({ title: x.t, date: at, link: x.u, outlet: "Planted News", via: "feed", geo: x.geo || null, cc: x.cc, n: 5 })) } }) + ";";
const STORIES = "window.OSAP_STORIES=" + JSON.stringify({ schema: "osap-stories/1", asof: stamp, method: "", cc: "ww", hours: 72, reports: 5, outlets: 5, countries: 5, stories: PLANT.map((x, i) => ({ id: "w" + i, t: x.t, u: x.u, s: "Planted News", d0: at, d: at, n: 9 - i, k: { state: 0, public: 0, other: 9 - i }, o: { dom: 1, out: 0, unk: 0 }, cc: x.cc, src: [["Planted News", "other", "dom", "", at, x.u, x.t, 0, 0]] })) }) + ";";

async function run(label, opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const js = (b) => (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: b });
  await ctx.route(/data\/live\/news\/ww\.js/, js(NEWS)); await ctx.route(/data\/live\/stories\/ww\.js/, js(STORIES)); await ctx.route(/data\/live\/breaking\.js/, js(""));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#ww/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction((n) => document.querySelectorAll(".tdnews .tdst .tdcov").length >= n, PLANT.length, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(1500);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/where-${label}.png` });
  for (const x of PLANT) {
    const r = await p.evaluate((t) => {
      const a = [...document.querySelectorAll(".tdnews .tdst")].find((e) => e.querySelector(".tdsth").textContent.trim() === t); if (!a) return null;
      const card = ((a.querySelector(".tdwhere") || {}).textContent || "").replace(/^Where: /, ""); a.querySelector("button.tdsth").click();
      const dt = [...document.querySelectorAll("#td-rp .pkgdl dt")].find((e) => e.textContent === "Where"), dd = dt && dt.nextElementSibling;
      const o = { card, main: dd && dd.firstChild.textContent.trim(), sub: dd && (dd.querySelector(".sub") || {}).textContent, all: document.getElementById("td-rp").textContent };
      document.querySelector("[data-pgback]").click(); return o;
    }, x.t);
    ok(r && x.want.test(r.main || ""), `${label}: "${x.t.slice(0, 45)}" is at "${r && r.main}"`);
    ok(r && x.sub.test(r.sub || ""), `${label}:   and says how it knows ("${r && r.sub}")`);
    ok(r && r.card === (x.want.source === "^No place named$" ? "" : r.main), `${label}:   its card on Today says the same ("${r && r.card}")`);
    if (x.why) ok(r && x.why.test(r.all), `${label}:   and credits the other outlets for the place`);
  }
  ok(await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth <= 1; }), `${label}: nothing scrolls sideways`);
  ok(errors.length === 0, `${label}: no page errors` + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await Promise.all([run("desktop", { viewport: { width: 1440, height: 900 } }), run("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })]);
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
