// The two "gone quiet" layers stay readable when many flags overlap (assets/osap-airdark.js, assets/osap-darkships.js,
// OSAP_CROWD in index.html; owner 26 Dec 2026: "so much on one of the overlays that the map was basically a blob of red"):
// - areas merge into one pale tint however many overlap; in a crowded view neighbors are grouped under a count, every flag is
//   still counted, and lines show only for the one that is open; the legend says so
// - a list row takes its flag out of the group and opens it with its lines; that survives the map moving
// - tapping a group zooms in; a view with few flags in it draws everything as before
// Every position below is made up (a seeded random generator). Run from the repo root: node tests/watch_crowd_smoke.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };

// ---------- made-up flags ----------
const rnd = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(7), wp = (a, b) => +(a + rnd() * (b - a)).toFixed(3);
const N = Date.now(), iso = (m) => new Date(m).toISOString(), S = Math.round(N / 1000);
const dest = (la, lo, b, nm) => { b *= Math.PI / 180; return [+(la + nm / 60 * Math.cos(b)).toFixed(3), +(lo + nm / 60 * Math.sin(b) / Math.cos(la * Math.PI / 180)).toFixed(3)]; };
const AIRS = Array.from({ length: 80 }, (_, i) => {
  const la = wp(20.5, 27), lo = wp(116.5, 124.5), h = wp(0, 360), nm = wp(130, 680), to = dest(la, lo, h, nm);
  const fan = (r, d) => [[la, lo], ...Array.from({ length: 13 }, (_, k) => dest(la, lo, h - d + (2 * d * k) / 12, r))];
  return { k: "quiet", hex: (0xf00000 + i).toString(16), cs: "TEST" + i, type: "B738", mil: false, lat: la, lon: lo, alt: 34000, gs: 430, trk: h, last_t: S - 5000, t: S - 600, box: "tw", field_nm: 80, misses: 3, dr: to, src: 0,
    trail: [[S - 9000, ...dest(la, lo, h + 180, 120), 34000], [S - 6000, la, lo, 34000]], ...(i % 2 ? { back: { t: S - 300, lat: to[0], lon: to[1], alt: 33000, gap_min: 60, nm: Math.round(nm) } } : {}),
    assess: { v: "airdark-assess-v1", status: "proposed", grade: "Low", extras: [], tests: {}, area: { kind: "fan", poly: fan(nm * 1.05, 30), radius_nm: 200, deg: 30, k: 1.05 } } };
});
// one alone, far from the rest
AIRS.push({ ...AIRS[0], hex: "f0ffff", cs: "ALONE", lat: 50, lon: 60, dr: [51, 62], trail: [[S - 9000, 49, 58, 34000], [S - 6000, 50, 60, 34000]], assess: undefined });
const AIR = { schema: "osap-airdark/1", rules: "airdark-v3", built: iso(N - 6e4), boxes: [], thresholds: {}, reasons: ["test"], sources: [{ id: "fi", name: "test", site: "https://example.com/", licence: "x" }], watching: 3, events: AIRS, cells: [] };
const quiet = Array.from({ length: 40 }, (_, i) => { const la = wp(22, 26), lo = wp(117.5, 121), a = Math.round(la * 4) / 4 + 0.125, b = Math.round(lo * 4) / 4 + 0.125;
  return { box: "tw", mmsi: String(999000000 + i), name: "TEST " + i, type: 70, flag: "PA", la, lo, sog: 12, cog: 90, nav: 0, src: "test", last: iso(N - 5 * 36e5), gap_h: 5, dr: [dest(la, lo, 90, 20)], fixes: 9, before: [],
    area: { v: "darea-v1", vmax_kn: 15, r_km: 100, n: 9, unknown: 1, unheard: 0.2, cells: [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => [a + x / 4, b + y / 4])) } }; });
