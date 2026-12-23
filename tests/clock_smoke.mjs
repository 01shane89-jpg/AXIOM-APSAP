// Headless check of the time zone indicator (owner 21 Oct 2026: "Need to add a timezone indicator", "UTC +/- also").
// Map: the readout strip's clock (assets/osap-atak.js) shows the local time at the grid with its zone letter AND its UTC
// offset, then Zulu: "12:01G UTC+7 05:01Z" in Bangkok, "06:36E* UTC+5:30 01:06Z" in Delhi, Zulu alone off Ghana (UTC).
// It fits in the strip on a phone. The map header carries no clock of its own (it has no room on laptops or phones).
// Today: the date line (assets/osap-clock.js) reads "21 Dec 2026 0106Z · 08:06 ICT · UTC+7" for the open area, never the
// device's zone (the browser runs in Los Angeles time): Thailand UTC+7, India UTC+5:30, a U.S. state (?st=NY) UTC-4 or -5.
// The page throws nothing. External hosts are blocked. Run from the repo root: node tests/clock_smoke.mjs (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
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

async function open(path, opts, home) {
  const ctx = await browser.newContext({ serviceWorkers: "block", timezoneId: "America/Los_Angeles", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript((h) => { try { localStorage.setItem("osap-home", JSON.stringify(h)); localStorage.setItem("osap-desk", "off"); if (h === "map") sessionStorage.setItem("osap-today", "0"); } catch (e) {} }, home);
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + path, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_CLOCK && window.TSAP, null, { timeout: 60000 });
  return { p, ctx, errors };
}
const strip = (p) => p.evaluate(() => { const e = document.querySelector("#atk-bar .atk-tm"), b = document.getElementById("atk-bar").getBoundingClientRect(), r = e && e.getBoundingClientRect();
  return e && !e.hidden ? { txt: e.innerText.replace(/\s+/g, " ").trim(), lt: e.querySelector(".atk-lt").textContent, off: e.querySelector(".atk-off").textContent, offShown: !e.querySelector(".atk-off").hidden,
    zt: e.querySelector(".atk-zt").textContent, inBar: r.width > 0 && r.right <= b.right + 1 && r.left >= b.left - 1, sw: document.documentElement.scrollWidth, vw: innerWidth } : null; });
async function goTo(p, lat, lon) {
  await p.evaluate(([a, o]) => window.__asapMap.setView([a, o], 9, { animate: false }), [lat, lon]); await p.waitForTimeout(400);
}

// ---------- map readout strip, desktop and phone ----------
for (const [tag, opts] of [["desktop", { viewport: { width: 1280, height: 800 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
  const { p, ctx, errors } = await open("#th/flood", opts, "map");
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); });
  await p.waitForFunction(() => window.__asapMap && window.OSAP_ZTIME && window.OSAP_ZTIME.ready() && document.querySelector("#atk-bar .atk-tm:not([hidden])"), null, { timeout: 30000 });
  await goTo(p, 13.75, 100.5);
  const th = await strip(p);
  ok(th && /^\d\d:\d\dG$/.test(th.lt) && th.off === "UTC+7" && th.offShown && /^\d\d:\d\dZ$/.test(th.zt) && th.inBar, tag + ": Bangkok reads local G, UTC+7, then Zulu, inside the strip " + JSON.stringify(th));
  ok(th && (+th.zt.slice(0, 2) + 7) % 24 === +th.lt.slice(0, 2), tag + ": local is Zulu + 7, not the device's Los Angeles time");
  ok(th && th.sw <= th.vw, tag + ": nothing scrolls sideways");
  await goTo(p, 28.6, 77.2);
  const ind = await strip(p);
  ok(ind && /^\d\d:\d\dE\*$/.test(ind.lt) && ind.off === "UTC+5:30", tag + ": Delhi reads E* and UTC+5:30 " + JSON.stringify(ind && ind.txt));
  await goTo(p, 7.9, -1.0);
  const gh = await strip(p);
  ok(gh && !gh.offShown && /^\d\d:\d\dZ$/.test(gh.txt), tag + ": a point on UTC (Ghana) shows Zulu alone " + JSON.stringify(gh && gh.txt));
  ok(await p.evaluate(() => !document.querySelector("header #tzind, header [data-tzc]")), tag + ": the map header has no clock of its own");
  ok(!errors.length, tag + ": no page errors (" + errors.join(" | ") + ")");
  await ctx.close();
}

// ---------- Today's date line ----------
for (const [path, re, what] of [["#th/flood", /^\d{1,2} \w{3,4} \d{4} \d{4}Z · \d\d:\d\d ICT · UTC\+7$/, "Thailand UTC+7"], ["#in/flood", /^\d{1,2} \w{3,4} \d{4} \d{4}Z · \d\d:\d\d IST · UTC\+5:30$/, "India UTC+5:30"],
  ["?st=NY#us/flood", /^\d{1,2} \w{3,4} \d{4} \d{4}Z · \d\d:\d\d E[SD]T · UTC-[45]$/, "New York state UTC-4 or -5"]]) {
  const { p, ctx, errors } = await open(path, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, "today");
  await p.evaluate(() => { if (window.OSAP_TODAY && !window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelector("#today [data-tzc].tzd"), null, { timeout: 30000 });
  const td = await p.evaluate(() => { const e = document.querySelector("#today [data-tzc]"); return { t: e.textContent.replace(/\s+/g, " ").trim(), lab: e.getAttribute("aria-label") }; });
  ok(re.test(td.t), "Today: " + what + " (" + td.t + ")");
  const zh = +td.t.match(/(\d\d)\d\dZ/)[1], now = new Date().getUTCHours();
  ok(zh === now || zh === (now + 23) % 24, "Today: Zulu is the real UTC hour");
  ok(/Zulu \(UTC\) first, then .+ local time/.test(td.lab), "Today: the line names the rule for readers and screen readers");
  ok(!errors.length, "Today " + path + ": no page errors (" + errors.join(" | ") + ")");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
