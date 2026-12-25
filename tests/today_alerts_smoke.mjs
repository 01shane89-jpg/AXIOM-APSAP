// Headless check of the Warnings and alerts card on Today (assets/osap-today.js alertsHtml, index.html addWarnRecords).
// On 20 Dec 2026 the World card showed the US National Weather Service's Alaska coastal storm warning twice, word for word
// (NWS sends one per forecast zone), counted both, cut its summary mid-word ("Wind forecas"), and four groups in a row read
// "Official weather warning" with the agency only at the foot. With two identical severe US warnings and one long summary
// added to the recorded warnings snapshot, on World:
//   1. the repeated warning shows as one row and the group's count holds it once;
//   2. a summary longer than the title budget ends with "…" after a whole word;
//   3. every group names its source right under its heading.
// The page throws nothing. External hosts are blocked.
// Run from the repo root: node tests/today_alerts_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const NOW = new Date().toISOString().slice(0, 16);
const SUM = "Coastal waters forecast for the test zone out to one hundred nautical miles. Wind forecasts reflect the predominant speed and direction expected over the zone tonight and tomorrow morning.";
const ADD = [
  { title: "Storm Warning issued for Test Zone One by NWS Test Office", summary: SUM, severity: "Severe", date: NOW, link: "https://api.weather.gov/alerts/test-1" },
  { title: "Storm Warning issued for Test Zone One by NWS Test Office", summary: SUM, severity: "Severe", date: NOW, link: "https://api.weather.gov/alerts/test-2" },
];
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try {
    let body = await readFile(join(root, path));
    if (path === "data/live/warnings.js") {
      const agency = "US National Weather Service (severe and extreme alerts)";
      body = body.toString() + "\n;(function(){var w=window.ASAP_WARN;w.items.us=(w.items.us||[]).concat(" +
        JSON.stringify(ADD.map((a) => ({ ...a, agency, feed: "https://api.weather.gov/alerts/active", lang: "en" }))) + ");})();\n";
    }
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const pg = await ctx.newPage(), errs = [];
  pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(base + "index.html", { waitUntil: "domcontentloaded" });
  await pg.waitForFunction(() => document.querySelectorAll("#today .tdal").length > 0, null, { timeout: 60000 });
  const r = await pg.evaluate(() => [...document.querySelectorAll("#today .tdal")].map((g) => ({
    head: g.querySelector(".tdalh") ? g.querySelector(".tdalh").innerText : "",
    n: g.querySelector(".tdn") ? +g.querySelector(".tdn").textContent : 1,
    srcNext: !!(g.querySelector(".tdalh") && g.querySelector(".tdalh").nextElementSibling && g.querySelector(".tdalh").nextElementSibling.classList.contains("tdalsrc")),
    src: g.querySelector(".tdalsrc") ? g.querySelector(".tdalsrc").textContent : "",
    rows: [...g.querySelectorAll(".tdrow")].map((b) => { const c = b.cloneNode(true); c.querySelectorAll(".tdt, .mcnewtag").forEach((x) => x.remove()); return c.textContent.trim(); }),
  })));
  const nws = r.find((g) => /National Weather Service/.test(g.src));
  ok(!!nws, "the NWS group is on the World card");
  const mine = nws ? nws.rows.filter((t) => t.startsWith("Storm Warning issued for Test Zone One")) : [];
  ok(mine.length === 1, "the warning sent twice shows once (" + mine.length + " rows)");
  ok(r.every((g) => new Set(g.rows).size === g.rows.length), "no group shows the same row twice");
  const row = mine[0] || "", tail = row.split(": ").slice(1).join(": ");
  ok(/…$/.test(tail), "the long summary ends with … (" + tail.slice(-30) + ")");
  const kept = tail.replace(/…$/, "");
  ok(kept.length > 60 && SUM.startsWith(kept) && /[\s,.]/.test(SUM.charAt(kept.length)), "the summary stops after a whole word");
  ok(r.length > 0 && r.every((g) => g.srcNext && g.src.trim()), "every group names its source right under its heading");
  ok(errs.length === 0, "the page throws nothing" + (errs.length ? ": " + errs[0] : ""));
  await ctx.close();
} catch (e) { ok(false, "ran: " + e.message); }
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
