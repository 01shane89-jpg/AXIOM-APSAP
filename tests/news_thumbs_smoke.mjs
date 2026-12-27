// News pictures on Today's Top stories (assets/osap-today.js) and the News tab, on a 390 px phone. The US news file is served
// with a picture link on every headline (the outlet's feed thumbnail or og:image, as tools/refresh_news.mjs stores it), each
// pointing at a test host that returns a small picture. Checks: Top stories rows show the outlet's picture in a fixed 96 x 72
// box (so the list does not move as pictures load), lazily and without a referrer; every story shows its picture, violent
// ones included (owner 15 Nov: the audience is adults, nothing is withheld); a picture that fails leaves the box empty, not a
// broken icon; http links are refused; the News tab's Top stories carry the same pictures; nothing scrolls sideways; no errors.
// External hosts are blocked. Run from the repo root: node tests/news_thumbs_smoke.mjs   (SHOTS=dir saves screenshots)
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

// the US file with a picture on every item: most on pics.test (answers), every 7th on broken.test (fails), one http link
const src = await readFile(join(root, "data/live/news/us.js"), "utf8");
const data = JSON.parse(src.slice(src.indexOf("=") + 1).trim().replace(/;$/, ""));
// a few recent headlines, violent ones among them, so Today shows them whatever the snapshot holds
const now = new Date(Date.now() - 30 * 60000).toISOString().slice(0, 16);
data.items.us.unshift(
  { title: "Death toll rises after building collapse in New York", date: now, link: "https://example.org/a1", outlet: "Test Outlet A", lang: "en", via: "RSS", state: false, title_en: "Death toll rises after building collapse in New York" },
  { title: "Gunman opens fire at Texas mall, police say", date: now, link: "https://example.org/a2", outlet: "Test Outlet B", lang: "en", via: "RSS", state: false, title_en: "Gunman opens fire at Texas mall, police say" },
  { title: "Nationwide ground stop for flights in the United States due to storms", date: now, link: "https://example.org/a3", outlet: "Test Outlet C", lang: "en", via: "RSS", state: false, title_en: "Nationwide ground stop for flights in the United States due to storms" });
