// Headless check of unlocated reports on a conflict tab (Claim Trail issue 1, 2026-12-14). Reports that name only a sea area or
// strait (tools/gazetteer.mjs siteMatcher, geo.p "area") must be drawn as the whole area, shaded, with a count and their list,
// never as report pins on one generic point; a report placed at a town stays a pin; the list says each is unlocated, and the
// Iran war panel's Strait of Hormuz place is an area too. The live Iran war file is served as the refresh job writes it after
// the rule change: its "Strait of Hormuz" reports carry p "area" and a 100 km radius.
// Run from the repo root: node tests/unlocated_smoke.mjs   (playwright and Chromium; OUT=dir saves a screenshot)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "", ID = "iran-war", PT = [26.57, 56.25];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// the live file, with three fixture reports added (two that name only the strait, one at a town) so the check never depends on the day's news
const raw = await readFile("data/live/conflicts/" + ID + ".js", "utf8"), at = raw.indexOf("={"), d = JSON.parse(raw.slice(at + 1).replace(/;\s*$/, ""));
const day = new Date(Date.now() - 3600e3).toISOString().slice(0, 16), fp = (c) => c.repeat(64);
const AREA = { n: "Strait of Hormuz", la: PT[0], lo: PT[1], p: "area", b: "area", r: 100 };
d.items = [
  { title: "FIXTURE IRGC seizes tanker in the Strait of Hormuz", kind: "maritime", date: day, link: "https://example.org/u1", outlet: "Fixture A", fp: fp("a"), geo: { ...AREA } },
  { title: "FIXTURE drone hits ship in the Strait of Hormuz", kind: "drone", date: day, link: "https://example.org/u2", outlet: "Fixture B", fp: fp("b"), geo: { ...AREA } },
  { title: "FIXTURE drone strike on Bandar Abbas port", kind: "drone", date: day, link: "https://example.org/u3", outlet: "Fixture C", fp: fp("c"), geo: { n: "Bandar Abbas", la: 27.18, lo: 56.27, p: "approx" } },
].concat((d.items || []).map((i) => i.geo && i.geo.n === "Strait of Hormuz" ? { ...i, geo: { ...i.geo, p: "area", b: "area", r: 100 } } : i));
// the older reports (loaded for a long period) as the same refresh writes them
const rawO = await readFile("data/live/conflicts/" + ID + ".older.js", "utf8").catch(() => ""), atO = rawO.indexOf("={");
const dO = atO > 0 ? JSON.parse(rawO.slice(atO + 1).replace(/;\s*$/, "")) : null;
if (dO) dO.items = (dO.items || []).map((i) => i.geo && i.geo.n === "Strait of Hormuz" ? { ...i, geo: { ...i.geo, p: "area", b: "area", r: 100 } } : i);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 900 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.route(new RegExp("data/live/conflicts/" + ID + "\\.js"), (r) => r.fulfill({ contentType: "text/javascript", body: raw.slice(0, at + 1) + JSON.stringify(d) + ";" }));
if (dO) await ctx.route(new RegExp("data/live/conflicts/" + ID + "\\.older\\.js"), (r) => r.fulfill({ contentType: "text/javascript", body: rawO.slice(0, atO + 1) + JSON.stringify(dO) + ";" }));
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("asap-period", JSON.stringify({ p: "all" })); localStorage.setItem("osap-sym", "0"); } catch (e) {} });
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#ir/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.OSAP_CONFLICT_TABS && window.OSAP_CONFLICTS, null, { timeout: 60000 });
await p.waitForTimeout(1500);
await p.evaluate((id) => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); window.OSAP_CONFLICT_TABS.open(id, "ir"); }, ID);
await p.waitForFunction(() => document.querySelector("#cf-list ol.cfl"), null, { timeout: 60000 });
await p.evaluate(() => { const s = document.querySelector('#cf-rail select[data-cff="days"]'); if (!s) return; const o = [...s.options].pop(); s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); });
await p.waitForTimeout(1000);
await p.evaluate((pt) => { window.__asapMap.setView(pt, 7); }, PT);
await p.waitForTimeout(800);

// what is on the map: report markers (pins, symbols, count badges) at the strait point, and the shaded unlocated areas
const m = await p.evaluate((pt) => {
  const map = window.__asapMap, L = window.L, out = { pinsAtPoint: 0, townPin: false, areas: [] };
  const near = (ll, la, lo) => Math.abs(ll.lat - la) < 0.02 && Math.abs(ll.lng - lo) < 0.02;
  map.eachLayer((l) => {
    const pane = l.options && l.options.pane;
    if (l instanceof L.Circle && l.options.className === "cfunloc") { out.areas.push({ r: l.getRadius(), pane, tip: l.getTooltip() ? String(l.getTooltip().getContent()) : "" }); return; }
    if ((pane === "cfpane" || pane === "cfrep") && l.getLatLng && !(l instanceof L.Circle)) {
      const ll = l.getLatLng(); if (near(ll, pt[0], pt[1])) { out.pinsAtPoint++; out.what = (out.what || []).concat([pane + " " + (l.options.title || "")]); } if (near(ll, 27.18, 56.27)) out.townPin = true;
    }
  });
  return out;
}, PT);
ok(m.pinsAtPoint === 0, "no report pin or badge sits on the generic strait point (" + m.pinsAtPoint + " " + JSON.stringify(m.what || []) + ")");
ok(m.areas.length === 1 && m.areas[0].r === 100000 && m.areas[0].pane === "cfarea", "the strait reports are one shaded 100 km area " + JSON.stringify(m.areas));
const nArea = await p.evaluate(() => { const map = window.__asapMap; let n = 0; map.eachLayer((l) => { if (l.options && l.options.className === "cfunloc") n = l._n || 0; }); return n; });
ok(nArea >= 2 && m.areas[0] && new RegExp("Strait of Hormuz: " + nArea + " reports with no position \\(unlocated\\)").test(m.areas[0].tip), "its label gives the count of reports and says unlocated (" + (m.areas[0] && m.areas[0].tip) + ")");
ok(m.townPin, "a report placed at a town (Bandar Abbas) is still a pin");
const pop = await p.evaluate(() => { let h = ""; window.__asapMap.eachLayer((l) => { if (l instanceof window.L.Circle && l.options.className === "cfunloc") { l.openPopup(); h = document.querySelector(".leaflet-popup-content").innerHTML; } }); return h; });
ok(/unlocated report/.test(pop) && /not paired with satellite heat or imagery by position/.test(pop) && /FIXTURE IRGC seizes tanker/.test(pop), "its popup lists the reports and says they are unlocated and not paired by position");
const legend = await p.evaluate(() => { const e = document.querySelector('[data-lg="cf"]'); return e ? e.textContent : ""; });
ok(new RegExp("Unlocated \\(" + nArea + "\\)").test(legend), "the legend has an Unlocated row with the count (" + legend.slice(legend.indexOf("Unlocated"), legend.indexOf("Unlocated") + 40) + ")");
const li = await p.evaluate(() => { const e = [...document.querySelectorAll("#cf-list li")].find((x) => /FIXTURE IRGC seizes tanker/.test(x.textContent)); return e ? e.textContent : ""; });
ok(/unlocated, shown as the whole area, not a point/.test(li), "the report list says the report is unlocated");
if (OUT) await p.screenshot({ path: OUT + "/unlocated.png" });
ok(!errors.length, "no page errors " + JSON.stringify(errors.slice(0, 3)));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
