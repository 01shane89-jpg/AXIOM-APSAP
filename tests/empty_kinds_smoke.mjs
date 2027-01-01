// Headless check that the hazard and alert screens say which kind of empty they are (owner 2026-12-25; assets/osap-empty.js why()).
// The page is opened once on Kiribati with fixture feeds; the feeds are then swapped in the page and the panels drawn again:
// - all read, nothing there: every section with no list says "We looked and found nothing", what was checked and up to when;
// - files missing, every source failed, or a snapshot two days old: "We couldn't look", never a claim that nothing was found;
// - half the sources failed (NGA's warnings on 25 Dec 2026): "We couldn't look everywhere", naming the ones not read;
// - a Free plan: the Full sections say so, the Free ones still say what they found; signed out: sign in to see it.
// In every state a section with neither a list nor the message fails, and no message names an owner-only feature.
// Then the Alerts list, Today's warnings card, and the satellite flood layer (tiles refused, clear, under cloud,
// and a view too wide to tell). On a 390 px phone nothing runs off the side.
// External hosts are blocked. Run from the repo root: node tests/empty_kinds_smoke.mjs   (SHOTS=dir saves pictures)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { tierOfPath } from "../tools/tiers.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd(), NOW = Date.now(), SHOTS = process.env.SHOTS;
const st = (min) => new Date(NOW - min * 6e4).toISOString().slice(0, 16).replace("T", " ") + "Z";
// every feed of the hazards, maritime, cyber and conflict panels: global, file, and what it holds besides its time
const S = (key, names) => ({ status: names.map((n) => ({ [key]: n, ok: true, n: 0 })) });
const FEEDS = {
  gdacs: ["ASAP_GDACS", { events: [] }], storms: ["ASAP_STORMS", { storms: [], ...S("source", ["JMA", "JTWC", "GDACS"]) }], "wx-forecast": ["ASAP_WXF", { points: {} }],
  warnings: ["ASAP_WARN", { items: {}, feeds: [{ cc: "ki", agency: "Kiribati Met", ok: true, n: 0 }] }], quakes: ["ASAP_QUAKES", { features: [] }], "air-quality": ["ASAP_AQ", { points: {} }],
  tsunami: ["ASAP_TSU", { items: [], ...S("feed", ["https://www.tsunami.gov/events/xml/PHEBAtom.xml", "https://www.tsunami.gov/events/xml/PAAQAtom.xml"]) }],
  volcano: ["ASAP_VOLC", { items: [] }], outbreaks: ["ASAP_WHO", { items: [] }], displacement: ["ASAP_UNHCR", { items: { ki: { year: null, hosted: null, origin: null } } }],
  "national-quakes": ["ASAP_NQ", { items: [], ...S("agency", ["JMA", "BMKG", "TMD"]) }], eonet: ["ASAP_EONET", { items: [] }], ifrc: ["ASAP_IFRC", { items: [] }], cdc: ["ASAP_CDC", { items: [] }],
  navwarnings: ["ASAP_NAVW", { items: [], ...S("area", ["NAVAREA IV", "NAVAREA X (AMSA)"]) }], ucdp: ["ASAP_UCDP", { items: [] }], outages: ["ASAP_IODA", { from: "2026-12-18", items: {} }],
  maritime: ["ASAP_MAR", { asam: [], marad: [], recaap: [], ...S("source", ["NGA ASAM", "UKMTO", "MARAD MSCI", "ReCAAP ISC"]) }],
};
const feed = (id, min) => ({ asof: st(min), ...FEEDS[id][1] });
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  const m = /^data[/\\]live[/\\]([\w-]+)\.js$/.exec(path);
  if (m && FEEDS[m[1]]) { res.writeHead(200, { "Content-Type": "text/javascript" }); return res.end(`window.${FEEDS[m[1]][0]}=${JSON.stringify(feed(m[1], 5))};`); }
  if (/^data[/\\]live[/\\]x[/\\]ki\.js$/.test(path)) { res.writeHead(404); return res.end(); }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1 });
