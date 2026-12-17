// Headless check of a held translation (tools/mt_guard.mjs heldLine, 11 Dec 2026): a Thai news item whose machine translation
// gave the army to another country carries mt_held. On Thailand's timeline its card's headline is the plain "not translated yet"
// line, never the held English; the held English shows only under "Thai original", labelled as held and why; no record's
// title or detail anywhere holds it. The page throws nothing. External hosts are blocked.
// Run from the repo root: node tests/mt_held_smoke.mjs   (needs playwright and Chromium)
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

const ORIG = "ทบ.ทดสอบการซ้อมรบชายแดนจันทบุรี", HELD = "U.S. Army tests border drill in Chanthaburi";
const date = new Date(Date.now() - 3600e3).toISOString().slice(0, 16);
const item = { title: ORIG, date, link: "https://example.org/held-test", outlet: "Test Outlet", lang: "th", mt: "untranslated", via: "web page",
  mt_held: { en: HELD, why: "country" }, first_seen: date.replace("T", " ") + "Z" };

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.route(/\/data\/history\/th\.js(\?|$)/, async (route) => {
  const r = await route.fetch(); const body = await r.text();
  await route.fulfill({ response: r, body: body + "\n;(window.ASAP_HIST.th.news=window.ASAP_HIST.th.news||[]).unshift(" + JSON.stringify(item) + ");" });
});
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.TSAP.country === "th" && window.ASAP_HIST && window.ASAP_HIST.th && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
const res = await p.evaluate(([ORIG, HELD]) => {
  const R = window.TSAP.records, r = R.find((x) => x.orig && x.orig.indexOf(ORIG) >= 0);
  const leak = R.filter((x) => String(x.title).indexOf(HELD) >= 0 || String(x.detail || "").indexOf(HELD) >= 0).length;
  if (!r) return { found: false, leak };
  window.TSAP.select(r.id, true, "tl-pkg");
  const box = document.getElementById("tl-pkg");
  const det = [...box.querySelectorAll("details")].find((d) => /Thai original/.test(d.querySelector("summary").textContent));
  return { found: true, leak, h: box.querySelector(".pkgt").textContent, d: box.querySelector(".pkgd").textContent,
    inOrig: det ? det.textContent : "", outside: box.textContent.replace(det ? det.textContent : "", "").indexOf(HELD) >= 0,
    listLeak: document.body.textContent.split(HELD).length - 1 - (det ? 1 : 0) };
}, [ORIG, HELD]);
ok(res.found, "the held item is on Thailand's timeline");
ok(res.leak === 0, "no record's title or detail holds the held English (" + res.leak + ")");
if (res.found) {
  ok(/not translated yet/.test(res.h) && res.h.indexOf(HELD) < 0, "the card's headline is the plain untranslated line: " + res.h);
  ok(res.inOrig.indexOf(HELD) >= 0 && /Held machine translation, not used/.test(res.inOrig) && /named a country the original does not/.test(res.inOrig),
    "the held English shows under Thai original, labelled with why: " + res.inOrig.slice(0, 200));
  ok(!res.outside, "the held English appears nowhere else on the card");
  ok(res.listLeak === 0, "nowhere else on the page shows the held English (" + res.listLeak + ")");
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await ctx.close(); await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
