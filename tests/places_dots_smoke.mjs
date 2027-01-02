// Headless check of the three dots on a My places folder (assets/osap-places.js, owner 1 Jan 2027: "i want the three dots to the
// right of the folder and if clicked it will open the options"). Every folder and sub-folder has them at the right of its row;
// pointing at a row shows nothing more and does not change its height; a click opens the options whole on the screen; Escape, a
// click elsewhere and a second click close it; each option does its job. Desktop column and phone.
// Run from the repo root: node tests/places_dots_smoke.mjs   (needs playwright + Chromium; OUT=dir saves screenshots)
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
const TREE = { folders: [
  { id: "fsitx1", name: "SITREPs", parent: "", col: "#0c8599" }, { id: "fafgx1", name: "Afghanistan-Pakistan", parent: "fsitx1" }, { id: "findx1", name: "India (Manipur, Maoist, north-east)", parent: "fsitx1" },
  { id: "firqx1", name: "Iraq", parent: "fsitx1" }, { id: "farex1", name: "Areas", parent: "firqx1" }, { id: "fwatx1", name: "Watch areas", parent: "" }], of: { "pt:p1": ["firqx1"] }, off: {}, open: { fsitx1: 1 } };

await Promise.all([{ width: 1400, height: 900, tag: "desktop" }, { width: 390, height: 844, tag: "phone", mobile: true }].map(async (vp) => {
  const T = vp.tag, errors = [];
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile, deviceScaleFactor: 2 });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((t) => { try { if (!localStorage.getItem("osap-places")) { localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-places", JSON.stringify(t)); localStorage.setItem("osap-atak-pts", JSON.stringify([{ id: "p1", cc: "th", lat: 14.8, lon: 100.6, n: "Alpha", t: Date.now() }])); } } catch (e) {} }, TREE);
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_PLACES && window.OSAP_DESK && window.OSAP_WORK, null, { timeout: 60000 }); await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); window.OSAP_PLACES.open(); }); await p.waitForTimeout(600);
  const shot = async (n) => { if (OUT) await p.screenshot({ path: `${OUT}/dots-${T}-${n}.png` }); };
  const folder = (id) => p.evaluate((id) => JSON.parse(localStorage.getItem("osap-places")).folders.find((f) => f.id === id), id);
  const isOpen = () => p.evaluate(() => { const m = document.getElementById("plcmenu"); return !!m && !m.hidden; });
  const dot = (id) => p.click(`#plc [data-pldots="${id}"]`);
  const rows = () => p.evaluate(() => [...document.querySelectorAll("#plc .plf > .plr")].map((r) => {
    const a = r.getBoundingClientRect(), d = r.querySelector(".pldots"), b = d ? d.getBoundingClientRect() : { width: 0 };
    return { h: a.height, gap: a.right - b.right, w: b.width, mid: d ? Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) : 99, see: [...r.querySelectorAll("button,select")].filter((x) => x.getClientRects().length).map((x) => x.className || x.textContent) };
  }));
  const r0 = await rows(); await shot("closed");
  ok(r0.length === 5 && r0.every((r) => r.w >= 24 && r.gap >= 0 && r.gap < 12 && r.mid < 6), T + ": every folder and sub-folder has the dots at the right of its row " + JSON.stringify(r0.map((r) => [r.w, r.gap, r.mid])));
  if (!vp.mobile) {
    await p.hover('#plc li[data-f="firqx1"] > .plr .pln'); await p.waitForTimeout(150);
    ok(JSON.stringify(await rows()) === JSON.stringify(r0), T + ": pointing at a folder shows nothing more and moves nothing");
  }
  ok(!(await isOpen()), T + ": no options until the dots are clicked");
  for (const id of ["fsitx1", "firqx1", "fwatx1"]) {
    await dot(id);
    const b = await p.evaluate(() => { const r = document.getElementById("plcmenu").getBoundingClientRect(); const clear = [...document.querySelectorAll("#plc .pldots")].every((x) => { const d = x.getBoundingClientRect(); return r.right <= d.left || r.left >= d.right || r.bottom <= d.top || r.top >= d.bottom; });
      return { l: r.left, t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom, n: document.querySelector("#plcmenu .plmh").textContent, clear }; });
    ok(await isOpen() && b.l >= 0 && b.t >= 0 && b.r >= 0 && b.b >= 0, T + ": the options open whole on the screen " + JSON.stringify(b));
    ok(b.clear, T + ": and never on top of any folder's dots");
    if (id === "firqx1") await shot("open");
    await p.keyboard.press("Escape"); ok(!(await isOpen()), T + ": Escape closes them");
  }
  ok(await p.evaluate(() => document.activeElement.getAttribute("data-pldots") === "fwatx1"), T + ": and the keyboard is back on the dots");
  await dot("firqx1"); await dot("firqx1"); ok(!(await isOpen()), T + ": a second click on the dots closes them");
  await dot("firqx1"); await dot("fafgx1"); ok(await p.evaluate(() => document.querySelector("#plcmenu .plmh").textContent === "Afghanistan-Pakistan" && document.querySelectorAll('.pldots[aria-expanded="true"]').length === 1), T + ": another folder's dots move the options to that folder");
  await p.click("#plc #plc-q"); ok(!(await isOpen()), T + ": a click elsewhere closes them");
  // the options
  await dot("firqx1"); await p.click('#plcmenu [data-plv="col:#f08c00"]'); await p.waitForTimeout(150);
  ok((await folder("firqx1")).col === "#f08c00" && !(await isOpen()), T + ": a colour is set from the options");
  await dot("firqx1"); await p.click('#plcmenu [data-plv="ren"]'); await p.waitForTimeout(100);
  await p.keyboard.press("Control+A"); await p.keyboard.type("Iraq and Syria"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
  ok((await folder("firqx1")).name === "Iraq and Syria", T + ": Rename");
  await dot("firqx1"); await p.click("#plcmenu [data-plsubs]"); await p.waitForTimeout(200);
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem("osap-places")).off.farex1 === 1), T + ": turn off all folders inside, on a sub-folder");
  await dot("firqx1"); await p.selectOption("#plcmenu select", "mv:fwatx1"); await p.waitForTimeout(150);
  ok((await folder("firqx1")).parent === "fwatx1", T + ": Move into");
  await dot("fafgx1"); await p.click('#plcmenu [data-pl="newf"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => document.activeElement.classList.contains("plnm")), T + ": New folder inside, its name ready to type"); await p.keyboard.press("Escape");
  await dot("fafgx1"); await p.click("#plcmenu [data-pladd]"); await p.waitForTimeout(300);
  ok(await p.evaluate(() => { const a = document.getElementById("plcadd"); return !!a && !a.hidden; }), T + ": Add layers opens the picker");
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  await dot("findx1"); await p.click('#plcmenu [data-plv="del"]'); await p.waitForTimeout(200);
  ok(!(await folder("findx1")) && await p.evaluate(() => JSON.parse(localStorage.getItem("osap-atak-pts")).length === 1), T + ": Delete folder; nothing saved is deleted");
  ok(errors.length === 0, T + ": no page errors " + errors.join(" | "));
  await ctx.close();
}));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
