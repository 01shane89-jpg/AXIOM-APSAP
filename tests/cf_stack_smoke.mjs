// Headless check that a conflict tab and the layers a person switches on stack on the map (owner 15 Dec 2026: "i am not able to
// have multiple data sets and layers on the map. ie i am trying to layer Russia Ukraine War with the radar layer"). The radar
// layer's switch stayed on but its map pane was hidden by the conflict tab (assets/osap-conflicts.js CF_SHOW_PANES). Desktop and
// phone, as a person does it: Data sets > Russia-Ukraine war, then Radar > Possible radar emitters; the emitters (a fixture,
// this static server sends the owner-only files as for the owner) show and are drawn beside the tab's own layers, and the
// tab underneath still keeps its report pins hidden. Run from the repo root: node tests/cf_stack_smoke.mjs (OUT=dir saves screenshots)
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
const NOW = Date.now(), iso = (t) => new Date(t).toISOString();
const site = (i, la, lo, st) => ({ id: "rfi-t" + i, la, lo, r: 31, st, hits: 6, looks: 9, days: 6, geo: 2, sats: [["S1C", 6, 9]], first: iso(NOW - 40 * 864e5), last: iso(NOW - 864e5) });
// round Ukraine, outside the war zone (Warsaw, Minsk, Chisinau, Moscow)
const FIX = { schema: "osap-rfi/1", rules: "rfi-v1", built: iso(NOW - 40 * 60e3), counts: { scenes: 1, flagged: 1, packets: 1, hits: 1, sites: 4 },
  sites: [site(1, 52.2, 21.0, "recurring"), site(2, 53.9, 27.5, "new"), site(3, 47.0, 28.8, "recurring"), site(4, 55.7, 37.6, "recurring")] };
// is the pane shown, and how many of its canvas pixels are painted inside the map
const paneInfo = (p, name) => p.evaluate((name) => {
  const e = window.__asapMap.getPane(name); if (!e) return { vis: "none", px: 0 };
  let px = 0; for (const c of e.querySelectorAll("canvas")) { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) px++; }
  return { vis: getComputedStyle(e).visibility, px };
}, name);
for (const [name, opts] of [["desktop", { viewport: { width: 1400, height: 900 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/locked\/live-rfi\/rfi\.json/, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(FIX) }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#ua/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_RFI && window.OSAP_CONFLICT_TABS && document.querySelector('#ml-rfi [data-rfi="on"]') && document.querySelector("#atk-tools [data-elb]"), null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  // the data set first: toolbar Data sets > Russia-Ukraine war (back on the toolbar since 17 Dec 2026, out of the left column)
  if (!(await p.evaluate(() => { const b = document.querySelector('#ml-ds [data-dsopen="cf-russia-ukraine"]'); return !!b && b.getClientRects().length > 0; }))) { await p.click('#atk-tools [data-atk="datasets"]'); await p.waitForTimeout(600); }
  await p.evaluate(() => document.querySelector('#ml-ds [data-dsopen="cf-russia-ukraine"]').scrollIntoView({ block: "center" }));
  await p.click('#ml-ds [data-dsopen="cf-russia-ukraine"]');
  await p.waitForFunction(() => document.documentElement.getAttribute("data-cf") === "russia-ukraine" && window.__asapMap.getPane("cfpane") && window.__asapMap.getPane("cfpane").children.length, null, { timeout: 60000 });
  await p.waitForTimeout(1500);
  // the Data sets sheet, if still open, is closed again by its own toolbar button so it does not cover the toolbar
  if (await p.evaluate(() => { const o = document.getElementById("atk-om"); return !!o && !o.hidden && o.getClientRects().length > 0; })) { await p.evaluate(() => document.querySelector('#atk-tools [data-atk="datasets"]').click()); await p.waitForTimeout(400); }
  const cfOn = () => p.evaluate(() => [...document.querySelectorAll("#cf-rail input[type=checkbox]")].filter((i) => i.checked).length);
  const n0 = await cfOn();
  ok(n0 > 0, name + ": the Russia-Ukraine war tab is open with its layers on (" + n0 + ")");
  // then the radar layer: Radar > Possible radar emitters
  await p.evaluate(() => document.querySelector("#atk-tools [data-elb]").scrollIntoView({ block: "center" }));
  await p.click("#atk-tools [data-elb]"); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('#ml-elint #ml-rfi input[data-rfi="on"]').scrollIntoView({ block: "center" }));
  await p.click('#ml-elint #ml-rfi input[data-rfi="on"]');
  await p.waitForFunction(() => window.OSAP_RFI.data() && window.OSAP_RFI.layer().getLayers().length >= 4, null, { timeout: 20000 });
  const x = await p.$("#atk-om [data-om=x]"); if (x) { await x.click(); await p.waitForTimeout(400); }
  await p.evaluate(() => { window.__asapMap.setView([50, 30], 4, { animate: false }); }); /* braces: returning the map makes Playwright copy all of it, which can fail */ await p.waitForTimeout(800);
  ok(await p.evaluate(() => document.documentElement.getAttribute("data-cf") === "russia-ukraine"), name + ": switching the radar layer on keeps the conflict tab open");
  ok(await cfOn() === n0, name + ": and keeps every one of its layers on");
  ok(await p.evaluate(() => window.OSAP_RFI.on() && window.__asapMap.hasLayer(window.OSAP_RFI.layer())), name + ": the radar layer is on the map");
  const rp = await paneInfo(p, "rfipane");
  ok(rp.vis === "visible" && rp.px > 50, name + ": the radar emitters are drawn and shown on the conflict tab " + JSON.stringify(rp));
  ok(await p.evaluate(() => getComputedStyle(window.__asapMap.getPane("cfpane")).visibility === "visible" && window.__asapMap.getPane("cfpane").children.length > 0), name + ": beside the tab's own layers");
  ok(await p.evaluate(() => getComputedStyle(window.__asapMap.getPane("markerPane")).visibility === "hidden"), name + ": the tab underneath keeps its report pins hidden");
  if (OUT) await p.screenshot({ path: `${OUT}/cf-stack-${name}.png` });
  ok(!errors.length, name + ": no page errors " + errors.slice(0, 2).join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
