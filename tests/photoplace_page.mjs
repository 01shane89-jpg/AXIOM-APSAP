// Shared by the photo place browser tests: OSAP served from this folder, satellite tiles of a made-up town
// (tests/photoplace_scene.mjs), no network. start() opens the page as the owner, or as an account the server refuses the files.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { chromium } from "playwright";
import { scene, render } from "./photoplace_scene.mjs";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
export function png(p) {
  const raw = Buffer.alloc((p.w + 1) * p.h); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) raw[y * (p.w + 1) + 1 + x] = Math.max(0, Math.min(255, p.d[y * p.w + x]));
  const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc32(b) >>> 0, b.length + 4); return o; };
  const h = Buffer.alloc(13); h.writeUInt32BE(p.w, 0); h.writeUInt32BE(p.h, 4); h[8] = 8; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch("IHDR", h), ch("IDAT", deflateSync(raw)), ch("IEND", Buffer.alloc(0))]);
}
export const C = [15, 101], R = Math.PI / 180, town = scene(11), cos = Math.cos(C[0] * R);
const wx = (lo, n) => (lo + 180) / 360 * n, wy = (la, n) => (0.5 - Math.asinh(Math.tan(la * R)) / (2 * Math.PI)) * n;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
export async function start(opts, owner = true) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts }), tiles = [], sent = [], asked = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const q = r.request(), u = q.url(); if ((q.postData() || "").length > 2000) sent.push(u);
    if (/photon\.komoot\.io/.test(u)) { asked.push(u); return r.fulfill({ json: { features: [{ properties: { name: "Test Harbor", osm_value: "town", country: "Testland" }, geometry: { coordinates: [C[1], C[0]] } }] }, headers: { "access-control-allow-origin": "*" } }); }
    if (/overpass/.test(u)) { asked.push(u); return r.fulfill({ json: { elements: [{ type: "node", lat: C[0], lon: C[1], tags: { name: "Grain Depot", landuse: "industrial" } }, { type: "way", center: { lat: C[0], lon: C[1] }, tags: { name: "Navy Shipyard <b>", industrial: "shipyard" } }] }, headers: { "access-control-allow-origin": "*" } }); }
    const m = /World_Imagery\/MapServer\/tile\/(\d+)\/(\d+)\/(\d+)\?blankTile=false/.exec(u); if (!m) return r.abort();
    const [z, y, x] = m.slice(1).map(Number), n = 256 * 2 ** z, k = 156543.034 * cos / 2 ** z; tiles.push(u);
    r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: png(render(town, 0, 256, 256, (x * 256 + 128 - wx(C[1], n)) * k, (y * 256 + 128 - wy(C[0], n)) * k, k)) });
  });
  if (!owner) await ctx.route(/assets\/osap-photoplace/, (r) => r.fulfill({ status: 404, body: "not found" }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/map", { waitUntil: "domcontentloaded" });
  await p.waitForFunction((o) => window.TSAP && window.OSAP_PHOTOCHECK && window.OSAP_ATAK && (!o || (window.OSAP_PHOTOPLACE && window.OSAP_RADARSITE)), owner, { timeout: 60000 });
  await p.waitForTimeout(2000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errors, tiles, sent, asked };
}
export const drop = (p, buf, name, type) => p.evaluate(([b, n, t]) => { const f = new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n, { type: t }), dt = new DataTransfer(); dt.items.add(f); document.querySelector("#pplace .drop").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt })); }, [buf.toString("base64"), name, type]);
export const view = (p, c) => p.evaluate((q) => window.__asapMap.setView(q, 15, { animate: false }), c), txt = (p) => p.textContent("#pplace");
export const done = (p) => p.waitForFunction(() => { const s = window.OSAP_PHOTOPLACE.state(); return !s.busy && (s.grade || s.err); }, null, { timeout: 170000 });
export async function finish(fails) { await browser.close(); server.close(); console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0); }
