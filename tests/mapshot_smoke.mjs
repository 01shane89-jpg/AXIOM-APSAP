// Headless check of Map picture (assets/osap-mapshot.js, the camera on the map's readout strip, assets/osap-atak.js):
// the button sits beside the grid and clocks on desktop and phone without pushing them out of the strip; a press makes a picture
// of the map with the grid, Zulu and local time and the map credits under it, offered as Save picture (and Share where the
// device has a share sheet); tiles from a server that does not allow copying are left out and named, not fatal; an owner-only
// layer is in the picture only for an account that can show it (red warning, "Leave out owner-only layers" remakes it
// without), and never for anyone else; Escape closes the card; nothing throws.
// Run from the repo root: node tests/mapshot_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves the pictures)
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
/* two tile servers on another origin (localhost, its own port): one sends no CORS header, so its tiles may be shown but not
   copied into a picture; the other allows it */
const tilePng = await readFile(join(root, "assets/icons/icon-192.png"));
const tileServer = (cors) => createServer((req, res) => { res.writeHead(200, Object.assign({ "Content-Type": "image/png" }, cors ? { "Access-Control-Allow-Origin": "*" } : {})); res.end(tilePng); }).listen(0, "127.0.0.1");
const noCors = tileServer(false), withCors = tileServer(true);
await Promise.all([noCors, withCors].map((s) => new Promise((r) => s.once("listening", r))));
const NOCORS = `localhost:${noCors.address().port}`, WITHCORS = `localhost:${withCors.address().port}`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const settle = (p, ms = 3500) => p.waitForTimeout(ms);
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost:)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK, null, { timeout: 60000 }); await settle(p);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  await p.evaluate(() => window.__asapMap.setView([13.75, 100.5], 9, { animate: false })); await p.waitForTimeout(500);
  return { ctx, p, errors };
}
async function take(p, how) {
  await p.evaluate(() => { window.__mapshot = null; });
  if (how) await how(); else await p.click('#atk-bar [data-sb="shot"]');
  await p.waitForFunction(() => window.__mapshot, null, { timeout: 60000 }).catch(() => {});
  return p.evaluate(() => window.__mapshot);
}
/* the color of the picture at a point of the map (map pixels, before the scale) */
const pixel = (p, x, y) => p.evaluate(async ([x, y]) => {
  const s = window.__mapshot, im = new Image(); im.src = s.url; await im.decode();
  const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
  const cx = c.getContext("2d"); cx.drawImage(im, 0, 0);
  const k = im.naturalWidth / window.__asapMap.getContainer().clientWidth;
  return [...cx.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data];
}, [x, y]);
const magenta = (c) => c[0] > 220 && c[1] < 40 && c[2] > 220;
async function save(p, name) {
  if (!OUT) return;
  const b64 = await p.evaluate(async () => { const b = await (await fetch(window.__mapshot.url)).blob(); return await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(b); }); });
  await writeFile(OUT + "/" + name, Buffer.from(b64, "base64"));
}
/* an owner-only layer drawn in its own pane (the radar emitters' pane): a magenta dot on the map centre */
const lockedDot = (p) => p.evaluate(() => {
  const m = window.__asapMap; if (!m.getPane("rfipane")) m.createPane("rfipane");
  window.__lockDot = window.L.circleMarker(m.getCenter(), { pane: "rfipane", radius: 30, stroke: false, fillColor: "#ff00ff", fillOpacity: 1 }).addTo(m);
});

