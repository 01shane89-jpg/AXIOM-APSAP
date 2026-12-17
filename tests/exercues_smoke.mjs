// Headless check of "Exercise warnings as cues" (assets/osap-exercues.js, rules exercue-v1, owner only, MASINT section). The
// sealed file (locked/live-exercues/exercues.json) is replaced by a made-up file built here (one warning text carries markup);
// every other outside host is blocked.
//   - The row sits in Map overlays > MASINT with its own switch, off by default, and nothing is fetched until it is switched on.
//   - Switched on: watch cues listed with watched areas or "not in any watched area"; the event cue carries the Dark fleet
//     button (stubbed popButton gets the event and source file); markup in warning text is text; "Show" moves the map.
//   - Pop-up line: OSAP_EXERCUES.lineFor gives a line for an aircraft with an event cue, none for another.
//   - Planted case failed: no event cues shown and the row says so.
//   - File missing: the row says it could not load. Not the owner (the app file is a 404): no row. No page errors anywhere.
// Run from the repo root: node tests/exercues_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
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
const now = Math.floor(Date.now() / 1000);
const iso = (s) => new Date(s * 1000).toISOString();
const CUES = [
  { id: "HYDROPAC 1234/26", cat: "sea", where: "Persian Gulf", active_now: true, starts: iso(now - 3600), to: iso(now + 86400), bbox: [26, 51, 27, 52.5], watched: { air: ["gulf"], sea: ["hormuz"] }, not_watched: false, text: "MILITARY EXERCISES <img src=x onerror=alert(1)> 26-00N 051-00E", link: "https://msi.nga.mil/x" },
  { id: "NAVAREA XI 999/26", cat: "sea", where: "Pacific", active_now: false, starts: iso(now + 7200), to: null, bbox: [10, 150, 12, 152], watched: { air: [], sea: [] }, not_watched: true, text: "MISSILE FIRING", link: "javascript:alert(1)" }];
