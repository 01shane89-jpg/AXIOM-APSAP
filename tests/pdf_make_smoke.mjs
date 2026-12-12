// Headless check of the PDF made on the device (assets/osap-pdf.js make/makeCard; Shane 2026-12-06 on an iPhone Home Screen
// app: "clicking export does nothing"):
//   - in an iPhone Home Screen app Export PDF does not call print() (which does nothing there) and makes the PDF on the device;
//   - the file is a real PDF: A4 pages, one per page break, the report's links kept as link annotations, no table row cut
//     across two pages;
//   - the card offers Share or save (where the browser can share files) and Open PDF, and fits the phone screen;
//   - everywhere else a print dialog that never opens offers "Make the PDF here".
// Runs in Chromium, or WebKit with BROWSER=webkit. External hosts are blocked. Run from the repo root:
//   node tests/pdf_make_smoke.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import * as pw from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png" };
const root = process.cwd();
const rows = Array.from({ length: 90 }, (_, i) => `<tr><td>Hospital ${i + 1}</td><td>${(i * 1.7).toFixed(1)} km</td><td>See https://example.com/h/${i + 1} for the source</td></tr>`).join("");
const REP = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Rep</title><style>body{margin:0;background:#333}#rep{background:#fff;color:#111;padding:16px;font:14px system-ui}td{border:1px solid #ccc;padding:6px}</style>' +
  '<body><div id="rep"><div class="bbar noprint"><button id="go">Export PDF</button></div><h2>Medical CONOP, Test</h2><p>Intro <a href="https://example.org/intro">source</a>.</p>' +
  '<canvas id="cv" width="400" height="200"></canvas><h3>Hospitals</h3><table><thead><tr><th>Name</th><th>Distance</th><th>Source</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
  '<script src="assets/osap-pdf.js"></script><script>var g=document.getElementById("cv").getContext("2d");g.fillStyle="#c00";g.fillRect(0,0,400,200);' +
  'document.getElementById("go").onclick=function(){window.__prints=window.__prints||0;OSAP_PDF.print({title:"Medical CONOP, Test",root:"#rep"});};</script>';
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/rep.html") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(REP); }
  const path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "");
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const engine = process.env.BROWSER === "webkit" ? pw.webkit : pw.chromium;
const browser = await engine.launch(process.env.CHROME && engine === pw.chromium ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
async function ctxFor(opt) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: opt.viewport, userAgent: opt.ua, hasTouch: !!opt.touch, isMobile: engine === pw.chromium ? !!opt.touch : undefined });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { window.__printCalls = 0; window.print = function () { window.__printCalls++; }; window.__pdfCheckDialog = true; });
  if (opt.standalone) await ctx.addInitScript(() => { Object.defineProperty(navigator, "standalone", { get: () => true }); });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  return { ctx, p, errors };
}
const card = (p) => p.evaluate(() => { const b = document.getElementById("pdfx-noprint"); return b && !b.hidden ? b.innerText : ""; });

