// Headless check that a US weather warning reaches a watch on the area it covers (tools/warn_areas.mjs, index.html ringsTouch):
//  - opened as the push check opens it (?watchscan=1), a planted warning matches a watch inside its shape, across its edge, round
//    it, and within its named zone, and never one far away, in the wrong category or with words it does not hold;
//  - two warnings for different places are separate alerts for an area watch; a warning already over is not added;
//  - a warning past the list's newest 30 is still found, and a whole-country watch gets each warning once;
//  - on Japan's map a warning in Japanese past the newest 30 shows its English title, keeps the original and matches by area;
//    its Level 4 (evacuate) heavy rain warning also counts as a flash (tools/flash_lib.mjs);
//  - with no area file the page works as before and area watches simply get no warnings.
// Run from the repo root: node tests/warn_areas_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { isFlash } from "../tools/flash_lib.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const root = process.cwd(), iso = (h) => new Date(Date.now() + h * 36e5).toISOString().slice(0, 16), U = "https://api.weather.gov/alerts/planted-";
let AREAS = true;
const it = (n, o) => ({ t: "Planted Storm Warning " + n, s: "Area: Test " + n + ".", d: iso(-1), u: U + n + ".cap", v: "Severe", x: iso(2), ...o });
const box = (a, b, c, d) => [a, b, a, d, c, d, c, b];
const file = { asof: "x", zones: { "county/XXC001": [box(40, -100, 41, -99)] }, items: [
  it("shape", { g: [box(35, -98, 36, -97)] }), it("next", { g: [box(35, -96.9, 36, -96)] }), it("zone", { z: ["county/XXC001"] }), it("over", { g: [box(35, -98, 36, -97)], x: iso(-0.5) }), it("noarea", { z: [] }) ] };
const JU = "https://www.jma.go.jp/bosai/warning/?osap=planted-", JP = { asof: "x", zones: { "020010": [box(40, 140, 41, 141)], "300010": [box(33, 135, 34, 136)] }, items: [
  { t: "Snowstorm warning: Tsugaru (Aomori)", s: "Snowstorm warning: Tsugaru (Aomori)", o: "青森県暴風（雪）警報・注意報", os: "暴風雪に警戒してください。", l: "ja", m: "OSAP wording from the agency's warning and area codes", d: iso(-1), u: JU + "snow#area_code=020000", v: "", x: "", z: ["020010"] },
  { t: "Level 4 heavy rain urgent warning: Nambu (Wakayama)", s: "Level 4 heavy rain urgent warning: Nambu (Wakayama)", o: "和歌山県レベル４大雨危険警報", os: "危険な場所から避難してください。", l: "ja", m: "OSAP wording from the agency's warning and area codes", d: iso(-1), u: JU + "rain#area_code=300000", v: "Severe", x: "", z: ["300010"] }] };
const listed = { title: "Planted Storm Warning shape", summary: "Area: Test shape.", date: iso(-1), link: U + "shape.cap", severity: "Severe", agency: "US National Weather Service (severe and extreme alerts)", lang: "en", feed: "https://api.weather.gov/", mt: null };
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try {
    let b;
    if (p === "data/live/warn-areas/us.js") { if (!AREAS) throw 0; b = "(window.ASAP_WARNAREA=window.ASAP_WARNAREA||{}).us=" + JSON.stringify(file); }
    else if (p === "data/live/warn-areas/jp.js") b = "(window.ASAP_WARNAREA=window.ASAP_WARNAREA||{}).jp=" + JSON.stringify(JP);
    else if (p === "data/live/warnings.js") b = "window.ASAP_WARN=" + JSON.stringify({ asof: iso(0).replace("T", " ") + "Z", feeds: [{ cc: "us", agency: listed.agency, url: listed.feed, ok: true, n: 1 }, { cc: "jp", agency: "Japan Meteorological Agency", url: "https://www.data.jma.go.jp/", ok: true, n: 0 }], items: { us: [listed], jp: [] } });
    else b = await readFile(join(root, p));
    res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(b);
  } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sq = (la, lo, d) => [[la - d, lo - d], [la - d, lo + d], [la + d, lo + d], [la + d, lo - d]];
