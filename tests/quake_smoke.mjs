// Headless check of Overlays > Earthquakes (assets/osap-quake.js): the section sits after Land, sea and night lights, all off, and
// asks for nothing until switched on; shaking (a fixture of shake.json, as on the live-shake branch) draws strongest last with its
// epicenters, the period choice filters it, the pop-up tells land from sea and carries the caveat and version; plate boundaries draw
// with teeth, faults from zoom 4 and tappable from 7; the rows survive another tab and a reload; a failed file is said; the legend
// explains it; the pop-up and the rows fit a phone.
// Run from the repo root: node tests/quake_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(process.cwd(), path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const NOW = Date.now(), box = (la, lo, r) => [[lo - r, la - r], [lo + r, la - r], [lo + r, la + r], [lo - r, la + r], [lo - r, la - r]];
const ev = (id, mag, la, lo, days, land, max, ms, o = {}) => ({ id, mag, place: "Test place " + id, t: new Date(NOW - days * 864e5).toISOString(), dep: 10, la, lo, url: "https://earthquake.usgs.gov/earthquakes/eventpage/" + id, alert: "yellow", tsu: 0, rev: "reviewed", upd: 1,
  sm: { v: 4, code: "us:" + id + ":1", at: new Date(NOW - 36e5).toISOString(), review: "automatic", land, max }, bands: ms.map((m, i) => ({ m, r: [box(la, lo, 1.2 - i * 0.25)] })), ...o });
const FIX = { schema: "osap-shake/1", rules: "shake-v1", built: new Date(NOW - 5 * 60e3).toISOString(), days: 30, minMag: 5, src: {}, counts: {}, missed: ["x"],
  events: [ev("main", 6.8, 10, 125, 2, 7.6, 7.9, [4, 5, 6, 7, 8]), ev("after", 5.2, 10.3, 125.2, 1.5, 4.2, 4.4, [4]), ev("sea", 5.9, -30, 100, 20, null, 6.1, [4, 5, 6], { alert: null, place: '<img src=x onerror="window.bad=1">' })] };

async function open(opts, mode = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  const errors = [], got = [];
  ctx.on("request", (r) => { const m = /(shake|plates|faults)\.json/.exec(r.url()); if (m) got.push(m[1]); });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/live-shake\/shake\.json/, (r) => (mode.down ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(FIX) })));
  if (mode.down) await ctx.route(/data\/quake\//, (r) => r.fulfill({ status: 402, body: "" }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  return { ctx, p, errors, got };
}
async function load(p) {
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_QUAKE && document.querySelector("#ml-panel #ml-quake"), null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
}
const tick = (p, k, on) => p.evaluate(([k, on]) => { const i = document.querySelector('#ml-panel input[data-eq="' + k + '"]'); i.checked = on; i.dispatchEvent(new Event("change", { bubbles: true })); }, [k, on]);
const eqs = (p, g) => p.evaluate((g) => window.OSAP_QUAKE.layers()[g].getLayers().map((l) => l.eq || ""), g);
const view = (p, la, lo, z) => p.evaluate(([la, lo, z]) => { window.__asapMap.setView([la, lo], z, { animate: false }); }, [la, lo, z]);
const popOf = (p, g, k) => p.evaluate(([g, k]) => { const l = window.OSAP_QUAKE.layers()[g].getLayers().find((x) => x.eq === k); if (!l) return ""; const c = l.getPopup().getContent(); return (typeof c === "function" ? c(l) : c).replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " "); }, [g, k]);
const st = (p, k) => p.evaluate((k) => { const e = document.getElementById("eq-st-" + k); return e.hidden ? "" : e.textContent; }, k);

