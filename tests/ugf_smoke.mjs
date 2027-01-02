// Headless check of the North Korea UGF layer (assets/osap-ugf.js, locked feature "ugf"). The sealed data file is replaced by a
// MADE-UP list (never the real one, which only the owner and the geoint group can open); every outside host is blocked.
//   - Granted (both files served): Map overlays has the switch; switched on, every point is drawn with its precision style;
//     Show opens the pop-up with the source, its date and link, how the point was placed, where the sources differ and the caveat.
//   - Markup in a claim is shown as text; a javascript: link is never a link.
//   - Data file missing: the panel says it could not load, no page errors. A 390 px phone: nothing scrolls sideways.
//   - Not granted (both app files are a 404 from netlify/edge-functions/osap-locked.js): no switch, no layer, no data asked for, no errors.
// Run from the repo root: node tests/ugf_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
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

const FIX = {
  schema: "osap-ugf/1", built: "2026-12-06T00:00Z", title: "test", note: "Source claims.", not_found: "Test note about a source that was not found.",
  terms: { csis: "Test terms line." },
  sources: {
    "csis-a": { org: "CSIS Beyond Parallel", title: "Report A <b>bold</b>", url: "https://beyondparallel.csis.org/a/", date: "2024-01-02", authors: ["Test Author"] },
    "38n-b": { org: "38 North (Stimson Center)", title: "Report B", url: "javascript:alert(1)", date: "2020-03", date_note: "month from the page address", authors: [] },
    wikidata: { org: "Wikidata (CC0)", title: "W", url: "https://www.wikidata.org/", date: "2026-12-06", authors: [] },
  },
  sites: [
    { id: "t1", name: "Testsite One", kind: "Test base (source label)", claims: [{ src: "csis-a", text: "Two entrances <img src=x onerror=alert(1)>." }],
      diffs: ["The two reports differ on the base point."],
      places: [{ la: 40.30, lo: 125.30, label: "Entrance A", prec: "entrance", src: ["csis-a"], how: "Coordinate printed in the source." },
               { la: 40.29, lo: 125.28, label: "Base 2018", prec: "base", r_m: 1500, src: ["csis-a"], how: "Coordinate printed in the source." },
               { la: 40.28, lo: 125.29, label: "Base 2021", prec: "base", r_m: 1500, src: ["csis-a"], how: "From a later table." }] },
    { id: "t2", name: "Testsite Two", kind: "x", claims: [{ src: "38n-b", text: "A tunnel." }],
      places: [{ la: 39.8, lo: 125.75, label: "Area only", prec: "area", r_m: 3000, src: ["wikidata", "38n-b"], how: "No coordinate; OSAP placed the ring on Wikidata." }] },
  ],
  unplaced: [{ name: "Testbunker", src: ["38n-b"], note: "no coordinate printed." }],
};
const BODY = "window.OSAP_UGF_DATA = " + JSON.stringify(FIX) + ";\n";

const browser = await chromium.launch();
async function page(opts, mode, cc = "kp", on = false) {
  const ctx = await browser.newContext(opts);
  const asked = [];
  await ctx.addInitScript((on) => { try { if (on) localStorage.setItem("osap-ugf", '{"on":true}'); else localStorage.removeItem("osap-ugf"); localStorage.setItem("asap-today-open", "0"); } catch (e) {} }, on);
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base + "assets/osap-ugf-data.js")) { asked.push(u); return mode === "granted" ? r.fulfill({ status: 200, contentType: "text/javascript", body: BODY }) : r.fulfill({ status: 404, body: "" }); }
    if (mode === "denied" && u.startsWith(base + "assets/osap-ugf.js")) return r.fulfill({ status: 404, body: "" });
    if (u.startsWith(base)) return r.continue();
    return r.abort();
  });
  const p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(String(e.message || e)));
  p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(base + "index.html#" + cc, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && window.L, null, { timeout: 60000 });
  return { ctx, p, errs, asked };
}

