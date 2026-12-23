// The Layers pane under the folder tree in the desktop left column (assets/osap-desk.js, owner 21 Dec 2026: the Google Earth
// style left panel, Places over Layers). It lists the page's own map layer switches by section (a projection: the same switches
// as the toolbar's Overlays and Weather), each section with a box that turns all its layers on or off and shows a dash when only
// some are on, a find box, a count of layers on, and it folds like the other card. Owner-only layers are never listed.
// Run from the repo root: node tests/layers_pane_smoke.mjs   (needs the playwright package and Chromium)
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
const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.OSAP_PLACES && window.OSAP_DESK && window.OSAP_DESK.on(), null, { timeout: 60000 }); await wait(p, 2500);
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await wait(p, 300);

const L = () => p.evaluate(() => window.OSAP_PLACES.layers());
const lyOn = (k) => p.evaluate((k) => { const x = window.OSAP_PLACES.layers().filter((r) => r.key === k)[0]; return x ? x.on : null; }, k);
const openGroup = (g) => p.evaluate((g) => { const b = [...document.querySelectorAll("#deskl [data-dklyg]")].find((x) => x.getAttribute("data-dklyg") === g); if (b && b.getAttribute("aria-expanded") !== "true") b.click(); }, g);
const gbox = (g) => p.evaluate((g) => { const c = [...document.querySelectorAll("#deskl [data-dklygall]")].find((x) => x.getAttribute("data-dklygall") === g); return c ? { checked: c.checked, mixed: c.indeterminate } : null; }, g);

// 1. the pane is under the tree, and lists every switchable map layer once, by section
ok(await p.evaluate(() => { const t = document.querySelector("#deskl .dktree"), l = document.querySelector("#deskl .dkly"); return !!t && !!l && t.getBoundingClientRect().bottom <= l.getBoundingClientRect().top + 1; }), "Layers sits under Saved data layers");
const all = await L(), open = all.filter((x) => !x.locked);
const sections = [...new Set(open.map((x) => x.section))];
ok(open.length > 40, "more than 40 map layers listed (" + open.length + ")");
ok(await p.evaluate(() => document.querySelectorAll("#deskl .dklyg").length) === sections.length, "one section per layer group (" + sections.length + ")");
ok(await p.evaluate(() => !document.querySelector("#deskl .dkly [data-osap-locked]")), "no owner-only layer in the pane");
// 2. a row's box is the toolbar's switch
const sm = sections.map((g) => ({ g, rows: open.filter((x) => x.section === g && !x.off && !/^ly:fx-/.test(x.key)) })).filter((s) => s.rows.length >= 2 && s.rows.length <= 5 && s.rows.every((x) => !x.on))[0];
ok(!!sm, "a small section to try: " + (sm && sm.g));
await openGroup(sm.g); await wait(p, 200);
const k1 = sm.rows[0].key;
await p.evaluate((k) => document.querySelector(`#deskl input[data-dkly="${k}"]`).click(), k1); await wait(p, 700);
ok(await lyOn(k1) === true, "ticking a row in Layers turns that layer on (" + k1 + ")");
ok(await p.evaluate(() => /\d+ on/.test(document.getElementById("deskl-lyn").textContent)), "the heading counts the layers on");
ok((await gbox(sm.g)).mixed === true, "with some of a section on, its box shows a dash");
// the same switch from the toolbar's side is reflected in the pane
await p.evaluate((k) => window.OSAP_PLACES.setLayer(k, false), k1); await wait(p, 600);
ok(await p.evaluate((k) => { const c = document.querySelector(`#deskl input[data-dkly="${k}"]`); return !!c && !c.checked; }, k1), "a layer switched off elsewhere shows off in the pane");
// 3. the section's box: all on, then all off
await p.evaluate((g) => [...document.querySelectorAll("#deskl [data-dklygall]")].find((x) => x.getAttribute("data-dklygall") === g).click(), sm.g); await wait(p, 1200);
const afterOn = await L();
ok(sm.rows.every((r) => afterOn.find((x) => x.key === r.key).on), "the section's box turns all its layers on");
ok((await gbox(sm.g)).checked === true, "then the section box is ticked");
await p.evaluate((g) => [...document.querySelectorAll("#deskl [data-dklygall]")].find((x) => x.getAttribute("data-dklygall") === g).click(), sm.g); await wait(p, 1200);
const afterOff = await L();
ok(sm.rows.every((r) => !afterOff.find((x) => x.key === r.key).on), "and off again");
// 4. find
await p.fill("#deskl .dklyq", "dams"); await wait(p, 300);
const names = await p.evaluate(() => [...document.querySelectorAll("#deskl .dklyr span:first-of-type")].map((s) => s.textContent));
ok(names.length >= 1 && names.some((n) => /dam/i.test(n)) && names.length < 10, "find narrows the list to matching layers (" + names.join(", ") + ")");
await p.fill("#deskl .dklyq", "zzqqxx"); await wait(p, 300);
ok(await p.evaluate(() => /No map layer by that name/.test(document.querySelector("#deskl .dklylist").textContent)), "find with no match says so");
await p.fill("#deskl .dklyq", ""); await wait(p, 300);
// 5. the card folds and is remembered
await p.click('#deskl [data-dkcard="ly"]'); await wait(p, 200);
ok(await p.evaluate(() => document.querySelector("#deskl .dkly").classList.contains("dkshut") && JSON.parse(localStorage.getItem("osap-desk-cards") || "{}").ly === 1), "Layers folds to its heading and is remembered");
await p.click('#deskl [data-dkcard="ly"]'); await wait(p, 200);
ok(await p.evaluate(() => !document.querySelector("#deskl .dkly").classList.contains("dkshut")), "and opens again");
ok(errors.length === 0, "no page errors " + errors.join(" | "));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