const EVENTS = [{ key: "air:abc123@" + (now - 1800), kind: "air", id: "abc123", label: "TEST01", t: now - 1800, la: 26.5, lo: 51.5, hits: [{ id: "HYDROPAC 1234/26", where: "Persian Gulf", inside: true, nm: 0 }] }];
const file = (ok) => JSON.stringify({ schema: "osap-exercues/1", rules: "exercue-v1", built: new Date().toISOString(), pad_nm: 20, ahead_h: 48, inputs: { air: { ok: true }, sea: { ok: true } },
  proof: { ok }, cues: CUES, events: ok ? EVENTS : [], counts: { cues: 2, active_now: 1, not_watched: 1, events: ok ? 1 : 0 }, note: "x" });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function page(opts, serve) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {}
    window.__fleet = []; Object.defineProperty(window, "OSAP_DARKFLEET", { configurable: true, get() { return { popButton(ev, kind, o) { window.__fleet.push({ ev, kind, o }); return '<button type="button" class="dfbtn">Add to Dark fleet</button>'; } }; }, set() {} }); });
  const asked = [];
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base + "locked/live-exercues/exercues.json")) { asked.push(u); return serve === true || serve === "failed" ? r.fulfill({ status: 200, contentType: "application/json", body: file(serve === true) }) : r.fulfill({ status: 404, body: "" }); }
    if (serve === "notowner" && /\/assets\/osap-exercues\.js/.test(u)) return r.fulfill({ status: 404, body: "" });
    if (u.startsWith(base)) return r.continue();
    return r.abort();
  });
  const p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(String(e.message || e)));
  p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && document.getElementById("ml-panel") && window.OSAP_RADARHUB, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errs, asked };
}
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const { ctx, p, errs, asked } = await page(opts, true);
  await p.waitForFunction(() => document.querySelector("#ml-locked-rows #ml-exercues"), null, { timeout: 30000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector("#ml-locked-rows #ml-exercues")), name + ": row sits in the MASINT section");
  ok(await p.evaluate(() => { const c = document.querySelector("#ml-exercues input[data-exon]"); return !!c && !c.checked; }), name + ": its own switch, off by default");
  ok(asked.length === 0, name + ": nothing fetched while off");
  await p.evaluate(() => window.OSAP_RADARHUB.open()); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector("#ml-exercues input[data-exon]").scrollIntoView({ block: "center" }));
  await p.click("#ml-exercues input[data-exon]");
  await p.waitForFunction(() => document.querySelector("#ex-list .exrow"), null, { timeout: 15000 }).catch(() => {});
  const t = await p.evaluate(() => (document.getElementById("ex-st").textContent + " " + document.getElementById("ex-list").textContent).replace(/\s+/g, " "));
  ok(/2 military warnings active now or in the next 48 h \(1 outside the watched areas\); 1 gone-quiet flags/.test(t), name + ": status line with counts");
  ok(/HYDROPAC 1234\/26/.test(t) && /touches watched gulf \(aircraft\), hormuz \(ships\)/.test(t) && /not in any watched area/.test(t), name + ": watch cues with watched areas or not watched");
  ok(/TEST01/.test(t) && /inside HYDROPAC 1234\/26 \(Persian Gulf\), active then/.test(t), name + ": the event cue is listed");
  ok(await p.evaluate(() => !!document.querySelector("#ex-list .dfbtn") && window.__fleet.some((f) => f.kind === "air" && f.ev.hex === "abc123" && f.o.src.file === "live-exercues/exercues.json")), name + ": event cue hands the Dark fleet button the event and source file");
  ok(await p.evaluate(() => !document.querySelector("#ex-list img") && !document.querySelector('#ex-list a[href^="javascript"]')), name + ": markup in warning text is text, bad link dropped");
  ok(/context, not an explanation and not a finding/.test(await p.evaluate(() => document.getElementById("ml-exercues").textContent)), name + ": the caveat is shown");
  await p.evaluate(() => document.querySelector('#ex-list [data-exgo="0"]').scrollIntoView({ block: "center" }));
  await p.click('#ex-list [data-exgo="0"]'); await p.waitForTimeout(800);
  ok(await p.evaluate(() => { const c = window.__asapMap.getCenter(); return c.lat > 25.5 && c.lat < 27.5 && c.lng > 50.5 && c.lng < 53; }), name + ": Show moves the map to the warning");
  const lines = await p.evaluate((n) => [window.OSAP_EXERCUES.lineFor("air", { hex: "abc123", last_t: n - 1800 }), window.OSAP_EXERCUES.lineFor("air", { hex: "zzz", last_t: n })], now);
  ok(/Military warning/.test(lines[0]) && /inside HYDROPAC/.test(lines[0]) && lines[1] === "", name + ": pop-up line for a flag with an event cue, none for another");
  if (name === "phone") ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: nothing scrolls sideways");
  if (OUT) { await p.evaluate(() => document.querySelector("#ml-exercues").scrollIntoView({ block: "start" })); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/exercues-${name}.png` }); }
  ok(errs.length === 0, name + ": no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // planted case failed
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "failed");
  await p.evaluate(() => window.OSAP_EXERCUES.set(true)); await p.waitForTimeout(1500);
  const t = await p.evaluate(() => document.getElementById("ex-st").textContent + " " + document.getElementById("ex-list").textContent);
  ok(/planted case did not fire/.test(t) && !/TEST01/.test(t) && /HYDROPAC/.test(t), "planted case failed: no event cues, watch cues still shown, row says so");
  ok(await p.evaluate(() => window.OSAP_EXERCUES.lineFor("air", { hex: "abc123", last_t: 1 }) === ""), "planted case failed: no pop-up line");
  ok(errs.length === 0, "planted case failed: no page errors " + errs.join(" | "));
  await p.evaluate(() => window.OSAP_EXERCUES.set(false));
  await ctx.close();
}
{ // file missing
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "missing");
  await p.evaluate(() => window.OSAP_EXERCUES.set(true)); await p.waitForTimeout(1500);
  ok(/Could not load \(not published yet\)/.test(await p.evaluate(() => document.getElementById("ex-st").textContent)), "file missing: the row says it could not load");
  ok(errs.length === 0, "file missing: no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // not the owner
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "notowner");
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !window.OSAP_EXERCUES && !document.getElementById("ml-exercues")), "not the owner: no row");
  ok(errs.length === 0, "not the owner: no page errors " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
