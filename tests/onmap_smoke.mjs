// On the map (assets/osap-onmap.js; owner 1 Jan 2027: "these map objects turned on by themselves and i cant see a way to turn them
// off"): with a layer and a data set remembered from an earlier visit, a button over the Legend names them, its list says why
// each is on and turns each off with its own switch, the choice holds after a reload, and it goes away when nothing is on. A layer
// switched on by hand carries no reason; one that Sync my devices brings says so; settings that are on by default are not listed.
// Run from the repo root: node tests/onmap_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg" };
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
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
const REMEMBERED = { "osap-pop": '{"on":true,"y":2020,"op":0.7}', "osap-mapsets-tw": '["border"]' };

async function open(opts, seed) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((s) => { if (localStorage.getItem("seeded")) return; localStorage.setItem("seeded", "1"); localStorage.setItem("osap-home", "map"); for (const k in s) localStorage.setItem(k, s[k]); }, seed || {});
  const p = await ctx.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(base + "#tw/timeline", { waitUntil: "domcontentloaded" });
  await ready(p);
  return { ctx, p, errs };
}
async function ready(p) {
  await p.waitForFunction(() => window.OSAP_ONMAP && window.OSAP_POP && window.OSAP_PLACES && window.OSAP_PLACES.layers().length > 20 && document.getElementById("ml-pop"), null, { timeout: 60000 });
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
  await p.waitForTimeout(1500);
  /* Population density comes back without an event, so the button picks it up at its next 4 s look: wait for that look, no longer */
  await p.waitForFunction(() => { const n = window.OSAP_ONMAP.list().length, t = document.querySelector(".ombtn").textContent; return !n || n === 1 && t || t.endsWith("+" + (n - 1)); }, null, { timeout: 6000 }).catch(() => {});
}
const st = (p) => p.evaluate(() => { const b = document.querySelector(".omctl"); return { shown: !b.hidden && b.getClientRects().length > 0, label: b.querySelector(".ombtn").textContent, rows: [...b.querySelectorAll("li")].map((l) => l.querySelector("b").textContent + " | " + l.querySelector("i").textContent) }; });

const desktop = async () => {
  const { ctx, p, errs } = await open({ viewport: { width: 1500, height: 900 } }, REMEMBERED);
  let s = await st(p);
  ok(s.shown && /Population density/.test(s.label) && /\+1/.test(s.label), "the button names what is on", s.label);
  await p.click(".omctl .ombtn"); s = await st(p);
  ok(s.rows.length === 2 && s.rows.every((r) => /still on from your last visit/.test(r)), "both are listed, with why they are on", s.rows);
  if (OUT) await p.screenshot({ path: join(OUT, "onmap-desktop.png") });
  await p.click('.omctl [data-omoff="ly:pop-1"]'); await p.waitForTimeout(500); s = await st(p);
  ok(!(await p.evaluate(() => window.OSAP_POP.on())) && !(await p.isChecked("#ml-pop input[data-pop]")) && s.rows.length === 1, "Turn off switches the layer off with its own switch", s.rows);
  ok(await p.evaluate(() => !!document.activeElement.closest(".omctl")), "the keyboard stays in the list after a row goes");
  await p.click('.omctl [data-omoff="ds:border"]'); await p.waitForTimeout(500); s = await st(p);
  ok(!s.shown && await p.evaluate(() => !window.OSAP_DATASETS.list().some((x) => x.on)), "the data set goes off, and the button goes with the last one");
  await p.reload({ waitUntil: "domcontentloaded" }); await ready(p); s = await st(p);
  ok(!s.shown && !(await p.evaluate(() => window.OSAP_POP.on())), "both stay off after a reload");

  await p.waitForFunction(() => document.readyState === "complete"); await p.waitForTimeout(8500);
  await p.evaluate(() => { window.OSAP_PLACES.setLayer("ly:pop-1", true); window.OSAP_ONMAP.open(true); }); await p.waitForTimeout(400); s = await st(p);
  ok(s.rows.length === 1 && s.rows[0] === "Population density | Map layer", "a layer switched on during the visit carries no reason", s.rows);
  await p.evaluate(() => window.OSAP_PLACES.setLayer("ly:pop-1", false)); await p.waitForTimeout(400);
  await p.evaluate(() => window.OSAP_LAYERSYNC.take({ "pop:1": 1 })); await p.waitForTimeout(1500);
  await p.evaluate(() => window.OSAP_ONMAP.open(true)); s = await st(p);
  ok(s.rows.length === 1 && /from your other device/.test(s.rows[0]), "one brought by Sync my devices says so", s.rows);
  await p.evaluate(() => { window.OSAP_DATASETS.set("border", true); window.OSAP_PLACES.setLayer("ly:bd-countries", true); }); await p.waitForTimeout(600);
  await p.click(".omctl [data-omall]"); await p.waitForTimeout(1500);
  ok(!(await st(p)).shown && await p.evaluate(() => window.OSAP_ONMAP.list().length === 0), "Turn all off clears layers and data sets together");
  ok(!errs.length, "no page errors", errs);
  await ctx.close();
};
const phone = async () => {
  const { ctx, p, errs } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, REMEMBERED);
  await p.waitForFunction(() => { const b = document.querySelector(".omctl"); return b && !b.hidden; }, null, { timeout: 15000 });
  await p.tap(".omctl .ombtn"); await p.waitForTimeout(400);
  const g = await p.evaluate(() => { const r = document.querySelector(".omctl").getBoundingClientRect(), l = document.querySelector(".lgctl").getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, lgTop: l.height ? l.top : 1e9, w: innerWidth, sw: document.documentElement.scrollWidth, off: Math.min(...[...document.querySelectorAll(".omctl .ombody button")].map((b) => b.getBoundingClientRect().height)) }; });
  ok(g.left >= 0 && g.right <= g.w && g.top >= 0 && g.sw <= g.w, "phone: the list fits the screen", g);
  ok(g.bottom <= g.lgTop + 1, "phone: it does not cover the Legend");
  ok(g.off >= 40, "phone: the buttons are big enough to press");
  if (OUT) await p.screenshot({ path: join(OUT, "onmap-phone.png") });
  await p.tap('.omctl [data-omoff="ly:pop-1"]'); await p.waitForTimeout(500);
  ok(!(await p.evaluate(() => window.OSAP_POP.on())), "phone: Turn off works");
  ok(!errs.length, "phone: no page errors", errs);
  await ctx.close();
};
await Promise.all([desktop(), phone()]);
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "All passed"); process.exit(fails ? 1 : 0);