let TILE = null; // null: refused; else a png
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => (TILE && /Combined_Flood/.test(r.request().url())
  ? r.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: TILE }) : r.abort()));
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
if (process.env.DEBUG) p.on("pageerror", (e) => console.log(e.stack));
await p.goto(base + "#ki/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.OSAP_EMPTY && window.OSAP_DISASTERX && document.querySelector('button[data-view="hazards"]'), null, { timeout: 90000 });
await p.waitForTimeout(4000);
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });

// swap the feeds, draw a panel again and read each section: its heading, the kind of empty it states, and whether it lists anything
const TIERS = Object.fromEntries(Object.keys(FEEDS).map((id) => ["data/live/" + id + ".js", tierOfPath("data/live/" + id + ".js")]));
async function draw(view, feeds, plan) {
  return p.evaluate(async ({ view, feeds, plan, TIERS }) => {
    for (const [g, v] of Object.entries(feeds)) { if (v) window[g] = v; else delete window[g]; }
    const D = window.OSAP_DATA; window.__D = window.__D || { ok: D.ok, need: D.need, dark: D.dark };
    Object.assign(D, plan ? { ok: (f) => plan !== "out" && TIERS[f] === "free", need: (f) => TIERS[f], dark: () => plan === "out" } : window.__D);
    const go = (v) => document.querySelector('button[role=tab][data-view="' + v + '"]').click();
    go("timeline"); go(view); await new Promise((r) => setTimeout(r, 150));   // the panel is drawn just after the tap
    if (view === "hazards") { const b = document.getElementById("hz-go"); if (!b.disabled) b.click(); for (let i = 0; i < 60 && (document.getElementById("hz-go") || {}).disabled; i++) await new Promise((r) => setTimeout(r, 100)); }
    await new Promise((r) => setTimeout(r, 100));
    const rail = [...document.querySelectorAll(".rail .sec")].filter((s) => s.offsetParent && s.querySelector("h2") && !s.closest(".maplg"));
    return rail.map((s) => { const w = s.querySelector(".oe-why");
      return { h: s.querySelector("h2").textContent.replace(/\s*\(.*$/, ""), kind: w ? w.getAttribute("data-empty") : "", text: w ? w.innerText.replace(/\s+/g, " ") : "", list: !!s.querySelector(".tllist, ul, table.reg, img, input") }; });
  }, { view, feeds, plan, TIERS });
}
const all = (min, change) => Object.fromEntries(Object.keys(FEEDS).map((id) => { const f = feed(id, min); return [FEEDS[id][0], change ? change(f, id) : f]; }));
const failed = (f) => { for (const k of ["status", "feeds"]) if (f[k]) f[k] = f[k].map((x) => ({ ...x, ok: false })); return f.status || f.feeds ? f : null; };
const half = (f) => { for (const k of ["status"]) if (f[k]) f[k] = f[k].map((x, i) => ({ ...x, ok: i > 0 })); return f; };
const SECS = { hazards: ["Tropical cyclones", "Disaster alerts", "Tsunami bulletins", "Open natural events", "Official weather warnings", "Weather forecast, next 7 days", "Earthquakes, magnitude 2.5 and up, last 7 days",
  "Earthquakes from national agencies", "Volcanic activity", "Disease outbreak notices", "Travel health notices", "Air quality now", "Red Cross Red Crescent emergencies", "Displacement"],
  maritime: ["Navigational warnings in force", "Maritime security"], cyber: ["Internet outages"], security: ["Conflict events"] };
const NOLOOK = ["Weather forecast, next 7 days", "Air quality now"]; // a fixed reading: with none there is nothing it could have "found"
const views = await p.evaluate((v) => v.filter((x) => document.querySelector('button[data-view="' + x + '"]')), Object.keys(SECS));
ok(views.length === 4, "the four hazard and alert panels are there: " + views.join(", "));
const SECRET = /jamm|radar|emitter|ELINT|MASINT|SIGINT|gone quiet|dark (?:ship|fleet)|spoof|underground|presence|owner|locked/i; // words of tools/locked.mjs
async function state(name, feeds, plan, want) {
  for (const v of views) {
    const got = await draw(v, feeds, plan), bad = [];
    for (const h of SECS[v]) {
      const s = got.find((x) => x.h.trim() === h);
      if (!s) { bad.push(h + ": the section is gone"); continue; }
      const w = want(h);
      if (s.kind !== w) bad.push(`${h}: ${s.kind || (s.list ? "a list" : "a bare blank")}, expected ${w}`);
    }
    for (const s of got) { if (!s.kind && !s.list) bad.push(s.h + ": a bare blank"); if (SECRET.test(s.text)) bad.push(s.h + ": names an owner-only feature"); }
    ok(!bad.length, `${name}, ${v}: ${SECS[v].length} sections say why they are empty` + (bad.length ? "\n  " + bad.join("\n  ") : ""));
    if (SHOTS && v !== "cyber" && v !== "security") await p.screenshot({ path: `${SHOTS}/${name.replace(/\W+/g, "-")}-${v}.png` });
    if (v === "maritime" && name === "half failed") { const n = got.find((x) => /^Navigational/.test(x.h)); ok(/couldn.t look everywhere/.test(n.text) && /Not checked: NAVAREA IV\./.test(n.text) && /Checked: NAVAREA X/.test(n.text), "half failed: names what was and was not read (" + n.text.slice(0, 90) + ")"); }
  }
}
await state("all read", all(5), "", (h) => (NOLOOK.includes(h) ? "down" : "none"));
await state("files missing", all(5, () => null), "", () => "down");
await state("sources failed", all(5, failed), "", () => "down");
await state("two days old", all(2 * 1440 + 30), "", () => "down");
const multi = ["Tropical cyclones", "Tsunami bulletins", "Earthquakes from national agencies", "Navigational warnings in force", "Maritime security"];
await state("half failed", all(5, half), "", (h) => (multi.includes(h) || NOLOOK.includes(h) ? "down" : "none"));
const MID = { "Disease outbreak notices": 1, "Travel health notices": 1, "Red Cross Red Crescent emergencies": 1, Displacement: 1, "Navigational warnings in force": 1, "Maritime security": 1, "Internet outages": 1, "Conflict events": 1 };
await state("Free plan", all(5, (f, id) => (TIERS["data/live/" + id + ".js"] === "free" ? f : null)), "free", (h) => (MID[h] ? "locked" : NOLOOK.includes(h) ? "down" : "none"));

// the Alerts list: rules on with every feed read, with one missing, and every rule off
const alerts = (feeds, off) => p.evaluate(({ feeds, off }) => {
  for (const [g, v] of Object.entries(feeds)) { if (v) window[g] = v; else delete window[g]; }
  const boxes = () => [...document.querySelectorAll('#al-rules input[type=checkbox]')];
  if (off) boxes().map((c) => c.id).forEach((id) => { const c = document.getElementById(id); if (c.checked) c.click(); });
  else { const id = boxes()[0].id; document.getElementById(id).click(); document.getElementById(id).click(); }
  const l = document.getElementById("al-list"), w = l.querySelector(".oe-why");
  return { rows: l.querySelectorAll(".tlrow").length, kind: w ? w.getAttribute("data-empty") : "", text: w ? w.textContent : "" };
}, { feeds, off });
let a = await alerts(all(5));
ok(!a.rows && a.kind === "none" && /official weather warnings/.test(a.text), `Alerts: no rule fired, with what was checked (${a.rows} rows; ${a.text.slice(0, 90)})`);
a = await alerts({ ASAP_WARN: null });
ok(a.kind === "down" && /Not checked: official weather warnings/.test(a.text), "Alerts: with the warnings missing it is not all clear");
a = await alerts(all(5), true);
ok(a.kind === "down" && /Every alert rule is switched off/.test(a.text), "Alerts: every rule off means nothing is being checked");

// the satellite flood layer
const png = async (rgba) => Buffer.from(await p.evaluate((c) => { const k = document.createElement("canvas"); k.width = k.height = 256; const x = k.getContext("2d"); if (c) { x.fillStyle = c; x.fillRect(0, 0, 256, 256); } return k.toDataURL("image/png").split(",")[1]; }, rgba), "base64");
let lon = 60; // a new place each time: the browser would reuse the last case's tiles for the same address
async function flood(tile, zoom) {
  TILE = tile; lon += 12;
  await p.evaluate(({ z, lon }) => { window.OSAP_DISASTERX.set("now", false); window.__asapMap.setView([15, lon], z, { animate: false }); window.OSAP_DISASTERX.set("now", true); }, { z: zoom, lon });
  await p.waitForTimeout(1800);
  return p.evaluate(() => { const y = window.OSAP_DISASTERX.list().find((x) => x.id === "now").why; const d = document.createElement("div"); d.innerHTML = y;
    return { kind: (d.firstChild && d.firstChild.getAttribute("data-empty")) || "", text: d.textContent, legend: !!document.querySelector('.lgdyn[data-lg="fldwhy-now"] .oe-why'), row: !!document.querySelector(".dswhy .oe-why") }; });
}
let f = await flood(null, 9);
ok(f.kind === "down" && /NASA flood map for \d{4}-\d\d-\d\d could not be read/.test(f.text) && f.legend && f.row, "flood map refused: says so in the legend and under its Data sets row");
f = await flood(await png(""), 9);
ok(f.kind === "none" && /No flood water in this map view/.test(f.text), "flood map read and clear: looked and found nothing");
f = await flood(await png("rgb(175,175,175)"), 9);
ok(f.kind === "down" && /did not have enough data/.test(f.text), "all cloud: couldn't look, not all clear (" + f.kind + " " + f.text + ")");
f = await flood(await png(""), 5);
ok(f.kind === "down" && /too wide/.test(f.text), "a wide view does not claim there is no flood");
f = await flood(await png("rgb(250,30,36)"), 9);
ok(f.kind === "" && !f.legend && !f.row, "flood water on the map: no message");
await p.evaluate(() => window.OSAP_DISASTERX.set("now", false));
ok(!errors.length, "no page errors" + (errors.length ? ": " + errors[0] : ""));

// Today's card, and a phone
{
  const q = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1 });
  await q.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await q.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const t = await q.newPage(), er = []; t.on("pageerror", (e) => er.push(e.message));
  await t.goto(base + "#ki/timeline", { waitUntil: "domcontentloaded" });
  await t.waitForFunction(() => window.OSAP_TODAY && document.querySelector("#today .tdcard .oe-why"), null, { timeout: 90000 }).catch(() => {});
  await t.waitForTimeout(3000);
  const r = await t.evaluate(() => { const w = [...document.querySelectorAll("#today .tdcard")].filter((c) => /Warnings and alerts/.test(c.textContent)).map((c) => c.querySelector(".oe-why"))[0];
    if (w) w.scrollIntoView({ block: "center" }); return { kind: w && w.getAttribute("data-empty"), text: w && w.innerText, wide: document.documentElement.scrollWidth > innerWidth + 1, over: w && w.getBoundingClientRect().right > innerWidth }; });
  ok(r.kind === "none" && /Kiribati Met/.test(r.text), "Today: the warnings card says what was checked (" + String(r.text).replace(/\s+/g, " ").slice(0, 90) + ")");
  ok(!r.wide && !r.over, "390 px phone: the message stays inside the screen");
  if (SHOTS) await t.screenshot({ path: SHOTS + "/phone-today.png" });
  ok(!er.length, "phone: no page errors" + (er.length ? ": " + er[0] : ""));
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