async function desktop() {
  const { ctx, p, errors, got } = await open({ viewport: { width: 1360, height: 860 } });
  await load(p);
  ok((await p.evaluate(() => [...document.querySelectorAll("#ml-quake input[data-eq]")].map((i) => i.dataset.eq + (i.checked ? "+" : "")).join())) === "shake,plates,faults", "three rows, all off");
  ok(await p.evaluate(() => { const s = document.getElementById("ml-sat") || document.getElementById("ml-ref"); return s.nextElementSibling.id === "ml-quake"; }), "the section sits after Satellite imagery");
  ok(got.length === 0, "nothing is fetched while off");
  await view(p, 10, 125, 6); await tick(p, "shake", true); await p.waitForTimeout(1200);
  const b = await eqs(p, "shake");
  ok(b.length === 9 && b.map((x) => +x.split(":")[1]).every((m, i, a) => !i || m >= a[i - 1]) && b.indexOf("after:4") < b.indexOf("main:5"), "areas drawn weakest first over all earthquakes, so an aftershock never hides the main shock: " + b.join(" "));
  ok((await eqs(p, "dots")).length === 3, "an epicenter for each");
  let s = await st(p, "shake");
  ok(/3 earthquakes/.test(s) && /1 could not be read last time/.test(s) && /Strongest on land:VIII severe M6\.8 Test place main/.test(s) && !/<|Test place sea/.test(s), "status: count, the missed one, strongest on land first: " + s);
  const pop = await popOf(p, "dots", "dot:main");
  ok(/Strongest on land: VIII severe \(7\.6\)/.test(pop) && /not a damage report/.test(pop) && /ShakeMap version 4, automatic/.test(pop) && /rules shake-v1/.test(pop) && /PAGER impact alert yellow/.test(pop), "pop-up: strongest on land, caveat, version, rules, alert");
  const sea = await popOf(p, "dots", "dot:sea");
  ok(/no land in USGS's map/.test(sea) && /Strongest anywhere, at sea: VI strong \(6\.1\)/.test(sea), "pop-up: shaking at sea is told apart from land");
  await p.evaluate(() => window.OSAP_QUAKE.show("sea")); await p.waitForTimeout(800);
  ok(await p.evaluate(() => !window.bad && window.__asapMap.getBounds().contains([-30, 100])), "Show goes to the earthquake; a place name is never run as code");
  await p.evaluate(() => { const s = document.getElementById("eq-days"); s.value = "7"; s.dispatchEvent(new Event("change", { bubbles: true })); }); await p.waitForTimeout(200);
  ok((await eqs(p, "dots")).join() === "dot:main,dot:after", "Last 7 days leaves the older one out");
  await view(p, 9, 126, 6); await tick(p, "plates", true); await p.waitForTimeout(1200);
  ok((await eqs(p, "plates")).includes("plates:push") && (await eqs(p, "taps")).some((x) => /^teeth:\d\d/.test(x)), "plate boundaries draw, trenches with teeth");
  await tick(p, "faults", true); await p.waitForTimeout(1500);
  ok((await eqs(p, "faults")).filter(Boolean).length >= 3 && !(await eqs(p, "taps")).includes("tap:faults"), "faults draw by kind; at zoom 6 they cannot be tapped yet");
  await view(p, 9, 126, 8); await p.waitForTimeout(700);
  ok((await eqs(p, "taps")).includes("tap:faults"), "from zoom 7 a fault can be tapped");
  ok(/fault|Moves|movement/i.test(await popOf(p, "taps", "tap:faults")) && /CC BY-SA 4\.0/.test(await popOf(p, "taps", "tap:faults")), "fault pop-up names the kind, source and licence");
  // the credit line is what saved and shared map pictures copy (assets/osap-mapshot.js): the licences ask for it there
  const cred = () => p.evaluate(() => Object.entries(window.__asapMap.attributionControl._attributions).filter((x) => x[1] > 0).map((x) => x[0]).join(" "));
  ok(/GEM Global Active Faults/.test(await cred()) && /licenses\/by-sa\/4\.0/.test(await cred()) && /Ahlenius, Nordpil/.test(await cred()) && /USGS ShakeMap/.test(await cred()), "the map's credit line names each source and links its licence");
  ok(/goes under the|Between the/.test(await popOf(p, "taps", "tap:plates")), "plate pop-up names the plates");
  await view(p, 9, 126, 3); await p.waitForTimeout(500);
  ok((await eqs(p, "faults")).length === 0 && /Zoom in/.test(await st(p, "faults")), "zoomed out, faults are off and the row says zoom in");
  ok(await p.evaluate(() => /Ground shaking \(USGS\)/.test(document.body.textContent) && /Teeth: a trench/.test(document.body.textContent)), "the legend explains the colors and the teeth");
  await p.evaluate(() => { const b = document.querySelector('[data-view="news"]') || document.querySelector('[data-view="timeline"]'); b.click(); }); await p.waitForTimeout(800);
  ok((await p.evaluate(() => document.querySelectorAll("#ml-quake input[data-eq]:checked").length)) === 3, "the rows stay on when another tab opens");
  await load(p);
  ok((await p.evaluate(() => document.querySelectorAll("#ml-quake input[data-eq]:checked").length)) === 3 && (await eqs(p, "dots")).length === 2, "and after a reload, with the chosen period");
  for (const k of ["shake", "plates", "faults"]) await tick(p, k, false);
  ok(!/GEM|Nordpil|ShakeMap/.test(await cred()), "switched off, their credits leave the line");
  ok(await p.evaluate(() => Object.values(window.OSAP_QUAKE.layers()).every((g) => !window.__asapMap.hasLayer(g))), "switching off takes everything off the map");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
async function down() {
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } }, { down: true });
  await load(p); await tick(p, "shake", true); await tick(p, "faults", true); await p.waitForTimeout(1200);
  ok(/Could not load the file \(not published yet\)/.test(await st(p, "shake")) && /your plan does not include it/.test(await st(p, "faults")), "a missing file and a plan without the file are both said, not left loading");
  ok(errors.length === 0, "down: no page errors " + errors.join(" | "));
  await ctx.close();
}
async function phone() {
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await load(p);
  await p.evaluate(() => window.OSAP_ATAK.overlays("overlays")); await p.waitForTimeout(500);
  await tick(p, "shake", true); await p.waitForTimeout(1000);
  await p.evaluate(() => document.getElementById("ml-quake").scrollIntoView()); await p.waitForTimeout(300);
  if (OUT) await p.screenshot({ path: OUT + "/quake-phone-panel.png" });
  ok(await p.evaluate(() => { const b = document.querySelector("#ml-quake .eqgo"), r = b.getBoundingClientRect(); return r.width > 100 && r.right <= innerWidth && r.height >= 36; }), "phone: the strongest list fits and is big enough to tap");
  await p.evaluate(() => { const x = document.querySelector("#atk-om .atk-x, #atk-om [aria-label^=Close]"); if (x) x.click(); const l = window.OSAP_QUAKE.layers().dots.getLayers().find((x) => x.eq === "dot:main"); window.__asapMap.setView(l.getLatLng(), 7, { animate: false }); l.openPopup(); }); await p.waitForTimeout(900);
  if (OUT) await p.screenshot({ path: OUT + "/quake-phone.png" });
  ok(await p.evaluate(() => { const t = document.querySelector(".eqpop .eqt"); if (!t) return false; const r = t.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && t.scrollWidth <= t.clientWidth + 1; }), "phone: the shaking table fits the screen");
  await tick(p, "plates", true); await tick(p, "faults", true); await p.waitForTimeout(1500);
  await p.evaluate(() => { window.__mapshot = null; window.__asapMap.closePopup(); document.querySelector('#atk-bar [data-sb="shot"]').click(); });
  await p.waitForFunction(() => window.__mapshot, null, { timeout: 60000 }).catch(() => {});
  const shown = await p.evaluate(() => (window.__mapshot || {}).credShown || "");
  ok(/GEM Global Active Faults \(CC BY-SA 4\.0, changed\)/.test(shown) && /Nordpil \(ODC-By 1\.0, changed\)/.test(shown) && !shown.includes("…"), "phone: a saved map picture carries the full credit and licences: " + shown);
  if (OUT) { const u = await p.evaluate(async () => { const b = await (await fetch(window.__mapshot.url)).blob(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(b); }); }); await writeFile(OUT + "/quake-phone-picture.png", Buffer.from(u, "base64")); }
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await desktop(); await down(); await phone();
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
