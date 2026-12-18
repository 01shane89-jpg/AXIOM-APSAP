// Headless check that the right-hand Details panel follows the feature in use (Shane, 14 Dec 2026: "on the right pannel- it
// should be displaying the details of whatever feature i am currently using. ie i am looking al the radar feature so the right
// info pannel should be displaying the radar details"). assets/osap-railfeat.js is the panel's hook; assets/osap-radarhub.js
// (locked: served only to the owner and the radar/geoint groups; this static server sends every file, as for the owner) fills it.
// Desktop: the section's button and switching a possible-emitter layer on both put the radar details in the Details panel in
// place of the Master timeline; its switches are the real layer switches; the emitters in the map view are listed and one opens
// its box; Back, every layer off, or another data set brings the timeline back; the card is marked owner-only.
// DENY: with the hub file not sent (a non-owner) there is no card and the timeline stays. Phone: the card takes the drag-up sheet.
// Run from the repo root: node tests/railfeat_smoke.mjs (OUT=dir saves a screenshot)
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
const NOW = Date.now(), DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10);
const site = (id, la, lo, g, st) => ({ id, la, lo, r: 9, cells: 3, st, hits: 6, looks: 9, days: 6, geo: 2, cf: { g }, recent: [2, 3], base: [4, 6], first: iso(NOW - 80 * DAY), last: iso(NOW - 3 * DAY), passes: [] });
const RFI = { schema: "osap-rfi/1", rules: "rfi-v1", built: new Date(NOW - 40 * 60e3).toISOString(), window: { days: 90, recent: 30, oldest: iso(NOW - 89 * DAY), newest: iso(NOW - DAY), complete: true },
  counts: { scenes: 1000, sites: 3, new: 1, quiet: 0, conf: { high: 1, moderate: 1, low: 1 } },
  sites: [site("rfi-a", 13.75, 100.5, "low", "recurring"), site("rfi-b", 13.9, 100.6, "high", "new"), site("rfi-far", -30, 150, "moderate", "recurring")] };
const NIS = { schema: "osap-nisar/1", frames: 50, window: { days: 48, complete: true }, sites: [{ id: "nis-a", la: 13.8, lo: 100.4, r: 10, hits: 4, looks: 6, days: 5, g: 1, mhz: [1240], first: iso(NOW - 20 * DAY), last: iso(NOW - 2 * DAY), isr: 3 }] };

async function open(opts, { hub = true } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/\/locked\/live-rfi\/rfi\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(RFI) }));
  await ctx.route(/\/locked\/live-nisar\/nisar\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(NIS) }));
  if (!hub) await ctx.route(/\/assets\/osap-radarhub\.js/, (r) => r.fulfill({ status: 404, body: "" })); /* what a non-owner gets (osap-locked.js) */
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.removeItem("osap-rfi"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_RAILFEAT && window.__asapMap && document.getElementById("ml-rfi"), null, { timeout: 90000 });
  if (hub) await p.waitForFunction(() => window.OSAP_RADARHUB && document.querySelector("#ml-elint-rows #ml-rfi"), null, { timeout: 60000 });
  await p.waitForTimeout(1200);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errors };
}
const railState = (p) => p.evaluate(() => {
  const f = document.getElementById("rail-feat"), t = document.getElementById("rail-timeline"), vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0;
  return { card: vis(f), timeline: vis(t), title: f ? (f.querySelector(".rft") || {}).textContent : "", back: f ? (f.querySelector(".rfback") || {}).textContent : "",
    locked: !!f && f.hasAttribute("data-osap-locked"), text: f && vis(f) ? f.textContent : "", items: f ? f.querySelectorAll("[data-rfsite]").length : 0, view: document.documentElement.getAttribute("data-view") };
});

