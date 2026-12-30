// The country report on a phone (owner 2026-12-30, Cuba on an iPhone: "This is the phone view of the Cuba country report" ran off
// the side, and its exported PDF was one blank page):
//   - at 390 and 320 px nothing in the open report is wider than the screen, and the light table's rows stay short;
//   - in an iPhone Home Screen app Export PDF makes a PDF with the report's pages, words and links in it, and its card can be seen
//     over the open report;
//   - text is drawn inside its box (html2canvas measures fonts in a box on the page; hidden, every line landed too high).
// The QA button over an open report is checked in tests/tier_smoke.mjs, which has the accounts.
// External hosts are blocked. Run from the repo root: node tests/report_phone_smoke.mjs   (SHOTS=dir saves screenshots and the PDF)
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, webkit } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
/* BROWSER=webkit: the engine of every iPhone browser (check-index.yml carry-webkit job) */
const browser = process.env.BROWSER === "webkit" ? await webkit.launch() : await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

async function openReport(width) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: IOS });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { Object.defineProperty(navigator, "standalone", { get: () => true }); });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#cu/map", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.ASAP_BRIEF && window.ASAP_BRIEF.cu && window.ASAP_SOF && window.ASAP_SOF.cu && window.OSAP_PDF, null, { timeout: 90000 });
  await p.evaluate(() => document.getElementById("report-btn").click());
  /* the pages that load after the report: economic signals, risk rating, military reference */
  await p.waitForFunction(() => ["report", "econ", "risk", "milref"].every((id) => document.getElementById(id)), null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(500);
  return { ctx, p, errors };
}

for (const w of [390, 320]) {
  const { ctx, p, errors } = await openReport(w);
  /* against the width asked for: a phone browser zooms out to fit a page that is too wide, so innerWidth grows with it */
  const r = await p.evaluate((w) => ({ sw: document.documentElement.scrollWidth, pages: document.querySelectorAll("#brief .bpage").length,
    wide: [...document.querySelectorAll("#brief *")].filter((e) => e.getBoundingClientRect().right > w + 1).slice(0, 5).map((e) => e.tagName + "." + (e.getAttribute("class") || "") + " " + Math.round(e.getBoundingClientRect().right)),
    row: Math.max(...[...document.querySelectorAll("#brief .blight td")].map((e) => e.getBoundingClientRect().height)),
    tbl: document.querySelector("#brief .blight").getBoundingClientRect().height, cells: document.querySelectorAll("#brief .blight td").length }), w);
  ok(r.pages >= 4 && r.sw <= w && !r.wide.length, `${w} px: nothing in the report is wider than the screen ${JSON.stringify(r)}`);
  ok(r.cells === 24 && r.row <= 40 && r.tbl <= 260, `${w} px: the light table's rows are short (tallest cell ${Math.round(r.row)} px, table ${Math.round(r.tbl)} px)`);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/report-phone-${w}.png`, fullPage: true });
  if (w === 390) {
    await p.evaluate(() => document.getElementById("brief-print").click());
    await p.waitForFunction(() => window.__pdfMade, null, { timeout: 150000 }).catch(() => {});
    const m = await p.evaluate(async () => {
      const r = window.__pdfMade || { error: "nothing made" }; if (!r.blob) return { error: r.error };
      const u = new Uint8Array(await r.blob.arrayBuffer()), t = new TextDecoder("latin1").decode(u), at = t.indexOf("/Subtype /Image"), st = t.indexOf("stream\n", at) + 7, len = +/\/Length (\d+)/.exec(t.slice(at, st))[1];
      /* page 1's picture: how much of it is ink, and whether the notice's words sit inside its shaded box */
      const bm = await createImageBitmap(new Blob([u.slice(st, st + len)], { type: "image/jpeg" })), c = document.createElement("canvas"); c.width = bm.width; c.height = bm.height;
      const g = c.getContext("2d"); g.drawImage(bm, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data;
      let ink = 0, top = -1, bot = -1; const dark = new Array(c.height).fill(0);
      for (let y = 0; y < c.height; y++) {
        let shade = 0;
        for (let x = 0; x < c.width; x++) { const i = y * c.width * 4 + x * 4, R = d[i], G = d[i + 1], B = d[i + 2]; if (R < 120 && G < 120 && B < 130) { ink++; dark[y]++; } if (Math.abs(R - 238) < 5 && Math.abs(G - 243) < 5 && Math.abs(B - 247) < 5) shade++; }
        if (shade > c.width * 0.3) { if (top < 0) top = y; if (y - top < 160) bot = y; }
      }
      const rows = []; for (let y = top; y <= bot; y++) if (dark[y] > 3) rows.push(y);
      return { pages: r.pages, links: r.links, ink: ink / (c.width * c.height), above: rows[0] - top, below: bot - rows[rows.length - 1] };
    });
    ok(m.pages >= 5 && m.links >= 50 && m.ink > 0.01, "Home Screen app: the PDF holds the report, not a blank page " + JSON.stringify(m));
    ok(m.above > 2 && m.below > 2 && Math.abs(m.above - m.below) < 14, "PDF: words are drawn inside their box (" + m.above + " px above, " + m.below + " px below)");
    const card = await p.evaluate(() => { const b = document.getElementById("pdfx-noprint"), r = b && b.getBoundingClientRect(), e = r && r.width && document.elementFromPoint(r.left + r.width / 2, r.top + 14); return { text: b ? b.innerText.slice(0, 60) : null, top: !!e && b.contains(e) }; });
    ok(card.top && /Your PDF is ready/.test(card.text || ""), "the PDF card can be seen over the open report " + JSON.stringify(card));
    if (process.env.SHOTS) {
      await p.screenshot({ path: `${process.env.SHOTS}/report-phone-card.png` });
      const b64 = await p.evaluate(() => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(window.__pdfMade.blob); })).catch(() => "");
      if (b64) await writeFile(`${process.env.SHOTS}/report-phone.pdf`, Buffer.from(b64, "base64"));
    }
  }
  ok(!errors.length, `${w} px: no page errors ` + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
