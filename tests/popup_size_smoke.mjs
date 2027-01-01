// Headless check of the map info box size cap (index.html: .leaflet-popup-content max size, .pophead, pinPopHead): a long box
// stops at its set height (desktop about 60% of the screen, at most 560 px; phone about half) and scrolls inside itself; its title
// stays pinned at the top and the close button stays in view while it scrolls; scrolling it never zooms the map; a short box is
// left as it was (no scroll bar, no change in height). The three title shapes OSAP pop-ups use are covered: a bold name with a
// tag (the radar boxes), a type line with a heading (weather, quakes), and a heading on its own (reports, places).
// Run from the repo root: node tests/popup_size_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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

const PARA = '<p class="obs" style="margin:4px 0">Flagged on 3 of 8 passes that listened here, on 3 days. The grade says how often it repeats and how independent the looks are, never what it is or who runs it. <a href="https://example.org/x">Record</a></p>';
const LONG = PARA.repeat(30);
// data-keep-pop keeps each one a map pop-up (not moved into the Details panel), as in the Map layout of owner's screenshot
const SHAPES = {
  boldtag: '<div class="pop rfipop" data-keep-pop="1"><b>Possible emitter</b> <span class="rfitag">C band, about 5.4 GHz</span>' + LONG + '<button type="button" class="last">Radar coverage from here</button></div>',
  tierh3: '<div class="pop" data-keep-pop="1"><div class="tier">Tropical cyclone</div><h3>Typhoon test</h3>' + LONG + '<button type="button" class="last">Open</button></div>',
  h3: '<div class="pop" data-keep-pop="1"><h3>Report title</h3>' + LONG + '<button type="button" class="last">Open</button></div>',
  short: '<div class="pop" data-keep-pop="1"><h3>Short box</h3><p>One line.</p></div>',
};

async function open(viewport, phone) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.__asapMap, null, { timeout: 60000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errors };
}
const show = (p, html) => p.evaluate(async (html) => {
  const m = window.__asapMap; m.closePopup();
  L.popup({ maxWidth: 380, noCenter: true }).setLatLng(m.getCenter()).setContent(html).openOn(m);
  await new Promise((r) => setTimeout(r, 400));
}, html);
const measure = (p) => p.evaluate(() => {
  const el = document.querySelector(".leaflet-popup"), body = el.querySelector(".leaflet-popup-content"), head = body.querySelector(".pophead");
  const x = el.querySelector(".leaflet-popup-close-button"), r = (e) => e && e.getBoundingClientRect();
  return { h: body.getBoundingClientRect().height, sh: body.scrollHeight, ch: body.clientHeight, w: body.getBoundingClientRect().width, vh: innerHeight, vw: innerWidth,
    head: head ? head.textContent.trim() : null, pinned: !!head && getComputedStyle(head).position === "sticky", bg: head && [getComputedStyle(head).backgroundImage, getComputedStyle(head).backgroundColor].join(" "), headTop: r(head) && r(head).top, bodyTop: r(body).top,
    x: r(x) && { top: r(x).top, bottom: r(x).bottom, right: r(x).right }, mapTop: window.__asapMap.getContainer().getBoundingClientRect().top };
});

