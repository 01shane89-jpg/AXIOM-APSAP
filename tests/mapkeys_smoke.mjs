// Map controls for geolocation work in the real app (assets/osap-mapkeys.js, index.html setBase and peekShow): changing the base
// map keeps the spot, the zoom, a drawn marker and the layers; a map that stops short gives the zoom back afterwards; number keys
// switch maps and can be changed; holding the space bar shows the previous map at the same view and letting go returns; keys do
// nothing while typing, under a dialog or when switched off; H hides the panels; right-click > Open in opens the same spot and
// zoom elsewhere, Russian services only after the Leaving OSAP card. Outside hosts are answered here, so nothing leaves the machine.
// Run from the repo root: node tests/mapkeys_smoke.mjs   (SHOTS=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const root = process.cwd(), PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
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
const errors = [];
async function start(opt) {
  const ctx = await browser.newContext(Object.assign({ serviceWorkers: "block" }, opt)), opened = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const q = r.request(), u = q.url();
    if (q.resourceType() === "document") { opened.push(u); return r.fulfill({ status: 200, contentType: "text/html", body: "<title>outside</title>" }); }
    if (q.resourceType() === "image") return r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PNG });
    return r.abort();
  });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); if (!localStorage.getItem("asap-map-layers")) localStorage.setItem("asap-map-layers", '{"base":"sat"}'); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  const boot = async () => {
    await p.waitForFunction(() => window.TSAP && window.OSAP_MAPKEYS && window.OSAP_ATAK && document.getElementById("atk-tools"), null, { timeout: 60000 });
    await p.waitForTimeout(1500);
    await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); document.activeElement && document.activeElement.blur(); });
    await p.waitForTimeout(500);
  };
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" }); await boot();
  return { ctx, p, opened, boot };
}
const C = [14.81234, 100.61234];
{
  const { ctx, p, opened, boot } = await start({ viewport: { width: 1400, height: 900 } });
  const view = () => p.evaluate(() => { const m = window.__asapMap, c = m.getCenter(); return { z: m.getZoom(), la: +c.lat.toFixed(5), lo: +c.lng.toFixed(5), base: window.OSAP_BASEMAP.get(), shown: window.OSAP_BASEMAP.shown(), mk: m.hasLayer(window.__mk), drawn: document.querySelectorAll(".mk-test").length, n: m.getContainer().querySelectorAll(".osap-unseen").length }; });
  const same = (v, z = 17) => v.z === z && v.la === C[0] && v.lo === C[1] && v.mk && v.drawn === 1;
  const set = (k) => p.evaluate((k) => window.OSAP_BASEMAP.set(k), k);
  const toastText = () => p.evaluate(() => { const t = document.getElementById("atk-toast"); return t ? t.textContent : ""; });
  await p.evaluate((c) => { const L = window.L, m = window.__asapMap; m.setView(c, 17, { animate: false }); window.__mk = L.marker(c, { icon: L.divIcon({ className: "mk-test" }) }).addTo(m); }, C);

  /* the view stays put */
  for (const k of ["streets", "topo", "grey", "hybrid", "sat"]) { await set(k); const v = await view(); ok(same(v) && v.base === k, "base map " + k + ": same spot, zoom 17, marker still there (" + v.z + ", " + v.la + ", " + v.lo + ")"); }
  await set("daily"); let v = await view(); ok(v.z === 13 && v.la === C[0], "Daily satellite stops at zoom 13");
  await set("sat"); v = await view(); ok(same(v), "back to Satellite: zoom 17 again at the same spot");
  await set("daily"); await p.evaluate(() => window.__asapMap.setZoom(9, { animate: false })); await set("sat"); v = await view();
  ok(v.z === 9, "zoomed by hand on the capped map: that zoom is kept, not undone");
  await set("grey"); await p.evaluate((c) => window.__asapMap.fitBounds([c, c], { animate: false }), C); v = await view(); ok(v.z === 13, "a jump to one point still stops at zoom 13 on a street map");
  await p.evaluate((c) => window.__asapMap.fitBounds([c, c], { animate: false, maxZoom: 16 }), C); ok((await view()).z === 16, "a jump that names its own zoom is left alone");
  await p.evaluate((c) => window.__asapMap.setView(c, 17, { animate: false }), C);

  /* number keys */
  await p.mouse.move(600, 450);
  await p.keyboard.press("1"); v = await view(); ok(v.base === "sat" && same(v), "1: Satellite, same view");
  await p.keyboard.press("3"); v = await view(); ok(v.base === "streets" && same(v), "3: Streets, same view");
  await p.keyboard.press("Control+1"); ok((await view()).base === "streets", "Ctrl+1 is left to the browser");

  /* hold the space bar */
  await p.keyboard.down(" "); await p.waitForTimeout(250); v = await view();
  const lab = await p.evaluate(() => { const e = document.getElementById("mk-peek"); return e && !e.hidden ? e.textContent : ""; });
  /* the line comes with the answer about the picture's date, which takes a moment on a busy machine */
  const strip = await p.waitForFunction(() => { const e = document.querySelector("#atk-bar .atk-img"); return e && !e.hidden; }, null, { timeout: 5000 }).then(() => true, () => false);
  ok(v.shown === "sat" && v.base === "streets" && same(v) && v.n > 0, "space held: the previous map (Satellite) at the same view, the choice still Streets");
  ok(/^Satellite/.test(lab) && strip, "the map says which one is showing, and the imagery line is about that one (" + lab + ")");
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/peek.png" });
  await p.keyboard.up(" "); await p.waitForTimeout(100); v = await view();
  ok(v.shown === "streets" && same(v) && await p.evaluate(() => document.getElementById("mk-peek").hidden), "let go: Streets again, same view");
  await p.keyboard.down(" "); await p.waitForTimeout(80); await p.evaluate(() => window.dispatchEvent(new Event("blur"))); ok((await view()).shown === "streets", "leaving the window while holding it ends the look"); await p.keyboard.up(" ");
  await p.evaluate(() => window.__asapMap.panBy([40, 0], { animate: false })); v = await view(); ok(v.n === 0, "once the map moves the unseen copy is gone");
  await p.evaluate((c) => window.__asapMap.setView(c, 17, { animate: false }), C);
  /* a toolbar button that was clicked does not swallow the space bar */
  await p.click('#atk-tools [data-atk="basemap"]'); await p.click('#atk-tools [data-atk="basemap"]'); await p.mouse.move(600, 450);
  await p.keyboard.down(" "); await p.waitForTimeout(80); v = await view(); await p.keyboard.up(" ");
  ok(v.shown === "sat" && await p.evaluate(() => document.getElementById("atk-pop").hidden), "after clicking a toolbar button, space still looks at the map and does not press the button");

  await p.focus('#atk-tools [data-atk="view"]'); await p.keyboard.press(" "); await p.waitForTimeout(80);
  ok(await p.evaluate(() => !document.getElementById("atk-pop").hidden), "a button reached with the keyboard keeps the space bar: it opens"); await p.keyboard.press("Escape"); await p.evaluate(() => document.activeElement.blur());

  /* the card: change a key, kept after a reload; typing is left alone; the off switch */
  await p.keyboard.press("?"); ok(await p.evaluate(() => { const b = document.getElementById("mapkeys"); return !!b && !b.hidden; }), "? opens Map keys");
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/keys.png" });
  await p.selectOption('#mapkeys [data-mk="2"]', "o:yandex"); await p.selectOption('#mapkeys [data-mk="4"]', "b:grey");
  await p.keyboard.press("Escape"); ok(await p.evaluate(() => document.getElementById("mapkeys").hidden), "Escape closes it");
  await p.reload({ waitUntil: "domcontentloaded" }); await boot(); await p.mouse.move(600, 450);
  await p.evaluate((c) => { const L = window.L, m = window.__asapMap; m.setView(c, 17, { animate: false }); window.__mk = L.marker(c, { icon: L.divIcon({ className: "mk-test" }) }).addTo(m); }, C);
  await p.keyboard.press("4"); ok((await view()).base === "grey", "a changed key is kept after a reload (4 is Gray)");
  await p.evaluate(() => { const i = document.createElement("input"); i.id = "tt"; i.style.cssText = "position:fixed;left:0;top:0;z-index:9999"; document.body.appendChild(i); i.focus(); });
  await p.keyboard.type("1 h3"); ok((await view()).base === "grey" && await p.evaluate(() => { const i = document.getElementById("tt"), t = i.value; i.remove(); return t; }) === "1 h3" && !await p.evaluate(() => document.documentElement.classList.contains("mapfull")), "typing in a box types, and changes no map");
  await p.keyboard.press("?"); await p.click('#mapkeys [data-mka="on"]'); await p.keyboard.press("Escape"); await p.keyboard.press("1"); ok((await view()).base === "grey", "switched off: no key does anything");
  await p.evaluate(() => window.OSAP_MAPKEYS.open()); await p.click('#mapkeys [data-mka="on"]'); await p.click('#mapkeys [data-mka="x"]'); await p.evaluate(() => document.activeElement.blur());

  /* H hides the panels */
  await p.keyboard.press("h"); ok(await p.evaluate(() => document.documentElement.classList.contains("mapfull") && !document.querySelector("header").getClientRects().length && !document.querySelector(".rail").getClientRects().length), "H: every panel round the map is hidden");
  await p.keyboard.press("h"); ok(await p.evaluate(() => !document.documentElement.classList.contains("mapfull") && !!document.querySelector("header").getClientRects().length), "H again: they are back");

  /* outside maps: a key asks twice the first time; a Russian one stops on its card */
  await p.waitForTimeout(400); await p.evaluate((c) => window.__asapMap.setView(c, 17, { animate: false }), C);
  await p.keyboard.press("8"); await p.waitForTimeout(300); ok(opened.length === 0, "8 (Bing) the first time: nothing opens, it asks for a second press");
  await p.keyboard.press("8"); await p.waitForTimeout(900); ok(opened.length === 1 && /^https:\/\/www\.bing\.com\/maps\?cp=14\.8123\d*~100\.6123\d*&lvl=17&style=a$/.test(opened[0]), "8 again: Bing at the same spot and zoom (" + opened[0] + ")");
  await p.bringToFront(); opened.length = 0;
  const box = await p.evaluate(() => { const r = document.getElementById("map").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.click(box.x + 60, box.y + 40, { button: "right" }); await p.waitForTimeout(300);
  const spot = await p.evaluate(([x, y]) => { const m = window.__asapMap, r = m.getContainer().getBoundingClientRect(), q = m.containerPointToLatLng([x - r.left, y - r.top]); return [q.lat, q.lng]; }, [box.x + 60, box.y + 40]);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/ring.png" });
  await p.click('#atk-ring [data-rk="outmap"]'); await p.waitForTimeout(150);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/openin.png" });
  ok(await p.evaluate(() => document.querySelectorAll("#atk-pop [data-pk]").length) === 10, "right-click > Open in lists ten services");
  await p.click('#atk-pop [data-pk="gmap"]'); await p.waitForTimeout(900);
  const g = new URL(opened[0] || "https://x/"), gc = (g.searchParams.get("center") || "").split(",").map(Number);
  ok(g.host === "www.google.com" && Math.abs(gc[0] - spot[0]) < 2e-5 && Math.abs(gc[1] - spot[1]) < 2e-5 && g.searchParams.get("zoom") === "17", "Google Maps opens at the pressed spot, zoom 17");
  await p.bringToFront(); opened.length = 0;
  const yandex = async () => { await p.click('#atk-tools [data-atk="basemap"]'); await p.click('#atk-pop [data-pk="_out"]'); await p.click('#atk-pop [data-pk="yandex"]'); await p.waitForTimeout(700); };
  await yandex();
  const card = await p.evaluate(() => { const b = document.getElementById("leavedlg"); return b && !b.hidden ? b.innerText : ""; });
  ok(opened.length === 0 && /exact spot/.test(card) && !/archived/i.test(card), "Base map > more > Yandex: the Leaving OSAP card first, saying the spot is shared, with no useless archived copy");
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/yandex.png" });
  await p.keyboard.press("1"); ok((await view()).base === "grey", "a number key does nothing under a dialog");
  await p.check("#leavedlg [data-leave-quiet]"); await p.click('#leavedlg [data-leave="site"]'); await p.waitForTimeout(800);
  ok(opened.length === 1 && /^https:\/\/yandex\.com\/maps\/\?ll=100\.6123\d*%2C14\.8123\d*&z=17&l=sat$/.test(opened[0]), "Open the map: Yandex at the same spot and zoom");
  await p.bringToFront(); await yandex(); ok(opened.length === 2, "told not to ask again: it opens at once for the rest of the visit");
  await ctx.close();
}
{
  /* a phone: long-press ring, no Map keys entry */
  const { ctx, p } = await start({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.evaluate((c) => { window.__asapMap.setView(c, 15, { animate: false }); window.OSAP_ATAK.ring(c[0], c[1]); }, C); await p.waitForTimeout(400);
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/ring-phone.png" });
  const r = await p.evaluate(() => { const b = [...document.querySelectorAll("#atk-ring [data-rk]")].filter((x) => x.getAttribute("data-rk") !== "close").map((x) => x.getBoundingClientRect()); let hit = 0;
    b.forEach((a, i) => b.forEach((c, j) => { if (j > i && Math.hypot(a.x - c.x, a.y - c.y) < 51) hit++; })); return { n: b.length, in: b.every((q) => q.left >= 0 && q.right <= innerWidth), hit }; });
  ok(r.n === 12 && r.in && !r.hit, "phone: twelve ring buttons, all on screen, none touching (" + JSON.stringify(r) + ")");
  await p.tap('#atk-ring [data-rk="outmap"]'); await p.waitForTimeout(200);
  const l = await p.evaluate(() => { const q = document.getElementById("atk-pop").getBoundingClientRect(); return !document.getElementById("atk-pop").hidden && q.left >= 0 && q.right <= innerWidth; });
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/openin-phone.png" });
  ok(l, "phone: the Open in list fits the screen");
  await ctx.close();
}
ok(errors.length === 0, "no script errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
console.log(fails ? fails + " FAILED" : "ALL PASS");
await browser.close(); server.close(); process.exit(fails ? 1 : 0);
