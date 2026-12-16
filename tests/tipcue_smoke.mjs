// Headless check of tip and cue in the owner's aircraft gone-quiet pop-up (rules tipcue-v1, assets/osap-tipcue.js): the section
// is closed until opened and asks nothing; opened, it shows the hourly job's result for that flag (fixture tipcue.json, as on the
// live-tipcue branch): the pass while dark, usable, the caveats and "Last proved able to fire on"; "Open in Satellite
// before/after" opens that window on the pass day; "Check now" runs the same rules in the browser against the catalogs (stubbed
// here with the planted case's recorded answers) and sends no id or call sign; a planted case that did not fire hides the job's
// result. Desktop and phone. Run from the repo root: node tests/tipcue_smoke.mjs (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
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

const FX = JSON.parse(await readFile(join(root, "tools/tipcue_planted.json"), "utf8"));
const AIR = FX.cases[0];
// the planted aircraft, shown as a live flag: the same event the job's result is keyed by
const DARK = { schema: "osap-airdark/1", rules: "airdark-v3", built: new Date().toISOString(), boxes: [{ id: "gulf", name: "Persian Gulf, Iraq and Iran", bbox: [43, 23, 63, 38] }],
  thresholds: {}, reasons: ["transponder switched off"], sources: [{ id: "lol", name: "adsb.lol", site: "https://adsb.lol/", licence: "ODbL", nc: false }], watching: 1,
  events: [{ ...AIR.ev, type: "A320", t: AIR.ev.last_t + 900, box: "gulf", field_nm: 60, misses: 3, dr: [25.8, 51.5], trail: [], src: 0 }], cells: [] };
const req = (await import("node:module")).createRequire(import.meta.url);
const LIB = req(join(root, "assets/osap-tipcue-lib.js"));
const cue = LIB.cue(LIB.target("air", AIR.ev, FX.now), AIR.answers, FX.now);
const TIPCUE_OK = { schema: "osap-tipcue/1", rules: "tipcue-v1", built: new Date().toISOString(), proof: { ok: true, at: "2026-12-16T13:37:00.000Z", cases: [] }, counts: {}, cues: [cue] };
const TIPCUE_RED = { ...TIPCUE_OK, proof: { ok: false, at: "2026-12-16T14:37:00.000Z", cases: [] } };
let TIPCUE = TIPCUE_OK, asked = [];
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [];
  await ctx.route(/live-air\/dark\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(DARK) }));
  await ctx.route(/live-air\/dark-proof\.json/, (r) => r.fulfill({ status: 404, body: "" }));
  await ctx.route(/live-tipcue\/tipcue\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(TIPCUE) }));
  // the catalogs: answered with the planted case's recorded answers; every ask is kept to check what left the browser
  await ctx.route(/earth-search\.aws\.element84\.com|planetarycomputer\.microsoft\.com\/api\/stac|api\.daac\.asf\.alaska\.edu/, (r) => {
    const u = r.request().url(); asked.push(u + " " + (r.request().postData() || ""));
    const src = /earth-search/.test(u) ? "s2" : /planetary/.test(u) ? "ls" : "s1";
    r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(AIR.answers.during[src] || { features: [] }) });
  });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)(?!earth-search|planetarycomputer|api\.daac)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-airdark", JSON.stringify({ on: true })); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_AIRDARK && window.OSAP_TIPCUE && document.getElementById("ml-airdark"), null, { timeout: 60000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  await p.evaluate(() => window.OSAP_ATAK.overlays("overlays")); await p.waitForTimeout(1000);
  await p.evaluate(() => document.querySelector('#ad-list [data-adhex="a00001"]').click()); await p.waitForTimeout(800);
  return { ctx, p, errors };
}
const sect = (p) => p.evaluate(() => { const d = document.querySelector(".leaflet-popup details.tcx, #rv-pkg details.tcx"); return d ? { open: d.open, text: d.textContent.replace(/\s+/g, " ") } : null; });
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  TIPCUE = TIPCUE_OK; asked = [];
  const { ctx, p, errors } = await open(opts);
  let s = await sect(p);
  ok(s && !s.open && /Satellite passes while dark/.test(s.text) && asked.length === 0, name + ": the section is in the pop-up, closed, and has asked no catalog");
  await p.evaluate(() => { const d = document.querySelector(".leaflet-popup details.tcx, #rv-pkg details.tcx"); d.open = true; }); await p.waitForTimeout(900);
  s = await sect(p);
  ok(/Checked by the hourly job/.test(s.text) && /A usable pass saw the area while it was dark/.test(s.text) && /Sentinel-2B/.test(s.text) && /Saw 100% of the area/.test(s.text) && /usable/.test(s.text), name + ": the job's result: " + s.text.slice(0, 200));
  ok(/not a finding/.test(s.text) && /Radar \(Sentinel-1\) is not offered for aircraft/.test(s.text) && /Last proved able to fire on/.test(s.text) && /tipcue-v1/.test(s.text), name + ": caveats, planted-case line and rules");
  if (name === "phone") {
    const b = await p.evaluate(() => { const e = document.querySelector("details.tcx [data-tccheck]"), r = e.getBoundingClientRect(); return { h: r.height, inside: r.right <= innerWidth + 1 }; });
    ok(b.h >= 44 && b.inside, "phone: Check now is tappable and inside the screen " + JSON.stringify(b));
  }
  await p.evaluate(() => document.querySelector("details.tcx [data-tccheck]").click()); await p.waitForTimeout(1500);
  s = await sect(p);
  ok(/Checked now in this browser/.test(s.text) && /Sentinel-2B/.test(s.text) && asked.length >= 2, name + ": Check now runs the rules here (" + asked.length + " catalog asks)");
  ok(asked.every((u) => !/a00001|PLANTED/i.test(u)), name + ": no id or call sign left the browser");
  if (OUT) await p.screenshot({ path: OUT + "/tipcue-" + name + "-section.png" });
  await p.evaluate(() => document.querySelector("details.tcx [data-tcopen]").click()); await p.waitForTimeout(900);
  ok(await p.evaluate(() => window.OSAP_SAT && window.OSAP_SAT.isOpen()), name + ": Open in Satellite before/after opens that window");
  if (OUT) await p.screenshot({ path: OUT + "/tipcue-" + name + ".png" });
  ok(errors.length === 0, name + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  TIPCUE = TIPCUE_RED;
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } });
  await p.evaluate(() => { const d = document.querySelector(".leaflet-popup details.tcx, #rv-pkg details.tcx"); d.open = true; }); await p.waitForTimeout(900);
  const s = await sect(p);
  ok(/planted case did not fire/.test(s.text) && !/Checked by the hourly job/.test(s.text), "a planted case that did not fire hides the job's result");
  ok(errors.length === 0, "red proof: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
