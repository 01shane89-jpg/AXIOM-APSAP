// Find the place in a photo (assets/osap-photoplace.js, owner only) in a real browser. Satellite tiles come from a made-up town
// (tests/photoplace_scene.mjs), no network. The window opens from the Point menu; a photo dropped on it is matched and placed; the
// answer, the side by side, the map outline and the record; a photo of another town gets "no match" and nothing on the map; a
// text file is refused; Stop stops; a war zone is refused before any tile is asked for; the ground view hands over to Skyline
// match; an account the server refuses the files gets no button; on a phone it fits. No photo bytes leave. OUT=dir saves screenshots.
// Run from the repo root: node tests/photoplace_smoke.mjs   (playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { chromium } from "playwright";
import { scene, render } from "./photoplace_scene.mjs";
const OUT = process.env.OUT || ""; let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
function png(p) {
  const raw = Buffer.alloc((p.w + 1) * p.h); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) raw[y * (p.w + 1) + 1 + x] = Math.max(0, Math.min(255, p.d[y * p.w + x]));
  const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc32(b) >>> 0, b.length + 4); return o; };
  const h = Buffer.alloc(13); h.writeUInt32BE(p.w, 0); h.writeUInt32BE(p.h, 4); h[8] = 8; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch("IHDR", h), ch("IDAT", deflateSync(raw)), ch("IEND", Buffer.alloc(0))]);
}
const C = [15, 101], R = Math.PI / 180, town = scene(11), cos = Math.cos(C[0] * R);
const wx = (lo, n) => (lo + 180) / 360 * n, wy = (la, n) => (0.5 - Math.asinh(Math.tan(la * R)) / (2 * Math.PI)) * n;
const at = [140, -95], rot = 247, W = 400; // metres east and south of C
const truth = [C[0] - at[1] / 110650, C[1] + at[0] / (111320 * cos)];
const good = png(render(town, 1, 400, 300, at[0], at[1], 1, rot, 20)), bad = png(render(scene(77), 1, 400, 300, 50, 60, 1, 31, 20));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function start(opts, owner = true) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts }), tiles = [], sent = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    const q = r.request(), u = q.url(); if ((q.postData() || "").length > 2000) sent.push(u);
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
  return { ctx, p, errors, tiles, sent };
}
const drop = (p, buf, name, type) => p.evaluate(([b, n, t]) => { const f = new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n, { type: t }), dt = new DataTransfer(); dt.items.add(f); document.querySelector("#pplace .drop").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt })); }, [buf.toString("base64"), name, type]);
const view = (p, c) => p.evaluate((q) => window.__asapMap.setView(q, 15, { animate: false }), c), txt = (p) => p.textContent("#pplace");
const done = (p) => p.waitForFunction(() => { const s = window.OSAP_PHOTOPLACE.state(); return !s.busy && (s.grade || s.err); }, null, { timeout: 170000 });
{
  const { ctx, p, errors, tiles, sent } = await start({ viewport: { width: 1360, height: 900 } });
  await p.click('#atk-tools [data-atk="point"]'); ok(/Find the place in a photo/.test(await p.textContent("#atk-pop")), "the Point menu offers it");
  await p.click('#atk-pop [data-pk="pplace"]'); await p.waitForSelector("#pplace:not([hidden])"); await view(p, C);
  ok(/Drop a photo here/.test(await txt(p)), "the window opens on a drop area");
  await drop(p, Buffer.from("hello"), "notes.txt", "text/plain"); await p.waitForTimeout(200);
  ok(/not a picture/.test(await txt(p)), "a text file is refused in plain words");
  await drop(p, good, "yard.png", "image/png"); await p.waitForSelector("#pplace .pic img");
  ok(await p.evaluate(() => location.pathname === "/" && window.OSAP_PHOTOPLACE.state().photo), "a dropped photo is read, and the browser does not open it in place of OSAP");
  if (OUT) await p.screenshot({ path: OUT + "/pp-ready.png" });
  await p.selectOption('#pplace [data-pp="width"]', "400"); await p.selectOption('#pplace [data-pp="box"]', "1"); await view(p, C);
  await p.click('#pplace [data-pp="run"]'); await p.waitForTimeout(700);
  ok(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().busy) && !!(await p.$("#pplace [role=progressbar]")), "it says it is working, with progress and Stop");
  await done(p); const st = await p.evaluate(() => window.OSAP_PHOTOPLACE.state()), rec = await p.evaluate(() => window.OSAP_PHOTOPLACE.result());
  const q = rec && rec.proposals[0], off = q ? Math.hypot((q.lat - truth[0]) * 110650, (q.lon - truth[1]) * 111320 * cos) : 1e9;
  ok(st.grade === "strong" && off < 10, `strong match ${off.toFixed(1)} m from the true spot in ${st.secs} s ${st.err}`);
  ok(q && Math.abs(q.top_of_photo_points_deg - rot) < 3, "which way the photo's top points: " + (q && q.top_of_photo_points_deg));
  ok(rec && /^[0-9a-f]{64}$/.test(rec.photo.sha256) && rec.status === "proposal, not verified" && rec.rules === "photoplace-v1", "the record carries the photo's hash, the rules and 'not verified'");
  ok(!!(await p.$("#pplace .pair canvas")) && /does not show when/.test(await txt(p)) && st.onMap === 2, "side by side pictures, the limits in words, the outline on the map");
  await p.waitForTimeout(600); if (OUT) { await p.screenshot({ path: OUT + "/pp-strong.png" }); await p.locator("#pplace .pair").screenshot({ path: OUT + "/pp-pair.png" }); }
  // cover a label by dragging on the photo
  await p.locator("#pplace .pic").scrollIntoViewIfNeeded(); const b = await p.locator("#pplace .pic img").boundingBox();
  await p.mouse.move(b.x + 10, b.y + 10); await p.mouse.down(); await p.mouse.move(b.x + 90, b.y + 50, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(150);
  ok(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().covers === 1 && window.OSAP_PHOTOPLACE.state().onMap === 0), "dragging covers a part, and the old answer goes");
  // another town
  await p.click('#pplace [data-pp="new"]'); await drop(p, bad, "elsewhere.png", "image/png"); await p.waitForSelector("#pplace .pic img"); await view(p, C); await p.click('#pplace [data-pp="run"]'); await done(p);
  ok(await p.evaluate(() => { const s = window.OSAP_PHOTOPLACE.state(); return s.grade === "none" && s.onMap === 0 && window.OSAP_PHOTOPLACE.result().proposals.length === 0; }) && /No match in this box/.test(await txt(p)), "a photo of another town: no match, nothing on the map");
  // stop
  await p.click('#pplace [data-pp="run"]'); await p.waitForTimeout(800); await p.click('#pplace [data-pp="stop"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => { const s = window.OSAP_PHOTOPLACE.state(); return !s.busy && !s.grade && !s.err; }), "Stop stops it");
  // war zone
  await view(p, [48.5, 37.9]); const n0 = tiles.length; await p.click('#pplace [data-pp="run"]'); await p.waitForTimeout(300);
  ok(/active war zone/.test(await txt(p)) && tiles.length === n0, "an active war zone is refused before any tile is asked for");
  await p.click('#pplace [data-pp="ground"]'); ok(/roofs, not walls/.test(await txt(p)), "from the ground: says what it cannot do");
  await p.click('#pplace [data-pp="sky"]'); await p.waitForTimeout(300); ok(await p.evaluate(() => window.OSAP_SKYLINE.isOpen() && !!document.querySelector("#sky .pic img")), "and hands the photo to Skyline match");
  ok(sent.length === 0, "nothing the size of a photo was sent anywhere"); ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
{
  const { ctx, p, errors } = await start({ viewport: { width: 1360, height: 900 } }, false);
  ok(await p.evaluate(() => !window.OSAP_PHOTOPLACE), "an account the server refuses: the tool is not there");
  await p.evaluate(() => window.OSAP_PHOTOCHECK.open()); await p.waitForTimeout(300); await p.setInputFiles("#phc input[data-phc-file]", { name: "yard.png", mimeType: "image/png", buffer: good }); await p.waitForTimeout(700);
  ok(!(await p.$("[data-phc-pp]")) && !!(await p.$("[data-phc-sky]")), "and Photo check offers no button for it"); ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
{
  const { ctx, p, errors } = await start({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.evaluate(() => window.OSAP_PHOTOCHECK.open()); await p.waitForTimeout(300); await p.setInputFiles("#phc input[data-phc-file]", { name: "yard.png", mimeType: "image/png", buffer: good }); await p.waitForTimeout(700);
  await p.locator("[data-phc-pp]").click(); await p.waitForSelector("#pplace .pic img");
  ok(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().photo && document.querySelector("#pplace .cbox").scrollWidth <= innerWidth + 1), "phone: opens from Photo check with the photo, and fits");
  if (OUT) await p.screenshot({ path: OUT + "/pp-phone.png" }); ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
await browser.close(); server.close(); console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
