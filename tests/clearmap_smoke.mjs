// Headless check of "Clear tool results" (assets/osap-atak.js): one way to take off everything the long-press / right-click
// tools drew. A user asked (2026-12-07): "Is there a way to clear the map once I use the right-click overlay options?"
// Checks, on a desktop and a phone: with nothing drawn there is no Clear button on the map and no Clear in the ring; a
// viewshed (made-up elevation tiles, same every run), a Measure line and a drawn area put on the map, with the Terrain panel
// closed, bring up the on-map "Clear tool results" button and a Clear button in the ring (on the 390 px phone the ring's labels
// still do not overlap; at least 44 px tall on a touch screen); pressing it (desktop: the map button, phone: the ring's Clear after a long-press) takes off every one
// of them, leaves the closed Terrain panel closed, says what it cleared (the note wraps, not cut off), and hides the button again; the base map, the data sets that were on and a saved drawing
// (range rings, My places) are left as they were; a tool whose clear throws does not stop the others; no page errors.
// Run from the repo root: node tests/clearmap_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { deflateSync } from "node:zlib";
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

/* ---------- made-up elevation: terrarium PNG tiles ---------- */
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(b) { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(t, d) { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); }
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const C0 = [13.75, 100.5], RIDGE = [100.5180, 100.5195];   /* about 1.95 to 2.1 km east */
function elev(lat, lon) { return lon >= RIDGE[0] && lon <= RIDGE[1] ? 160 : 100; }
const tileLon = (x, z) => x / 2 ** z * 360 - 180;
function tile(z, x, y) {
  const n = 2 ** z, rgb = Buffer.alloc(256 * 256 * 3);
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const lon = (x + (i + 0.5) / 256) / n * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (j + 0.5) / 256) / n))) * 180 / Math.PI;
    const v = elev(lat, lon) + 32768, k = (j * 256 + i) * 3;
    rgb[k] = Math.floor(v / 256); rgb[k + 1] = Math.floor(v) % 256; rgb[k + 2] = Math.round((v % 1) * 256) % 256;
  }
  return png(256, 256, rgb);
}


async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const m = r.request().url().match(/elevation-tiles-prod\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png/);
    if (m) return r.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: tile(+m[1], +m[2], +m[3]) });
    return r.abort();
  });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_ATAK.clearTools && window.OSAP_TERRAIN_ANALYSIS && window.OSAP_MEASURE && window.OSAP_DRAW, null, { timeout: 60000 }); await p.waitForTimeout(3000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);
/* what is on the map that Clear must leave alone: the base map's tile layers and the data sets' own layers, by count */
const kept = (p) => p.evaluate(() => {
  const m = window.__asapMap; let tiles = 0, all = 0; m.eachLayer((l) => { all++; if (l instanceof window.L.TileLayer) tiles++; });
  return { tiles, view: document.documentElement.getAttribute("data-view"), drawings: window.OSAP_DRAW.all().length };
});
/* a viewshed, a Measure line and a drawn area, with the Terrain panel closed */
async function drawTools(p) {
  await p.evaluate((c) => { window.__asapMap.setView(c, 13); window.OSAP_TERRAIN_ANALYSIS.viewshedAt(c); }, C0);
  await p.waitForFunction(() => { const s = window.OSAP_TERRAIN_ANALYSIS.state(); return !s.busy && (s.pass === "fine" || s.err); }, null, { timeout: 60000 });
  await p.evaluate((c) => {
    window.OSAP_TERRAIN_ANALYSIS.close();
    window.OSAP_MEASURE.on(true); window.OSAP_MEASURE.set([[c[0], c[1] - 0.01], [c[0] + 0.01, c[1] + 0.01]], false); window.OSAP_MEASURE.on(true);
    window.TSAP.areaApi.setArea([[c[0] - 0.01, c[1] - 0.01], [c[0] - 0.01, c[1] + 0.01], [c[0] + 0.01, c[1] + 0.01], [c[0] + 0.01, c[1] - 0.01]]);
  }, C0);
  await p.waitForTimeout(600);
}

