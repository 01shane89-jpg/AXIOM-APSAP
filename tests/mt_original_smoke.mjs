// Headless check that a translated headline's original is one tap away (Shane's 11 Dec 2026 brief rule). A translated Thai news
// item is added to Thailand's history; on the timeline, one tap on its row opens the report card with the Thai original already
// showing (not behind a second tap); the record carries its original for the summaries' source lists (assets/osap-areasum.js).
// The page throws nothing. External hosts are blocked. Run from the repo root: node tests/mt_original_smoke.mjs (playwright)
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

const ORIG = "ทบ.ส่งกำลังเสริมชายแดนสระแก้ว ทดสอบหนึ่งสองสาม", EN = "Army sends reinforcements to the Sa Kaeo border, test one two three";
const date = new Date(Date.now() - 3600e3).toISOString().slice(0, 16);
const item = { title: ORIG, title_en: EN, date, link: "https://example.org/orig-test", outlet: "Test Outlet", lang: "th", mt: "MADLAD-400 (test)", via: "web page",
  first_seen: date.replace("T", " ") + "Z" };

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.route(/\/data\/history\/th\.js(\?|$)/, async (route) => {
  const r = await route.fetch(); const body = await r.text();
  await route.fulfill({ response: r, body: body + "\n;(window.ASAP_HIST.th.news=window.ASAP_HIST.th.news||[]).unshift(" + JSON.stringify(item) + ");" });
});
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.TSAP.country === "th" && window.ASAP_HIST && window.ASAP_HIST.th && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
const res = await p.evaluate(([ORIG, EN]) => {
  const r = window.TSAP.records.find((x) => x.title === EN);
  if (!r) return { found: false };
  window.TSAP.select(r.id, true, "tl-pkg");
  const box = document.getElementById("tl-pkg"), d = box.querySelector("details[data-orig]");
  return { found: true, orig: r.orig, h: box.querySelector(".pkgt").textContent, open: !!(d && d.open), text: d ? d.textContent : "",
    vis: d ? d.querySelector(".th").getBoundingClientRect().height > 0 : false, helper: !!window.OSAP_ORIG };
}, [ORIG, EN]);
ok(res.found, "the translated item is a record on Thailand's timeline");
if (res.found) {
  ok(res.h === EN, "its card's headline is the English: " + res.h);
  ok(res.open && res.vis && res.text.indexOf(ORIG) >= 0 && /Thai original/.test(res.text), "the Thai original shows on the card with no second tap: " + res.text.slice(0, 120));
  ok(String(res.orig).indexOf(ORIG) === 0, "the record carries its original for the summaries' source lists");
  ok(res.helper, "the Original helper (assets/osap-orig.js) is loaded");
}
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await ctx.close(); await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
