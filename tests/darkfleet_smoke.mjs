// Headless check of the Dark fleet register (owner only; assets/osap-darkfleet.js, netlify/functions/osap-darkfleet.mjs run
// for real behind a route with an in-memory store). As the owner: the register shows under Aircraft gone quiet, a gone-quiet
// pop-up offers "Add to Dark fleet", which needs a reason, then copies the flag in with its proposed grade; the entry opens,
// takes the owner's own grade with a reason; a watched aircraft flagged again shows as an alert with Attach. As anyone else
// (the function answers 404): no register, no Add button, no errors.
// Run from the repo root: node tests/darkfleet_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import fn, { useStore, useWho } from "../netlify/functions/osap-darkfleet.mjs";
import { memoryStore } from "./codes_store.mjs";
const OUT = process.env.OUT || "";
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
const nowS = Math.round(Date.now() / 1000);
const ev = (hex, cs, last, grade) => ({ k: "quiet", hex, cs, type: "B738", lat: 32.0, lon: 52.5, alt: 30000, gs: 420, trk: 90, sqk: "1000", last_t: last, t: last + 600, box: "gulf", field_nm: 80, misses: 4, dr: [32.0, 55.4],
  trail: [[last - 1200, 32, 51.5, 30000], [last - 600, 32, 52, 30000], [last, 32, 52.5, 30000]], src: 0,
  assess: { v: "airdark-assess-v1", status: "proposed", grade, quiet_min: 25, extras: [], tests: { cov: ["pass", "4 heard"], still: ["pass", "silent"] }, area: { kind: "fan", poly: [[32, 52.5], [33, 55], [31, 55]], radius_nm: 180, deg: 30, k: 1.05 } } });
const DARK = { schema: "osap-airdark/1", rules: "airdark-v2", built: new Date((nowS - 60) * 1000).toISOString(),
  boxes: [{ id: "gulf", name: "Persian Gulf, Iraq and Iran", bbox: [43, 23, 63, 38] }], thresholds: {}, reasons: ["transponder switched off"],
  sources: [{ id: "fi", name: "adsb.fi", site: "https://adsb.fi/", licence: "adsb.fi open data terms", nc: true }], watching: 1,
  events: [ev("73a001", "IRA123", nowS - 1500, "High")], cells: [] };
const store = memoryStore();
useStore(() => store, "");
async function open(owner, dark) {
  useWho(async () => (owner ? { id: "u-owner", email: "o@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } } : { id: "u-other", app_metadata: { roles: ["full"] } }));
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1360, height: 860 } });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  const errors = []; let api = 0;
  await ctx.route(/live-air\/dark\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(dark) }));
  await ctx.route(/\/api\/osap-darkfleet/, async (r) => {
    api++;
    const q = r.request(), res = await fn(new Request(q.url().replace(/^http:\/\/127\.0\.0\.1:\d+/, "https://osap.test"), { method: q.method(), headers: { authorization: "Bearer t" }, body: q.method() === "POST" ? q.postData() : undefined }));
    r.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
  });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => {
    try { localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-airdark", JSON.stringify({ on: true })); } catch (e) {}
    // signed in, as far as the page is concerned: the function decides who it is
    let t; Object.defineProperty(window, "OSAP_TIER", { configurable: true, get() { return t; }, set(v) { t = v; if (v) v.token = () => Promise.resolve("t"); } });
  });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_AIRDARK && window.OSAP_DARKFLEET && document.getElementById("ml-airdark") && window.OSAP_AIRDARK.data(), null, { timeout: 60000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  await p.evaluate(() => window.OSAP_ATAK.overlays("overlays")); await p.waitForTimeout(800);
  return { ctx, p, errors, calls: () => api };
}
const popText = (p) => p.evaluate(() => { const e = document.querySelector(".leaflet-popup .adpop, #rv-pkg .adpop"); return e ? e.textContent.replace(/\s+/g, " ") : ""; });
async function openPop(p, hex) { await p.evaluate((h) => document.querySelector('#ad-list [data-adhex="' + h + '"]').click(), hex); await p.waitForTimeout(700); }