// desktop
{
  const { ctx, p, errors } = await open({ width: 1360, height: 860 }, false);
  for (const k of ["boldtag", "tierh3", "h3"]) {
    await show(p, SHAPES[k]);
    const a = await measure(p);
    const cap = Math.min(0.6 * a.vh, 560);
    ok(a.h <= cap + 1 && a.sh > a.ch + 100, `desktop ${k}: the box stops at its set height and scrolls ${JSON.stringify({ h: Math.round(a.h), cap: Math.round(cap), sh: a.sh })}`);
    ok(a.w <= Math.min(440, a.vw - 48) + 1, `desktop ${k}: the box keeps its set width (${Math.round(a.w)} px)`);
    const want = { boldtag: /^Possible emitter\s+C band, about 5\.4 GHz$/, tierh3: /^Tropical cyclone\s*Typhoon test$/, h3: /^Report title$/ }[k];
    ok(a.pinned && want.test(a.head || ""), `desktop ${k}: the title is pinned: "${a.head}"`);
    // a plain background color was drawn a second time across the map where Chrome has no graphics card (31 Dec 2026), which
    // headless Chrome does not show, so this holds the style that avoids it: a solid gradient that still hides the text under it
    ok(/^linear-gradient\((rgb\([^)]*\)), \1\) rgba\(0, 0, 0, 0\)$/.test(a.bg || ""), `desktop ${k}: the pinned title is backed by a solid gradient, not a plain color (${a.bg})`);
    const z0 = await p.evaluate(() => window.__asapMap.getZoom());
    const box = await p.evaluate(() => { const b = document.querySelector(".leaflet-popup-content").getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    await p.mouse.move(box.x, box.y);
    for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, 400); await p.waitForTimeout(60); }
    await p.waitForTimeout(500);
    const b = await measure(p), st = await p.evaluate(() => document.querySelector(".leaflet-popup-content").scrollTop), z1 = await p.evaluate(() => window.__asapMap.getZoom());
    ok(st > 300, `desktop ${k}: the wheel scrolls the box (scrollTop ${st})`);
    ok(z1 === z0, `desktop ${k}: the map did not zoom while the box scrolled (${z0} -> ${z1})`);
    ok(b.pinned && Math.abs(b.headTop - b.bodyTop) < 2, `desktop ${k}: the title is still at the top after scrolling`);
    ok(!!b.x && b.x.top >= b.mapTop && b.x.bottom <= b.vh && b.x.right <= b.vw, `desktop ${k}: the close button is in view`);
    // the last button can be reached
    await p.evaluate(() => { const b = document.querySelector(".leaflet-popup-content"); b.scrollTop = b.scrollHeight; }); await p.waitForTimeout(100);
    const last = await p.evaluate(() => { const b = document.querySelector(".leaflet-popup-content").getBoundingClientRect(), l = document.querySelector(".leaflet-popup .last").getBoundingClientRect(); return l.bottom <= b.bottom + 1 && l.top >= b.top - 1; });
    ok(last, `desktop ${k}: the last button is reachable at the end of the scroll`);
    if (OUT && k === "boldtag") await p.screenshot({ path: OUT + "/popup-desktop-scrolled.png" });
  }
  await show(p, SHAPES.short);
  const s = await measure(p);
  ok(s.sh <= s.ch + 1 && s.h < 200, `desktop short: a short box does not scroll and keeps its own height (${Math.round(s.h)} px)`);
  // the close button closes it
  await p.click(".leaflet-popup-close-button"); await p.waitForTimeout(300);
  ok(!(await p.$(".leaflet-popup")), "desktop: the close button closes the box");
  ok(!errors.length, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}

// phone
{
  const { ctx, p, errors } = await open({ width: 390, height: 844 }, true);
  await show(p, SHAPES.boldtag);
  const a = await measure(p);
  ok(a.h <= 0.48 * a.vh + 1 && a.sh > a.ch, `phone: the box stops at about half the screen and scrolls ${JSON.stringify({ h: Math.round(a.h), vh: a.vh })}`);
  ok(a.w <= a.vw - 90 + 1, `phone: the box fits the width (${Math.round(a.w)} of ${a.vw})`);
  ok(a.pinned, `phone: the title is pinned: "${a.head}"`);
  const ta = await p.evaluate(() => getComputedStyle(document.querySelector(".leaflet-popup-content")).touchAction);
  ok(/pan-y/.test(ta), "phone: the box can be scrolled by touch (touch-action " + ta + ")");
  if (OUT) await p.screenshot({ path: OUT + "/popup-phone.png" });
  ok(!errors.length, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}

await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
