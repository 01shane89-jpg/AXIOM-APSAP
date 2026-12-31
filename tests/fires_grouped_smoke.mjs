// "Fires now" stays readable zoomed out (index.html FireTiles, owner 26 Dec 2026: "so much on one of the overlays that the map was
// basically a blob of red"):
// - zoomed out, NASA's dots are grouped into small see-through squares, darker where there are more, and the map shows between them
// - nothing is dropped: a square with a single detection in it is still tinted, an empty one is clear
// - the legend says the detections are grouped; zoomed in, each detection is drawn as NASA sends it and the legend says so
// - a picture that does not come is reported as missing, not shown as "no fires"; switching the layer off clears the legend
// Run from the repo root: node tests/fires_grouped_smoke.mjs   (needs playwright + Chromium)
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
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "ok   " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };

/* every map square: the top left eighth solid with fire, one lone detection further in, the rest empty */
const pic = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><rect width="${n / 8}" height="${n / 8}" fill="#ef2727"/><rect x="${n / 2 + 4}" y="${n / 2 + 4}" width="5" height="5" fill="#ef2727"/></svg>`;
const asked = []; let down = false;
const p = await (await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 900 } })).newPage();
p.on("dialog", (d) => d.accept());
await p.addInitScript(() => localStorage.setItem("osap-home", "map"));
await p.route((u) => u.hostname !== "127.0.0.1", (r) => {
  const u = r.request().url();
  if (!/wms\.cgi/.test(u) || !/Thermal_Anomalies/.test(u) || down) return r.abort();
  const n = +(/width=(\d+)/i.exec(u) || [])[1]; asked.push(n);
  return r.fulfill({ status: 200, contentType: "image/svg+xml", headers: { "Access-Control-Allow-Origin": "*" }, body: pic(n) });
});
await p.goto(`http://127.0.0.1:${server.address().port}/#tw/timeline`, { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__asapMap && window.OSAP_DISASTERX && window.OSAP_LEGEND, null, { timeout: 60000 });
const view = (z) => p.evaluate((z) => { window.__asapMap.setView([10, 25], z, { animate: false }); }, z);
const tiles = () => p.evaluate(() => {
  let ly = null; window.__asapMap.eachLayer((l) => { if (l._url && /wms\.cgi/.test(l._url)) ly = l; });
  return ly ? Object.values(ly._tiles).filter((t) => t.current && t.loaded).map((t) => t.el).map((e) => {
    if (e.tagName !== "CANVAS") return { tag: e.tagName };
    const g = e.getContext("2d"), at = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data);
    return { tag: "CANVAS", dense: at(3, 3), gap: at(7, 3), lone: at(131, 131), empty: at(200, 60), bad: !!e._bad };
  }) : null;
});
const settled = (tag) => p.waitForFunction((tag) => { let ly = null; window.__asapMap.eachLayer((l) => { if (l._url && /wms\.cgi/.test(l._url)) ly = l; });
  const t = ly && Object.values(ly._tiles).filter((t) => t.current); return t && t.length && t.every((x) => x.loaded && x.el.tagName === tag); }, tag, { timeout: 20000 });
const key = () => p.evaluate(() => ([...document.querySelectorAll("p.mlkey")].map((e) => e.textContent).join("\n").match(/Grouped into squares at this zoom[^.]*\.|One satellite heat detection, yesterday/) || [""])[0]);

await view(4);
await p.evaluate(() => window.OSAP_DISASTERX.set("fire", true));
await settled("CANVAS");
let t = await tiles();
ok(t.every((x) => x.dense[3] > 100 && x.dense[3] < 200), "zoomed out, even the densest square is see-through", t[0]);
ok(t.every((x) => x.gap[3] === 0), "the map shows between the squares", t[0]);
ok(t.every((x) => x.lone[3] > 100), "a single detection still tints its square: nothing is dropped", t[0]);
ok(t.every((x) => x.empty[3] === 0), "a square with no detection stays clear", t[0]);
ok(t.every((x) => x.dense[0] < x.lone[0]), "more detections make a darker square", t[0]);
ok(asked.length && asked.every((n) => n === 1024), "it reads NASA's picture at four times the detail", asked.slice(0, 4));
ok(/^Grouped into squares/.test(await key()), "the legend says the detections are grouped", await key());
asked.length = 0;
await view(8); await settled("IMG");
ok((await tiles()).every((x) => x.tag === "IMG") && asked.every((n) => n === 256), "zoomed in, each detection is drawn as NASA sends it");
ok(/^One satellite/.test(await key()), "and the legend says so", await key());
down = true; await view(5); await settled("CANVAS");
ok((await tiles()).every((x) => x.bad), "a picture that does not come is marked missing");
ok(await p.waitForFunction(() => window.OSAP_DISASTERX.list().find((x) => x.id === "fire").why, null, { timeout: 5000 }).then(() => true, () => false), "and the layer says so instead of looking clear");
await p.evaluate(() => window.OSAP_DISASTERX.set("fire", false));
ok(await key() === "", "switching the layer off clears its legend", await key());

await browser.close(); server.close();
console.log(fails ? `\n${fails} FAILED` : "\nall ok");
process.exit(fails ? 1 : 0);
