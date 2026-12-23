// Headless check that the Terms, Privacy and Refund pages fit a phone: no page scrolls sideways at 390 px wide (the Privacy
// tables used to push the page to 432 px, 21 Dec 2026), the Privacy tables turn into one card per row with each column's
// name shown above its value, and on a desktop the tables stay ordinary tables.
// Run from the repo root: node tests/legal_pages_phone_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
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
async function open(page, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage();
  await p.goto(base + page, { waitUntil: "load" });
  return { ctx, p };
}
for (const page of ["terms.html", "privacy.html", "refunds.html"]) {
  const { ctx, p } = await open(page, 390, 844);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth);
  ok(wide <= 390, `${page} fits a 390 px phone without sideways scrolling (page is ${wide} px wide)`);
  await ctx.close();
}
{
  const { ctx, p } = await open("privacy.html", 390, 844);
  const r = await p.evaluate(() => {
    const cells = [...document.querySelectorAll("table td")];
    const td = cells[0];
    return {
      cells: cells.length,
      labelled: cells.every((c) => c.getAttribute("data-label")),
      head: getComputedStyle(document.querySelector("table tr")).display,
      label: getComputedStyle(td, "::before").content,
      block: getComputedStyle(td).display,
    };
  });
  ok(r.cells > 0 && r.labelled, `every Privacy table cell names its column (${r.cells} cells)`);
  ok(r.head === "none" && r.block === "block", "on a phone the header row hides and each cell stacks in its row's card");
  ok(r.label === '"Data"', `a card shows the column name above the value (${r.label})`);
  await ctx.close();
}
{
  const { ctx, p } = await open("privacy.html", 1280, 860);
  const r = await p.evaluate(() => ({ head: getComputedStyle(document.querySelector("table tr")).display, label: getComputedStyle(document.querySelector("table td"), "::before").content }));
  ok(r.head === "table-row" && (r.label === "none" || r.label === "normal"), "on a desktop the Privacy tables stay ordinary tables");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} check(s) failed` : "all legal page phone checks passed");
process.exit(fails ? 1 : 0);
