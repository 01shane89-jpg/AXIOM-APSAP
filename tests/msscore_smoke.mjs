// Headless check of multi-sensor agreement (assets/osap-msscore.js, rules msscore-v1, owner only). The sealed file
// /locked/live-msscore/msscore.json is replaced by a made-up file built here (stand-in ids; one label and one reason carry
// markup); every other outside host is blocked.
//   - A closed "Sensors that agree" section sits under Aircraft gone quiet; opening it lists the events with a sensor agreeing,
//     against or an image to read (counts, no probability), and says how many others were all clear.
//   - A row opens to one line per sensor, the base marked not counted, and the Dark fleet button gets the event and its source.
//   - Markup in a label or a reason is text.
//   - Pop-up lines: OSAP_MSSCORE.lineFor gives the lines for an aircraft (hex + last_t), a quiet ship (mmsi + last) and a ship heard
//     again (from[2]); "" for an event not in the file.
//   - Planted case failed: no events are shown and the section says why.
//   - Not the owner (the app file is a 404): no section, no errors.
// Run from the repo root: node tests/msscore_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".css": "text/css" };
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
const now = Math.floor(Date.now() / 1000), t0 = now - 7200, iso = (s) => new Date(s * 1000).toISOString();
const L = (s, v, why) => ({ s, v, why });
const events = [
  { key: "air:a00091@" + t0, kind: "air", id: "a00091", label: "<img src=x onerror=alert(1)>", t: t0, t1: null, grade: "High", la: 25, lo: 55,
    lines: [L("rx", "agree", "proposed grade High"), L("gps", "clear", "no GPS interference"), L("idt", "agree", "cs_change <b>x</b>"), L("sat", "to_read", "1 usable pass"), L("radar", "no_look", "aircraft: no radar check"), L("key", "agree", "on the answer key")],
    agree: 2, against: 0, to_read: 1, looked: 4 },
  { key: "sea:299999401@" + t0, kind: "sea", id: "299999401", imo: "9999993", label: "STAND-IN SHIP", t: t0, t1: null, grade: "Low", la: 26.5, lo: 56.4,
    lines: [L("rx", "agree", "proposed grade Low"), L("gps", "no_look", ""), L("idt", "clear", ""), L("sat", "clear", ""), L("radar", "against", "x"), L("key", "clear", "")],
    agree: 0, against: 1, to_read: 0, looked: 4 },
  { key: "sea:299999402@" + (t0 - 3600), kind: "sea", id: "299999402", label: "STAND-IN BACK", t: t0 - 3600, t1: t0, grade: null, la: 1, lo: 1,
    lines: [L("rx", "no_look", ""), L("gps", "no_look", ""), L("idt", "agree", "id_change"), L("sat", "no_look", ""), L("radar", "no_look", ""), L("key", "clear", "")],
    agree: 1, against: 0, to_read: 0, looked: 2 },
  { key: "sea:299999403@" + t0, kind: "sea", id: "299999403", label: "ALL CLEAR", t: t0, t1: null, grade: "Low", la: 2, lo: 2,
    lines: [L("rx", "agree", ""), L("gps", "no_look", ""), L("idt", "clear", ""), L("sat", "clear", ""), L("radar", "no_look", ""), L("key", "clear", "")],
    agree: 0, against: 0, to_read: 0, looked: 3 },
];
const file = (proofOk) => JSON.stringify({ schema: "osap-msscore/1", rules: "msscore-v1", built: new Date().toISOString(),
  names: { rx: "Receivers that lost it", gps: "GPS interference cells", idt: "Identity tricks", sat: "Satellite passes (tip and cue)", radar: "Radar ships (Sentinel-1)", key: "Answer key" },
  inputs: { air: { ok: true }, sea: { ok: true }, s1: { ok: false } }, proof: { ok: proofOk },
  counts: { events: 4, agree_1: 2, agree_2: 1, agree_3: 0, against: 1 }, events: proofOk ? events : [],
  note: "Each line is what one sensor says about the same silence. Counts are laid out, not a probability." });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function page(opts, serve) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base + "locked/live-msscore/msscore.json")) return serve === "notowner" ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ status: 200, contentType: "application/json", body: file(serve !== "proofbad") });
    if (serve === "notowner" && /\/assets\/osap-msscore\.js/.test(u)) return r.fulfill({ status: 404, body: "" });
    if (u.startsWith(base)) return r.continue();
    return r.abort();
  });
  const p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(String(e.message || e)));
  p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && document.getElementById("ml-panel"), null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errs };
}
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const { ctx, p, errs } = await page(opts, true);
  await p.waitForFunction(() => document.querySelector("#ml-airdark #ml-msscore") && window.OSAP_MSSCORE.data(), null, { timeout: 30000 }).catch(() => {});
  ok(await p.evaluate(() => { const d = document.querySelector("#ml-airdark #ml-msscore"); return !!d && !d.open; }), name + ": a closed section under Aircraft gone quiet");
  // a stand-in Dark fleet button that records what it was given
  await p.evaluate(() => { window.__df = []; window.OSAP_DARKFLEET = Object.assign(window.OSAP_DARKFLEET || {}, { popButton: function (e, k, o) { window.__df.push([e, k, o]); return '<p class="dfpop">DF</p>'; } }); });
  await p.evaluate(() => { if (window.OSAP_RADARHUB) window.OSAP_RADARHUB.open(); document.querySelector("#ml-msscore summary").scrollIntoView({ block: "center" }); }); await p.waitForTimeout(500);
  await p.click("#ml-msscore summary"); await p.waitForTimeout(600);
  const txt = await p.evaluate(() => document.getElementById("ms-body").textContent.replace(/\s+/g, " "));
  ok(/2 with at least one other sensor agreeing/.test(txt) && /STAND-IN SHIP/.test(txt) && /STAND-IN BACK/.test(txt) && !/ALL CLEAR/.test(txt) && /1 more flagged events where every other sensor was clear/.test(txt) && /not a probability/.test(txt) && /Input missing/.test(txt), name + ": events with a sensor agreeing or against listed, the all-clear one counted, missing input named");
  ok(await p.evaluate(() => [...document.querySelectorAll("#ms-list .msbtn")].map((b) => b.textContent).join("|").indexOf("2 agree, 0 against, of 4") >= 0), name + ": each row shows its counts");
  ok(await p.evaluate(() => !document.querySelector("#ms-body img")), name + ": markup in a label is text");
  await p.click("#ms-list .msbtn"); await p.waitForTimeout(300);
  const open1 = await p.evaluate(() => ({ t: document.querySelector("#ms-list .msbody").textContent, b: !!document.querySelector("#ms-list .msbody b b"), df: window.__df.slice(-1)[0], exp: document.querySelector("#ms-list .msbtn").getAttribute("aria-expanded") }));
  ok(/the base, not counted/.test(open1.t) && /image to read/.test(open1.t) && /did not look/.test(open1.t) && /Identity tricks/.test(open1.t) && !open1.b && open1.exp === "true", name + ": a row opens to one line per sensor, base not counted, markup in a reason is text");
  ok(open1.df && open1.df[1] === "air" && open1.df[0].hex === "a00091" && open1.df[0].last_t === t0 && open1.df[2].src.file === "live-msscore/msscore.json", name + ": the Dark fleet button gets the event and this file as its source");
  if (name === "phone") {
    ok(await p.evaluate(() => document.querySelector("#ml-msscore summary").getBoundingClientRect().height >= 44 && document.querySelector("#ms-list .msbtn").getBoundingClientRect().height >= 44), "phone: the heading and rows are 44 px targets");
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: nothing scrolls sideways");
  }
  if (OUT) { await p.evaluate(() => document.querySelector("#ml-msscore").scrollIntoView({ block: "start" })); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/msscore-${name}.png` }); }
  const lines = await p.evaluate(([t0, iso0, iso1]) => [window.OSAP_MSSCORE.lineFor("air", { hex: "a00091", last_t: t0 }), window.OSAP_MSSCORE.lineFor("sea", { mmsi: "299999401", last: iso0 }),
    window.OSAP_MSSCORE.lineFor("sea", { k: "reappeared", mmsi: "299999402", from: [1, 1, iso1] }), window.OSAP_MSSCORE.lineFor("sea", { mmsi: "299999499", last: iso0 })], [t0, iso(t0), iso(t0 - 3600)]);
  ok(/Other sensors/.test(lines[0]) && /2 of 4 sensors that looked agree/.test(lines[0]) && /0 of 4 sensors that looked agree, 1 against/.test(lines[1]) && /1 of 2/.test(lines[2]) && lines[3] === "", name + ": pop-up lines for an aircraft, a quiet ship and a ship heard again; none for others");
  ok(errs.length === 0, name + ": no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // planted case failed
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "proofbad");
  await p.waitForFunction(() => document.querySelector("#ml-msscore") && window.OSAP_MSSCORE.data(), null, { timeout: 30000 });
  await p.evaluate(() => { const d = document.querySelector("#ml-msscore"); d.open = true; }); await p.waitForTimeout(600);
  const t = await p.evaluate(() => document.getElementById("ms-body").textContent);
  ok(/planted case did not fire/.test(t) && !/STAND-IN/.test(t), "planted case failed: no events and the section says why");
  ok(await p.evaluate(() => window.OSAP_MSSCORE.lineFor("air", { hex: "a00091", last_t: 1 }) === ""), "planted case failed: no pop-up lines");
  ok(errs.length === 0, "planted case failed: no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // not the owner
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "notowner");
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !window.OSAP_MSSCORE && !document.getElementById("ml-msscore")), "not the owner: no section");
  ok(errs.length === 0, "not the owner: no page errors " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
