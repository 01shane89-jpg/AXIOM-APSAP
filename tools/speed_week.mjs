// Weekly speed run (rules speedweek-v1, tools/speed_week_lib.mjs): measures how fast OSAP opens and how fast it answers a tap,
// for last week's build and this week's, on the same machine, turn about, and says what got slower. Phone profile: Pixel 7
// size, 4x slower processor, 4G of 150 ms and 9 Mbit/s, files sent compressed as Netlify sends them, no service worker.
// Outside hosts are blocked (map pictures answered locally after 120 ms), owner-only files are served as not found.
//
//   SITES="last=../lastweek,now=." RUNS=5 OUT=speed-week.json node tools/speed_week.mjs
//
// PLANT=now adds a planted slowdown to that site (300 ms on every tap, 2 s before the page starts): the run must then come out
// red, which proves the check can fire (Shane 16 Dec 2026: every detector proves it can fire). ONLY=a,b limits the measures.
// Exit 1 when anything got slower or did not finish. Writes the markdown table to stdout (and GITHUB_STEP_SUMMARY when set).
import { createServer } from "node:http";
import { readFile, writeFile, appendFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { extname, join, normalize, resolve } from "node:path";
import { chromium, devices } from "playwright";
import { lockedAsset, lockedData } from "./locked.mjs";
import { MEASURES, verdict, markdown } from "./speed_week_lib.mjs";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const ZIP = /^(text\/|application\/json|image\/svg|application\/manifest)/;
const RUNS = +(process.env.RUNS || 5), PLANT = process.env.PLANT || "";
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const want = (id) => !ONLY || ONLY.has(id);

function serve(dir) {
  const root = resolve(dir);
  const s = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
    if (lockedAsset(path) || lockedData(path)) { res.writeHead(404); res.end(); return; }
    try {
      const body = await readFile(join(root, path)), type = TYPES[extname(path)] || "application/octet-stream", zip = ZIP.test(type);
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache", ...(zip ? { "Content-Encoding": "gzip" } : {}) });
      res.end(zip ? gzipSync(body, { level: 6 }) : body);
    } catch { res.writeHead(404); res.end(); }
  }).listen(0, "127.0.0.1");
  return new Promise((r) => s.once("listening", () => r({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })));
}

const sites = [];
for (const part of (process.env.SITES || "now=.").split(",")) {
  const [name, dir] = part.split("=");
  sites.push({ name, dir, ...(await serve(dir)) });
}
const png = await readFile(resolve("assets/icons/icon-192.png"));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});

/* Long tasks and the planted slowdown go in before any page script runs */
function initScript(plant) {
  window.__swLong = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__swLong.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true }); } catch (e) {}
  if (plant) {
    const spin = (ms) => { const t = Date.now(); while (Date.now() - t < ms) {} };
    spin(2000); // before any of the page's own scripts: every open starts 2 s late (well past one run's noise of about 0.8 s)
    addEventListener("pointerdown", () => spin(300), true); // first thing on every tap, before the app's own handlers
  }
}

async function context(site, home) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    if (r.request().resourceType() !== "image" || !/tile|World_Imagery|World_Light_Gray|Canvas/.test(r.request().url())) return r.abort();
    await new Promise((ok) => setTimeout(ok, 120));
    return r.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "image/png" }, body: png });
  });
  await ctx.addInitScript((h) => { try { localStorage.setItem("osap-home", JSON.stringify(h)); localStorage.setItem("asap-map-layers", JSON.stringify({ base: "grey" })); } catch (e) {} }, home);
  await ctx.addInitScript(initScript, PLANT === site.name);
  const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 9e6 / 8, uploadThroughput: 3e6 / 8 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  return { ctx, p };
}
const coverGone = () => { const b = document.getElementById("osap-boot"); return !b || b.classList.contains("gone"); };
const fresh = (site, hash) => `${site.url}?sw=${Date.now()}${Math.random().toString(36).slice(2, 6)}${hash}`;

