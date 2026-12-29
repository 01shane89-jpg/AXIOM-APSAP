// Headless check of map point icons (assets/osap-milsym.js): the picker (side, common icons, search over every function name, unit
// size), NATO symbols for military units and plain pictures for every other military and planning code (a point saved with a
// NATO symbol before shows the matching picture), shapes and pins, recently used, default marker, an invalid stored icon ignored, and the icon kept
// after a reload.
// Run from the repo root: node tests/milsym_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);
const pts = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("osap-atak-pts") || "[]"));
const photos = (p, pid) => p.evaluate((pid) => window.OSAP_POINTS.photos(pid).then((a) => a.map((r) => ({ id: r.id, size: r.size, type: r.type, sha256: r.sha256, camera: r.camera, name: r.name }))), pid);

async function open(opts, ctxIn) {
  const ctx = ctxIn || await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [];
  if (!ctxIn) {
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  }
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base, { waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_POINTS, null, { timeout: 60000 }); await p.waitForTimeout(3500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}


const sym = (p) => p.evaluate(() => (JSON.parse(localStorage.getItem("osap-atak-pts") || "[]")[0] || {}).sym || "");
// ---------- phone ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  ok(await p.evaluate(() => !window.ms && !window.OSAP_MSCAT), "phone: the NATO library and the icon names are not loaded until they are needed");
  await p.click('#atk-tools [data-atk="point"]'); await p.click('#atk-pop [data-pk="centre"]'); await p.waitForTimeout(200);
  ok(await shown(p, "#pt-ed .pt-icb") && /Default marker/.test(await p.textContent("#pt-ed .pt-icl")), "phone: the point sheet has an Icon row showing the default marker");
  await p.click('#pt-ed [data-pe="icon"]');
  ok(await shown(p, "#ms-pick"), "phone: Change opens the icon picker");
  await p.waitForFunction(() => document.querySelectorAll("#ms-pick .ms-c").length > 0, null, { timeout: 20000 });
  ok(await p.evaluate(() => document.querySelectorAll("#ms-pick .ms-c").length > 80 && [...document.querySelectorAll("#ms-pick .ms-c")].every((b) => b.querySelector("svg") && b.textContent.trim())), "phone: the common icons show at once, each a picture with its name");
  await p.waitForFunction(() => window.ms && !/36 36/.test(document.querySelector('#ms-pick .ms-c[data-fn="10:121100"] svg').getAttribute("viewBox")), null, { timeout: 20000 }).catch(() => {});
  ok(await p.evaluate(() => { const nato = (f) => { const s = document.querySelector('#ms-pick .ms-c[data-fn="' + f + '"] svg'); return s && s.getAttribute("viewBox") !== "0 0 36 36"; };
    return ["10:121100", "10:110000", "10:161300", "15:120200", "15:110900"].every(nato) && !["01:110104", "30:120000", "20:120802", "15:140100", "25:130300", "40:110600"].some(nato); }), "phone: units, tanks and guns are NATO symbols; jets, ships, bases, trucks, plan points and events are pictures");
  const pk = await p.evaluate(() => { const r = document.getElementById("ms-pick").getBoundingClientRect(), m = document.getElementById("map").getBoundingClientRect(); return { l: r.left - m.left, w: r.width, mw: m.width }; });
  ok(pk.l <= 1 && Math.abs(pk.w - pk.mw) <= 2, "phone: the picker is a bottom sheet across the map " + JSON.stringify(pk));
  ok(await p.evaluate(() => document.querySelectorAll("#ms-pick [data-aff]").length === 4 && document.querySelector('#ms-pick [data-aff="1"]').getAttribute("aria-checked") === "true"), "phone: four sides to pick from, none picked to start");
  // search: infantry, hostile, company, HQ
  await p.click('#ms-pick [data-aff="6"]');
  await p.fill("#ms-pick .ms-q", "infantry"); await p.waitForSelector("#ms-pick .ms-fn", { timeout: 20000 });
  const inf = await p.evaluate(() => [...document.querySelectorAll("#ms-pick .ms-fn")].map((b) => b.getAttribute("data-fn") + " " + b.querySelector("b").textContent));
  ok(inf.some((s) => s === "10:121100 Infantry"), "phone: search finds Infantry (" + inf.length + " results)");
  await p.click('#ms-pick [data-fn="10:121100"]'); await p.waitForTimeout(150);
  await p.selectOption('#ms-pick [data-md="ech"]', "15");
  ok(/^Infantry · Company, battery, troop · hostile \(your mark\)$/.test(await p.textContent("#ms-pick .ms-desc")), "phone: preview names the icon in plain words: " + (await p.textContent("#ms-pick .ms-desc")));
  if (OUT) await p.screenshot({ path: OUT + "/phone-picker.png" });
  await p.click('#ms-pick [data-mk="use"]'); await p.waitForTimeout(300);
  ok((await sym(p)) === "ms:10061000151211000000", "phone: the point keeps its code for KML and ATAK exports: " + (await sym(p)));
  ok(!(await shown(p, "#ms-pick")) && await shown(p, "#pt-ed"), "phone: back on the point sheet after choosing");
  ok(await p.evaluate(() => { const m = document.querySelector(".leaflet-atakpane-pane .atk-pt.atk-sym"); return !!m && !!m.querySelector("svg") && m.getBoundingClientRect().width > 20 && m.querySelector("svg").innerHTML.includes("rgb(255,128,128)"); }), "phone: the map shows the NATO symbol in the frame of the side picked");
  ok(/Infantry/.test(await p.textContent("#pt-ed .pt-icl")), "phone: the Icon row names the icon");
  // another side and another icon change the code
  await p.click('#pt-ed [data-pe="icon"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.querySelector('#ms-pick [data-aff="6"]').getAttribute("aria-checked") === "true" && !!document.querySelector('#ms-pick [data-fn="10:121100"][aria-pressed="true"]')), "phone: reopening the picker keeps the current icon selected");
  await p.click('#ms-pick [data-aff="3"]');
  await p.click('#ms-pick [data-fn="01:110200"]'); await p.click('#ms-pick [data-mk="use"]'); await p.waitForTimeout(200);
  ok(/^ms:10030100001102000000$/.test(await sym(p)), "phone: a friendly helicopter is saved: " + (await sym(p)));
  // recent row, shapes and pins
  await p.click('#pt-ed [data-pe="icon"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.querySelectorAll("#ms-pick .ms-rec [data-sym]").length) === 2, "phone: recently used shows the two icons used");
  await p.click('#ms-pick [data-tab="shp"]');
  await p.click('#ms-pick [data-sym="sh:diamond:e03131"]'); await p.waitForTimeout(200);
  ok((await sym(p)) === "sh:diamond:e03131", "phone: a red diamond shape can be chosen");
  await p.click('#pt-ed [data-pe="icon"]'); await p.click('#ms-pick [data-sym="ms:10061000151211000000"]'); await p.waitForTimeout(200);
  ok((await sym(p)) === "ms:10061000151211000000", "phone: tapping a recent icon uses it at once");
  await p.click('#pt-ed [data-pe="icon"]'); await p.click('#ms-pick [data-tab="shp"]'); await p.click('#ms-pick [data-sym="pn:1a73e8"]'); await p.waitForTimeout(200);
  ok((await sym(p)) === "pn:1a73e8", "phone: a blue pin can be chosen");
  await p.click('#pt-ed [data-pe="icon"]'); await p.click('#ms-pick [data-tab="shp"]'); await p.click('#ms-pick [data-sym=""]'); await p.waitForTimeout(200);
  ok((await sym(p)) === "" && await p.evaluate(() => !document.querySelector(".atk-pt.atk-sym") && !!document.querySelector(".atk-pt i")), "phone: Default puts the teal diamond back");
  // a tampered icon string is ignored, never drawn into the page
  await p.evaluate(() => { const a = JSON.parse(localStorage.getItem("osap-atak-pts")); a[0].sym = 'sh:"><img src=x onerror=alert(1)>:ff0000'; localStorage.setItem("osap-atak-pts", JSON.stringify(a)); window.OSAP_ATAK.pts.draw(); });
  ok(await p.evaluate(() => !document.querySelector(".atk-pt img") && !!document.querySelector(".atk-pt i")), "phone: an invalid stored icon falls back to the default marker");
  // side, size and headquarters are drawn from the code; a unit without the library still shows a picture
  const nt = await p.evaluate(() => { const M = window.OSAP_MSYM, h = (d) => M.draw("ms:" + d).html, f = h("10031000001211000000"), co = h("10031000151211000000"), hq = M.draw("ms:10031002001211000000"), un = h("10011000001211000000"), ms = window.ms;
    window.ms = null; const off = M.draw("ms:10031000161211000000"); window.ms = ms;
    return { side: f !== un && /128,224,255/.test(f) && /255,255,128/.test(un), size: co !== f, staff: hq.ay > hq.cy + 10, off: /36 36/.test(off.html) && /1d6ff2/.test(off.html) }; });
  ok(nt.side && nt.size && nt.staff && nt.off, "NATO units show side, size and headquarters staff, and the plain picture while the library is missing " + JSON.stringify(nt));
  // back button and escape close the picker only
  await p.click('#pt-ed [data-pe="icon"]'); await p.click('#ms-pick [data-mk="back"]');
  ok(!(await shown(p, "#ms-pick")) && await shown(p, "#pt-ed"), "phone: Back returns to the point sheet");
  // after a reload the icon is drawn again
  await p.click('#pt-ed [data-pe="icon"]'); await p.click('#ms-pick [data-sym="ms:10061000151211000000"]'); await p.waitForTimeout(200);
  await p.click('#pt-ed .pt-foot [data-pe="x"]');
  const r2 = await open(null, ctx);
  await r2.p.waitForFunction(() => !!document.querySelector(".atk-pt.atk-sym svg"), null, { timeout: 20000 }).catch(() => {});
  ok(await r2.p.evaluate(() => !!document.querySelector(".atk-pt.atk-sym svg")), "phone: after a reload the point still shows its icon");
  await r2.p.evaluate(() => { document.querySelector(".leaflet-atakpane-pane .atk-pt").dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await r2.p.waitForTimeout(500);
  ok(/Infantry · Company, battery, troop · hostile/.test(await r2.p.textContent(".leaflet-popup .atk-psym").catch(() => "")), "phone: the popup names the icon");
  if (OUT) await r2.p.screenshot({ path: OUT + "/phone-map-symbol.png" });
  // points saved with a NATO symbol before 28 Dec 2026 keep their code and show the matching picture, whatever the code
  const old = await r2.p.evaluate(async () => {
    const M = window.OSAP_MSYM, S = window.OSAP_SYM; await M.load();
    const C = window.OSAP_MSCAT, bad = [], same = {}; let n = 0;
    C.order.forEach((set) => C.e[set].forEach((f) => { if (f[1][0] === "{") return; n++; const r = M.draw("ms:1003" + set + "0000" + f[0] + "0000"), k = M.picOf(set, f[0]); if (!r || !/<svg/.test(r.html) || (k !== "+" && !S.d[k])) bad.push(set + ":" + f[0] + " " + k); same[k] = 1; if (/NATO|2525/.test(M.label("ms:1003" + set + "0000" + f[0] + "0000"))) bad.push("name " + f[1]); }));
    return { n, kinds: Object.keys(same).length, bad: bad.slice(0, 8), bridge: M.picOf("20", "110701"), hosp: /D7|e03131/.test(M.draw("ms:10042000001207020000").html), sub: M.picOf("35", "110100"), jet: M.picOf("01", "110104"), cp: M.picOf("25", "130300"), odd: !!M.draw("ms:10039900009999990000") };
  });
  ok(old.n > 800 && old.bad.length === 0 && old.kinds > 100, "every old code draws a picture and has a plain name " + JSON.stringify(old));
  ok(old.bridge === "i_bridge" && old.hosp && old.sub === "u_sub" && old.jet === "u_jet" && old.cp === "g_check" && old.odd, "old codes match: bridge, hospital red cross, submarine, fighter, checkpoint, and an unknown code still shows");
  ok(errors.length === 0 && r2.errors.length === 0, "phone: no page errors " + errors.concat(r2.errors).join(" | "));
  await ctx.close();
}
// ---------- desktop ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1400, height: 900 } });
  await p.click('#atk-tools [data-atk="point"]'); await p.click('#atk-pop [data-pk="centre"]'); await p.waitForTimeout(200);
  await p.click('#pt-ed [data-pe="icon"]');
  await p.waitForFunction(() => document.querySelectorAll("#ms-pick .ms-c").length > 0, null, { timeout: 20000 });
  const pk = await p.evaluate(() => { const r = document.getElementById("ms-pick").getBoundingClientRect(), m = document.getElementById("map").getBoundingClientRect(); return { right: m.right - r.right, w: r.width }; });
  ok(pk.right <= 1 && pk.w <= 402, "desktop: the picker is a side sheet " + JSON.stringify(pk));
  await p.fill("#ms-pick .ms-q", "checkpoint"); await p.waitForSelector("#ms-pick .ms-fn", { timeout: 20000 });
  ok(await p.evaluate(() => !!document.querySelector('#ms-pick [data-fn="25:130300"]')), "desktop: the search finds Checkpoint");
  // the Medical row: the red cross for hospitals first
  const med = await p.evaluate(() => [...document.querySelectorAll("#ms-pick .ms-med [data-sym]")].map((b) => b.getAttribute("data-sym") + "|" + b.title + "|" + !!b.querySelector("svg")));
  ok(med.length === 4 && med[0] === "sh:medcross:e03131|Hospital, red cross|true" && med.every((x) => /true$/.test(x)), "desktop: the Medical row offers the red cross first " + JSON.stringify(med));
  if (OUT) await p.screenshot({ path: OUT + "/desktop-picker.png" });
  await p.click('#ms-pick .ms-med [data-sym="sh:medcross:e03131"]'); await p.waitForTimeout(200);
  ok(!(await shown(p, "#ms-pick")) && /Hospital, red cross/.test(await p.textContent("#pt-ed .pt-icl")), "desktop: picking the red cross sets it on the point");
  await p.click('#pt-ed [data-pe="icon"]'); await p.waitForTimeout(300);
  await p.keyboard.press("Escape");
  ok(!(await shown(p, "#ms-pick")) && await shown(p, "#pt-ed"), "desktop: Escape closes the picker first, not the point sheet");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