// ---------- desktop, owner ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1600, height: 900 } });
  /* Shane's layout in his screenshot: the map and the Details panel, the Reports panel not showing */
  await p.evaluate(() => { document.getElementById("rv").hidden = true; window.__asapMap.invalidateSize(); return 0; });
  /* the map moved before the section is ever opened (start-up registration must already hold) */
  await p.evaluate(() => { window.__asapMap.panBy([40, 20], { animate: false }); return 0; }); await p.waitForTimeout(300);
  ok(errors.length === 0, "desktop: moving the map before the section is opened raises no error " + errors.join(" | "));
  let s = await railState(p);
  ok(s.view === "timeline" && s.timeline && !s.card, "desktop: the Details panel starts on the Master timeline " + JSON.stringify({ view: s.view, timeline: s.timeline, card: s.card }));
  await p.evaluate(() => window.OSAP_RADARHUB.elint.open());
  await p.waitForTimeout(500);
  s = await railState(p);
  ok(s.card && !s.timeline, "desktop: the section's button puts its details in the Details panel in place of the Master timeline " + JSON.stringify({ card: s.card, timeline: s.timeline }));
  ok(/ELINT/.test(s.title), "desktop: the card is titled after the section: " + JSON.stringify(s.title));
  ok(/Back to /.test(s.back), "desktop: a Back button names the data set it returns to: " + JSON.stringify(s.back));
  ok(s.locked, "desktop: the card is marked owner-only (left out of QA screenshots)");
  ok(/Possible radar emitters/.test(s.text) && /Layers/.test(s.text), "desktop: the card lists the layers and the emitter status");
  // the "yours only" tag holds its own text and sits clear of the words after it (it was squeezed to 10 px and ran over
  // "A possible emitter", training-video capture 15 Dec 2026)
  const tag = await p.evaluate(() => { const t = document.querySelector("#rail-feat .rhtag"); if (!t) return null;
    const r = t.getBoundingClientRect(), g = document.createRange(), n = t.nextSibling; let after = null;
    if (n && n.nodeType === 3 && n.textContent.length > 2) { g.setStart(n, 2); g.setEnd(n, 3); after = g.getBoundingClientRect(); }
    return { w: Math.round(r.width), sw: t.scrollWidth, cw: t.clientWidth, right: Math.round(r.right), top: Math.round(r.top), nextLeft: after && Math.round(after.left), nextTop: after && Math.round(after.top) }; });
  ok(tag && tag.w >= 40 && tag.sw <= tag.cw + 1 && (tag.nextLeft == null || tag.nextTop > tag.top + 4 || tag.nextLeft >= tag.right),
    "desktop: the yours-only tag fits its text and does not run over the words after it " + JSON.stringify(tag));
  await p.keyboard.press("Escape");
  // a switch in the card is the real layer switch
  await p.click('#rail-feat [data-rfrow="ml-rfi"]');
  await p.waitForFunction(() => window.OSAP_RFI && window.OSAP_RFI.on() && !!window.OSAP_RFI.data(), null, { timeout: 20000 }).catch(() => {});
  await p.evaluate(() => { window.__asapMap.setView([13.8, 100.5], 8, { animate: false }); return 0; });
  await p.waitForTimeout(1600);
  s = await railState(p);
  ok(await p.evaluate(() => window.OSAP_RFI.on() && document.querySelector('#ml-rfi [data-rfi="on"]').checked), "desktop: the card's switch turns the emitter layer on (same switch as in Map overlays)");
  ok(await p.evaluate(() => document.querySelector('#rail-feat [data-rfrow="ml-rfi"]').getAttribute("aria-pressed") === "true"), "desktop: the card shows that layer as on");
  ok(s.items === 3 && /3 possible emitters here: 2 C band, 1 L band/.test(s.text), "desktop: the emitters in the map view are listed, the far one left out " + JSON.stringify({ items: s.items, text: s.text.match(/\d+ possible emitters? here[^.]*\./) }));
  const first = await p.evaluate(() => document.querySelector("#rail-feat [data-rfsite]").getAttribute("data-rfsite"));
  ok(first === "rfi-b", "desktop: the high-confidence emitter is listed first: " + first);
  if (OUT) await p.screenshot({ path: OUT + "/railfeat-desktop.png" });
  await p.click('#rail-feat [data-rfsite="rfi-a"]');
  await p.waitForTimeout(900);
  ok(await p.evaluate(() => { const e = document.querySelector(".leaflet-popup .rfipop, #popdock .rfipop, #rv-pkg:not([hidden]) .pkgpop"); return !!e && /Possible emitter/.test(e.textContent); }), "desktop: tapping a listed emitter opens its box (on the map, or in the Reports panel when that is showing)");
  await p.evaluate(() => { window.__asapMap.closePopup(); const x = document.querySelector("#rv-pkg:not([hidden]) .pkghead .x"); if (x) x.click(); return 0; });
  await p.waitForTimeout(300);
  // Back brings the timeline back
  await p.click("#rail-feat .rfback");
  await p.waitForTimeout(300);
  s = await railState(p);
  ok(!s.card && s.timeline, "desktop: Back brings the Master timeline back");
  // switching an emitter layer on in Map overlays shows the card again; all off hides it
  await p.evaluate(() => { const i = document.querySelector('#ml-rfi [data-rfi="on"]'); i.click(); });
  await p.waitForTimeout(300);
  ok(!(await railState(p)).card, "desktop: turning the last layer off leaves the timeline");
  await p.evaluate(() => { const i = document.querySelector('#ml-rfi [data-rfi="on"]'); i.click(); });
  await p.waitForTimeout(400);
  ok((await railState(p)).card, "desktop: switching an emitter layer on in Map overlays shows the radar details");
  await p.evaluate(() => { const i = document.querySelector('#ml-rfi [data-rfi="on"]'); i.click(); });
  await p.waitForTimeout(400);
  s = await railState(p);
  ok(!s.card && s.timeline, "desktop: with every radar layer off again the timeline is back");
  // another data set opened while the card is up: the card goes
  await p.evaluate(() => window.OSAP_RADARHUB.elint.open()); await p.waitForTimeout(300);
  const other = await p.evaluate(() => { const b = [...document.querySelectorAll("[data-view]")].find((x) => x.tagName === "BUTTON" && x.getAttribute("data-view") !== "timeline"); if (!b) return null; b.click(); return b.getAttribute("data-view"); });
  await p.waitForTimeout(900);
  s = await railState(p);
  ok(other === null || (!s.card && s.view === other), "desktop: opening another data set puts its own details back " + JSON.stringify({ other, view: s.view, card: s.card }));
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- DENY: the hub file not sent (anyone but the owner and the radar/geoint grants) ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1600, height: 900 } }, { hub: false });
  const s = await railState(p);
  ok(!(await p.evaluate(() => !!window.OSAP_RADARHUB)) && !s.card && s.timeline, "DENY non-owner: no radar card, the timeline stays");
  ok(await p.evaluate(() => !document.querySelector("#rail-feat [data-rfrow], #rail-feat [data-rfsite]")), "DENY non-owner: nothing radar in the Details panel");
  ok(errors.length === 0, "non-owner: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- phone: the drag-up sheet follows the feature too (Shane, 18 Dec 2026: "The drag up panel should always be the
// latest tool I was using"); its bar names the feature ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.evaluate(() => window.OSAP_RADARHUB.elint.open()); await p.waitForTimeout(600);
  const s = await railState(p);
  ok(s.card && !s.timeline && /ELINT/.test(s.title), "phone: the section's button puts its card in the list sheet " + JSON.stringify({ card: s.card, title: s.title }));
  ok(/ELINT/.test(await p.evaluate(() => document.querySelector("#rail-handle .grab b").textContent)), "phone: the sheet bar names the feature");
  ok(await p.evaluate(() => { const h = document.getElementById("rail-handle"); return !!h && getComputedStyle(h).display !== "none"; }), "phone: the sheet's handle stays while the card shows");
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