/* 1. iPhone Home Screen app: the PDF is made on the device */
{
  const { ctx, p, errors } = await ctxFor({ ua: IOS, standalone: true, viewport: { width: 390, height: 844 }, touch: true });
  await p.goto(base + "rep.html"); await p.tap("#go");
  await p.waitForFunction(() => window.__pdfMade, null, { timeout: 60000 });
  const m = await p.evaluate(async () => {
    const r = window.__pdfMade; if (!r.blob) return r;
    const t = new TextDecoder("latin1").decode(new Uint8Array(await r.blob.arrayBuffer()));
    return { pages: r.pages, links: r.links, size: r.size, file: r.file, share: r.share, head: t.slice(0, 8), tail: t.slice(-6), count: (t.match(/\/Type \/Page\b/g) || []).length,
      a4: /\/MediaBox \[0 0 595.28 841.89\]/.test(t), uris: (t.match(/\/URI \(https:\/\/example\.(com|org)\//g) || []).length, header: /\(Medical CONOP, Test\) Tj/.test(t), pn: /\(Page 1 of \d+\) Tj/.test(t) };
  });
  ok(await p.evaluate(() => window.__printCalls === 0), "Home Screen app: print() is not called (it does nothing there)");
  ok(m.head === "%PDF-1.4" && /%%EOF/.test(m.tail), "a PDF file is made (" + m.size + " bytes, " + m.file + ")");
  ok(m.pages >= 3 && m.count === m.pages, "several A4 pages (" + m.pages + " pages, " + m.count + " page objects)");
  ok(m.a4, "pages are A4");
  ok(m.uris >= 80 && m.links === m.uris, "source links are kept as tappable links (" + m.uris + ")");
  ok(m.header && m.pn, "each page has the report title and Page X of Y");
  ok(/\.pdf$/.test(m.file) && /^OSAP Medical CONOP, Test/.test(m.file), "the file is named after the report");
  const t = await card(p);
  ok(/Your PDF is ready/.test(t) && /Open PDF/.test(t), "the card says the PDF is ready and offers Open PDF (" + t.slice(0, 80).replace(/\n/g, " ") + ")");
  const box = await p.evaluate(() => { const r = document.getElementById("pdfx-noprint").getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight }; });
  ok(box.l >= 8 && box.r <= box.w - 8 && box.b <= box.h, "the card fits the phone screen (" + JSON.stringify(box) + ")");
  ok(await p.evaluate(() => !document.querySelector(".pdfx-make")), "the paper-width copy is removed afterwards");
  /* no table row is cut by a page break: every break line lies between rows */
  const cut = await p.evaluate(() => {
    const rep = document.getElementById("rep"), w = document.createElement("div"); w.style.cssText = "position:fixed;left:0;top:0;width:760px;overflow:hidden"; const c = rep.cloneNode(true); c.style.cssText += ";position:relative;margin:0;padding:0;width:760px;box-sizing:border-box"; w.appendChild(c); document.body.appendChild(w);
    c.querySelectorAll(".noprint,button,.bbar").forEach((x) => x.remove());
    const t0 = w.getBoundingClientRect().top, PH = Math.floor((841.89 - 44 - 38) / ((595.28 - 56) / 760)), rows = [...c.querySelectorAll("tr")].map((r) => { const b = r.getBoundingClientRect(); return [b.top - t0, b.bottom - t0]; });
    w.remove(); return { PH, rows };
  });
  ok(cut.PH > 1000, "page height in CSS pixels is set from A4 (" + cut.PH + ")");
  const breaks = await p.evaluate(() => window.__pdfMade.cuts || []);
  const bad = breaks.slice(0, -1).filter((b) => cut.rows.some((r) => r[0] < b[1] - 1 && r[1] > b[1] + 1));
  ok(breaks.length === m.pages && !bad.length, "no table row is cut across two pages (" + breaks.map((b) => b.join("-")).join(", ") + ")");
  if (process.env.PDF_OUT) { const b64 = await p.evaluate(async () => { const a = new Uint8Array(await window.__pdfMade.blob.arrayBuffer()); let s = ""; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); }); (await import("node:fs")).writeFileSync(process.env.PDF_OUT, Buffer.from(b64, "base64")); }
  ok(!errors.length, "no page errors (" + errors.join("; ") + ")");
  await ctx.close();
}
/* 2. a laptop browser whose print dialog never opens: the card offers Make the PDF here, and it works */
{
  const { ctx, p, errors } = await ctxFor({ viewport: { width: 1280, height: 860 } });
  await p.goto(base + "rep.html"); await p.click("#go"); await p.waitForTimeout(1800);
  const t = await card(p);
  ok(/No print dialog opened/.test(t) && /Make the PDF here/.test(t), "no dialog: the card offers Make the PDF here");
  await p.click('#pdfx-noprint [data-pdfx="make"]');
  await p.waitForFunction(() => window.__pdfMade, null, { timeout: 60000 });
  const m = await p.evaluate(() => window.__pdfMade);
  ok(m.pages >= 3 && m.size > 10000, "Make the PDF here makes the PDF (" + m.pages + " pages)");
  ok(!errors.length, "no page errors (" + errors.join("; ") + ")");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
