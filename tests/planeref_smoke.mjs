// Headless check of the rainbow reference database window (owner only; assets/osap-planeref.js with
// netlify/functions/osap-planeref.mjs run for real behind a route with an in-memory store, and the seed file served as the
// owner would receive it, opened). As the owner: the database is ready with the seed rows, the window lists them with the hit
// rate by class, filters by class, opens a row's measurements, refuses to set a row aside without a reason, sets it aside with
// one (the lookup stops using it), and a find's pop-up line gives look-alike classes as a proposal. As anyone else (the function
// answers 404, the seed file 404): nothing is ready, nothing shows, no errors. Phone: the window fits the screen.
// Run from the repo root: node tests/planeref_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import fn, { useStore, useWho } from "../netlify/functions/osap-planeref.mjs";
import { memoryStore } from "./codes_store.mjs";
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
const mk = (i, type, s, app, alt) => ({ v: "planeref-v1", id: (i + "").padStart(16, "a"), by: "bench", sensor: i % 2 ? "sentinel-2b" : "sentinel-2c", item: "S2C_TEST_" + i, t: "2026-12-13T0" + (i % 9) + ":00:00Z", lat: 25, lon: 55,
  m: { pv: [0.2, 0.2, 0.2, 0.2], sum: [s, s, s, s], area: [4, 4, 4, 4], bg: [0.05, 0.05, 0.05, 0.05], rms: 0.1, bands: 4, app }, ac: { hex: "a0000" + (i % 10), call: "TST" + i, op: "airline", type, mil: 0, alt, gs: 450, trk: 90 }, fit: { posErr: 150, vErr: 5 } });
const SEED = { schema: "osap-planeref-seed/1", rows: [mk(1, "B77W", 4, 250, 36000), mk(2, "B789", 3.8, 240, 38000), mk(3, "A359", 3.6, 235, 37000), mk(4, "B738", 1.3, 220, 35000), mk(5, "A320", 1.2, 215, 34000), mk(6, "A21N", 1.5, 225, 33000), mk(7, "AT76", 0.7, 130, 14000), mk(8, "C172", 0.15, 50, 3000)],
  passes: [{ item: "S2C_TEST_1", t: "2026-12-13T07:00:00Z", rules: "s2planes-g2", heard: [{ type: "B77W", found: 1 }, { type: "B738", found: 1 }, { type: "C172", found: 0 }, { type: "C172", found: 0 }] }] };