// ---------- desktop ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } });
  const btn = await p.evaluate(() => {
    const b = document.querySelector('#atk-bar [data-sb="shot"]'), bar = document.getElementById("atk-bar"), cp = bar.querySelector('[data-sb="copy"]'), tm = bar.querySelector(".atk-tm");
    if (!b) return null;
    const r = b.getBoundingClientRect(), br = bar.getBoundingClientRect();
    return { label: b.getAttribute("aria-label"), afterCopy: cp.nextElementSibling === b, beforeTime: b.nextElementSibling === tm, inBar: r.width > 0 && r.left >= br.left && r.right <= br.right, h: r.height };
  });
  ok(btn && /picture of the map/i.test(btn.label) && btn.afterCopy && btn.beforeTime && btn.inBar, "desktop: camera button in the readout strip, between Copy grid and the clocks: " + JSON.stringify(btn));
  ok(btn && btn.h >= 30, "desktop: camera button is as tall as the strip");

  // a tile layer whose server allows copying, and one that does not
  await p.evaluate(([a, b]) => {
    window.__okTiles = window.L.tileLayer("http://" + a + "/{z}/{x}/{y}.png", { opacity: 0.5, attribution: "Test tiles A" }).addTo(window.__asapMap);
    window.__noTiles = window.L.tileLayer("http://" + b + "/{z}/{x}/{y}.png", { opacity: 0.5, attribution: "Test tiles B" }).addTo(window.__asapMap);
  }, [WITHCORS, NOCORS]);
  await p.waitForTimeout(1500);
  // a marker (HTML, in the marker pane) and a drawn line (SVG, in the overlay pane) at known places on the map
  await p.evaluate(() => {
    const m = window.__asapMap, L = window.L;
    window.__mk = L.marker(m.containerPointToLatLng([120, 140]), { icon: L.divIcon({ className: "", html: '<div style="width:24px;height:24px;background:#00ff00"></div>', iconSize: [24, 24], iconAnchor: [12, 12] }) }).addTo(m);
    window.__ln = L.polyline([m.containerPointToLatLng([60, 300]), m.containerPointToLatLng([600, 300])], { color: "#0000ff", weight: 10, opacity: 1 }).addTo(m);
  });
  await p.waitForTimeout(300);
  const readout = (await p.textContent("#atk-bar .atk-v")).trim();
  let s = await take(p);
  ok(!!s, "desktop: a press makes a picture");
  const mapSize = await p.evaluate(() => { const m = window.__asapMap.getContainer(); return { w: m.clientWidth, h: m.clientHeight }; });
  ok(s && s.w >= mapSize.w && s.h > mapSize.h + 40, "desktop: the picture is the whole map plus a caption band: " + (s && s.w + "x" + s.h) + " for " + mapSize.w + "x" + mapSize.h);
  ok(s && s.grid === readout, "desktop: caption grid is the map centre's grid on the strip: " + (s && s.grid) + " / " + readout);
  const g = await pixel(p, 120, 140), bl = await pixel(p, 500, 300);
  ok(g[0] < 60 && g[1] > 200 && g[2] < 60, "desktop: a map marker is in the picture where it is on screen: " + g);
  ok(bl[0] < 80 && bl[1] < 80 && bl[2] > 180, "desktop: a drawn line is in the picture where it is on screen: " + bl);
  ok(s && /^\d\d [A-Z][a-z]{2} \d{4} \d\d:\d\dZ$/.test(s.zulu), "desktop: caption has the Zulu date and time: " + (s && s.zulu));
  ok(s && /^\d\d [A-Z][a-z]{2} \d{4} \d\d:\d\dG local \(UTC\+7\)$/.test(s.local), "desktop: caption has Bangkok's local time with its zone letter: " + (s && s.local));
  ok(s && /OpenStreetMap/.test(s.credits) && /Test tiles A/.test(s.credits) && !/Credits|Leaflet/.test(s.credits), "desktop: caption carries every layer's map credit: " + (s && s.credits));
  ok(s && s.blocked.length === 1 && s.blocked[0] === NOCORS, "desktop: the tile server that does not allow copying is named, the other is not: " + JSON.stringify(s && s.blocked));
  ok(s && /^OSAP map \d{1,2}[C-X] [A-Z]{2} \d{5} \d{5} \d{4}-\d\d-\d\d \d{4}Z\.png$/.test(s.file) && s.type === "image/png" && s.size > 1000, "desktop: saved as a PNG named by grid and Zulu time: " + (s && s.file));
  const card = await p.evaluate(() => {
    const c = document.getElementById("msh"); if (!c) return null;
    const a = c.querySelector('[data-msh="save"]');
    return { dialog: c.getAttribute("role") === "dialog", img: !!c.querySelector("img.msh-img") && c.querySelector("img.msh-img").naturalWidth > 0, save: a && a.getAttribute("download"),
      note: (c.querySelector(".msh-note") || {}).textContent || "", warn: !!c.querySelector(".msh-warn"), focus: document.activeElement === c.querySelector(".msh-b.pri") };
  });
  ok(card && card.dialog && card.img && card.save === s.file, "desktop: card shows the picture and a Save picture link with the file name");
  ok(card && card.note.indexOf(NOCORS) >= 0, "desktop: card says which map tiles were left out and why: " + (card && card.note));
  ok(card && card.focus, "desktop: the card's main button has the focus");
  ok(card && !card.warn, "desktop: no owner-only warning when no owner-only layer is on the map");
  await save(p, "mapshot-desktop.png");
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !document.getElementById("msh") && document.activeElement === document.querySelector('#atk-bar [data-sb="shot"]')), "desktop: Escape closes the card and gives the focus back to the camera");
  await p.evaluate(() => { ["__noTiles", "__okTiles", "__mk", "__ln"].forEach((k) => window.__asapMap.removeLayer(window[k])); });

  // ---------- owner-only layers ----------
  await lockedDot(p); await p.waitForTimeout(300);
  const ctr = await p.evaluate(() => { const m = window.__asapMap.getContainer(); return [m.clientWidth / 2, m.clientHeight / 2]; });
  // an account that can show it (here: the locked scripts are loaded, as for the owner or a granted account)
  const can = await p.evaluate(() => window.OSAP_TIER.shot.lockedHere());
  if (can) {
    s = await take(p);
    ok(s && s.locked && magenta(await pixel(p, ctr[0], ctr[1])), "owner: the owner-only layer is in the picture, flagged");
    ok(await p.evaluate(() => /Do not share or publish/.test((document.querySelector("#msh .msh-warn") || {}).textContent || "")), "owner: the card warns not to share it");
    await save(p, "mapshot-owner.png");
    s = await take(p, () => p.click('#msh [data-msh="noloc"]'));
    ok(s && !s.locked && s.left && !magenta(await pixel(p, ctr[0], ctr[1])), "owner: Leave out owner-only layers makes it again without the layer");
    ok(await p.evaluate(() => { const c = document.querySelector('#msh [data-msh="noloc"]'); return !!c && c.checked; }), "owner: the box stays ticked on the new picture");
    await p.keyboard.press("Escape");
  } else ok(true, "owner: locked scripts not loaded in this run (checked below for everyone else)");
  // anyone else: the server never sends them the locked scripts (tests/lock_smoke.mjs, tests/locked_requests_smoke.mjs), so
  // OSAP_TIER.shot.lockedHere() is false for them; that answer is set here (this local copy serves the locked scripts to all,
  // and some load again on their own), and the pane is left out whatever is in it
  await p.evaluate(() => { window.OSAP_TIER.shot.lockedHere = () => false; });
  ok(!(await p.evaluate(() => window.OSAP_TIER.shot.lockedHere())), "everyone else: this page cannot show owner-only layers now");
  s = await take(p);
  ok(s && !s.locked && !s.left && !magenta(await pixel(p, ctr[0], ctr[1])), "everyone else: an owner-only pane never reaches the picture, and no warning or box is offered");
  ok(await p.evaluate(() => !document.querySelector('#msh [data-msh="noloc"]') && !document.querySelector("#msh .msh-warn")), "everyone else: no Leave out box, no warning");
  await p.evaluate(() => window.__asapMap.removeLayer(window.__lockDot));
  await p.keyboard.press("Escape");
  ok(errors.length === 0, "desktop: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}

// ---------- phone ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  await p.waitForFunction(() => window.OSAP_ZTIME && window.OSAP_ZTIME.ready(), null, { timeout: 15000 }).catch(() => {});
  await p.evaluate(() => window.__asapMap.setView([13.75, 100.5], 9, { animate: false })); await p.waitForTimeout(300);
  const fit = await p.evaluate(() => {
    const bar = document.getElementById("atk-bar").getBoundingClientRect(), b = document.querySelector('#atk-bar [data-sb="shot"]').getBoundingClientRect(), t = document.querySelector("#atk-bar .atk-tm").getBoundingClientRect();
    return { btn: b.width >= 30 && b.right <= bar.right, time: t.width > 0 && t.right <= bar.right + 1 };
  });
  ok(fit.btn && fit.time, "phone: camera and both clocks fit in the strip: " + JSON.stringify(fit));
  await p.tap('#atk-bar [data-sb="shot"]');
  await p.waitForFunction(() => window.__mapshot, null, { timeout: 60000 }).catch(() => {});
  const s = await p.evaluate(() => window.__mapshot);
  const m = await p.evaluate(() => { const e = window.__asapMap.getContainer(); return { w: e.clientWidth, h: e.clientHeight }; });
  ok(s && s.w === m.w * 2, "phone: the picture is drawn at twice the screen size (sharp on a phone): " + (s && s.w) + " for " + m.w);
  const cf = await p.evaluate(() => {
    const c = document.getElementById("msh"), r = c.getBoundingClientRect(), b = c.querySelector(".msh-b.pri").getBoundingClientRect(), x = c.querySelector(".msh-x").getBoundingClientRect();
    return { inside: r.left >= 0 && r.right <= innerWidth, tap: b.height >= 40 && x.width >= 44 && x.height >= 44, saveSeen: b.bottom <= r.bottom && c.scrollTop === 0, top: r.top < innerHeight / 2 };
  });
  ok(cf.inside && cf.tap, "phone: the card fits the screen and its buttons are big enough to tap: " + JSON.stringify(cf));
  ok(cf.saveSeen && cf.top, "phone: Save is on the card without scrolling, and the card sits at the top of the map: " + JSON.stringify(cf));
  await save(p, "mapshot-phone.png");
  ok(errors.length === 0, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}

await browser.close(); server.close(); noCors.close(); withCors.close();
console.log(fails ? `${fails} check(s) failed` : "all map picture checks passed");
process.exit(fails ? 1 : 0);
