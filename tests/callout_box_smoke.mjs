// Headless check of callout boxes (owner 2026-12-28: "I also want to be able to make a call out box right there on the map"),
// assets/osap-draw.js:
//  - Draw > Callout box, then a click on the map, opens a box beside that spot ready for typing; what is typed is saved;
//  - the box drags and resizes; its line runs from the box to the spot, and still does after a pan, a zoom and a reload;
//  - a click on the words changes them; the ⋯ button gives color, text size, Move the tip and Delete (with Undo);
//  - a box left empty is not kept; My places lists it and hides it; the KML carries its words; markup in it stays text;
//  - right-click > Plans > Callout box here places one too; on a phone it works with a finger and the page does not break.
// Run from the repo root: node tests/callout_box_smoke.mjs   (needs playwright and Chromium; OUT=dir saves screenshots)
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
async function ready(p) {
  await p.waitForFunction(() => window.OSAP_DRAW && window.OSAP_PLACES && window.OSAP_ATAK && window.OSAP_WS && document.querySelector('#atk-tools [data-atk="draw"]'), null, { timeout: 60000 });
  await p.waitForTimeout(9000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  await p.evaluate(() => { window.TSAP.areaApi.setArea(null); window.__asapMap.setView([14.7938, 100.6694], 15, { animate: false }); }); await p.waitForTimeout(400);
}
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("t-init")) { sessionStorage.setItem("t-init", "1"); localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-draw", "[]"); } } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" }); await ready(p);
  return { ctx, p, errors };
}
const mapBox = (p) => p.evaluate(() => { const r = document.getElementById("map").getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
const recs = (p) => p.evaluate(() => window.OSAP_DRAW.all().filter((r) => r.t === "callout"));
/* the i-th box on screen, both ends of its line, and where its spot is on screen */
const see = (p, i = 0) => p.evaluate((i) => {
  const w = document.querySelectorAll(".cowrap")[i]; if (!w) return null;
  const b = w.querySelector(".cobox").getBoundingClientRect(), o = w.getBoundingClientRect(), ln = w.querySelector(".coln"), len = parseFloat(ln.style.width), a = parseFloat((/rotate\((.*)rad\)/.exec(ln.style.transform) || [])[1]);
  const m = document.getElementById("map").getBoundingClientRect(), r = window.OSAP_DRAW.all().filter((x) => x.t === "callout")[i], q = r && window.__asapMap.latLngToContainerPoint(r.pts[0]);
  return { x: b.left, y: b.top, w: b.width, h: b.height, tip: [o.left, o.top], end: [o.left + len * Math.cos(a), o.top + len * Math.sin(a)], shown: getComputedStyle(ln).display !== "none", spot: q && [m.left + q.x, m.top + q.y] };
}, i);
const near = (a, b, t = 2) => Math.abs(a - b) <= t;
/* the line starts on the spot and ends on the edge of the box */
const joined = (s) => s.shown && s.spot && near(s.tip[0], s.spot[0]) && near(s.tip[1], s.spot[1]) && s.end[0] >= s.x - 2 && s.end[0] <= s.x + s.w + 2 && s.end[1] >= s.y - 2 && s.end[1] <= s.y + s.h + 2;
async function drag(p, from, by) { await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(from[0] + by[0], from[1] + by[1], { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(150); }

// ---------- desktop ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1366, height: 860 } });
  const B = await mapBox(p), spot = [Math.round(B.l + B.w * 0.3), Math.round(B.t + B.h * 0.6)];
  await p.click('#atk-tools [data-atk="draw"]'); await p.click('#dw-card [data-dw-t="callout"]');
  await p.mouse.click(...spot); await p.waitForTimeout(200);
  let s = await see(p);
  ok(!!s && await p.evaluate(() => document.activeElement.classList.contains("cota") && document.getElementById("dw-card").hidden), "Draw > Callout box: a click opens a box on the map, ready for typing");
  ok((await recs(p)).length === 0, "an empty box is not saved yet");
  await p.keyboard.type("Fuel storage"); await p.keyboard.press("Enter"); await p.keyboard.type("Two tanks <img src=x onerror=window.__xss=1>"); await p.waitForTimeout(800);
  ok((await recs(p))[0]?.txt.startsWith("Fuel storage\nTwo tanks"), "the words are saved while they are typed, on two lines");
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  s = await see(p);
  ok(near(s.tip[0], spot[0], 3) && near(s.tip[1], spot[1], 3) && joined(s), "a line joins the box to the spot that was clicked");
  ok(await p.evaluate(() => !window.__xss && !document.querySelector(".cobox img") && /<img/.test(document.querySelector(".cotx").textContent)), "markup typed in a box stays text");
  if (OUT) await p.screenshot({ path: OUT + "/callout-desktop.png" });

  const c0 = await p.evaluate(() => window.__asapMap.getCenter());
  await drag(p, [s.x + 40, s.y + 14], [-30, -150]);
  let t = await see(p);
  ok(near(t.x, s.x - 30, 3) && near(t.y, s.y - 150, 3) && joined(t), "drag: the box moves and the line stays on the spot");
  const c1 = await p.evaluate(() => window.__asapMap.getCenter());
  ok(c0.lat === c1.lat && c0.lng === c1.lng && !(await p.$(".cota")), "drag: the map does not move and typing does not open");
  await drag(p, [t.x + t.w - 1, t.y + t.h - 1], [70, 50]);
  let z = await see(p);
  ok(near(z.w, t.w + 70, 4) && near(z.h, t.h + 50, 4) && near(z.x, t.x) && near(z.y, t.y) && joined(z), "corner: the box resizes");
  await drag(p, [z.x - 1, z.y + z.h / 2], [-30, 0]);
  const zw = await see(p);
  ok(near(zw.w, z.w + 30, 4) && near(zw.x + zw.w, z.x + z.w) && joined(zw), "left edge: the box widens and its right edge stays");
  if (OUT) await p.screenshot({ path: OUT + "/callout-moved.png" });

  await p.evaluate(() => window.__asapMap.panBy([-60, 40], { animate: false })); await p.waitForTimeout(200);
  let v = await see(p);
  ok(joined(v) && near(v.x - v.tip[0], zw.x - zw.tip[0]) && near(v.y - v.tip[1], zw.y - zw.tip[1]), "pan: box and line move with the spot");
  await p.evaluate(() => window.__asapMap.setZoom(13, { animate: false })); await p.waitForTimeout(300);
  v = await see(p);
  ok(joined(v) && near(v.w, zw.w), "zoom: the box keeps its size and the line stays on the spot");
  await p.evaluate(() => window.__asapMap.setView([14.7938, 100.6694], 15, { animate: false })); await p.waitForTimeout(300);

  v = await see(p);
  await p.mouse.click(v.x + 40, v.y + 14); await p.waitForTimeout(150);
  ok(await p.evaluate(() => document.activeElement.classList.contains("cota")), "a click on the words opens them for typing");
  await p.keyboard.press("Control+A"); await p.keyboard.type("Pump house"); await p.mouse.click(B.l + B.w * 0.2, B.t + B.h * 0.9); await p.waitForTimeout(300);
  ok((await recs(p))[0].txt === "Pump house" && !(await p.$(".cota")), "a click elsewhere on the map ends typing and keeps the new words");
  await p.click(".cotx"); await p.keyboard.press("Control+A"); await p.keyboard.press("Delete"); await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok((await recs(p))[0].txt === "Pump house" && (await p.textContent(".cotx")) === "Pump house", "a saved box emptied by mistake keeps its words");

  await p.click(".como"); await p.click('#dwdlg [data-dsw="#e03131"]'); await p.waitForTimeout(150);
  await p.fill('#dwdlg [data-df="fs"]', "20"); await p.waitForTimeout(200);
  if (OUT) await p.screenshot({ path: OUT + "/callout-options.png" });
  await p.click('#dwdlg .dwact [data-dx="close"]'); await p.waitForTimeout(150);
  const look = await p.evaluate(() => { const c = getComputedStyle(document.querySelector(".cobox")); return [c.borderTopColor, c.fontSize]; });
  ok(look[0] === "rgb(224, 49, 49)" && look[1] === "20px", "options: color and text size change the box");
  await p.click(".como"); await p.click('#dwdlg [data-dx="edit"]'); await p.waitForTimeout(300);
  const h = await p.evaluate(() => { const r = document.querySelector(".dwh").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }), was = (await recs(p))[0].pts[0];
  await drag(p, h, [50, 30]); await p.click('#dw-card [data-dw-k="done"]'); await p.waitForTimeout(150); await p.click('#dwdlg .dwact [data-dx="close"]');
  const now = (await recs(p))[0].pts[0];
  ok(now[0] < was[0] && now[1] > was[1] && joined(await see(p)), "options: Move the tip points the line at another spot");
  await p.focus(".cotx"); const k0 = (await recs(p))[0]; await p.keyboard.press("ArrowRight"); await p.keyboard.press("Shift+ArrowRight"); const k1 = (await recs(p))[0];
  ok(k1.x === k0.x + 10 && k1.bw > k0.bw, "keyboard: arrow keys move the box, Shift resizes it");

  const id = (await recs(p))[0].id;
  ok(await p.evaluate(() => { window.OSAP_PLACES.open(); return /Pump house/.test(document.body.textContent) && /Callout box/.test(document.body.textContent); }), "My places lists the box by its words");
  await p.evaluate((id) => document.querySelector('[data-pli="dw:' + id + '"]').click(), id); await p.waitForTimeout(250);
  ok(!(await p.$(".cobox")), "My places: its on/off box hides it");
  await p.evaluate((id) => { document.querySelector('[data-pli="dw:' + id + '"]').click(); window.OSAP_PLACES.close(); }, id); await p.waitForTimeout(250);
  ok(!!(await p.$(".cobox")) && await p.evaluate(() => /Pump house/.test(window.OSAP_WS.kml())), "ticked again it shows, and the KML carries its words");

  // right-click > Plans > Callout box here; left empty, it is not kept
  await p.mouse.click(B.l + B.w * 0.25, B.t + B.h * 0.3, { button: "right" }); await p.waitForTimeout(200);
  await p.click('#atk-ring [data-rk="plans"]'); await p.click('#atk-pop [data-pk="dwbox"]'); await p.waitForTimeout(250);
  ok((await p.$$(".cobox")).length === 2 && await p.evaluate(() => document.activeElement.classList.contains("cota")), "right-click > Plans > Callout box here opens one at that spot");
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok((await p.$$(".cobox")).length === 1 && (await recs(p)).length === 1, "a box left empty is not kept");

  const pre = (await recs(p))[0];
  await p.reload({ waitUntil: "domcontentloaded" }); await ready(p);
  const post = (await recs(p))[0], rs = await see(p);
  ok(!!rs && joined(rs) && post.x === pre.x && post.bw === pre.bw && post.bh === pre.bh && post.txt === pre.txt, "after a reload the box is back at its place and size, line attached");
  await p.click(".como"); await p.click('#dwdlg [data-dx="remove"]'); await p.waitForTimeout(150);
  ok(!(await p.$(".cobox")) && (await recs(p)).length === 0, "Delete takes it off the map");
  await p.click(".dwundo button"); await p.waitForTimeout(150);
  ok(!!(await p.$(".cobox")), "Undo brings it back");
  // another country's box: only while it is in a ticked My places folder, and on whichever turn of the world is on screen
  const far = (folder, off, lon) => p.evaluate(async ([folder, off, lon]) => {
    localStorage.setItem("osap-draw", JSON.stringify([{ id: "dw-faraway1", t: "callout", cc: "cu", pts: [[23, -82]], txt: "Havana", x: 60, y: -24, bw: 160 }]));
    localStorage.setItem("osap-places", JSON.stringify({ v: 2, folders: [{ id: "ffarx", name: "Far", parent: "" }], of: folder ? { "dw:dw-faraway1": "ffarx" } : {}, off: off ? { ffarx: 1 } : {}, hide: {}, open: {} }));
    window.__asapMap.setView([15, lon], 2, { animate: false }); document.dispatchEvent(new Event("osap:places")); await new Promise((r) => setTimeout(r, 400));
    const w = document.querySelector(".cowrap"); if (!w) return null;
    const c = window.__asapMap.getCenter(), at = window.__asapMap.latLngToContainerPoint([23, -82 + 360 * Math.round((c.lng + 82) / 360)]), m = document.getElementById("map").getBoundingClientRect(), o = w.getBoundingClientRect();
    return Math.abs(o.left - m.left - at.x) < 2 && Math.abs(o.top - m.top - at.y) < 2;
  }, [folder, off, lon]);
  ok((await far(false, false, -60)) === null, "a loose box from another country stays off this country's map");
  ok((await far(true, false, -60)) === true, "in a ticked folder it shows in any country, on its spot");
  ok((await far(true, true, -60)) === null, "folder unticked, it goes");
  ok((await far(true, false, 200)) === true, "with the Pacific in the middle it is drawn on the side of the world on screen");
  await p.evaluate(() => { localStorage.setItem("osap-draw", JSON.stringify([{ id: "dw-zzzz1", t: "callout", pts: [[14.79, 100.66]], txt: "ok", x: "1e99", y: null, bw: -5, bh: "x", fs: 999 }, { id: "dw-zzzz2", t: "callout", pts: [[14.79, 100.66]], txt: "  " }])); window.OSAP_DRAW.redraw(); });
  const bad = await recs(p);
  ok(bad.length === 1 && bad[0].x === 4000 && bad[0].y === -20 && bad[0].bw === 90 && bad[0].bh === 0 && bad[0].fs === 28, "a broken saved copy is put back within limits " + JSON.stringify(bad));
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}

// ---------- phone ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await p.evaluate(() => window.OSAP_DRAW.start("callout"));
  const B = await mapBox(p), spot = [Math.round(B.l + B.w * 0.45), Math.round(B.t + B.h * 0.35)];
  await p.touchscreen.tap(...spot); await p.waitForTimeout(300); await p.keyboard.type("Gate 2"); await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  const s = await see(p);
  ok((await recs(p)).length === 1 && joined(s) && s.x >= 0 && s.x + s.w <= 390, "phone: a tap places a box that fits the screen");
  const cdp = await ctx.newCDPSession(p), a = [s.x + 30, s.y + 14], T = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const c0 = await p.evaluate(() => window.__asapMap.getCenter());
  await T("touchStart", ...a); for (let i = 1; i <= 8; i++) await T("touchMove", a[0] + i * 3, a[1] + i * 10); await T("touchEnd"); await p.waitForTimeout(200);
  const t = await see(p), c1 = await p.evaluate(() => window.__asapMap.getCenter());
  ok(near(t.y, s.y + 80, 4) && near(t.x, s.x + 24, 4) && joined(t) && c0.lat === c1.lat, "phone: a finger drags the box, not the map");
  await T("touchStart", t.x + 30, t.y + 14); await p.waitForTimeout(800); const ring = await p.evaluate(() => document.getElementById("atk-ring").hidden); await T("touchEnd"); await p.waitForTimeout(200);
  ok(ring, "phone: holding a finger on a box does not open the map's menu");
  if (OUT) await p.screenshot({ path: OUT + "/callout-phone.png" });
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