for (const dev of [{ name: "desktop", opts: { viewport: { width: 1366, height: 860 } } },
                   { name: "phone", opts: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } }]) {
  const { ctx, p, errors } = await open(dev.opts);
  const N = dev.name;
  ok(!(await shown(p, "#atk-clr")) && (await p.evaluate(() => window.OSAP_ATAK.clearTools.drawn().length)) === 0, N + ": nothing drawn, no Clear button on the map");
  await p.evaluate((c) => window.OSAP_ATAK.ring(c[0], c[1]), C0); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.querySelector('#atk-ring [data-rk="clear"]') && document.querySelectorAll("#atk-ring [data-rk]").length >= 9), N + ": nothing drawn, the ring has no Clear");
  await p.evaluate(() => window.OSAP_ATAK.close());

  /* a saved drawing (range rings), which is the analyst's own and must stay */
  await p.evaluate((c) => { window.OSAP_DRAW.add("rings", [c]); if (window.OSAP_DRAW.close) window.OSAP_DRAW.close(); }, C0);
  const before = await kept(p);
  await drawTools(p);
  const drawn = await p.evaluate(() => window.OSAP_ATAK.clearTools.drawn());
  ok(["terrain", "measure", "area"].every((k) => drawn.includes(k)), N + ": viewshed, Measure and the drawn area count as tool results " + JSON.stringify(drawn));
  ok(await p.evaluate(() => window.OSAP_TERRAIN_ANALYSIS.state().marks > 0 && !window.OSAP_TERRAIN_ANALYSIS.isOpen()), N + ": the viewshed stays on the map with its panel closed (the case the user hit)");
  ok(await shown(p, "#atk-clr"), N + ": the on-map Clear tool results button shows");
  const pill = await p.evaluate(() => { const b = document.getElementById("atk-clr").getBoundingClientRect(), m = document.getElementById("map").getBoundingClientRect(), t = document.getElementById("atk-tools").getBoundingClientRect();
    return { l: b.left - m.left, r: m.right - b.right, top: b.top - m.top, h: b.height, w: b.width, overTools: !(b.right <= t.left || b.left >= t.right || b.bottom <= t.top || b.top >= t.bottom), text: document.getElementById("atk-clr").textContent }; });
  ok(pill.l >= 0 && pill.r >= 0 && pill.top >= 0 && pill.h >= (N === "phone" ? 44 : 36) && !pill.overTools && /Clear tool results/.test(pill.text), N + ": the button is inside the map, at least 36 px tall, clear of the toolbar " + JSON.stringify(pill));
  await p.evaluate((c) => window.OSAP_ATAK.ring(c[0], c[1]), C0); await p.waitForTimeout(250);
  ok(await p.evaluate(() => !!document.querySelector('#atk-ring [data-rk="clear"]')), N + ": the ring now has Clear");
  const ring = await p.evaluate(() => [...document.querySelectorAll("#atk-ring [data-rk] span")].map((s) => { const r = s.getBoundingClientRect(); return { t: s.textContent, l: r.left, r: r.right, top: r.top, b: r.bottom }; }));
  const over = []; ring.forEach((a, i) => ring.slice(i + 1).forEach((b) => { if (a.l < b.r - 1 && b.l < a.r - 1 && a.top < b.b - 1 && b.top < a.b - 1) over.push(a.t + "/" + b.t); }));
  const vw = dev.opts.viewport.width;
  ok(over.length === 0 && ring.every((x) => x.l >= 0 && x.r <= vw), N + ": with Clear added no two ring labels overlap and all are on screen " + JSON.stringify(over));
  if (OUT) await p.screenshot({ path: `${OUT}/clearmap-${N}-ring.png` });

  /* a tool whose clear throws must not stop the others */
  await p.evaluate(() => { window.__bad = 0; (window.OSAP_MAP_CLEAR = window.OSAP_MAP_CLEAR || []).push({ id: "bad", label: "Broken tool", drawn: () => true, clear: () => { window.__bad++; throw new Error("boom"); } }); });
  if (N === "desktop") {
    await p.evaluate(() => window.OSAP_ATAK.close());
    if (OUT) await p.screenshot({ path: `${OUT}/clearmap-${N}-button.png` });
    await p.click("#atk-clr");
  } else {
    await p.click('#atk-ring [data-rk="clear"]');
  }
  await p.waitForTimeout(600);
  const after = await p.evaluate(() => ({ tpanel: window.OSAP_TERRAIN_ANALYSIS.isOpen(), terrain: window.OSAP_TERRAIN_ANALYSIS.state().marks, vsimg: !!document.querySelector(".leaflet-vspane-pane img.vsimg"), meas: window.OSAP_MEASURE.state().pts.length,
    measuring: document.getElementById("map").classList.contains("measuring"), area: window.TSAP.areaApi.area(), left: window.OSAP_ATAK.clearTools.drawn(), bad: window.__bad,
    toast: (document.getElementById("atk-toast") || {}).textContent || "",
    toastCut: (() => { const t = document.getElementById("atk-toast"); return !t || t.scrollWidth > t.clientWidth + 1; })() }));
  ok(after.terrain === 0 && !after.vsimg, N + ": the viewshed picture, observer and horizon are gone");
  ok(after.tpanel === false, N + ": the closed Terrain panel stays closed");
  ok(after.meas === 0 && !after.measuring, N + ": the Measure line is gone and Measure is off");
  ok(!after.area, N + ": the drawn area is gone");
  ok(after.bad === 1 && after.left.filter((k) => k !== "bad").length === 0, N + ": every tool cleared although one tool's clear failed " + JSON.stringify(after.left));
  ok(/Cleared Terrain/.test(after.toast) && /Measure/.test(after.toast) && /Drawn area/.test(after.toast) && /saved points and drawings stay/i.test(after.toast), N + ": the note says what was cleared and that saved work stays: " + after.toast);
  ok(!after.toastCut, N + ": the note is not cut off");
  if (OUT) await p.screenshot({ path: `${OUT}/clearmap-${N}-toast.png` });
  await p.evaluate(() => { window.OSAP_MAP_CLEAR = window.OSAP_MAP_CLEAR.filter((t) => t.id !== "bad"); document.body.click(); }); await p.waitForTimeout(600);
  ok(!(await shown(p, "#atk-clr")), N + ": with nothing left the Clear button goes away");
  const now = await kept(p);
  ok(now.tiles === before.tiles && now.view === before.view, N + ": base map and data view left as they were " + JSON.stringify({ before, now }));
  ok(now.drawings === before.drawings && now.drawings >= 1, N + ": the saved range rings drawing is kept");
  if (OUT) await p.screenshot({ path: `${OUT}/clearmap-${N}-after.png` });
  ok(errors.length === 0, N + ": no page errors " + JSON.stringify(errors.slice(0, 3)));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} check(s) failed` : "all checks passed");
process.exit(fails ? 1 : 0);
