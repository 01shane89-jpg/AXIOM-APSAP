// The picture layer stack (assets/osap-stack.js, owner 21 Dec 2026: "stack multiple layers and adjust the opacity"): each picture
// layer (tiles, image overlays) is moved into a pane of its own, in one band above the base map and below every shape and pin;
// a picture first takes the place its module gave it, and a moved one keeps its place; the Layers pane lists them top first with up and down buttons and an opacity slider; the order and the
// opacity are kept on this device and come back after a reload. Weather pictures join the stack too.
// Run from the repo root: node tests/layer_stack_smoke.mjs   (needs the playwright package and Chromium)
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
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const wait = (p, ms) => p.waitForTimeout(ms);
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1600, height: 900 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
const errors = [];
async function open() {
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_PLACES && window.OSAP_DESK && window.OSAP_DESK.on() && window.OSAP_STACK, null, { timeout: 60000 }); await wait(p, 2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await wait(p, 300);
  return p;
}
const ON = ["ly:hs-world", "ly:pop-1", "ly:rl-night"];
const state = (p) => p.evaluate(() => {
  const m = window.__asapMap, own = {};
  m.eachLayer((l) => { if (l._osapStk) { const e = l.getContainer ? l.getContainer() : l.getElement(); (own[l._osapStk] = own[l._osapStk] || []).push(e && e.parentNode && e.parentNode.getAttribute("data-stk")); } });
  const z = {}, op = {}; document.querySelectorAll("[data-stk]").forEach((x) => { z[x.getAttribute("data-stk")] = +x.style.zIndex; op[x.getAttribute("data-stk")] = +x.style.opacity; });
  return { top: window.OSAP_STACK.on(), own, z, op, rows: [...document.querySelectorAll("#deskl .dkstkr")].map((r) => r.getAttribute("data-dkstk")), ov: +getComputedStyle(m.getPane("overlayPane")).zIndex, mk: +getComputedStyle(m.getPane("markerPane")).zIndex };
});
let p = await open();
for (const k of ON) { await p.evaluate((k) => window.OSAP_PLACES.setLayer(k, true), k); await wait(p, 900); }
let s = await state(p);
ok(ON.every((k) => s.own[k] && s.own[k].every((x) => x === k)), "each picture layer sits in its own stack pane " + JSON.stringify(s.own));
ok(s.top.join() === "ly:pop-1,ly:rl-night,ly:hs-world", "a picture takes the place its module gave it (population over the base-map layers), newest on top among equals " + s.top.join());
ok(s.z["ly:pop-1"] > s.z["ly:rl-night"] && s.z["ly:rl-night"] > s.z["ly:hs-world"], "the panes stack in that order " + JSON.stringify(s.z));
ok(Object.values(s.z).every((z) => z >= 300 && z < s.ov && z < s.mk), "pictures sit below every shape and pin (" + s.ov + ", " + s.mk + ")");
ok(s.rows.join() === s.top.join(), "the Layers pane lists them top first " + s.rows.join());
ok(await p.evaluate(() => { const r = document.querySelectorAll("#deskl .dkstkr"); return r[0].querySelector("[data-dkstkup]").disabled && r[r.length - 1].querySelector("[data-dkstkdn]").disabled; }), "the top one cannot go up, the bottom one cannot go down");
// move the top one down
await p.click('#deskl [data-dkstkdn="ly:pop-1"]'); await wait(p, 300);
s = await state(p);
ok(s.top.join() === "ly:rl-night,ly:pop-1,ly:hs-world" && s.z["ly:rl-night"] > s.z["ly:pop-1"], "Move down puts it under the next one " + s.top.join());
ok(s.rows.join() === s.top.join(), "and the list follows");
// fade one
await p.evaluate(() => { const r = document.querySelector('#deskl [data-dkstkop="ly:pop-1"]'); r.value = "40"; r.dispatchEvent(new Event("input", { bubbles: true })); }); await wait(p, 200);
s = await state(p);
ok(Math.abs(s.op["ly:pop-1"] - 0.4) < 0.01 && s.op["ly:hs-world"] === 1, "the slider fades that picture only " + JSON.stringify(s.op));
ok(await p.evaluate(() => /40%/.test(document.querySelector('#deskl [data-dkstk="ly:pop-1"] output').textContent)), "and shows 40%");
// weather pictures join the stack
await p.evaluate(() => window.OSAP_PLACES.setLayer("ly:wxl-radar", true)); await wait(p, 1500);
s = await state(p);
ok(s.top[0] === "ly:wxl-radar" && (s.own["ly:wxl-radar"] || []).length > 0 && s.own["ly:wxl-radar"].every((x) => x === "ly:wxl-radar"), "rain radar joins the stack on top (" + ((s.own["ly:wxl-radar"] || []).length) + " pictures)");
await p.evaluate(() => window.OSAP_PLACES.setLayer("ly:wxl-radar", false)); await wait(p, 600);
s = await state(p);
ok(s.top.indexOf("ly:wxl-radar") < 0 && s.rows.indexOf("ly:wxl-radar") < 0, "switched off, it leaves the stack and the list");
// a reload keeps the order and the fade
const kept = await p.evaluate(() => JSON.parse(localStorage.getItem("osap-stack") || "{}"));
await p.close();
p = await open();
for (const k of ["ly:pop-1", "ly:hs-world", "ly:rl-night"]) { await p.evaluate((k) => window.OSAP_PLACES.setLayer(k, true), k); await wait(p, 900); }
s = await state(p);
ok(s.top.join() === "ly:rl-night,ly:pop-1,ly:hs-world", "after a reload the kept order comes back " + s.top.join() + " " + JSON.stringify(kept.order));
ok(Math.abs(s.op["ly:pop-1"] - 0.4) < 0.01, "and so does the fade");
// only picture rows take part; nothing owner-only
ok(await p.evaluate(() => window.OSAP_STACK.rows().every((k) => !/rfi|gnss|dark|radar|quiet|ugf|elint|masint/.test(k))), "the stack lists no owner-only layer");
ok(await p.evaluate(() => { let bad = 0; window.__asapMap.eachLayer((l) => { if ((l instanceof L.Marker || l instanceof L.Path) && l._osapStk) bad++; }); return bad === 0; }), "shapes and pins are never moved into the stack");
ok(errors.length === 0, "no page errors " + errors.join(" | "));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