const store = memoryStore(); useStore(() => store, "");
async function open(owner, vp) {
  useWho(async () => (owner ? { id: "u-owner", email: "o@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } } : { id: "u-other", app_metadata: { roles: ["full"] } }));
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp || { width: 1360, height: 860 } });
  const errors = [];
  await ctx.route(/data\/locked\/planeref-seed\.json/, (r) => (owner ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(SEED) }) : r.fulfill({ status: 404, body: "not found" })));
  await ctx.route(/\/api\/osap-planeref/, async (r) => {
    const q = r.request(), res = await fn(new Request(q.url().replace(/^http:\/\/127\.0\.0\.1:\d+/, "https://osap.test"), { method: q.method(), headers: { authorization: "Bearer t" }, body: q.method() === "POST" ? q.postData() : undefined }));
    r.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
  });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => {
    try { localStorage.setItem("osap-home", "map"); } catch (e) {}
    let t; Object.defineProperty(window, "OSAP_TIER", { configurable: true, get() { return t; }, set(v) { t = v; if (v) v.token = () => Promise.resolve("t"); } });
  });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_PLANEREF && window.OSAP_PLANEREF_LIB, null, { timeout: 60000 });
  // the seed and the API load once the page is idle: the owner waits for that, anyone else gets the same time to show nothing
  if (owner) await p.waitForFunction(() => window.OSAP_PLANEREF.ready(), null, { timeout: 30000 }).catch(() => {});
  else await p.waitForTimeout(3000);
  return { ctx, p, errors };
}
// owner, desktop
{
  const { ctx, p, errors } = await open(true);
  ok(await p.evaluate(() => window.OSAP_PLANEREF.ready() && window.OSAP_PLANEREF.count() === 8), "owner: ready with the 8 seed rows");
  await p.evaluate(() => window.OSAP_PLANEREF.open());
  await p.waitForSelector(".pr-dlg", { timeout: 5000 });
  let txt = await p.textContent(".pr-dlg");
  ok(/Rainbow reference database/.test(txt) && /8 rows/.test(txt) && /Hit rate on 1 recorded passes/.test(txt) && /light/.test(txt), "window: title, row count and hit rate by class");
  ok((await p.$$(".pr-dlg tr[data-pr-row]")).length === 8, "all 8 rows listed");
  await p.selectOption('.pr-dlg select[data-pr-f="cls"]', "widebody"); await p.waitForTimeout(200);
  ok((await p.$$(".pr-dlg tr[data-pr-row]")).length === 3, "class filter: 3 widebodies");
  await p.click(".pr-dlg tr[data-pr-row]"); await p.waitForTimeout(200);
  txt = await p.textContent(".pr-dlg .pr-d");
  ok(/Broadcast:/.test(txt) && /Rainbow:/.test(txt) && /Match:/.test(txt) && /look-alikes/i.test(txt), "a row opens with broadcast, measurements, match and its own look-alikes");
  if (OUT) await p.screenshot({ path: OUT + "/planeref-window.png" });
  await p.click('.pr-dlg [data-pr-act="aside"]'); await p.waitForTimeout(200);
  ok(/Say why first/.test(await p.textContent(".pr-dlg")), "set aside without a reason is refused on the page");
  const id = await p.getAttribute('.pr-dlg [data-pr-act="aside"]', "data-pr-id");
  await p.fill(".pr-dlg [data-pr-reason]", "two aircraft close together: wrong match");
  await p.click('.pr-dlg [data-pr-act="aside"]');
  await p.waitForFunction((i) => window.OSAP_PLANEREF.rows().some((r) => r.id === i && r.aside), id, { timeout: 5000 });
  ok(await p.evaluate(() => window.OSAP_PLANEREF.count() === 7), "set aside with a reason: kept but no longer counted");
  ok([...store.m.keys()].some((k) => k.startsWith("l/" + id + "/")), "a decision record was written");
  const line = await p.evaluate(() => window.OSAP_PLANEREF.lookLine({ f: { bands: 4, m: { sum: [0.16, 0.1, 0.16, 0.16] } }, ro: { app: 52 } }));
  ok(/Look-alikes/.test(line) && /proposal/.test(line) && /light/.test(line) && /not an identification/.test(line), "pop-up line: look-alike classes as a proposal");
  const old = await p.evaluate(() => window.OSAP_PLANEREF.lookLine({ f: { bands: 4 }, ro: { app: 200 } }));
  ok(/calibrated rules/.test(old), "a find searched with older rules says to search again");
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok(!(await p.$(".pr-dlg")), "Escape closes the window");
  ok(errors.length === 0, "owner: no page errors " + JSON.stringify(errors));
  await ctx.close();
}
// owner, phone
{
  const { ctx, p, errors } = await open(true, { width: 390, height: 800 });
  await p.evaluate(() => window.OSAP_PLANEREF.open()); await p.waitForSelector(".pr-dlg");
  const fit = await p.evaluate(() => { const d = document.querySelector(".pr-dlg").getBoundingClientRect(); return { l: d.left, r: d.right, w: innerWidth, body: document.documentElement.scrollWidth }; });
  ok(fit.l >= 0 && fit.r <= fit.w && fit.body <= fit.w + 1, "phone: the window fits the screen " + JSON.stringify(fit));
  if (OUT) await p.screenshot({ path: OUT + "/planeref-phone.png" });
  ok(errors.length === 0, "phone: no page errors " + JSON.stringify(errors));
  await ctx.close();
}
// anyone else
{
  const { ctx, p, errors } = await open(false);
  ok(await p.evaluate(() => !window.OSAP_PLANEREF.ready() && window.OSAP_PLANEREF.lookLine({ f: { m: { sum: [1, 1, 1, 1] } }, ro: { app: 200 } }) === ""), "anyone else: nothing ready, no look-alike line");
  await p.evaluate(() => window.OSAP_PLANEREF.open()); await p.waitForTimeout(200);
  ok(!(await p.$(".pr-dlg")), "anyone else: the window does not open");
  ok(errors.length === 0, "anyone else: no page errors " + JSON.stringify(errors));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
