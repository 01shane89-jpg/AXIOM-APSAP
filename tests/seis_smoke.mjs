// Headless check of "Possible explosions (seismic)" (assets/osap-seis.js, rules seis-v1, owner only, MASINT section). The
// live-seis file is replaced by tests/fixtures/seis/seis.json (a real build of 14 Dec 2026 plus one made-up event whose place
// carries markup and whose record link is javascript:); every other outside host is blocked.
//   - The row sits in Map overlays > MASINT with its own switch, off by default, and nothing is fetched until it is switched on.
//   - Switched on: one marker per event, typed blasts drawn as squares; a pop-up names the clues, the caveat and the credit;
//     markup in a place is shown as text and a javascript: link is never a link.
//   - File missing: the row says it could not load, and the page has no errors.
//   - Not the owner (the app file is a 404, tools/locked.mjs): no row, no errors.
// Run from the repo root: node tests/seis_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const FIX = await readFile("tests/fixtures/seis/seis.json", "utf8");
const DATA = JSON.parse(FIX);
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function page(opts, serve) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const asked = [];
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base + "locked/live-seis/seis.json")) { asked.push(u); return serve === true ? r.fulfill({ status: 200, contentType: "application/json", body: FIX }) : r.fulfill({ status: 404, body: "" }); }
    if (serve === "notowner" && /\/assets\/osap-seis\.js/.test(u)) return r.fulfill({ status: 404, body: "" });
    if (u.startsWith(base)) return r.continue();
    return r.abort();
  });
  const p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(String(e.message || e)));
  p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && document.getElementById("ml-panel") && window.OSAP_RADARHUB, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errs, asked };
}
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const { ctx, p, errs, asked } = await page(opts, true);
  await p.waitForFunction(() => document.querySelector("#ml-locked-rows #ml-seis"), null, { timeout: 30000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector("#ml-locked-rows #ml-seis")), name + ": row sits in the MASINT section");
  ok(await p.evaluate(() => { const c = document.querySelector('#ml-seis input[data-seison]'); return !!c && !c.checked; }), name + ": its own switch, off by default");
  ok(asked.length === 0, name + ": nothing fetched while off");
  await p.evaluate(() => window.OSAP_RADARHUB.open()); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('#ml-seis input[data-seison]').scrollIntoView({ block: "center" }));
  await p.click('#ml-seis input[data-seison]'); await p.waitForTimeout(1200);
  ok(asked.length >= 1 && await p.evaluate(() => window.OSAP_SEIS.on() && window.OSAP_SEIS.data() && window.OSAP_SEIS.data().items.length), name + ": switched on, the file loads");
  const n = await p.evaluate(() => window.OSAP_SEIS.layer().getLayers().length);
  ok(n === DATA.items.length, name + ": one marker per event (" + n + ")");
  ok(await p.evaluate(() => /typed as blasts by the network/.test(document.getElementById("seis-st").textContent)), name + ": the row says what was checked");
  if (OUT) await p.screenshot({ path: `${OUT}/seis-${name}-row.png` });
  // the made-up event: markup as text, no javascript: link
  const pop = await p.evaluate(() => { let h = ""; window.OSAP_SEIS.layer().eachLayer((m) => { if (m.getLatLng().lat === 10.5) { m.openPopup(); h = document.querySelector(".leaflet-popup-content").innerHTML; } }); return h; });
  ok(/&lt;img/.test(pop) && !/<img/.test(pop) && !/javascript:/i.test(pop), name + ": markup in a place is text and a javascript: link is dropped");
  ok(/A pointer, not a finding/.test(pop) && /CC BY 4\.0/.test(pop) && /score 4\.5 of 4\.5/.test(pop), name + ": pop-up has clues, caveat and credit");
  if (OUT) await p.screenshot({ path: `${OUT}/seis-${name}-pop.png` });
  await p.click('#ml-seis input[data-seison]').catch(() => p.evaluate(() => window.OSAP_SEIS.set(false))); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !window.__asapMap.hasLayer(window.OSAP_SEIS.layer())), name + ": switched off, the markers leave the map");
  if (name === "phone") ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: nothing scrolls sideways");
  ok(errs.length === 0, name + ": no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // file missing
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, false);
  await p.waitForFunction(() => window.OSAP_SEIS, null, { timeout: 30000 });
  await p.evaluate(() => window.OSAP_SEIS.set(true)); await p.waitForTimeout(1200);
  ok(await p.evaluate(() => /Could not load/.test(document.getElementById("seis-st").textContent)), "file missing: the row says it could not load");
  ok(errs.length === 0, "file missing: no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // not the owner
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "notowner");
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !window.OSAP_SEIS && !document.getElementById("ml-seis")), "not the owner: no layer, no row");
  ok(errs.length === 0, "not the owner: no page errors " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