{
  const { ctx, p, errs } = await page({ viewport: { width: 1280, height: 900 } }, "granted");
  await p.waitForFunction(() => window.OSAP_UGF && document.getElementById("ml-ugf"), null, { timeout: 60000 });
  ok(/North Korea UGFs \(as published\)/.test(await p.$eval("#ml-ugf", (e) => e.textContent)), "Map overlays has the switch");
  await p.evaluate(() => window.OSAP_UGF.set(true));
  await p.waitForFunction(() => window.OSAP_UGF.data(), null, { timeout: 15000 });
  const n = await p.evaluate(() => { let c = 0, rings = 0, lines = 0; window.__asapMap.eachLayer((l) => { if (l.ugf) c++; else if (l instanceof window.L.Circle) rings++; else if (l instanceof window.L.Polyline && !(l instanceof window.L.Polygon)) lines++; }); return { c, rings, lines }; });
  ok(n.c === 4, "every point is drawn (" + n.c + ")");
  ok(n.rings >= 3 && n.lines >= 1, "rings for base and area points, and a dashed line joining two base points of one site");
  const st = await p.$eval("#ugf-st", (e) => e.textContent);
  ok(/2 sites, 4 points from 3 publications/.test(st), "the panel counts sites, points and publications: " + st);
  const list = await p.$eval("#ugf-list", (e) => e.textContent);
  ok(/Testbunker/.test(list) && /Not on the map/.test(list) && /not found/.test(list), "unplaced sites and the not-found note are listed");
  await p.evaluate(() => window.OSAP_UGF.show("t1"));
  await p.waitForSelector(".ugfpop", { timeout: 15000 });
  const pop = await p.$eval(".ugfpop", (e) => ({ t: e.innerText, img: !!e.querySelector("img"), b: !!e.querySelector("b b, a b"), links: [...e.querySelectorAll("a")].map((a) => a.getAttribute("href")) }));
  ok(/CSIS Beyond Parallel/.test(pop.t) && /2024-01-02/.test(pop.t) && pop.links.includes("https://beyondparallel.csis.org/a/"), "the pop-up names the source, its date and links the report");
  ok(/How it was placed/.test(pop.t) && /Where the sources differ/.test(pop.t) && /km apart/.test(pop.t), "how the point was placed, and where the sources differ with the distance between base points");
  ok(/not OSAP findings/.test(pop.t), "the caveat");
  ok(!pop.img && /<img src=x/.test(pop.t) && /<b>bold<\/b>/.test(pop.t), "markup in a claim or title is shown as text");
  const c = await p.evaluate(() => window.__asapMap.getCenter());
  ok(Math.abs(c.lat - 40.3) < 0.2 && Math.abs(c.lng - 125.3) < 0.3, "Show centres the map on the site");
  if (OUT) await p.screenshot({ path: OUT + "/ugf-map.png" });
  await p.evaluate(() => window.OSAP_UGF.show("t2"));
  await p.waitForFunction(() => /Testsite Two/.test((document.querySelector(".ugfpop") || {}).innerText || ""), null, { timeout: 15000 });
  const js = await p.$eval(".ugfpop", (e) => [...e.querySelectorAll("a")].some((a) => /^javascript:/i.test(a.getAttribute("href") || "")));
  ok(!js && /area only/i.test(await p.$eval(".ugfpop", (e) => e.innerText)), "a javascript: link is never a link; the area-only point says so");
  ok(!errs.length, "no page errors: " + errs.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errs } = await page({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, "missing");
  await p.waitForFunction(() => window.OSAP_UGF && document.getElementById("ml-ugf"), null, { timeout: 60000 });
  await p.evaluate(() => window.OSAP_UGF.set(true));
  await p.waitForFunction(() => /Could not load/.test((document.getElementById("ugf-st") || {}).textContent || ""), null, { timeout: 15000 });
  ok(true, "data file missing: the panel says it could not load");
  const wide = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  ok(!wide, "a 390 px phone: nothing scrolls sideways");
  ok(!errs.length, "no page errors: " + errs.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errs, asked } = await page({ viewport: { width: 1280, height: 900 } }, "denied");
  await p.waitForTimeout(4000);
  const s = await p.evaluate(() => ({ api: !!window.OSAP_UGF, ui: !!document.getElementById("ml-ugf"), data: !!window.OSAP_UGF_DATA }));
  ok(!s.api && !s.ui && !s.data && asked.length === 0, "not granted: no switch, no layer, and the data file is never asked for");
  ok(!errs.length, "no page errors: " + errs.join(" | "));
  await ctx.close();
}
/* the Korea tabs only (QA notes, 6 and 30 Dec 2026): no row, layer, legend or data request in Cuba or Utah, even left switched on */
for (const [cc, want] of [["cu/timeline", false], ["us/timeline", false], ["kr/timeline", true]]) {
  const { ctx, p, errs, asked } = await page({ viewport: { width: 390, height: 797 }, isMobile: true, hasTouch: true }, "granted", cc, true);
  await p.waitForFunction(() => window.OSAP_UGF && window.TSAP && window.TSAP.country, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  const s = await p.evaluate(() => ({ cc: window.TSAP.country, ui: !!document.getElementById("ml-ugf"), kept: JSON.parse(localStorage.getItem("osap-ugf") || "{}").on === true }));
  ok(cc.startsWith(s.cc) && s.ui === want && asked.length === (want ? 1 : 0) && s.kept, cc + ": " + (want ? "the switch is there and loads its list" : "no switch and no data asked for, and the choice is kept") + " " + JSON.stringify([s, asked.length]));
  ok(!errs.length, cc + ": no page errors: " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
