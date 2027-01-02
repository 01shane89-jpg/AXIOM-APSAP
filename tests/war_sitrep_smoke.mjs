// Headless check of "Make sitrep" on a war tab (assets/osap-wksit.js): a person makes the whole SITREP in OSAP. The button opens a
// draft; reports from the tab and its second file are offered, grouped by story; each is added, its source ticked, its line written,
// placed by lat/long and moved on the map by mouse and by arrow keys; the timeline is built; the export carries the links, the
// positions in lat/long and MGRS, and a SHA-256; the next SITREP starts where this one stopped and brings its timeline in.
// Negative: a planted owner-only record and a post held only as a link are never offered; nothing exports while a source is unread;
// markup in a headline is text; a plan without the report builder gets the plans sheet and no draft; no record is changed.
// Uses planted reports, no live data. Run from the repo root: node tests/war_sitrep_smoke.mjs   (OUT=dir saves pictures)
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

const at = (days, hm) => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10) + "T" + hm, day = (n) => at(n, "").slice(0, 10);
const it = (o) => ({ lang: "en", via: "RSS", kind: "attack", killed: null, injured: null, first_seen: at(1, "12:00").replace("T", " ") + "Z", fp: "ab".repeat(32), ...o });
const ITEMS = [
  it({ title: "Drone strike on Quillmoor depot kills three workers", date: at(1, "10:00"), link: "https://a.example/1", outlet: "Outlet A", geo: { n: "Quillmoor", la: 48.5, lo: 35.1, p: "city" } }),
  it({ title: "Quillmoor depot drone strike kills three workers", date: at(1, "11:00"), link: "https://b.example/1", outlet: "Outlet B" }),
  it({ title: "Ministers meet on prisoner exchange <img src=x onerror=window.__xss=1>", date: at(2, "09:00"), link: "https://a.example/2", outlet: "Outlet A", kind: "talks" }),
  it({ title: "Telegram post by Channel", date: at(1, "09:00"), link: "https://t.me/x/1", outlet: "Channel (Telegram)", via: "Telegram", state: true, notext: 1 }),
  it({ title: "PLANTED radar emitter", date: at(1, "08:00"), link: "https://a.example/9", outlet: "Outlet A", rfi: true }),
];
const OLDER = [it({ title: "Bridge at Dunstable closed after shelling", date: at(5, "07:00"), link: "https://c.example/1", outlet: "Outlet C" })];
const TAB = { id: "russia-ukraine", name: "Russia–Ukraine war", short: "Russia–Ukraine war", countries: ["ua", "ru"], since: "2022-02-24", kind: "interstate war", parties: ["Ukraine", "Russia"], bounds: [[44, 22], [53, 41.5]], tier: 1, note_data: "",
  asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z", keep_days: 180, sources: [], stats: { reports: { d1: 1, d7: 6, d30: 6, all: 6 }, kinds7: {} }, items: ITEMS, ucdp: [], ucdp_key: "x", ucdp_files: [], kind_names: { attack: "Attacks", talks: "Talks and ceasefires" }, older: { from: day(90), items: 1, ucdp: 0 } };
const F = ["cc", "date", "title", "orig", "outlet", "link", "summary", "flags", "topics", "views"];
const js = (s) => ({ contentType: "text/javascript", body: s });

async function open({ tier = "", vp = { width: 1500, height: 1000 }, mobile = false, week = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp, hasTouch: mobile, isMobile: mobile });
  await ctx.addInitScript((signed) => { try { localStorage.setItem("osap-home", "map"); if (signed) localStorage.setItem("osap-auth", JSON.stringify({ access_token: "tok", refresh_token: "tok", until: Date.now() + 36e5 })); } catch (e) {} window.print = () => { const e = document.querySelector(".wsp"); window.__printed = e ? e.outerHTML : "none"; }; }, !!tier);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/data\/live\/conflicts\/russia-ukraine\.js/, (r) => r.fulfill(js(`(window.OSAP_CF=window.OSAP_CF||{})["russia-ukraine"]=${JSON.stringify(TAB)};`)));
  await ctx.route(/data\/live\/conflicts\/russia-ukraine\.older\.js/, (r) => r.fulfill(js(`(window.OSAP_CF_OLDER=window.OSAP_CF_OLDER||{})["russia-ukraine"]=${JSON.stringify({ items: OLDER, ucdp: [] })};`)));
  await ctx.route(/data\/live\/news-index\.js/, (r) => r.fulfill(js("window.OSAP_NEWSIX=" + JSON.stringify({ fields: F, views: [], days: [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ d: day(n), n: 1 })) }))));
  await ctx.route(/data\/live\/news-index\/.*\.js/, (r) => { const d = r.request().url().match(/(\d{4}-\d\d-\d\d)\.js/)[1]; if (d === day(3)) return r.abort(); return r.fulfill(js(`(window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{})["${d}"]=${JSON.stringify(d === day(2) ? [["ua", day(2) + "T06:00", "Harbor at Saltmere reopens", "", "Outlet D", "https://d.example/1", "", "", "", ""], ["th", day(2) + "T06:00", "Filed under Thailand", "", "Outlet D", "https://d.example/2", "", "", "", ""]] : [])}`)); });
  if (tier) {
    const acct = { gate: true, signedIn: true, uid: "u1", email: "tester@example.com", tier, owner: false, staff: null, qa: null, terms: { version: 999, accepted: true, at: "2026-12-21T00:00:00Z" }, rules: { ...rulesForPage(), course: null }, stripe: null };
    await ctx.route(/api\/osap-account/, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(acct) }));
  }
  const p = await ctx.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message));
  await p.goto(base + "#ua/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_CONFLICT_TABS && window.OSAP_WKSIT && window.OSAP_RB, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  await p.evaluate((week) => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); if (week) document.querySelector('#period-seg [data-p="7"]').click(); window.OSAP_CONFLICT_TABS.activate("russia-ukraine"); }, week);
  /* a Free plan is not served this tab's file, so there is no button to press; the plan test below calls what the button calls */
  if (tier === "free") return { ctx, p };
  await p.waitForSelector("[data-wssit]", { state: "attached", timeout: 30000 }).catch(async (e) => { if (OUT) await p.screenshot({ path: join(OUT, "war-sitrep-" + (tier || "open") + "-no-button.png") }); throw e; });
  return { ctx, p };
}
const make = async (p) => { await p.evaluate(() => document.querySelector("[data-wssit]").click()); await p.waitForSelector("#brief .wsl li", { timeout: 20000 }); };
const add = (p, url, act) => p.evaluate(([u, a]) => { const c = [...document.querySelectorAll(".wspick .wsc1 a")].find((x) => x.getAttribute("href") === u).closest("[data-c]"); [...c.querySelectorAll(`[data-rba="${a}"]`)].find((b) => b.closest("[data-c]") === c).click(); const w = window.OSAP_RB.current().ws; return (a === "ds-add" ? w.items : w.tl).slice(-1)[0].id; }, [url, act]);
const qc = (p) => p.evaluate(() => window.OSAP_RB.qc().filter((x) => x.sev === "block").map((x) => x.id));

