// Headless check of the worldwide fallback in news search on Today (assets/osap-news.js, owner 2026-12-03: a user searched a
// topic outside their countries, got nothing and took it for no coverage). On a stand-in index: in Thailand, "ferry" (filed only
// under Vietnam and the Philippines) shows "Nothing filed under Thailand" and those headlines with their countries, and the
// countries found with one-tap Add to My countries; Add pins the country (then offers Open) and changes no record; with 5 pinned
// Add is off and says why. "flood" (one Thai headline, two elsewhere) shows the Thai one first, then "Only 1 filed under
// Thailand" and the others. A word found nowhere says how many days were searched, offers older days and a watch; after every
// day it says "No reporting on this in the last N days"; the watch opens with the words as a Boolean search (several words AND,
// -word NOT) and saves nothing by itself. Markup typed as words stays text. A search with 3 or more Thai headlines shows no
// fallback.
// Run from the repo root: node tests/news_wide_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const at = (n, hh) => day(n) + "T" + hh;
const row = (cc, d, title, outlet, link) => [cc, d, title, "", outlet, "https://e.x/" + link, "", "", "", ""];
const DAYS = {
  [day(0)]: [row("vn", at(0, "01:00"), "Ferry capsizes off Ha Long Bay", "VnExpress", "vnf"), row("th", at(0, "02:00"), "Flood warning for Chiang Mai", "Bangkok Post", "thf"),
             row("th", at(0, "03:00"), "Police raid in Bangkok", "Thai PBS", "th1")],
  [day(-1)]: [row("ph", at(-1, "05:00"), "Coast guard halts ferry trips as storm nears", "Inquirer", "phf"), row("my", at(-1, "06:00"), "Flood hits Kelantan villages", "The Star", "myf"),
              row("th", at(-1, "07:00"), "Police raid in Pattaya", "Khaosod", "th2")],
  [day(-2)]: [row("vn,kh", at(-2, "08:00"), "Mekong ferry link reopens", "VnExpress", "vnf2"), row("id", at(-2, "09:00"), "Flood closes Jakarta roads", "Antara", "idf"),
              row("th", at(-2, "10:00"), "Police raid in Phuket", "Nation", "th3")],
  [day(-3)]: [row("th", at(-3, "09:00"), "Old story about qqzx", "Nation", "old")],
  [day(-4)]: [row("us", at(-4, "09:00"), "Filler", "AP", "fill")],
};
const MAN = { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z",
  days: Object.keys(DAYS).sort().reverse().map((d) => ({ d, n: DAYS[d].length })),
  fields: ["cc", "date", "title", "orig", "outlet", "link", "summary", "flags", "topics", "views"], flags: {}, topics: [], views: [], relevance: { kept: 10, left_out: 0 } };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (/^data\/history\//.test(path)) { res.writeHead(404); return res.end(); }   // the country's own real headlines are searched too (tests/news_own_smoke.mjs)
  if (path === "data/live/news-index.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); return res.end("window.OSAP_NEWSIX=" + JSON.stringify(MAN) + ";"); }
  const m = path.match(/^data\/live\/news-index\/(\d{4}-\d{2}-\d{2})\.js$/);
  if (m) { if (!DAYS[m[1]]) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/javascript" });
    return res.end("window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" + JSON.stringify(m[1]) + "]=" + JSON.stringify(DAYS[m[1]]) + ";"); }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

async function open(vp, theme) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp, colorScheme: theme === "dark" ? "dark" : "light" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((theme) => { try { if (!sessionStorage.getItem("t-init")) { sessionStorage.setItem("t-init", "1"); localStorage.setItem("osap-home", "today"); localStorage.setItem("tfw-theme", theme); localStorage.setItem("osap-mycc", JSON.stringify({ pins: ["th"], role: "" })); } } catch (e) {} }, theme);
  const p = await ctx.newPage(); p.errors = []; p.on("pageerror", (e) => p.errors.push(e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_NEWSQ && window.OSAP_MYCC, null, { timeout: 60000 }); await p.waitForTimeout(2500);
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }); await p.waitForTimeout(800);
  if (await p.evaluate(() => (document.querySelector("#td-cc") || {}).value !== "th")) { await p.selectOption("#td-cc", "th", { force: true }); await p.waitForTimeout(1500); }
  await p.waitForSelector("#nq-q", { timeout: 15000 });
  return { ctx, p };
}
async function search(p, q) {
  await p.fill("#nq-q", q); await p.press("#nq-q", "Enter");
  await p.waitForFunction(() => /Searched \d+ of \d+ days/.test((document.querySelector(".nqobs") || {}).textContent || "") && !/reading the next day/.test(document.querySelector(".nqobs").textContent), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(300);
}
const read = (p) => p.evaluate(() => ({
  stat: (document.querySelector(".nqstat") || {}).textContent || "",
  heads: [...document.querySelectorAll(".nqrow .nqh")].map((a) => a.textContent),
  wide: (document.querySelector(".nqwh") || {}).textContent || "",
  ccs: [...document.querySelectorAll(".nqcc")].map((c) => [c.querySelector(".nqccn").textContent.trim(), (c.querySelector("button") || {}).textContent || "", !!(c.querySelector("button") || {}).disabled]),
  tags: [...document.querySelectorAll(".nqcctag")].map((t) => t.textContent),
  none: (document.querySelector(".nqnone") || {}).textContent || "",
  watch: document.querySelectorAll('[data-nq="watch"]').length,
  older: ((document.querySelector('[data-nq="older"]') || {}).textContent) || "" }));

const { ctx, p } = await open({ width: 390, height: 844 }, "light");
await search(p, "ferry");
let R = await read(p);
ok(/^0 headlines filed under Thailand/.test(R.stat), "ferry: none filed under Thailand: " + R.stat);
ok(/Nothing filed under Thailand in the last 3 days searched/.test(R.wide) && /3 headlines/.test(R.wide), "ferry: says nothing in Thailand and shows what OSAP holds worldwide: " + R.wide);
ok(R.heads.length === 3 && R.heads.every((h) => /ferry/i.test(h)), "ferry: the 3 ferry headlines from other countries are shown: " + JSON.stringify(R.heads));
ok(R.tags.length === 4 && R.tags.includes("Philippines") && R.tags.includes("Cambodia") && R.tags.filter((t) => t === "Vietnam").length === 2, "ferry: each headline is tagged with its country: " + JSON.stringify(R.tags));
ok(R.ccs.length === 3 && /^Vietnam 2/.test(R.ccs[0][0]) && R.ccs.every((c) => c[1] === "+ Add"), "ferry: countries found, most first, each with + Add: " + JSON.stringify(R.ccs));
ok(!R.none && R.watch === 1, "ferry: found elsewhere, so no empty state, and a watch for Thailand is offered");
if (OUT) await p.screenshot({ path: OUT + "/news-wide-phone-light.png", fullPage: false });
const rec0 = await p.evaluate(() => JSON.stringify((window.TSAP.records || []).map((r) => [r.id, r.title, r.ts])));
await p.click('[data-nqpin="vn"]'); await p.waitForTimeout(300);
R = await read(p);
const pins = await p.evaluate(() => window.OSAP_MYCC.pins());
ok(pins.includes("vn") && pins.includes("th"), "Add pins Vietnam to My countries: " + JSON.stringify(pins));
ok(R.ccs.find((c) => /^Vietnam/.test(c[0]))[1] === "Open", "after Add, Vietnam offers Open");
ok(/Vietnam added to My countries/.test(await p.evaluate(() => document.querySelector(".nqlive").textContent)), "Add is announced to screen readers");
ok(rec0 === await p.evaluate(() => JSON.stringify((window.TSAP.records || []).map((r) => [r.id, r.title, r.ts]))), "Add changes no record");
/* 5 pinned: Add is off and says why */
await p.evaluate(() => { ["jp", "kr", "sg"].forEach((c) => window.OSAP_MYCC.togglePin(c)); });
await search(p, "ferry "); R = await read(p);
const ph = R.ccs.find((c) => /^Philippines/.test(c[0]));
ok(ph && ph[2] && /5 of 5/.test(ph[1]), "with 5 pinned, Add is off and says so: " + JSON.stringify(ph));
await p.evaluate(() => { ["jp", "kr", "sg", "vn"].forEach((c) => window.OSAP_MYCC.togglePin(c)); });

/* thin: one Thai headline, the rest from other countries below it */
await search(p, "flood"); R = await read(p);
ok(/^1 headline filed under Thailand/.test(R.stat) && /Chiang Mai/.test(R.heads[0]), "flood: the Thai headline comes first: " + R.heads[0]);
ok(/Only 1 filed under Thailand/.test(R.wide) && R.heads.length === 3, "flood: then 'Only 1 filed under Thailand' and 2 from other countries: " + R.wide + " " + R.heads.length);
/* enough here: no fallback */
await search(p, "police raid"); R = await read(p);
ok(R.heads.length === 3 && !R.wide && !R.ccs.length, "police raid: 3 Thai headlines, no worldwide section");

/* nowhere: empty state with days searched, older days and a watch */
await search(p, "qqzx"); R = await read(p);
ok(/Nothing on this in the last 3 days searched/.test(R.none) && /Thailand or any other country/.test(R.none) && R.watch === 1 && /2 more/.test(R.older), "qqzx: says 3 days searched, offers older days and a watch: " + R.none);
await p.click('[data-nq="older"]'); await p.waitForTimeout(1500); R = await read(p);
ok(R.heads.length === 1 && /qqzx/.test(R.heads[0]) && !R.none, "older days find the old Thai story");
await search(p, "zzqq"); R = await read(p);
ok(/No reporting on this in the last 5 days/.test(R.none) && !R.older, "after every day: 'No reporting on this in the last 5 days': " + R.none);
if (OUT) await p.screenshot({ path: OUT + "/news-none-phone-light.png", fullPage: false });
const w0 = await p.evaluate(() => localStorage.getItem("osap-watches") || localStorage.getItem("tsap-watches") || "");
await p.click('.nqnone [data-nq="watch"]'); await p.waitForTimeout(500);
let wd = await p.evaluate(() => ({ open: !document.querySelector("#watchdlg").hidden, kw: document.querySelector("#w-kw").value, name: document.querySelector("#w-name").value,
  country: document.querySelector('[name="w-area"][value="country"]').checked }));
ok(await p.evaluate(() => !window.OSAP_TODAY.isOpen()), "Today steps aside so the watch shows over the map");
ok(wd.open && wd.kw === "zzqq" && /zzqq/.test(wd.name) && wd.country, "Watch opens on all of Thailand with the word in it: " + JSON.stringify(wd));
ok(w0 === await p.evaluate(() => localStorage.getItem("osap-watches") || localStorage.getItem("tsap-watches") || ""), "opening the watch saves nothing");
await p.click("#watchdlg .x"); await p.evaluate(() => window.OSAP_TODAY.show()); await p.waitForTimeout(800);
await search(p, 'zzqq "night market" -qqyy'); await p.click('.nqnone [data-nq="watch"]'); await p.waitForTimeout(500);
wd = await p.evaluate(() => ({ kw: document.querySelector("#w-kw").value, msg: document.querySelector("#w-qmsg").textContent }));
ok(wd.kw === 'zzqq AND "night market" NOT qqyy' && /Boolean/.test(wd.msg), "several words become an AND search, -word NOT: " + JSON.stringify(wd));
await p.click("#watchdlg .x"); await p.evaluate(() => window.OSAP_TODAY.show()); await p.waitForTimeout(800);
/* markup typed as words stays text */
await search(p, '<img src=x onerror="window.__x=1">'); R = await read(p);
ok(await p.evaluate(() => !window.__x && !document.querySelector(".nqres img")), "markup typed as words stays text");
ok(!p.errors.length, "phone: no page errors " + JSON.stringify(p.errors));
await ctx.close();

/* desktop, dark: the section is readable (text and surface differ) */
/* phone, dark: the + Add buttons are large enough to tap (40 px tall in a 44 px row) */
const PD = await open({ width: 390, height: 844 }, "dark");
await search(PD.p, "ferry");
const tap = await PD.p.evaluate(() => [...document.querySelectorAll(".nqcc")].map((c) => [c.getBoundingClientRect().height, c.querySelector("button").getBoundingClientRect().height]));
ok(tap.length === 3 && tap.every((x) => x[0] >= 44 && x[1] >= 40), "phone dark: country rows 44 px, buttons 40 px or more " + JSON.stringify(tap));
/* + Add is a secondary action: outlined, never a solid fill louder than Search or the headlines; its text stays readable */
const addLook = await PD.p.evaluate(() => {
  const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => { x = +x / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const b = document.querySelector(".nqccb.add"), s = getComputedStyle(b), bg = getComputedStyle(document.querySelector(".nqwide")).backgroundColor;
  const a = lum(s.color), z = lum(bg); return { bg: s.backgroundColor, ratio: Math.round(((Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05)) * 10) / 10 };
});
ok(/rgba\(0, 0, 0, 0\)|transparent/.test(addLook.bg) && addLook.ratio >= 4.5, "phone dark: + Add is outlined, text contrast 4.5:1 or more " + JSON.stringify(addLook));
if (OUT) await PD.p.screenshot({ path: OUT + "/news-wide-phone-dark.png", fullPage: false });
await PD.ctx.close();
const D = await open({ width: 1400, height: 900 }, "dark");
await search(D.p, "ferry"); R = await read(D.p);
ok(R.heads.length === 3 && R.ccs.length === 3, "desktop: same worldwide section");
const look = await D.p.evaluate(() => { const s = getComputedStyle(document.querySelector(".nqwide")), t = getComputedStyle(document.querySelector(".nqwh")); return [s.backgroundColor, t.color]; });
ok(await D.p.evaluate(() => document.documentElement.getAttribute("data-map") === "dark") && look[0] !== look[1], "desktop dark: section text and background differ " + JSON.stringify(look));
if (OUT) await D.p.screenshot({ path: OUT + "/news-wide-desktop-dark.png", fullPage: false });
ok(!D.p.errors.length, "desktop: no page errors " + JSON.stringify(D.p.errors));
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("news wide smoke ok");
