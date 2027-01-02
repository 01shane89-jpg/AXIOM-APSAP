// My alerts: one obvious place, on Today, to read what arrived, keep the saved alerts and set a new one (index.html wOpen,
// assets/osap-today.js alertsBtn; owner 2026-12-27). On a phone and on a computer:
// 1. Today has a My alerts button beside Go to map, inside the screen, with the number not read yet.
// 2. It opens the window in front of Today (it used to open behind it), newest first.
// 3. Set a new alert opens the form alone, Back returns, and saving one puts it in the list.
// 4. With nothing saved the form is there at once, and Draw a box leaves Today for the map.
// 5. Picking another country opens that country with the form ready.
// Run from the repo root: node tests/my_alerts_smoke.mjs   (needs the playwright package and Chromium; SHOT_DIR saves pictures)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".webp": "image/webp", ".woff2": "font/woff2" };
const server = createServer(async (rq, rs) => {
  const path = normalize(decodeURIComponent(new URL(rq.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(process.cwd(), path)); rs.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); rs.end(body); }
  catch { rs.writeHead(404); rs.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const now = Date.now(), hit = (k, h, t) => ({ w: "wold", wn: "Test alert", cc: "jp", k, t, ts: new Date(now - h * 36e5).toISOString(), at: now - h * 36e5, sev: 2, layer: "hazards", src: "Test source", st: "Reported" });
/* paused, so today's data adds nothing to the list */
const SAVED = { "asap-watches": [{ id: "wold", name: "Test alert", cc: "jp", area: null, layers: [], kw: [], minSev: 1, on: false, created: now - 864e5 }], "asap-watch-hits": [hit("k-old", 5, "Older test report"), hit("k-new", 2, "Newer test report"), { ...hit("k-read", 9, "Read test report"), read: true }] };
async function open(vp, ls) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: vp.width < 700, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((ls) => { localStorage.setItem("osap-home", JSON.stringify("today")); if (!localStorage.getItem("t-seed")) { localStorage.setItem("t-seed", "1"); for (const k in ls) localStorage.setItem(k, JSON.stringify(ls[k])); } }, ls);
  const p = await ctx.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message));
  await p.goto(base + "#jp/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_WATCH && window.OSAP_TODAY && window.TSAP, null, { timeout: 60000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForSelector("#td-head [data-tdalerts]", { timeout: 20000 }); await p.waitForTimeout(1500);
  return p;
}
/* what a finger would hit in the middle of it */
const front = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.height > 0 && !!t && (e === t || e.contains(t)); }, s);
const shot = (p, n) => process.env.SHOT_DIR ? p.screenshot({ path: join(process.env.SHOT_DIR, n + ".png") }) : null;

for (const [name, vp] of [["phone", { width: 390, height: 844 }], ["computer", { width: 1440, height: 900 }]]) {
  let p = await open(vp, SAVED);
  const b = await p.evaluate(() => { const m = document.querySelector("#td-head [data-tdalerts]"), r = m.getBoundingClientRect(), g = document.querySelector('#td-head [data-go="map"]').getBoundingClientRect(); return { n: (m.querySelector(".tdminen") || {}).textContent, in: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, h: r.height, row: Math.abs((r.top + r.bottom) / 2 - (g.top + g.bottom) / 2) < 6 }; });
  ok(b.n === "2 new" && b.in && b.h >= 44 && b.row, name + ": Today has My alerts beside Go to map, with 2 not read " + JSON.stringify(b));
  await shot(p, name + "-today"); await p.click("#td-head [data-tdalerts]");
  ok(await front(p, "#watchdlg [data-w-new]") && await p.evaluate(() => window.OSAP_TODAY.isOpen()), name + ": it opens in front of Today, with Set a new alert in reach");
  const t = await p.textContent("#w-home");
  ok(t.indexOf("Newer test report") > 0 && t.indexOf("Newer test report") < t.indexOf("Older test report") && /Your alerts[\s\S]*Test alert/.test(t) && !(await p.isVisible("#wform")), name + ": what arrived is newest first, the saved alerts follow, the form is out of the way");
  await shot(p, name + "-alerts"); await p.click("#watchdlg [data-w-new]");
  ok(await p.isVisible("#wform") && !(await p.isVisible("#w-home")) && await front(p, "#wform [type=submit]"), name + ": Set a new alert shows the form alone");
  await p.click("#watchdlg [data-w-back]"); ok(await p.isVisible("#w-home") && !(await p.isVisible("#wform")), name + ": Back returns to the list");
  await p.click("#watchdlg [data-w-new]"); await p.evaluate(() => { const c = document.getElementById("w-pushnext"); if (c) c.checked = false; }); await p.fill("#wform input", "Set from Today"); await p.click("#wform [type=submit]");
  await p.waitForFunction(() => window.OSAP_WATCH.list().length === 2, null, { timeout: 10000 }).catch(() => {});
  ok((await p.evaluate(() => window.OSAP_WATCH.list().map((w) => w.name))).includes("Set from Today") && await p.isVisible("#w-home") && /Set from Today/.test(await p.textContent("#w-home .wlist")), name + ": saving puts it in Your alerts");
  await p.click("#watchdlg [data-w-read]"); await p.waitForTimeout(1200);
  ok(!(await p.$("#td-head .tdminen")), name + ": once read, the number is gone from Today");
  await p.click("#watchdlg [data-w-new]"); await p.selectOption("#w-cc", "id"); await p.waitForURL(/#id\//, { timeout: 60000 });
  ok(await p.waitForSelector("#watchdlg .wnew-only #wform", { timeout: 60000 }).then(() => true, () => false) && /New alert in Indonesia/.test(await p.textContent("#w-new")) && !/wnew/.test(p.url()), name + ": picking another country opens it with the form ready");
  ok(!p.errs.length, name + ": no page errors " + p.errs.join(" | ")); await p.context().close();

  p = await open(vp, {}); ok(!(await p.$("#td-head .tdminen")), name + ": nothing arrived, no number");
  await p.click("#td-head [data-tdalerts]");
  ok(await front(p, "#wform [type=submit]") && /You have not saved an alert yet/.test(await p.textContent("#w-home")), name + ": with nothing saved the form is there at once");
  ok(/Alerts show up here once you have set one/.test(await p.textContent("#w-home [data-w-empty]")) && !/couldn.t look/.test(await p.textContent("#w-home")), name + ": with nothing saved, Arrived does not say that the look failed"); await shot(p, name + "-first");
  await p.click("#wform [data-w-draw]"); ok(!(await p.evaluate(() => window.OSAP_TODAY.isOpen())) && await p.isHidden("#watchdlg"), name + ": Draw leaves Today for the map");
  await p.context().close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