let k = 0;
// a real headline that matches the violent check below always gets a picture that loads, so live data never decides the result
for (const i of data.items.us) { k++; i.img = /^(Death toll rises after building collapse|Gunman opens fire at Texas mall)/.test(i.title || "") ? "https://pics.test/" + k + ".svg" : k === 5 ? "http://pics.test/insecure.jpg" : k % 7 === 0 ? "https://broken.test/" + k + ".jpg" : "https://pics.test/" + k + ".svg"; }
// one outlet's site-wide share card on three different articles (QA note 19 Dec 2026: the same picture on every headline):
// it is not a picture of any of them, so none of the three shows it
for (let j = 1; j <= 3; j++) data.items.us.unshift({ title: "White House statement on budget talks number " + j + " in Washington", date: now, link: "https://example.org/wh" + j, outlet: "Test Outlet W", lang: "en", via: "RSS", state: false, title_en: "White House statement on budget talks number " + j + " in Washington", img: "https://pics.test/share-card-999.svg" });
const body = "window.ASAP_NEWS=" + JSON.stringify(data) + ";\n";
const svg = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="hsl(${(n * 47) % 360},45%,42%)"/><stop offset="1" stop-color="hsl(${(n * 47 + 60) % 360},40%,22%)"/></linearGradient></defs><rect width="240" height="160" fill="url(#g)"/><circle cx="170" cy="55" r="22" fill="rgba(255,255,255,.35)"/><path d="M0 160 L70 80 L120 125 L160 95 L240 160Z" fill="rgba(0,0,0,.3)"/></svg>`;

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const asked = [];
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
// Pictures load through OSAP's own relay (assets/osap-pic.js, /api/pic?u=<outlet picture>), never from the outlet (owner 18 Dec):
// a request straight to an outlet host is recorded and fails the test; the relay is stood in for here, answering as the outlet would.
const direct = [];
await ctx.route(/^https?:\/\/(pics|broken)\.test\//, (r) => { direct.push(r.request().url()); return r.abort(); });
await ctx.route(/\/api\/pic\?/, (r) => {
  const u = new URL(r.request().url()).searchParams.get("u") || ""; asked.push({ u, ref: r.request().headers().referer || "" });
  if (/broken\.test/.test(u)) return r.fulfill({ status: 404, body: "" });
  return r.fulfill({ status: 200, contentType: "image/svg+xml", body: svg(+(u.match(/(\d+)\.svg/) || [, 1])[1]) });
});
await ctx.route(/\/data\/live\/news\/us\.js(\?|$)/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body }));
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
const p = await ctx.newPage(), errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst").length >= 4, null, { timeout: 30000 });
await p.waitForTimeout(1500);

const recs = await p.evaluate(() => {
  const R = window.TSAP.records.filter((r) => r.news);
  return { n: R.length, img: R.filter((r) => r.img).length, http: R.some((r) => /^http:/.test(r.img || "")), gun: R.find((r) => /^Gunman opens fire/.test(r.title)) || null,
    card: R.filter((r) => /^White House statement on budget talks number/.test(r.title)).map((r) => r.img || "") };
});
ok(recs.img > 10, `news records carry the outlet's picture link (${recs.img} of ${recs.n})`);
ok(!recs.http, "an http picture link is refused");
ok(recs.gun && /^https:\/\/pics\.test\//.test(recs.gun.img || ""), "a shooting headline keeps its picture (nothing withheld)");
ok(recs.card.length === 3 && recs.card.every((u) => !u), `a share card on 3 different articles is shown on none of them (${recs.card.filter(Boolean).length} of ${recs.card.length} kept it)`);

const g = await p.evaluate(() => {
  const rows = [...document.querySelectorAll(".tdnews .tdst")];
  return { rows: rows.map((a) => {
      const box = a.querySelector(".tdpic"), im = box && box.querySelector("img"), b = box && box.getBoundingClientRect();
      return { t: (a.querySelector(".tdsth") || {}).textContent || "", pic: !!im, box: !!box, loc: !!(box && box.querySelector("svg.tdlocm")), lead: a.classList.contains("tdlead"), w: b ? Math.round(b.width) : 0, h: b ? Math.round(b.height) : 0,
        lazy: im ? im.loading : "", ref: im ? im.referrerPolicy : "", vis: im ? getComputedStyle(im).visibility : "", src: im ? im.src : "" };
    }),
    sx: document.getElementById("today").scrollWidth - document.getElementById("today").clientWidth };
});
const withPic = g.rows.filter((r) => r.pic);
console.log("  rows:", g.rows.map((r) => (r.pic ? "[pic] " : "[none] ") + r.t.slice(0, 50)).join(" | "));
ok(!withPic.some((r) => /share-card/.test(decodeURIComponent(r.src))), "no Top stories row shows the share card");
ok(withPic.length >= 2, `Top stories show the outlet's picture (${withPic.length} of ${g.rows.length} rows)`);
ok(withPic.filter((r) => !r.lead).every((r) => r.w === 96 && r.h === 72), "each picture after the lead sits in a fixed 96 x 72 box");
ok(g.rows.length > 0 && g.rows[0].lead && g.rows.filter((r) => r.lead).length === 1, "the first story leads, and only the first");
ok(g.rows[0].w > 200 && Math.abs(g.rows[0].h - g.rows[0].w * 9 / 16) <= 2, `the lead's picture runs across the card at 16:9 (${g.rows[0].w} x ${g.rows[0].h})`);
ok(g.rows.every((r) => r.box && r.loc), `every story has a picture box with a locator map under it (${g.rows.filter((r) => r.box && r.loc).length} of ${g.rows.length})`);
ok(withPic.every((r) => (r.lead ? r.lazy === "eager" : r.lazy === "lazy") && r.ref === "no-referrer"), "pictures send no referrer; all but the lead (first screen) load lazily");
// Only the two test stories above: live headlines can also say "Gunman" (4 Dec: "Execution of Fort Hood Gunman" had no picture).
const vio = g.rows.filter((r) => /^(Death toll rises after building collapse|Gunman opens fire at Texas mall)/.test(r.t));
ok(vio.length >= 1 && vio.every((r) => r.pic), `violent stories show their picture too (${vio.length} on screen)`);
await p.evaluate(() => { const t = document.getElementById("today"); t.scrollTop = t.scrollHeight; });
await p.waitForTimeout(800);
ok(asked.length > 0 && asked.every((a) => !a.ref), `picture requests carry no referrer (${asked.length} requests)`);
ok(!asked.some((a) => /^http:/.test(a.u)), "no http picture is requested");
ok(direct.length === 0, `no picture is asked for from the outlet itself, only through OSAP's relay (${direct.length} direct)`);
await p.evaluate(() => { const im = [...document.querySelectorAll(".tdpic img")].find((x) => /broken\.test/.test(decodeURIComponent(x.src))); if (im) im.scrollIntoView({ block: "center" }); });
await p.waitForFunction(() => [...document.querySelectorAll(".tdpic img")].filter((im) => /broken\.test/.test(decodeURIComponent(im.src))).every((im) => im.complete), null, { timeout: 8000 }).catch(() => {});
await p.waitForTimeout(200);
const broken = await p.evaluate(() => [...document.querySelectorAll(".tdpic img")].filter((im) => /broken\.test/.test(decodeURIComponent(im.src))).map((im) => { const m = im.parentNode.querySelector("svg.tdlocm"); return { vis: getComputedStyle(im).visibility, w: Math.round(im.parentNode.getBoundingClientRect().width), lead: !!im.closest(".tdlead"), map: !!m && getComputedStyle(m).display !== "none" && m.getBoundingClientRect().width > 0 }; }));
ok(broken.every((b) => b.vis === "hidden" && (b.lead || b.w === 96) && b.map), `a picture that fails shows the locator map in its place (${broken.length} on screen)`);
// only the headline sits beside the picture on a phone: the tool buttons start at the card's left edge, under it, not in a narrow
// column beside an empty one (owner 2026-12-27: "lots of empty space on the left")
const lay = await p.evaluate(() => [...document.querySelectorAll(".tdnews .tdst:not(.tdlead)")].filter((a) => a.querySelector(".tdacts")).map((a) => {
  const r = (q) => a.querySelector(q).getBoundingClientRect(), pic = r(".tdpic"), hd = r(".tdsth"), t = r(".tdacts");
  return { left: Math.round(t.left - a.getBoundingClientRect().left), beside: hd.left >= pic.right && hd.top < pic.bottom, under: t.top >= pic.bottom }; }));
ok(lay.length >= 1 && lay.every((x) => x.beside && x.under && x.left <= 1), `the headline is beside the picture and the tools use the full width under it (${lay.length} stories, ${lay[0] ? lay[0].left : "?"} px in)`);
ok(g.sx <= 1, `nothing scrolls sideways on a phone (${g.sx} px)`);
// news first (owner 2026-12-19): the Top stories card starts on the first screen when Today opens at the top
const topAt = await p.evaluate(() => { const t = document.getElementById("today"); t.scrollTop = 0; return Math.round(t.querySelector(".tdnews").getBoundingClientRect().top); });
ok(topAt < 844 * 0.6, `Top stories start on the first screen of a phone (${topAt} px down)`);
if (process.env.SHOTS) { await p.evaluate(() => { const t = document.getElementById("today"), s = t.querySelector(".tdnews"); t.scrollTop = s.offsetTop - 8; }); await p.waitForTimeout(400); await p.waitForFunction(() => [...document.querySelectorAll(".tdpic img")].filter((im) => im.getBoundingClientRect().top < innerHeight && !/broken/.test(im.src)).every((im) => im.complete && im.naturalWidth), null, { timeout: 8000 }).catch(() => {}); await p.screenshot({ path: process.env.SHOTS + "/today-top-stories.png" }); }

// the News tab's Top stories
await p.evaluate(() => window.OSAP_TODAY.hide && window.OSAP_TODAY.hide());
await p.evaluate(() => window.TSAP.setView("news"));
await p.waitForFunction(() => document.querySelector("#news-top .tlrow"), null, { timeout: 60000 });
await p.waitForTimeout(800);
const nt = await p.evaluate(() => { const rows = [...document.querySelectorAll("#news-top .tlrow")]; return { n: rows.length, pic: rows.filter((r) => r.querySelector("img.ytthumb")).length }; });
ok(nt.n > 0 && nt.pic > 0, `News tab Top stories show pictures (${nt.pic} of ${nt.n})`);
// headlines in bold, the source line under them not (owner 2026-12-22), in Top stories and in the full list
const bold = await p.evaluate(() => { const w = (s) => [...document.querySelectorAll(s)].map((e) => +getComputedStyle(e).fontWeight); return { top: w("#news-top .tln"), full: w("#news-full .tln"), src: w("#news-top .tls") }; });
ok(bold.top.length > 0 && bold.full.length > 0 && bold.top.concat(bold.full).every((w) => w === 700) && bold.src.every((w) => w === 400), `News tab headlines are bold, their source lines are not (${bold.top.length} top, ${bold.full.length} in the full list)`);
if (process.env.SHOTS && nt.n) { await p.evaluate(() => document.querySelector("#news-top").scrollIntoView()); await p.waitForTimeout(600); await p.screenshot({ path: process.env.SHOTS + "/news-tab.png" }); }
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await ctx.close(); await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
