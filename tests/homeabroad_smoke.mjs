// Headless check of Today > Home vs abroad (assets/osap-homeabroad.js). On a made-up data/live/homeabroad.js served in place of
// the stored one: on Russia's Today the TASS pair is picked, with its home and English counts and how many home headlines are not
// translated yet; "Bigger at home" and "Bigger in English" list shares of each edition; the newest headlines on each side open the
// outlet's own link in a new tab, a home headline is marked machine translated with its original beside it, and text from the
// data is escaped; another outlet's button shows that outlet, and one still collecting says so. Then on the stored file on a 390
// px phone: the card draws and nothing scrolls sideways. External hosts are blocked. Writes screenshots to SHOTS (default: none).
// Run from the repo root: node tests/homeabroad_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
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

const ex = (t, n, orig) => Array.from({ length: n }, (_, i) => [t + " " + i, "https://example.org/" + encodeURIComponent(t) + i, "2026-11-30T1" + i + ":00"].concat(orig ? [orig + " " + i] : []));
const FIX = { schema: "osap-homeabroad/1", rules: "hva-v2", asof: "2026-12-01T22:00Z", days: 7, limits: { min_days: 5, min_n: 40, min_hits: 8, ratio: 2, z: 3 },
  labels: { "c:ua": "Ukraine", "c:cn": "China<img src=x onerror=window.__xss=1>", "v:sanctions": "Sanctions" },
  pairs: [
    { id: "tass", name: "TASS", cc: "ru", kind: "state", lang: "Russian", home: { n: 1240, unread: 60 }, abroad: { n: 807, unread: 0 }, span: { days: 7, from: "2026-11-25", to: "2026-12-01" }, ready: true,
      more_home: [{ f: "c:ua", side: "home", h: 372, a: 81, hs: 0.3, as: 0.1004, z: 11.2, eh: ex("Strike on Kyiv", 3, "Удар по Киеву"), ea: ex("Ukraine talks", 2) }],
      more_abroad: [{ f: "c:cn", side: "abroad", h: 25, a: 97, hs: 0.0202, as: 0.1202, z: -9.1, eh: ex("Moscow and Beijing", 1, "Москва и Пекин"), ea: ex("China ties <b>x</b>", 3) },
        { f: "v:sanctions", side: "abroad", h: 12, a: 40, hs: 0.0097, as: 0.0496, z: -5.4, eh: [], ea: ex("Sanctions", 2) }] },
    { id: "antara", name: "ANTARA", cc: "id", kind: "state", lang: "Indonesian", home: { n: 12, unread: 30 }, abroad: { n: 304, unread: 0 }, span: { days: 1, from: "2026-12-01", to: "2026-12-01" }, ready: false, more_home: [], more_abroad: [] },
    { id: "yonhap-nk", name: "Yonhap, North Korea desk", cc: "kr", kind: "public", lang: "Korean", home: { n: 114, unread: 7 }, abroad: { n: 48, unread: 0 }, ready: true, more_home: [], more_abroad: [] }
  ] };
const FIXJS = "window.OSAP_HOMEABROAD=" + JSON.stringify(FIX) + ";\n";

