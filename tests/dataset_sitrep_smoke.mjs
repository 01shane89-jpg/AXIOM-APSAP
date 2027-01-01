// Headless check of "Make sitrep" on a data set tab (assets/osap-dssit.js): the button reads every day of news in the page's
// period and opens a one-page draft in the report builder with researched records and headlines counted apart, a light map with
// only this page's marks, the original beside an unchecked machine translation, and links. Unticking takes a line off the page;
// citing an unticked line blocks the export; text typed or fetched is never run as HTML; Summarize no longer calls automatic
// headlines records or reads a trend into them.
// Negative: a radar emitter record planted in the tab (as on the owner's account) never reaches the draft; the presence tab
// has no button; a plan without the report builder sees the plans sheet and no draft; no record is changed.
// Uses the reports files in this checkout with planted rows. Run from the repo root: node tests/dataset_sitrep_smoke.mjs   (OUT=dir saves pictures)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { rulesForPage } from "../tools/tiers.mjs";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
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

/* three days of news, the last one unreadable */
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const F = ["cc", "date", "title", "orig", "outlet", "link", "summary", "flags", "topics", "views"];
const D0 = [
  ["th", day(0) + "T00:01", "Ministers discuss budget passport row", "งบประมาณ", "Outlet A", "https://a.example/1", "", "m", "", "scam"],
  ["th", day(0) + "T00:00", "Police raid scam house <img src=x onerror=window.__xss=1>", "", "Outlet B", "https://b.example/1", "", "", "", "scam"],
];
const D1 = [
  ["th", day(1) + "T09:00", "Quillmoor magistrates jail Dunstable brothers over online scam", "ศาลจำคุก", "Outlet C (via Bing News search)", "https://c.example/1", "", "m", "", "scam"],
  ["th", day(1) + "T08:00", "Quillmoor magistrates jail Dunstable brothers for online scams", "", "Outlet D", "https://d.example/1", "", "g", "", "scam"],
  ["mm", day(1) + "T08:00", "Filed under Myanmar only", "", "Outlet D", "https://d.example/2", "", "", "", "scam"],
];
const js = (s) => ({ contentType: "text/javascript", body: s });

async function open({ tier = "", vp = { width: 1500, height: 950 }, mobile = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp, hasTouch: mobile, isMobile: mobile });
  await ctx.addInitScript((signed) => { try { localStorage.setItem("osap-home", "map"); if (signed) localStorage.setItem("osap-auth", JSON.stringify({ access_token: "tok", refresh_token: "tok", until: Date.now() + 36e5 })); } catch (e) {} window.print = () => { window.__printed = document.querySelector(".dsp") ? document.querySelector(".dsp").outerHTML : "none"; }; }, !!tier);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/data\/live\/news-index\.js/, (r) => r.fulfill(js("window.OSAP_NEWSIX=" + JSON.stringify({ fields: F, views: [{ id: "scam" }, { id: "infra" }, { id: "presence" }], days: [0, 1, 2].map((n) => ({ d: day(n), n: 1 })) }))));
  await ctx.route(/data\/live\/news-index\/.*\.js/, (r) => { const d = r.request().url().match(/(\d{4}-\d\d-\d\d)\.js/)[1]; if (d === day(2)) return r.abort(); return r.fulfill(js(`(window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{})["${d}"]=${JSON.stringify(d === day(0) ? D0 : D1)}`)); });
  if (tier) {
    const acct = { gate: true, signedIn: true, uid: "u1", email: "tester@example.com", tier, owner: false, staff: null, qa: null, terms: { version: 999, accepted: true, at: "2026-12-21T00:00:00Z" }, rules: { ...rulesForPage(), course: null }, stripe: null };
    await ctx.route(/api\/osap-account/, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(acct) }));
  }
  const p = await ctx.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.areaApi && window.OSAP_VIEWREP && window.OSAP_DSSIT && window.OSAP_RB, null, { timeout: 60000 });
  await p.waitForTimeout(5000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); document.querySelector('#period-seg [data-p="all"]').click(); });
  await p.evaluate(() => {
    /* what the owner's account holds: a radar emitter record in the ordinary list, here on this tab */
    window.TSAP.areaApi.records().push({ id: "planted-rfi", layer: "scam", type: "observation", rfi: true, rfiId: "7", kind: "rfi", title: "PLANTED radar emitter", detail: "", ts: new Date().toISOString().slice(0, 16), lat: 14, lon: 101, prec: "approx", src: { id: "rfi", name: "Sentinel-1" }, url: "" });
    document.querySelector('[data-view="scam"]').click();
  });
  await p.waitForSelector('#vr [data-vr="sit"]', { state: "attached", timeout: 15000 });
  await p.waitForTimeout(1500);
  return { ctx, p };
}
const draft = (p) => p.waitForFunction(() => window.OSAP_RB.isOpen() && document.querySelector(".dsprev article"), null, { timeout: 40000 });

