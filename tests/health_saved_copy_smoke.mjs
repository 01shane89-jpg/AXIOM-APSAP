// Data badge and a device's saved copy (assets/osap-health.js, sw.js savedCopy): on 9 Dec 2026 a laptop waking from sleep could
// not reach OSAP, the service worker answered with the health file saved 12 h 43 min earlier, and the Today badge read
// "DATA 12 H 43 MIN OLD" in red, as if OSAP had stopped, while every feed was fresh. A copy marked X-OSAP-Saved-Copy is shown
// amber as "offline copy" and read again; the same old file from the network (a real stall) still turns the badge red.
// Run from the repo root: node tests/health_saved_copy_smoke.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const T = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const b = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": T[extname(path)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const br = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const now = Date.now(), iso = (minAgo) => new Date(now - minAgo * 60000).toISOString().slice(0, 19) + "Z";
const file = (minAgo) => ({ v: 1, asof: iso(minAgo), amberMin: 40, downMin: 60, feeds: [{ id: "quakes", name: "Earthquakes (USGS)", key: true, maxMin: 90, asof: iso(minAgo + 5) }] });
let mode = "saved";
const ctx = await br.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.addInitScript(() => { try { if (!localStorage.getItem("osap-home")) localStorage.setItem("osap-home", JSON.stringify("today")); } catch (e) {} });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.route(/\/data\/live\/health\.json(\?|$)/, (r) => {
  if (mode === "saved") return r.fulfill({ status: 200, contentType: "application/json", headers: { "X-OSAP-Saved-Copy": "1" }, body: JSON.stringify(file(763)) });
  if (mode === "stalled") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(file(763)) });
  return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(file(7)) });
});
const p = await ctx.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => document.querySelector(".ohb") && window.OSAP_HEALTH_UI, null, { timeout: 60000 });
const read = () => p.evaluate(() => { const b = document.querySelector("#today .ohb") || document.querySelector(".ohb"); return { cls: b.className, text: b.textContent, title: b.title }; });
await p.evaluate(() => window.OSAP_HEALTH_UI.reload()); await p.waitForTimeout(1500);
let b = await read();
ok(!/\bdown\b/.test(b.cls) && /\bamber\b/.test(b.cls), "a saved copy 12 h old is amber, not red (" + b.cls + ")");
ok(/12 h 43 min old/i.test(b.text) && /offline copy/i.test(b.text), "the badge says it is this device's offline copy (" + b.text.trim() + ")");
ok(/Could not reach OSAP/.test(b.title), "the tooltip says OSAP could not be reached (" + b.title + ")");
// the network answers again: the badge turns fresh at once (no "offline" left over)
mode = "fresh"; await p.evaluate(() => window.OSAP_HEALTH_UI.reload()); await p.waitForTimeout(1500);
b = await read();
ok(/\bok\b/.test(b.cls) && !/offline/i.test(b.text) && /Data 7 min/i.test(b.text), "fresh data from the network clears it (" + b.cls + " " + b.text.trim() + ")");
// a real stall (an old file from the network) is still red: a fresh page that reads only the stalled file
mode = "stalled";
const p2 = await ctx.newPage(); p2.on("pageerror", (e) => errs.push(e.message));
await p2.goto(base + "#th", { waitUntil: "domcontentloaded" });
await p2.waitForFunction(() => document.querySelector(".ohb") && window.OSAP_HEALTH_UI, null, { timeout: 60000 });
await p2.evaluate(() => window.OSAP_HEALTH_UI.reload()); await p2.waitForTimeout(1500);
const b2 = await p2.evaluate(() => { const x = document.querySelector(".ohb"); return x.className + " " + x.textContent; });
ok(/\bdown\b/.test(b2) && !/offline/i.test(b2), "an old file from the network still turns the badge red (" + b2.trim() + ")");
ok(!errs.length, "no page errors" + (errs.length ? ": " + errs.join(" | ") : ""));
await br.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
