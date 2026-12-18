// Headless check that the vector base map (index.html VectorBase: the Grey map and the Esri maps, drawn by the MapLibre engine
// behind the 2D map) comes back when the browser takes its graphics context away and never gives it back. iPhone Safari does this
// when the app goes to the background or runs short of memory; the base map was left blank grey under the overlays (QA note
// 18 Dec 2026, "Base maps not loading"). Here the loss is made with WEBGL_lose_context and no restore: the engine must start again
// in the same box with a live context, and after 3 restarts within a minute of each other the plain tiles must stand in instead.
// The style is a stand-in (a plain background, served here) so the check needs no network.
// Run from the repo root: node tests/vbase_gpu_loss_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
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
const STYLE = JSON.stringify({ version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#dddddd" } }] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => /\/styles\//.test(r.request().url()) ? r.fulfill({ contentType: "application/json", body: STYLE }) : r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
const p = await ctx.newPage(), errors = [];
p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#tw/social", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.__asapMap && window.TSAP, null, { timeout: 60000 });
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
const vb = () => p.evaluate(() => { let g = null; window.__asapMap.eachLayer((l) => { if (l._gl || l._make) g = g || l; }); window.__vb = g; return !!g; });
const live = () => p.evaluate(() => { const g = window.__vb; if (!g || !g._gl) return { gl: false };
  const cv = g._gl.getCanvas(), c = g._gl.painter && g._gl.painter.context && g._gl.painter.context.gl;
  return { gl: true, inBox: cv.closest(".osap-vbase") === g._box, lost: !c || c.isContextLost(), loaded: g._gl.loaded(), canvases: g._box.querySelectorAll("canvas").length, fb: !!g._fb }; });
const ready = await p.waitForFunction(() => { let g = null; window.__asapMap.eachLayer((l) => { if (l._gl) g = l; }); return !!g && g._gl.loaded(); }, null, { timeout: 30000 }).then(() => true, () => false);
ok(ready && await vb(), "the vector base map engine started (Grey map, phone, Taiwan Social media)");
const lose = () => p.evaluate(() => { const g = window.__vb, x = g._gl.painter.context.gl.getExtension("WEBGL_lose_context"); window.__lostGl = g._gl; x.loseContext(); return !!x; });
if (ready) {
  ok(await lose(), "the graphics context is taken away (WEBGL_lose_context, never restored)");
  await p.waitForTimeout(500);
  ok((await live()).lost === true, "right after the loss the base map has no context (what the phone showed: blank)");
  const back = await p.waitForFunction(() => { const g = window.__vb; return g._gl && g._gl !== window.__lostGl && g._gl.loaded() && !g._gl.painter.context.gl.isContextLost(); }, null, { timeout: 15000 }).then(() => true, () => false);
  const s = await live();
  ok(back && s.inBox && !s.lost && s.canvases === 1 && !s.fb, `the engine starts again in the same place with a live context (${JSON.stringify(s)})`);
  // losses keep coming (a phone very short of memory): after 3 restarts the plain tiles stand in rather than looping
  for (let k = 0; k < 3; k++) {
    await p.waitForFunction(() => { const g = window.__vb; return g._gl && g._gl.loaded() && !g._gl.painter.context.gl.isContextLost(); }, null, { timeout: 15000 }).catch(() => {});
    await lose(); await p.waitForTimeout(2600);
  }
  const f = await p.evaluate(() => { const g = window.__vb; return { fb: !!g._fb, hidden: g._box.style.visibility === "hidden", gl: !!g._gl, losses: g.losses }; });
  ok(f.fb && f.hidden && !f.gl && f.losses === 4, `after 4 losses the plain tiles stand in, no restart loop (${JSON.stringify(f)})`);
}
ok(!errors.length, "no page errors " + errors.join(" | ").slice(0, 200));
await browser.close(); server.close();
if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("vbase gpu loss smoke: ok");