async function desktop() {
  const { ctx, p } = await open();
  await p.evaluate(() => window.OSAP_VIEWREP.summarise("vr-sum"));
  await p.waitForTimeout(1200);
  const sum = await p.evaluate(() => document.getElementById("vr-sum").innerText);
  ok(/not reviewed/.test(sum) && !/reporting is rising/i.test(sum), "Summarize names automatic headlines as not reviewed and claims no rise from a list that keeps only the newest" + (/not reviewed/.test(sum) && !/rising/.test(sum) ? "" : ": " + sum.slice(0, 700)));
  /* the first draft ticks only as many stories as one page holds. The tab's own automatic headlines come from the live data files, so on a
     busy news day they pushed the planted stories off the page: keep the newest 3, so the result does not depend on the day's news */
  await p.evaluate(() => { const a = window.TSAP.areaApi.records(); a.filter((r) => r.lf && r.layer === "scam").sort((x, y) => (x.ts < y.ts ? 1 : -1)).slice(3).forEach((r) => a.splice(a.indexOf(r), 1)); });
  const before = await p.evaluate(() => JSON.stringify(window.TSAP.areaApi.records().map((r) => [r.id, r.title, r.type])));
  await p.click('#vr [data-vr="sit"]'); await draft(p);
  const d = await p.evaluate(() => { const x = window.OSAP_RB.current(), t = document.querySelector(".dsprev").innerText; return { tpl: x.tpl, ds: x.ds, t, h: document.querySelector(".dsprev article").offsetHeight, xss: window.__xss, imgs: document.querySelectorAll(".dsprev img, .dslist img").length, sec: [...document.querySelectorAll(".dsprev h2")].map((h) => h.textContent), call: document.querySelectorAll(".dsprev svg.dsmap").length }; });
  const R = d.ds.items.filter((i) => i.id[0] === "R"), H = d.ds.items.filter((i) => i.id[0] === "H");
  ok(d.tpl === "dataset" && R.length > 0 && H.length > 3, "a draft opens with researched records (" + R.length + ") and headlines (" + H.length + ")");
  ok(!JSON.stringify(d.ds).includes("PLANTED") && d.ds.found.locked >= 1, "the planted radar emitter record is not in the draft");
  ok(!H.some((h) => /Myanmar only/.test(h.t)), "a report filed only under another country is not in");
  ok(d.ds.cover.read === 2 && d.ds.cover.want === 3 && /2 of 3 days/.test(d.t), "the unreadable day of news is stated on the page");
  ok(d.h <= 940 && d.ds.pages === 1, "the first draft fits one page (" + d.h + " px)");
  ok(!d.xss && d.imgs === 0 && /<img src=x/.test(d.t), "a headline's markup is shown as text");
  ok(d.call === 1 && /Information only/i.test(d.t) && !/key judgment|likelihood|outlook/i.test(d.t), "one map, information only, no judgments");
  const jail = H.find((h) => /over online scam/.test(h.t)), twin = H.find((h) => /for online scams/.test(h.t));
  ok(jail && twin && (twin.g === jail.id) && (await p.evaluate((i) => document.querySelectorAll("#dsl-" + i + " a.dsref").length, jail.id)) === 2, "one story from two outlets is one line with both links");
  ok(await p.evaluate((i) => /ศาลจำคุก/.test(document.getElementById("dsl-" + i).textContent) && /not checked/.test(document.getElementById("dsl-" + i).textContent), jail.id), "an unchecked machine translation prints its original and says so");
  if (OUT) await p.screenshot({ path: join(OUT, "dataset-sitrep-desktop.png") });
  // correct the translation, then untick another line that the BLUF cites
  await p.fill(`[data-rb="ds.t.${jail.id}"]`, "A court jailed 18 Thais over online scams"); await p.waitForTimeout(600);
  ok(await p.evaluate((i) => /English corrected/.test(document.getElementById("dsl-" + i).textContent), jail.id), "a corrected line is marked English corrected");
  const raid = H.find((h) => /Police raid scam house/.test(h.t));
  await p.fill('[data-rb="b.bluf"]', "Outlet B reported a raid [" + raid.id + "].");
  await p.uncheck(`[data-rb="ds.on.${raid.id}"]`); await p.waitForTimeout(600);
  ok(await p.evaluate((i) => !document.getElementById("dsl-" + i) && window.OSAP_RB.qc().some((x) => x.id === "S1" && x.sev === "block") && document.querySelector('[data-rb="b.bluf"]').value.startsWith("Outlet B"), raid.id), "an unticked line leaves the page, blocks a BLUF that cites it, and typed wording is kept");
  await p.check(`[data-rb="ds.on.${raid.id}"]`); await p.waitForTimeout(500);
  await p.check('#brief [data-rb="ack"]'); await p.click('#brief [data-rba="export"]');
  await p.waitForFunction(() => window.__printed, null, { timeout: 20000 });
  const pr = await p.evaluate(() => ({ h: window.__printed, rel: window.OSAP_RB.current().releases }));
  ok(pr.rel.length === 1 && /^[0-9a-f]{64}$/.test(pr.rel[0].digest) && pr.h.includes(pr.rel[0].digest), "Export PDF prints a numbered version with its SHA-256");
  ok(/href="https:\/\/c\.example\/1"/.test(pr.h) && !/PLANTED/.test(pr.h), "the printed page links its sources");
  ok((await p.evaluate(() => JSON.stringify(window.TSAP.areaApi.records().map((r) => [r.id, r.title, r.type])))) === before, "no record was changed");
  await p.evaluate(() => { window.OSAP_RB.close(); window.OSAP_VIEWREP._state.view = ""; });
  ok(await p.evaluate(() => { const a = window.TSAP.areaApi, v = a.view; a.view = () => "presence"; window.OSAP_VIEWREP.show(); const n = !document.querySelector('#vr [data-vr="sit"]') && !!document.querySelector('#vr [data-vr="sum"]'); a.view = v; return n; }), "the owner-only presence tab has no Make sitrep button");
  ok(!p.errs.length, "no page errors " + p.errs.join(" | ")); await ctx.close();
}
async function phone() {
  const { ctx, p } = await open({ vp: { width: 390, height: 844 }, mobile: true });
  await p.evaluate(() => document.querySelector('#vr [data-vr="sit"]').click()); await draft(p);
  const m = await p.evaluate(() => ({ over: document.getElementById("brief").scrollWidth - document.getElementById("brief").clientWidth, page: document.querySelector(".dsprev article").offsetWidth, ta: document.querySelector(".dsrow textarea").offsetWidth }));
  ok(m.over <= 1 && m.page === 703 && m.ta > 200, "phone: the editor fits the screen and only the page preview scrolls sideways (" + JSON.stringify(m) + ")");
  if (OUT) { await p.evaluate(() => document.querySelector(".dslist").scrollIntoView()); await p.screenshot({ path: join(OUT, "dataset-sitrep-phone.png") }); }
  ok(!p.errs.length, "phone: no page errors " + p.errs.join(" | ")); await ctx.close();
}
async function plan(tier) {
  const { ctx, p } = await open({ tier });
  await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelector('#vr [data-vr="sit"]').click());
  if (tier === "full") { await draft(p); ok(true, "Full plan: the draft opens"); }
  else { await p.waitForTimeout(2500); ok(await p.evaluate(() => !window.OSAP_RB.isOpen() && !localStorage.getItem("osap-rb") && !!document.querySelector("#tierdlg,.tierdlg,[data-plans],dialog[open]")), "Free plan: the plans sheet shows, and no draft is made"); }
  await ctx.close();
}
await Promise.all([desktop(), phone(), plan("free")]);
await plan("full");
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