/* Cold opens (new context, empty cache): first map picture; Today on screen; frozen time in the first 10 s */
async function loadMap(site) {
  const { ctx, p } = await context(site, "map");
  await p.goto(fresh(site, "#th"), { waitUntil: "commit" });
  const t = await p.evaluate(() => new Promise((res) => (function tick() {
    const ok = [...document.querySelectorAll("#map .leaflet-tile-pane .leaflet-tile-loaded")].some((t) => { const i = t.tagName === "IMG" ? t : t.querySelector("img"); return i && i.complete && i.naturalWidth > 0; });
    if (ok || performance.now() > 60000) res(ok ? Math.round(performance.now()) : null); else setTimeout(tick, 30);
  })())).catch(() => null);
  await ctx.close();
  return t;
}
async function loadToday(site) {
  const { ctx, p } = await context(site, "today");
  await p.goto(fresh(site, "#th"), { waitUntil: "commit" });
  const r = await p.evaluate(async () => {
    const shown = await new Promise((res) => (function tick() {
      const b = document.getElementById("osap-boot");
      const ok = window.OSAP_TODAY && window.OSAP_TODAY.isOpen() && (!b || b.classList.contains("gone"));
      if (ok || performance.now() > 60000) res(ok ? Math.round(performance.now()) : null); else setTimeout(tick, 30);
    })());
    await new Promise((res) => setTimeout(res, Math.max(0, 10000 - performance.now())));
    const blocking = Math.round((window.__swLong || []).filter(([s]) => s < 10000).reduce((a, [, d]) => a + Math.max(0, d - 50), 0));
    return { shown, blocking };
  }).catch(() => ({ shown: null, blocking: null }));
  await ctx.close();
  return r;
}