const W = { inside: { area: sq(35.5, -97.5, 0.05) }, edge: { area: sq(36, -97.5, 0.1) }, round: { area: sq(35.5, -97.5, 3) }, strip: { area: [[34, -97.51], [34, -97.49], [37, -97.49], [37, -97.51]] }, zone: { area: sq(40.5, -99.5, 0.05) },
  near: { area: sq(36.06, -97.5, 0.04) }, far: { area: sq(36.5, -97.5, 0.05) }, turn: { area: sq(35.5, -97.5 + 360, 0.05) }, cat: { area: sq(35.5, -97.5, 0.05), layers: ["seismic"] }, word: { area: sq(35.5, -97.5, 0.05), kw: ["tsunami"] }, all: {} };
async function run(cc = "us") {
  const ctx = await browser.newContext({ serviceWorkers: "block" }); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/index.html?watchscan=1#${cc}/timeline`, { waitUntil: "load", timeout: 90000 });
  await p.waitForFunction(() => window.OSAP_WATCH && window.TSAP, null, { timeout: 60000 });
  const r = await p.evaluate((W) => Object.fromEntries(Object.entries(W).map(([k, w]) => [k, window.OSAP_WATCH.matches(w).filter((m) => /planted-/.test(m.url)).map((m) => ({ n: m.url.replace(/.*planted-|\.cap/g, ""), gk: m.gk, k: m.k }))])), W);
  const jp = cc === "jp" && await p.evaluate(() => { const x = window.TSAP.records.find((r) => /planted-snow/.test(r.url)), m = (a) => window.OSAP_WATCH.matches({ area: [[a, 140.4], [a, 140.6], [a + 0.1, 140.6], [a + 0.1, 140.4]] }).filter((m) => /planted-/.test(m.url)).map((m) => m.t); return { t: x && x.title, orig: x && x.orig, lang: x && x.origLang, note: x && x.derived, sev: x && x.sev, here: m(40.5), far: m(38),
    raw: window.OSAP_WATCH.matches({ area: [[33.5, 135.4], [33.5, 135.6], [33.6, 135.6], [33.6, 135.4]] }).filter((m) => /planted-/.test(m.url)), snow: window.OSAP_WATCH.matches({ area: [[40.5, 140.4], [40.5, 140.6], [40.6, 140.6], [40.6, 140.4]] }).filter((m) => /planted-/.test(m.url)) }; });
  await ctx.close(); return { r, errors, jp, names: (k) => r[k].map((x) => x.n).sort().join() };
}
let x = await run();
ok(x.names("inside") === "shape", "a watch inside a warning's shape gets it, and not the next warning (" + x.names("inside") + ")");
ok(x.names("edge") === "shape", "so does a watch across its edge");
ok(x.names("strip") === "shape", "and a thin one crossing it with no corner inside either");
ok(x.names("round") === "next,shape" && new Set(x.r.round.map((m) => m.gk)).size === 2, "a watch round two warnings gets both, as two alerts; one already over is left out (" + x.names("round") + ")");
ok(x.names("zone") === "zone", "a warning with no shape is found by the zone it names, though it is not in the newest list");
ok(x.names("near") === "shape", "2 km outside the simplified shape still counts");
ok(x.names("turn") === "shape", "an area drawn on the next copy of the world map works too");
ok(!x.names("far") && !x.names("cat") && !x.names("word"), "nothing for a watch 50 km away, another category, or words the warning does not hold");
ok(x.names("all") === "next,noarea,shape,zone", "a whole-country watch gets each warning once (" + x.names("all") + ")");
ok(!x.errors.length, "no page errors" + (x.errors.length ? ": " + x.errors.join(" | ") : ""));
x = await run("jp");
ok(/^Snowstorm warning: Tsugaru \(Aomori\)$/.test(x.jp.t) && /青森県/.test(x.jp.orig) && x.jp.lang === "Japanese" && /agency's warning and area codes/.test(x.jp.note) && !/machine/i.test(x.jp.note) && x.jp.sev === 2, "Japan: the English title shows and the Japanese original is kept (" + JSON.stringify(x.jp.t) + ")");
ok(x.jp.here.length === 1 && !x.jp.far.length && !x.errors.length, "Japan: a watch on the city gets it, one 250 km away does not");
ok(x.jp.raw.length === 1 && isFlash(x.jp.raw[0]) && x.jp.snow.length === 1 && !isFlash(x.jp.snow[0]), "Japan: a Level 4 (evacuate) heavy rain warning reaches a flash-only watch, an ordinary snowstorm warning does not");
AREAS = false; x = await run();
ok(!x.names("inside") && x.names("all") === "shape" && !x.errors.length, "without the area file the page works as before");
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