const jumps = Array.from({ length: 160 }, (_, i) => ({ k: i % 4 ? "jump" : "reappeared", box: "tw", mmsi: String(998000000 + i), name: "TEST J" + i, type: 70, flag: "PA", from: [wp(21.8, 26), wp(117.5, 121.5), iso(N - 9e6)], to: [wp(21.8, 26), wp(117.5, 121.5), iso(N - 7e6)], gap_h: 0.5, km: 200, kn: 900, before: [], after: [] }));
const SEA = { schema: "osap-darkships/1", rules: "dark-v2", built: iso(N - 2e5), srcs: [], src: { id: "test", name: "test", attribution: {}, nc: false }, boxes: [], quiet, events: jumps, counts: { quiet: 40, explained: 0, reappeared: 40, jump: 120, sanc: 0 } };

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1360, height: 860 } });
await ctx.route((u) => u.hostname !== "127.0.0.1", (r) => r.abort());
await ctx.route(/live-air\/dark\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(AIR) }));
await ctx.route(/live-ais\/darkships\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(SEA) }));
await ctx.addInitScript(() => localStorage.setItem("osap-home", "map"));
const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(`http://127.0.0.1:${server.address().port}/#tw/timeline`, { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.OSAP_AIRDARK && window.OSAP_DARK && document.getElementById("ml-airdark") && document.getElementById("ml-dark"), null, { timeout: 60000 });
await p.waitForTimeout(2500);
const view = async (la, lo, z) => { await p.evaluate(([la, lo, z]) => { window.__asapMap.setView([la, lo], z, { animate: false }); }, [la, lo, z]); await p.waitForTimeout(500); };
for (const L of [
  { n: "aircraft", api: "OSAP_AIRDARK", tag: "ad", total: 81, pane: "airdarkareapane", lines: ["trail", "dr", "gap", "area"], row: "#ad-list [data-adhex]", points: ["quiet", "back"], key: "p.adcrowd" },
  { n: "ships", api: "OSAP_DARK", tag: "dark", total: 200, pane: "darkareapane", lines: ["jump", "reappeared", "quiet-track"], row: "#dk-list [data-dkm]", points: ["quiet", "jump-end", "reappeared-end"], key: "p.dkcrowd" }]) {
  const count = () => p.evaluate((L) => { const c = {}; let held = 0; window[L.api].layer().eachLayer((l) => { const k = l[L.tag]; c[k] = (c[k] || 0) + 1; held += k === "group" ? l.n : L.points.includes(k) ? 1 : 0; }); return { c, held }; }, L);
  // every line on the map in the layer's own colours and panes, whichever group holds it
  const lines = () => p.evaluate((L) => { let n = 0; window.__asapMap.eachLayer((l) => { if (L.lines.includes(l[L.tag])) n++; }); return n; }, L);
  await view(24, 120, 5);
  await p.evaluate((a) => { window[a].set(true); }, L.api); await p.waitForTimeout(1500);
  let k = await count();
  ok(k.c.group > 3 && k.held === L.total, L.n + ": neighbors are grouped and every flag is still counted", k);
  ok(await lines() === 0, L.n + ": no lines or outlines in a crowded view", await lines());
  ok(await p.evaluate((n) => { const s = getComputedStyle(window.__asapMap.getPane(n)); return +s.opacity <= 0.2 && s.pointerEvents === "none"; }, L.pane), L.n + ": areas sit in a see-through pane that does not catch taps");
  const alphas = await p.evaluate((n) => { const s = new Set(); window.__asapMap.getPane(n).querySelectorAll("canvas").forEach((c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let on = 0, solid = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) { on++; if (d[i] === 255) solid++; } s.add(on ? solid / on : 1); }); return [...s]; }, L.pane);
  ok(alphas.length && alphas.every((a) => a > 0.9), L.n + ": overlapping areas are one shade, they do not add up", alphas);
  ok(await p.evaluate((q) => !!document.querySelector(q), L.key), L.n + ": the legend says the view is crowded");
  await p.evaluate((q) => document.querySelector(q).click(), L.row); await p.waitForTimeout(1500);
  ok(await lines() >= 1, L.n + ": a list row opens its flag with its lines");
  await p.evaluate(() => { window.__asapMap.closePopup(); window.__asapMap.panBy([60, 0], { animate: false }); }); await p.waitForTimeout(600);
  ok(await lines() >= 1, L.n + ": and they stay when the map moves");
  await view(24, 120, 5);
  const z = await p.evaluate((L) => { let g = null; window[L.api].layer().eachLayer((l) => { if (l[L.tag] === "group" && !g) g = l; }); g.fire("click"); return true; }, L); await p.waitForTimeout(900);
  ok(z && await p.evaluate(() => window.__asapMap.getZoom()) === 7, L.n + ": tapping a group zooms in");
  if (L.n === "aircraft") {
    await view(50, 60, 6); k = await count();
    ok(!k.c.group && k.held === L.total && await p.evaluate((q) => !document.querySelector(q), L.key), "aircraft: a view with one flag in it draws everything as before", k);
  }
  await p.evaluate((a) => { window[a].set(false); }, L.api); await p.waitForTimeout(300);
  ok(await lines() === 0 && Object.keys((await count()).c).length === 0, L.n + ": switching off clears the map");
}
ok(errors.length === 0, "no page errors", errors);
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
