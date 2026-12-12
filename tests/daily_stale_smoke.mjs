// Headless check that Today never shows an old daily summary as current (Shane 2026-12-10: his phone showed the US summary
// "24 hours to 27 Nov" on 10 Dec while the site's copy was a day old; assets/osap-daily.js staleH/loadFresh).
// Thailand's newest day is served as ending 13 days ago:
//  1. the page asks once more straight from the network (?fresh=1); the network copy is just as old: an "Out of date" note says
//     how old it is and that no newer one has reached the device.
//  2. the network copy is new: it replaces the old one and the note goes.
//  3. the network refuses (401, a sign-in that ran out): the note says the newer copy could not be loaded on this device.
//  4. a current summary shows no note and asks for nothing more.
// The page throws nothing. External hosts are blocked. Run from the repo root: node tests/daily_stale_smoke.mjs  (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
let MODE = "old", freshAsks = 0;
const stamp = (msAgo) => new Date(Date.now() - msAgo).toISOString().slice(0, 16) + "Z";
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  try {
    let body = await readFile(join(root, path));
    if (/^data[/\\]live[/\\]daily[/\\]th\.js$/.test(path)) {
      const fresh = u.searchParams.has("fresh");
      if (fresh) freshAsks++;
      if (fresh && MODE === "refused") { res.writeHead(401, { "Content-Type": "text/plain" }); res.end("/* osap-locked: sign in to use OSAP */\n"); return; }
      const t = body.toString("utf8"), i = t.indexOf('["th"]=');
      const f = JSON.parse(t.slice(i + 7).replace(/;\s*$/, "")), d = f.days[0];
      const newOne = MODE === "current" || (fresh && MODE === "newer");
      d.window.to = stamp(newOne ? 3 * 3600e3 : 13 * 864e5); d.window.from = stamp(newOne ? 27 * 3600e3 : 14 * 864e5);
      f.days = [d];
      body = Buffer.from(t.slice(0, i + 7) + JSON.stringify(f) + ";");
    }
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function look(mode) {
  MODE = mode; freshAsks = 0;
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_DAILYQ && window.TSAP, null, { timeout: 60000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => !!document.querySelector("#td-daily .dlhead"), null, { timeout: 30000 });
  /* settled: no "Checking" note left */
  await p.waitForFunction(() => !/Checking for a newer one/.test((document.querySelector("#td-daily") || {}).textContent || ""), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(400);
  const r = await p.evaluate(() => ({
    note: (document.querySelector("#td-daily .dlstale") || {}).textContent || "",
    old: document.querySelector("#td-daily").classList.contains("dlold"),
    head: (document.querySelector("#td-daily .dlhead") || {}).textContent || ""
  }));
  r.asks = freshAsks;
  if (mode === "old") {
    /* Try again asks the network once more */
    await p.click("#td-daily [data-dlfresh]"); await p.waitForTimeout(800); r.asks2 = freshAsks;
  }
  await ctx.close(); return { r, errors };
}
let { r, errors } = await look("old");
ok(r.asks === 1, "an old summary is asked for once more from the network: " + r.asks);
ok(/Out of date/.test(r.note) && /13 days ago/.test(r.note) && /No newer summary for Thailand has reached this device/.test(r.note), "the note says it is 13 days old and none newer reached the device: " + r.note);
ok(r.old, "the old summary is marked (dlold)");
ok(r.asks2 === 2, "Try again asks the network again: " + r.asks2);
ok(!errors.length, "no page errors: " + errors.join("; "));
({ r, errors } = await look("newer"));
ok(r.asks === 1 && !r.note && !r.old, "a newer network copy replaces the old one and the note goes: " + JSON.stringify(r));
ok(!errors.length, "no page errors: " + errors.join("; "));
({ r, errors } = await look("refused"));
ok(/Out of date/.test(r.note) && /could not be loaded on this device/.test(r.note), "a refused network copy says so: " + r.note);
ok(!errors.length, "no page errors: " + errors.join("; "));
({ r, errors } = await look("current"));
ok(r.asks === 0 && !r.note && !r.old, "a current summary has no note and asks nothing more: " + JSON.stringify(r));
ok(!errors.length, "no page errors: " + errors.join("; "));
await browser.close(); server.close();
console.log(fails ? fails + " check(s) failed" : "daily stale smoke passed");
process.exit(fails ? 1 : 0);