// someone else: the function says 404, so nothing shows
{
  const { ctx, p, errors, calls } = await open(false, DARK);
  ok(calls() >= 1 && !(await p.evaluate(() => window.OSAP_DARKFLEET.ready())) && !(await p.$("#ml-darkfleet")), "another account: register asked, answered 404, nothing shown");
  await openPop(p, "73a001");
  ok(!/Dark fleet/.test(await popText(p)), "another account: no Add to Dark fleet on the pop-up");
  ok(errors.length === 0, "another account: no page errors " + errors.join(" | "));
  await ctx.close();
}
// the owner
{
  const { ctx, p, errors } = await open(true, DARK);
  ok(await p.evaluate(() => window.OSAP_DARKFLEET.ready() && /Dark fleet/.test(document.getElementById("ml-darkfleet").textContent) && /0 watching/.test(document.getElementById("ml-darkfleet").textContent)), "owner: empty register shown under Aircraft gone quiet");
  await openPop(p, "73a001");
  ok(/Add to Dark fleet/.test(await popText(p)), "owner: pop-up offers Add to Dark fleet");
  await p.evaluate(() => document.querySelector(".adpop [data-dfform=add] [data-dfdo]").click()); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.querySelector(".adpop [data-dfreason]").getAttribute("aria-invalid") === "true") && store.m.size === 0, "Add without a reason: asks for one, nothing written");
  await p.fill(".adpop [data-dfreason]", "High proposal, silent in covered airspace");
  await p.evaluate(() => document.querySelector(".adpop [data-dfform=add] [data-dfdo]").click()); await p.waitForTimeout(900);
  const rec = JSON.parse(store.m.get("r/air:73a001").body);
  ok(rec.status === "watching" && rec.events.length === 1 && rec.events[0].proposed.grade === "High" && rec.last.reason === "High proposal, silent in covered airspace" && rec.events[0].source.file === "live-air/dark.json", "added: entry stored with the flag, its proposed grade, the reason and where it came from");
  ok(await p.evaluate(() => /1 watching/.test(document.getElementById("ml-darkfleet").textContent) && /proposed High/.test(document.getElementById("ml-darkfleet").textContent)), "register lists it: 1 watching, proposed High");
  await p.evaluate(() => document.querySelector("#ml-darkfleet [data-dfopen]").click()); await p.waitForTimeout(300);
  await p.selectOption("#ml-darkfleet [data-dfgrade]", "Moderate");
  await p.fill("#ml-darkfleet [data-dfform=judge] [data-dfreason]", "GPS map thin there");
  await p.evaluate(() => document.querySelector("#ml-darkfleet [data-dfform=judge] [data-dfdo]").click()); await p.waitForTimeout(900);
  const rec2 = JSON.parse(store.m.get("r/air:73a001").body);
  ok(rec2.events[0].judged.grade === "Moderate" && rec2.events[0].proposed.grade === "High" && rec2.version === 2, "owner's grade saved apart from the proposal");
  ok(await p.evaluate(() => /your grade Moderate/.test(document.getElementById("ml-darkfleet").textContent)), "register shows your grade");
  if (OUT) await p.screenshot({ path: OUT + "/darkfleet-owner.png" });
  ok(errors.length === 0, "owner: no page errors " + errors.join(" | "));
  await ctx.close();
}
// the owner, the next day: the same aircraft flagged again -> alert with Attach
{
  const later = { ...DARK, events: [ev("73a001", "IRA123", nowS - 900, "Moderate")] };
  const { ctx, p, errors } = await open(true, later);
  ok(await p.evaluate(() => /Watched aircraft gone quiet again/.test(document.getElementById("ml-darkfleet").textContent)), "watched aircraft flagged again: alert shown");
  ok(JSON.parse(store.m.get("r/air:73a001").body).events.length === 1, "nothing attached by itself");
  await p.fill("#ml-darkfleet .dfalert [data-dfreason]", "same pattern again");
  await p.evaluate(() => document.querySelector("#ml-darkfleet .dfalert [data-dfdo]").click()); await p.waitForTimeout(900);
  ok(JSON.parse(store.m.get("r/air:73a001").body).events.length === 2 && !(await p.evaluate(() => /gone quiet again/.test(document.getElementById("ml-darkfleet").textContent))), "Attach with a reason: second event in the entry, alert gone");
  if (OUT) await p.screenshot({ path: OUT + "/darkfleet-alert.png" });
  ok(errors.length === 0, "next day: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