async function open(cc, opts, fixture = true) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  if (fixture) await ctx.route(/\/data\/live\/homeabroad\.js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: FIXJS }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + (cc === "th" ? "#th/timeline" : `#${cc}/timeline`), { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_HVAQ && window.TSAP, null, { timeout: 60000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForSelector("#td-cover [data-cvview=hva]", { timeout: 30000 }); await p.click("#td-cover [data-cvview=hva]"); // a view of Story coverage
  await p.waitForFunction(() => { const e = document.getElementById("td-hva"); return e && !e.hidden && e.querySelector(".hvpick"); }, null, { timeout: 30000 });
  return { p, ctx, errors };
}
{
  const { p, ctx, errors } = await open("ru", { viewport: { width: 1400, height: 1000 } });
  const c = await p.evaluate(() => { const e = document.getElementById("td-hva");
    return { pressed: e.querySelector('[aria-pressed="true"]').getAttribute("data-hvpick"), lead: e.querySelector(".hvlead").textContent,
      h3: [...e.querySelectorAll("h3")].map((x) => x.textContent), rows: [...e.querySelectorAll("li.hvrow")].map((x) => x.querySelector(".hvl").textContent + " | " + x.querySelector(".hvn").textContent),
      foot: e.querySelector(".hvfoot").textContent, xss: !!window.__xss, img: !!e.querySelector("img, b b, li b") }; });
  ok(c.pressed === "tass", `Russia's Today picks TASS (${c.pressed})`);
  ok(/TASS \(a state outlet: what it says is its government's claim\), 7 days both editions cover \(25 Nov to 1 Dec\): 1,240 home headlines in Russian read \(60 more not translated yet\), 807 in English\./.test(c.lead), `the lead gives both editions and the untranslated count (${c.lead})`);
  ok(c.h3.join() === "Bigger at home,Bigger in English", "both lists are shown");
  ok(/^Ukraine \| 30% of home headlines \(372\), 10% in English \(81\)$/.test(c.rows[0]) && /^Sanctions \| <1% of home headlines \(12\), 5% in English \(40\)$/.test(c.rows[2]), `shares of each edition, never bare counts (${c.rows})`);
  ok(!c.xss && !c.img, "labels and headlines from the data are shown as text, never run");
  ok(/never a finding that an outlet hid or misled anyone/.test(c.foot) && /machine translation/.test(c.foot) && /hva-v2/.test(c.foot) && /only on the days both of them cover/.test(c.foot), "the caution, the translation caveat and the rules are on the card");
  await p.click("#td-hva li.hvrow summary");
  const e = await p.evaluate(() => { const d = document.querySelector("#td-hva li.hvrow details"); const cols = d.querySelectorAll(".hvex > div");
    return { home: [...cols[0].querySelectorAll("li")].map((li) => [li.querySelector("a").href, li.querySelector("a").target, li.querySelector("a").rel, !!li.querySelector(".hvmt"), (li.querySelector(".hvo") || {}).textContent]),
      eng: [...cols[1].querySelectorAll("li")].map((li) => [li.querySelector("a").href, !!li.querySelector(".hvmt")]), h4: [...d.querySelectorAll("h4")].map((x) => x.textContent) }; });
  ok(e.home.length === 3 && e.home.every((r) => /^https:\/\/example\.org\//.test(r[0]) && r[1] === "_blank" && /noopener/.test(r[2]) && r[3]) && e.home[0][4] === "Удар по Киеву 0", "home headlines link to the outlet, marked machine translated, with the original");
  ok(e.eng.length === 2 && e.eng.every((r) => !r[1]) && e.h4.join() === "Home edition, in Russian,English edition", "English headlines link without a translation mark");
  if (SHOTS) { await p.locator("#td-hva").scrollIntoViewIfNeeded(); await p.locator("#td-hva").screenshot({ path: SHOTS + "/hva-ru.png" }); }
  await p.click('#td-hva [data-hvpick="antara"]');
  let t = await p.evaluate(() => document.getElementById("td-hva").textContent);
  ok(/ANTARA/.test(t) && /Still collecting/.test(t) && /30 more not translated yet/.test(t) && /1 day both editions cover \(1 Dec\)/.test(t) && /only compared over days both of them cover: that takes 5 such days/.test(t), "an outlet still collecting says so, with the one day both editions cover, instead of comparing");
  await p.click('#td-hva [data-hvpick="yonhap-nk"]');
  t = await p.evaluate(() => document.getElementById("td-hva").textContent);
  ok(/a public outlet with its own editorial charter/.test(t) && /No country or subject takes a clearly bigger share/.test(t), "a public outlet with no difference says so");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  const { p, ctx, errors } = await open("kr", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, false);
  const c = await p.evaluate(() => { const e = document.getElementById("td-hva"); return { t: e.textContent, pick: (e.querySelector('[aria-pressed="true"]') || {}).getAttribute && e.querySelector('[aria-pressed="true"]').getAttribute("data-hvpick") }; });
  ok(/Home vs abroad/.test(c.t) && /Yonhap/.test(c.t) && c.pick === "yonhap-nk", `stored file: the card draws and South Korea's Today picks Yonhap (${c.pick})`);
  const sx = await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth; });
  ok(sx <= 1, `phone: nothing scrolls sideways (${sx} px)`);
  if (SHOTS) { await p.locator("#td-hva").scrollIntoViewIfNeeded(); await p.locator("#td-hva").screenshot({ path: SHOTS + "/hva-phone.png" }); }
  ok(!errors.length, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("homeabroad smoke: all passed");
