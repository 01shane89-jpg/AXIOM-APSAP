// Headless check of the time zone indicator (assets/osap-clock.js). The browser runs in Los Angeles time, so the clock must
// follow the open area, never the device: Thailand shows "HHMMZ · HH:MM ICT · UTC+7", India UTC+5:30, Iceland
// UTC+0, and a U.S. state (?st=NY) New York's offset. The Zulu time is the real UTC minute. Tapping the chip lists
// Zulu and local dates and the zone name; Escape closes it. The Today screen's date line carries the same offset. On a phone
// the chip fits without sideways scroll. The page throws nothing. External hosts are blocked.
// Run from the repo root: node tests/clock_smoke.mjs   (needs playwright and Chromium)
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
  await ctx.addInitScript((h) => { try { localStorage.setItem("osap-home", JSON.stringify(h)); } catch (e) {} }, home || "map");
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + path, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_CLOCK && window.TSAP && document.querySelector("#tzind .tzb.tzd"), null, { timeout: 60000 });
  return { p, ctx, errors };
}
const chipText = (p) => p.evaluate(() => document.querySelector("#tzind .tzb").textContent.replace(/\s+/g, " ").trim());
const utcNow = () => { const d = new Date(); return [d.toISOString().slice(11, 13) + d.toISOString().slice(14, 16), new Date(d.getTime() - 60e3).toISOString().slice(11, 16).replace(":", "")]; };

{
  const { p, ctx, errors } = await open("#th/flood", { viewport: { width: 1400, height: 900 } });
  const t = await chipText(p), [z0, z1] = utcNow();
  ok(/^\d{4}Z · \d\d:\d\d ICT · UTC\+7$/.test(t), "Thailand chip reads Zulu · local ICT · UTC+7 (" + t + ")");
  ok(t.startsWith(z0) || t.startsWith(z1), "Zulu is the real UTC minute");
  const zh = +t.slice(0, 2), lh = +t.slice(8, 10);
  ok((zh + 7) % 24 === lh, "local hour is Zulu + 7, not the device's Los Angeles time");
  const after = await p.evaluate(() => { const c = document.getElementById("tzind"), h = document.getElementById("osap-health"); return c.parentNode.tagName === "HEADER" && (!h || h.nextElementSibling === c); });
  ok(after, "chip sits in the header right after the data badge");
  const lab = await p.evaluate(() => document.querySelector("#tzind .tzb").getAttribute("aria-label"));
  ok(/Zulu \(UTC\) first, then Thailand local time, ICT, UTC\+7 \(Asia\/Bangkok\)/.test(lab), "label names the area, zone and offset");
  await p.click("#tzind .tzb");
  const pan = await p.evaluate(() => { const x = document.querySelector("#tzind .tzp"); return x && { t: x.textContent, ex: document.querySelector("#tzind .tzb").getAttribute("aria-expanded") }; });
  ok(pan && /Zulu/.test(pan.t) && /Thailand/.test(pan.t) && /Asia\/Bangkok/.test(pan.t) && /UTC\+7/.test(pan.t) && pan.ex === "true", "tap opens the zone panel");
  await p.keyboard.press("Escape");
  ok(await p.evaluate(() => !document.querySelector("#tzind .tzp")), "Escape closes it");
  ok(!errors.length, "no page errors (" + errors.join(" | ") + ")");
  await ctx.close();
}
for (const [path, re, what] of [["#in/flood", /^\d{4}Z · \d\d:\d\d IST · UTC\+5:30$/, "India UTC+5:30"], ["#is/flood", /^\d{4}Z · \d\d:\d\d · UTC\+0$/, "Iceland: local equals Zulu, UTC+0"],
  ["?st=NY#us/flood", /^\d{4}Z · \d\d:\d\d E[SD]T · UTC-[45]$/, "New York state UTC-4 or -5"]]) {
  const { p, ctx, errors } = await open(path, { viewport: { width: 1400, height: 900 } });
  const t = await chipText(p);
  ok(re.test(t), what + " (" + t + ")");
  ok(!errors.length, "no page errors on " + path + " (" + errors.join(" | ") + ")");
  await ctx.close();
}
{
  const { p, ctx, errors } = await open("#th/flood", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, "today");
  await p.waitForFunction(() => { const e = document.querySelector("#today [data-tzc].tzd"); return e && /UTC\+7/.test(e.textContent); }, null, { timeout: 30000 });
  const td = await p.evaluate(() => document.querySelector("#today [data-tzc]").textContent.replace(/\s+/g, " ").trim());
  ok(/^\d{1,2} \w{3,4} \d{4} \d{4}Z · \d\d:\d\d ICT · UTC\+7$/.test(td), "Today's date line carries the offset (" + td + ")");
  await p.evaluate(() => window.OSAP_TODAY && window.OSAP_TODAY.hide && window.OSAP_TODAY.hide());
  const g = await p.evaluate(() => { const r = document.querySelector("#tzind .tzb").getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, right: r.right, w: innerWidth }; });
  ok(g.sw <= g.w && g.right <= g.w, "phone: chip fits, nothing scrolls sideways (" + JSON.stringify(g) + ")");
  ok(!errors.length, "no page errors on the phone (" + errors.join(" | ") + ")");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