async function desktop() {
  const { ctx, p } = await open(); let near = false, asked = "";
  await ctx.route(/api\/source-docs\?/, (r) => { const u = new URL(r.request().url()); asked = u.searchParams.get("q"); return r.fulfill({ contentType: "application/json", body: JSON.stringify({ rules: "srcdoc-v1", collections: [near ? { id: "newest", state: "ok", total: 1, partial: "Headlines read", items: [{ title: "Saltmere harbor reopens <b>now</b>", who: "far.example", u: "https://far.example/1", at: Date.now() - 6e5, own: false, note: "" }] } : { id: "newest", state: "failed", why: "The collection did not answer.", items: [] }] }) }); });
  let placeAsked = "";
  await ctx.route(/^https:\/\/photon\.komoot\.io\//, (r) => { placeAsked = decodeURIComponent(r.request().url()); return r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: [31.5, 49.5] }, properties: { name: "Testholm", country: "Ukraine", type: "city", osm_value: "town" } }] }) }); });
  const before = await p.evaluate(() => JSON.stringify(window.OSAP_CF["russia-ukraine"].items.map((i) => [i.title, i.link])));
  await make(p);
  let t = await p.evaluate(() => document.querySelector(".wspick").innerText);
  ok(/Quillmoor/.test(t) && /Dunstable/.test(t), "the picker offers the tab's reports and the older ones in its second file");
  ok(!/PLANTED/.test(t) && !(await p.evaluate(() => JSON.stringify(window.OSAP_WKSIT._pick.allRows))).includes("PLANTED"), "a planted owner-only record is never offered");
  ok(!/Telegram post by/.test(t) && /1 post held only as a link is not offered/.test(t), "a post held only as a link is counted, not offered");
  ok(/1 more with similar headlines/.test(t), "two outlets on one story are one line");
  ok(/7 of 8 (news )?days/.test(await p.evaluate(() => document.querySelector(".dsprev article").innerText)), "the unreadable news day is stated on the page");
  ok(!(await p.evaluate(() => window.__xss || document.querySelectorAll(".wspick img, .dsprev article img").length)), "a headline's markup is shown as text");
  await p.fill('[data-wsp="q"]', "zzzz"); await p.waitForTimeout(500);
  ok(await p.evaluate(() => !!document.querySelector('.wspick [data-empty="none"]')), "a search with no match says what was checked");
  await p.fill('[data-wsp="q"]', "Saltmere"); await p.selectOption('[data-wsp="src"]', "all"); await p.waitForTimeout(500);
  t = await p.evaluate(() => document.querySelector(".wsl").innerText); ok(/Saltmere/.test(t) && !/Thailand/.test(t), "searching all news finds a report filed under the war's countries only");
  await p.selectOption('[data-wsp="src"]', "near"); await p.click('[data-rba="ds-near"]'); await p.waitForSelector(".wspick .cfbad");
  ok(/Not searched: /.test(await p.evaluate(() => document.querySelector(".wspick").innerText)), "the newest articles worldwide: a search that fails says so");
  near = true; await p.click('[data-rba="ds-near"]'); await p.waitForSelector('.wspick .wsl li', { timeout: 8000 }); if (OUT) await p.screenshot({ path: join(OUT, "war-sitrep-newest.png") });
  t = await p.evaluate(() => document.querySelector(".wspick").innerText);
  ok(/Saltmere harbor reopens <b>now<\/b>/.test(t) && /when GDELT read it/.test(t) && /1 article for “Saltmere”/.test(t) && asked === "Saltmere", "it lists them as text, says whose time it is, and sends only the words typed");
  const kn = await add(p, "https://far.example/1", "ds-add");
  ok(await p.evaluate((i) => { const x = window.OSAP_RB.current().ws.items.find((y) => y.id === i); return x.srcs[0].url === "https://far.example/1" && x.srcs[0].ok === null; }, kn), "an article from it is added unread, like any other");
  await p.evaluate((i) => document.querySelector(`[data-rb="ds.t.${i}"]`).closest(".wsi").querySelector('[data-rba="ds-del"]').click(), kn);
  await p.selectOption('[data-wsp="src"]', "tab"); await p.fill('[data-wsp="q"]', ""); await p.waitForTimeout(500);

  const k1 = await add(p, "https://a.example/1", "ds-add"), k2 = await add(p, "https://a.example/2", "ds-add"), t1 = await add(p, "https://a.example/1", "ds-addtl");
  ok((await qc(p)).includes("S7"), "a source nobody has read blocks the export");
  await p.fill(`[data-rb="ds.t.${k1}"]`, "A drone strike on a depot in Quillmoor killed three workers, Outlet A reported."); await p.fill(`[data-rb="ds.sec.${k1}"]`, "Strikes");
  await p.fill(`[data-rb="ds.t.${k2}"]`, "Ministers met on a prisoner exchange, Outlet A reported."); await p.fill(`[data-rb="ds.sec.${k2}"]`, "Talks");
  await p.fill(`[data-rb="ds.t.${t1}"]`, "Three workers were killed in Quillmoor, Outlet A reported.");
  await p.selectOption(`[data-rb="ds.side.${k1}"]`, "Ukraine"); await p.fill(`[data-rb="ds.box.${k1}"]`, "Depot hit; three killed");
  await p.evaluate((i) => document.querySelector(`[data-rb="ds.t.${i}"]`).closest(".wsi").querySelector('[data-rba="ds-read"]').click(), k1); await p.waitForSelector("#srcv", { timeout: 10000 });
  ok(await p.evaluate(() => { const b = document.querySelector("#srcv"), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return b.contains(e) && [...b.querySelectorAll("input")].some((x) => x.value === "https://a.example/1"); }), "Read passages here opens the source reader on top, with the source's address in it");
  await p.evaluate(() => window.OSAP_SOURCE.close());
  await p.fill(`[data-rb="ds.place.${k2}"]`, "Testholm"); await p.evaluate((i) => document.querySelector(`[data-rb="ds.t.${i}"]`).closest(".wsi").querySelector('[data-rba="ds-find"]').click(), k2);
  await p.waitForSelector('[data-rba="ds-at"]', { timeout: 10000 }); await p.click('[data-rba="ds-at"]');
  ok(await p.evaluate((i) => { const x = window.OSAP_RB.current().ws.items.find((y) => y.id === i); return x.la === 49.5 && x.lo === 31.5 && x.map === true; }, k2) && !/Quillmoor|a\.example/.test(placeAsked), "Find its position places the one picked, and only the place name is sent");
  for (const id of [k1, k2, t1]) for (const c of await p.$$(`[data-rb^="ds.ok.${id}."]`)) await c.check();
  await p.fill('[data-rb="b.bluf"]', `Outlet A reported three workers killed in Quillmoor [${k1}].`); await p.fill('[data-rb="b.gaps"]', "No official count was found.");
  await p.fill(`[data-rb="ds.pos.${k2}"]`, "36U UA 24200 92100"); await p.fill(`[data-rb="ds.place.${k2}"]`, "Kyiv"); await p.waitForTimeout(600);
  const pos = await p.evaluate((i) => { const x = window.OSAP_RB.current().ws.items.find((y) => y.id === i); return [x.la, x.lo, x.map]; }, k2);
  ok(Math.abs(pos[0] - 50.455) < 0.01 && Math.abs(pos[1] - 30.524) < 0.01, "a position typed as MGRS is read (" + pos + ")");
  ok(!(await qc(p)).length, "read, written and placed: nothing blocks " + (await qc(p)).join(","));
  /* callout boxes: mouse and keyboard */
  const box = () => p.evaluate((i) => { const x = window.OSAP_RB.current().ws.items.find((y) => y.id === i); return [x.bx, x.by]; }, k1);
  const c = p.locator(".wsed .wscall").first(); await c.scrollIntoViewIfNeeded(); const r = await c.boundingBox();
  const moved = async () => JSON.stringify(await p.evaluate(() => window.OSAP_RB.current().ws.items.map((y) => [y.bx, y.by])));
  const m0 = await moved(); await p.mouse.move(r.x + 20, r.y + 8); await p.mouse.down(); await p.mouse.move(r.x + 90, r.y + 70, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(300);
  const m1 = await moved(); ok(m0 !== m1, "a callout box is moved with the mouse " + m1);
  await p.locator(".wsed .wscall").first().focus(); await p.keyboard.press("ArrowLeft"); await p.waitForTimeout(300);
  ok((await moved()) !== m1, "and with the arrow keys");
  if (OUT) await p.screenshot({ path: join(OUT, "war-sitrep-desktop.png") });
  const ack = await p.$('#brief [data-rb="ack"]'); if (ack) await ack.check(); await p.click('#brief [data-rba="export"]');
  await p.waitForFunction(() => window.__printed, null, { timeout: 20000 });
  const pr = await p.evaluate(() => ({ h: window.__printed, p: window.OSAP_RB.current() }));
  ok(pr.p.releases.length === 1 && pr.h.includes(pr.p.releases[0].digest), "Export PDF prints a numbered version with its SHA-256");
  ok(/href="https:\/\/a\.example\/1"/.test(pr.h) && /48\.500, 35\.100/.test(pr.h) && /36U UA 24\d 92\d/.test(pr.h), "the page links its sources and gives positions in lat/long and MGRS");
  ok(pr.h.indexOf("Timeline") > pr.h.indexOf("Gaps") && !/likelihood|key judgment|outlook/i.test(pr.h) && !/PLANTED/.test(pr.h), "the timeline is at the bottom; information only");
  await p.evaluate(() => { window.OSAP_RB.close(); }); await p.waitForTimeout(300);
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("osap-rb")); return s; });
  await p.evaluate(() => document.querySelector("[data-wssit]").click()); await p.waitForTimeout(1500);
  const n = await p.evaluate((no) => { const x = window.OSAP_RB.current(); return { other: x.no !== no, from: x.ws.from }; }, pr.p.no);
  ok(n.other && (n.from === pr.p.ws.to || pr.p.ws.to >= n.from), "a second SITREP is a new draft");
  await p.evaluate(() => document.querySelector('[data-rba="ds-carry"]').click()); await p.waitForTimeout(400);
  ok(await p.evaluate(() => { const w = window.OSAP_RB.current().ws; return w.tl.length === 1 && w.items.length === 0 && /Quillmoor/.test(w.tl[0].t); }), "it brings in the last SITREP's timeline");
  ok((await p.evaluate(() => JSON.stringify(window.OSAP_CF["russia-ukraine"].items.map((i) => [i.title, i.link])))) === before, "no record was changed");
  ok(!p.errs.length, "no page errors " + p.errs.join(" | ")); await ctx.close();
}
/* the tab's own list: the file it opens with holds only the newest reports, so the rest of the period is offered, not left out in silence */
async function tabList() {
  const { ctx, p } = await open({ week: true }); const txt = () => p.evaluate(() => document.getElementById("cf-list").innerText);
  const t = await txt(); ok(!/Dunstable/.test(t) && /Load 1 older report/.test(t) && /Only the newest 5 are loaded/.test(t), "the war tab says its list is not the whole period and offers the older reports");
  await p.evaluate(() => document.querySelector("#cf-list [data-cfolder]").click()); await p.waitForTimeout(1200);
  const u = await txt(); ok(/Dunstable/.test(u) && !/older report/.test(u), "one press lists them, and the offer goes");
  ok(!p.errs.length, "tab list: no page errors " + p.errs.join(" | ")); await ctx.close();
}
async function phone() {
  const { ctx, p } = await open({ vp: { width: 390, height: 844 }, mobile: true }); await make(p); await add(p, "https://a.example/1", "ds-add"); await p.waitForTimeout(500);
  const m = await p.evaluate(() => { const b = document.getElementById("brief"); return { over: b.scrollWidth - b.clientWidth, ta: document.querySelector(".wsi textarea").offsetWidth, small: [...document.querySelectorAll(".wsed button, .wsed select, .wsed summary")].filter((e) => e.offsetWidth && e.offsetHeight < 24).length }; });
  ok(m.over <= 1 && m.ta > 200 && !m.small, "phone: the editor fits the screen (" + JSON.stringify(m) + ")");
  if (OUT) { await p.evaluate(() => document.querySelector(".wsi").scrollIntoView()); await p.screenshot({ path: join(OUT, "war-sitrep-phone.png") }); }
  ok(!p.errs.length, "phone: no page errors " + p.errs.join(" | ")); await ctx.close();
}
async function plan(tier) {
  const { ctx, p } = await open({ tier });
  if (tier === "full") { await make(p); ok(true, "Full plan: the draft opens"); }
  else { const r = await p.evaluate((d) => window.OSAP_WKSIT.start({ id: d.id, name: d.name }, d), TAB); await p.waitForTimeout(2000); ok(r === false && await p.evaluate(() => !window.OSAP_RB.isOpen() && !localStorage.getItem("osap-rb") && !!document.querySelector("#tierdlg,.tierdlg,[data-plans],dialog[open]")), "Free plan: the plans sheet shows, and no draft is made"); }
  await ctx.close();
}
const run = (n, f) => f().catch((e) => ok(false, n + ": " + String(e.message).split("\n").slice(0, 3).join(" ")));
await Promise.all([run("desktop", desktop), run("phone", phone), run("tab list", tabList), run("free", () => plan("free"))]);
await run("full", () => plan("full"));
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