/* Taps (warm cache, page settled): from the finger down to the frame where the answer is on screen */
const TAPS = {
  tap_country: { tap: "#ph-cpick", shown: "#cpk-list" },
  tap_today: { button: "Today", shown: "#today" },
  tap_search: { button: "Search", shown: "#srch-q" },
  tap_datasets: { button: "Data sets", shown: "#ml-ds" },
  tap_weather: { button: "Weather", shown: "#wx-model" },
  tap_basemap: { button: "Base map", shown: "#atk-pop" },
  tap_settings: { tap: "#tidy-set", shown: "#tidy-pop" },
};
async function settled(p, site, hash) {
  await p.goto(fresh(site, hash), { waitUntil: "commit" });
  await p.waitForFunction(coverGone, null, { timeout: 60000, polling: 50 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => new Promise((r) => (window.requestIdleCallback || setTimeout)(r, { timeout: 3000 })));
}
async function tap(p, site, t) {
  await settled(p, site, "#th");
  await p.evaluate((sel) => {
    window.__swT0 = null;
    /* the event's own time stamp (when the finger came down), not when this listener ran: another listener may run first */
    addEventListener("pointerdown", (e) => { if (window.__swT0 == null) window.__swT0 = e.timeStamp; }, { capture: true, once: true });
    const seen = (e) => { if (!e) return false; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
    window.__swDone = new Promise((res) => {
      const t1 = performance.now();
      (function frame() {
        if (window.__swT0 != null && seen(document.querySelector(sel))) requestAnimationFrame(() => res(Math.round(performance.now() - window.__swT0)));
        else if (performance.now() - t1 > 15000) res(null);
        else requestAnimationFrame(frame);
      })();
    });
  }, t.shown);
  const el = t.tap ? p.locator(t.tap) : p.getByRole("button", { name: t.button, exact: true }).filter({ visible: true });
  /* a tap at the button's place on screen, as a finger would. Playwright's own tap scrolls the button into view first,
     and on the phone tool rail that tap missed about one time in two (18 Dec 2026, "element is not visible" after the scroll) */
  let box = null; // the rail can redraw its buttons just as the page settles: look again until one stays put
  for (let i = 0; i < 40 && !(box && box.width > 0); i++) {
    await el.first().waitFor({ state: "visible", timeout: 10000 });
    box = await el.first().boundingBox().catch(() => null);
    if (!(box && box.width > 0)) await p.waitForTimeout(100);
  }
  if (!(box && box.width > 0)) throw new Error(`${t.tap || t.button} has no place on screen`);
  await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  return p.evaluate(() => window.__swDone).catch(() => null);
}
async function switchCountry(p, site) {
  await settled(p, site, "#th");
  await p.locator("#ph-cpick").tap();
  await p.locator("#cpk-q").fill("Japan");
  await p.waitForFunction(() => { const o = document.querySelector("#cpk-list [role=option]"); return o && /^Japan/.test(o.textContent.trim()); }, null, { timeout: 10000, polling: 50 });
  await p.waitForTimeout(800); // the list redraws as the typing settles; tap the row that stays
  const t0 = Date.now();
  await p.locator("#cpk-list [role=option]").first().tap();
  await p.waitForURL(/#jp/, { timeout: 30000, waitUntil: "commit" });
  await p.waitForFunction(() => { const b = document.getElementById("osap-boot"), c = document.getElementById("ph-cpick"); return (!b || b.classList.contains("gone")) && c && /Japan/.test(c.textContent); }, null, { timeout: 60000, polling: 30 });
  return Date.now() - t0;
}

const runs = Object.fromEntries(sites.map((s) => [s.name, Object.fromEntries(Object.keys(MEASURES).map((k) => [k, []]))]));
const put = (s, k, v) => { if (want(k)) runs[s.name][k].push(v == null ? null : v); };
for (let i = 0; i < RUNS; i++) {
  const order = i % 2 ? [...sites].reverse() : sites; // turn about, so neither build always goes first
  for (const s of order) {
    if (want("load_map")) put(s, "load_map", await loadMap(s));
    if (want("load_today") || want("blocking")) { const r = await loadToday(s); put(s, "load_today", r.shown); put(s, "blocking", r.blocking); }
    const tapIds = Object.keys(TAPS).filter(want);
    /* each tap in its own context, so one tap's saved state (a panel left open, a start screen) never moves the next */
    for (const id of [...tapIds, ...(want("switch_country") ? ["switch_country"] : [])]) {
      let v = null;
      for (let attempt = 1; attempt <= 2 && v == null; attempt++) { // one retry: a tap the robot missed is not a slow app
        const { ctx, p } = await context(s, "map");
        v = await (id === "switch_country" ? switchCountry(p, s) : tap(p, s, TAPS[id])).catch((e) => (console.error(`${s.name} ${id} (try ${attempt}): ${e.message.split("\n").slice(0, process.env.DEBUG ? 40 : 1).join(" | ")}`), null));
        await ctx.close();
      }
      put(s, id, v);
    }
    console.error(`run ${i + 1}/${RUNS} ${s.name}: ${JSON.stringify(Object.fromEntries(Object.entries(runs[s.name]).map(([k, v]) => [k, v[v.length - 1]])))}`);
  }
}
await browser.close(); sites.forEach((s) => s.close());

const names = sites.map((s) => s.name);
const v = verdict(ONLY ? Object.fromEntries(Object.entries(runs).map(([n, m]) => [n, Object.fromEntries(Object.entries(m).filter(([k]) => want(k)))])) : runs, names[0], names[names.length - 1]);
if (ONLY) { v.rows = v.rows.filter((r) => want(r.id)); v.red = v.red.filter(want); }
const md = markdown(v, { before: process.env.BEFORE_REF || names[0], now: process.env.NOW_REF || names[names.length - 1], runs: RUNS, planted: PLANT ? `planted on "${PLANT}"` : "" });
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, md + "\n\n");
if (process.env.OUT) await writeFile(process.env.OUT, JSON.stringify({ rules: "speedweek-v1", at: new Date().toISOString(), before: process.env.BEFORE_REF || null, now: process.env.NOW_REF || null, plant: PLANT || null, runs, verdict: v }, null, 1));
process.exit(v.red.length ? 1 : 0);
