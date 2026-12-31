// The document viewer (assets/osap-docview.js) and Find in report (assets/osap-find.js) in a real browser, against the real server function
// (netlify/functions/osap-source-docs.mjs) with only the outside sites stood in for. Checks:
//   a source document opens as its real pages with the words marked on the right letters, counted as the server counts them;
//   Next, Previous, the list and page numbers move; See it on the page lands on its passage; Use this passage fills step 3;
//   a turned page, a page of another size and a scan; a document's own scripts and markup do nothing; another site is refused with what to do;
//   signed out and the wrong plan; a file from the device (PDF, Word, web page, text) opens with no request made at all;
//   Find in report marks a report, counts, moves, survives a redraw, leaves the report's own text and its prints alone, and closes with it;
//   Escape closes one thing at a time; on a phone nothing runs off the side. OUT=dir saves screenshots.
// Run from the repo root: node tests/docview_smoke.mjs  (playwright, Chromium; npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import * as PW from "playwright";
import handler, { useDeps } from "../netlify/functions/osap-source-docs.mjs";
import { makePdf, makeDocx } from "./docview_fixtures.mjs";
const OUT = process.env.OUT || "", root = process.cwd(), WANT = "We have terminated our business with Megaspeed.";
let fails = 0; function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const fill = (n, l) => Array.from({ length: n }, (_, i) => "Line " + (i + 1) + " of ordinary testimony about chips.").concat(l || []);
const PDF = makePdf([{ lines: ["Hearing on chips", ...fill(20)] }, { lines: fill(30, ["Megaspeed is named here first."]) }, { lines: [WANT, "A grand jury subpoena came later. TRIAL BY JURY."], w: 792, h: 612 }, {}, { lines: ["Megaspeed on a turned page."], rotate: 90 }, ...Array.from({ length: 12 }, (_, i) => ({ lines: fill(40, i === 11 ? ["The last page also says megaspeed\u0027s name."] : []) }))]);
const SCAN = makePdf([{}, {}]), D1 = "https://docs.house.gov/hearing.pdf", D2 = "https://docs.house.gov/scan.pdf", D3 = "https://www.gov.uk/page", D4 = "https://news.example.com/a.pdf";
const PAGE = "<title>Notice</title><p>First about Megaspeed.</p><p>&lt;img src=x onerror=window.__xss=1&gt; &amp; Megaspeed again.</p>" + "<p>Filler line.</p>".repeat(3000) + "<p>At the end, Megaspeed.</p>";
let who = { id: "u", app_metadata: { roles: ["full"] } }, asked = [];
process.env.OSAP_EARLY_ACCESS = "off";
useDeps({ who: async () => who, lookup: async () => [{ address: "93.184.216.34" }], fetch: async (u) => (/scan/.test(u) ? new Response(SCAN, { headers: { "content-type": "application/pdf" } }) : /gov\.uk/.test(u) ? new Response(PAGE, { headers: { "content-type": "text/html" } }) : new Response(PDF, { headers: { "content-type": "application/pdf" } })) });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".wasm": "application/wasm" }, say = console.log;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), path = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path === "api/source-docs") { asked.push(url.searchParams); console.log = () => {}; const r = await handler(new Request("https://osap.test" + req.url)); console.log = say; res.writeHead(r.status, Object.fromEntries(r.headers)); for await (const c of r.body) res.write(c); return res.end(); }
  try { const b = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await PW[process.env.BROWSER || "chromium"].launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function start(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts }); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} window.__alert = 0; window.alert = () => { window.__alert++; }; });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message)); await p.goto(base + "#cn/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_FOLLOW && window.OSAP_FIND && window.TSAP && window.OSAP_TLREPORT, null, { timeout: 60000 }); return { ctx, p, errors };
}
const text = (p, s) => p.evaluate((q) => (document.querySelector(q) || {}).textContent || "", s);
const until = (p, re, s) => p.waitForFunction(([q, r]) => new RegExp(r).test((document.querySelector(q) || {}).textContent || ""), [s, re], { timeout: 15000 }).then(() => true, () => false);
const shot = async (p, n) => { if (OUT) await p.screenshot({ path: join(OUT, "dv-" + n + ".png") }); };
/* the box round the match in hand, and the letters of the page under it */
const under = (p) => p.waitForSelector("#dcv .dvnow i", { timeout: 15000 }).then(() => p.waitForTimeout(150)).then(() => p.evaluate(() => {
  const b = document.querySelector("#dcv .dvnow i").getBoundingClientRect(), v = document.querySelector("#dcv .dvview").getBoundingClientRect(), pg = document.querySelector("#dcv .dvnow i").closest(".dvpage");
  const hit = [...pg.querySelectorAll(".textLayer span")].find((s) => { const r = s.getBoundingClientRect(); return r.left <= b.left + 2 && r.right >= b.right - 2 && r.top <= b.top + 3 && r.bottom >= b.bottom - 3; });
  return { page: +pg.dataset.p, line: hit ? hit.textContent : "", inView: b.top >= v.top && b.bottom <= v.bottom && b.left >= v.left - 1 && b.right <= v.right + 1, w: b.width, h: b.height };
}), () => null);
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, DESK = { viewport: { width: 1300, height: 900 } };
async function viewer(k, opts) {
  const { ctx, p, errors } = await start(opts), t = k ? "phone: " : ""; who = { id: "u" + k, app_metadata: { roles: ["full"] } };
  await p.evaluate(() => window.OSAP_FOLLOW.library()); await p.fill("#srclib-ask", "Did Nvidia drop Megaspeed?"); await p.press("#srclib-ask", "Enter"); await p.waitForSelector("#srcv");
  await p.fill("#src-s", "Megaspeed"); await p.fill("#src-u", D1); await p.click("[data-srcpaste]"); ok(await until(p, "Open the whole document", "#srcv .srcdoc"), t + "a document from a site open for reuse offers its whole text"); await shot(p, k + "0-passages");
  const said = +/Megaspeed: (\d+) times/.exec(await text(p, "#srcv .srcdoc"))[1];
  await p.click("[data-srcwhole]"); let u = await under(p); ok(u && u.page === 2 && /^Megaspeed is named/.test(u.line) && u.inView && u.w > 10, t + "the first match is boxed on its letters and on screen " + JSON.stringify(u));
  await until(p, "hold no text", "#dcv .dvview"); const n = await text(p, "#dcv .ofn"); ok(n === "1 of " + said && said === 4, t + "the viewer counts what the server counted: " + n); await shot(p, k + "1-viewer");
  ok(/Page 4 of 17 hold/.test(await text(p, "#dcv .dvnote")), t + "a page that is only a picture is named as not searched");
  await p.click('#dcv [data-of="1"]'); u = await under(p); ok(u.page === 3 && u.line === WANT && u.inView, t + "Next moves to the next page, one of another size " + JSON.stringify(u));
  await p.click('#dcv [data-of="1"]'); await p.waitForFunction(() => { const i = document.querySelector("#dcv .dvnow i"); return i && i.closest(".dvpage").dataset.p === "5"; }, null, { timeout: 15000 }); u = await under(p); ok(u.page === 5 && /turned page/.test(u.line) && u.h > u.w && u.inView, t + "on a turned page the box turns with the letters " + JSON.stringify(u));
  await p.click('#dcv [data-of="-1"]'); await p.waitForTimeout(200);
  if (k) { await p.click('#dcv [data-dv="hits"]'); await shot(p, k + "2-list"); }
  ok(await p.evaluate(() => document.querySelectorAll("#dcv .dvhit").length === 4 && /Page 17/.test(document.querySelectorAll("#dcv .dvhit")[3].textContent)), t + "every match is listed with its page"); await p.click('#dcv [data-dvhit="3"]');
  await p.waitForFunction(() => { const i = document.querySelector("#dcv .dvnow i"); return i && i.closest(".dvpage").dataset.p === "17"; }, null, { timeout: 15000 }); u = await under(p); ok(u.page === 17 && u.inView && await p.inputValue("#dcv-pg").then((x) => +x >= 16), t + "a match in the list opens its page, and far pages are let go: " + await p.evaluate(() => document.querySelectorAll("#dcv .dvpage canvas").length) + " drawn");
  ok(await p.evaluate(() => document.querySelectorAll("#dcv .dvpage canvas").length) < 12, t + "only pages near the screen are held");
  // new words
  await p.fill("#dcv .ofind input", '"grand jury" jury zebra'); ok(await until(p, "\u201cgrand jury\u201d 1jury 2zebra 0", "#dcv .ofw"), t + "each word has its own count: " + await text(p, "#dcv .ofw")); u = await under(p); ok(u.page === 3 && /grand jury/.test(u.line), t + "new words jump to their first place");
  const boxes = () => p.evaluate(() => document.querySelectorAll('#dcv .dvpage[data-p="3"] .dvmarks i').length), before = await boxes(); await p.click('#dcv [data-ofw="2"]'); ok(before === 2 && await boxes() === 1 && await text(p, "#dcv .ofn") === "1 of 1", t + "a word can be switched off");
  await p.fill("#dcv .ofind input", "zebra"); ok(await until(p, "None of these words is in the text OSAP could read, and 1 of its 17 pages can.t be searched", "#dcv .ofm"), t + "nothing found also says what could not be searched");
  await p.fill("#dcv .ofind input", "Megaspeed"); await p.click('#dcv [data-dv="in"]'); await p.waitForTimeout(700); u = await under(p); ok(u && /megaspeed/i.test(u.line) && u.inView, t + "larger: the box stays on its letters and on screen " + JSON.stringify(u)); await shot(p, k + "3-larger");
  if (!k) { await p.keyboard.press("Control+f"); ok(await p.evaluate(() => document.activeElement === document.querySelector("#dcv .ofind input")), "Ctrl+F goes to the viewer's search"); await p.fill("#dcv-pg", "9"); await p.press("#dcv-pg", "Enter"); await p.waitForTimeout(300); ok(await p.evaluate(() => { const r = document.querySelector('#dcv .dvpage[data-p="9"]').getBoundingClientRect(), v = document.querySelector("#dcv .dvview").getBoundingClientRect(); return Math.abs(r.top - v.top) < 30; }), "a page number goes to that page"); }
  else { const w = await p.evaluate(() => [document.documentElement.scrollWidth, document.querySelector("#dcv").scrollWidth, Math.min(...[...document.querySelectorAll("#dcv .ofb,#dcv .dvb")].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect().height)), document.querySelector("#dcv .dvview").clientHeight, document.querySelector("#dcv .dvrow").scrollWidth - document.querySelector("#dcv .dvrow").clientWidth]); ok(w[0] <= 390 && w[1] <= 390 && w[2] >= 36 && w[3] > 480 && w[4] <= 0, "phone: nothing runs off the side, buttons are tall enough, and most of the screen is the document " + JSON.stringify(w)); }
  // Escape: the viewer only
  await p.keyboard.press("Escape"); ok(await p.evaluate(() => !document.getElementById("dcv") && !!document.getElementById("srcv")), t + "Escape closes the viewer and leaves the search open");
  // straight to a passage, and back with it
  const i = await p.evaluate(() => [...document.querySelectorAll("#srcv blockquote")].findIndex((b) => /terminated our business/.test(b.textContent))); await p.click('[data-srcsee="' + i + '"]'); u = await under(p); ok(u.page === 3 && u.line === WANT && u.inView, t + "See it on the page lands on that passage " + JSON.stringify(u));
  await p.click('#dcv [data-dv="use"]'); ok(await p.evaluate(() => !document.getElementById("dcv")) && /^We have terminated our business with Megaspeed\./.test(await p.inputValue("#src-q")) && await p.inputValue("#src-pg") === "3", t + "Use this passage puts the passage and its page in step 3"); await shot(p, k + "4-used");
  await p.check("input[name=src-v][value=same]"); await p.click("[data-srcsave]"); ok(await until(p, "Reading saved", "#srcv") && !/typed or edited/.test(await text(p, "#srcv")), t + "it is saved as OSAP read it");
  if (!k) {
    // a page as text, with its own markup shown as text
    await p.fill("#src-u", D3); await p.click("[data-srcpaste]"); await until(p, "Open the whole document", "#srcv .srcdoc"); await p.click("[data-srcwhole]"); await p.waitForSelector("#dcv mark.now"); const T = await text(p, "#dcv .dvtext");
    ok(/<img src=x onerror=window.__xss=1> & Megaspeed again/.test(T) && !(await p.evaluate(() => window.__xss || document.querySelector("#dcv .dvtext img"))) && await text(p, "#dcv .ofn") === "1 of 3", "a page's own markup is shown as text"); await p.click('#dcv [data-of="-1"]'); await p.waitForTimeout(200);
    ok(await p.evaluate(() => { const r = document.querySelector("#dcv mark.now").getBoundingClientRect(), v = document.querySelector("#dcv .dvview").getBoundingClientRect(); return document.querySelectorAll("#dcv mark.now").length === 1 && r.top > v.top && r.bottom < v.bottom && document.querySelectorAll("#dcv .dvtext mark").length === 3; }), "Previous from the first goes round to the last, on screen"); await shot(p, "5-text"); await p.keyboard.press("Escape");
    // a scan can be looked at, not searched
    await p.fill("#src-u", D2); await p.click("[data-srcpaste]"); await until(p, "is a scan", "#srcv .srcdoc"); await p.click("[data-srcwhole]"); ok(await until(p, "This PDF is a scan: its pages are pictures, so OSAP can.t search their words", "#dcv .dvview") && /scan/.test(await text(p, "#dcv .ofm")) && !/None of these/.test(await text(p, "#dcv")), "a scan says it can't be searched, never that the words are absent"); await shot(p, "6-scan"); await p.keyboard.press("Escape");
    // another site
    await p.fill("#src-u", D4); await p.click("[data-srcpaste]"); await until(p, "save the file from its site", "#srcv .srcdoc"); ok(await p.evaluate(() => !document.querySelector("[data-srcwhole],[data-srcsee]") && !!document.querySelector("[data-srcown]")), "another site keeps its passages and says how to open a saved file"); await p.evaluate((x) => window.OSAP_DOCVIEW.open({ url: x, q: "Megaspeed" }), D4); ok(await until(p, "sites that let anyone reuse[\\s\\S]*does not tell you what the document says", "#dcv"), "and the server refuses it whole"); await p.keyboard.press("Escape");
    who = null; await p.evaluate((x) => window.OSAP_DOCVIEW.open({ url: x, q: "x1" }), D1); ok(await until(p, "Sign in to search", "#dcv"), "signed out: it asks to sign in"); who = { id: "f", app_metadata: { roles: [] } }; await p.evaluate((x) => window.OSAP_DOCVIEW.open({ url: x, q: "x1" }), D1); ok(await until(p, "needs the Full plan", "#dcv"), "the Free plan: it says which plan opens it"); await p.keyboard.press("Escape");
  }
  await p.keyboard.press("Escape");
  // a file of one's own: nothing is asked of any server
  const own = async (name, mimeType, buffer) => { await p.evaluate(() => window.OSAP_FOLLOW.library()); const [c] = await Promise.all([p.waitForEvent("filechooser"), p.click("#srclib [data-libown]")]); await c.setFiles({ name, mimeType, buffer }); await p.waitForSelector("#dcv .ofind, #dcv .dvsay b"); }, sent = []; await p.evaluate(() => import(new URL("assets/vendor/pdfjs-6.5.438/pdf.min.mjs", document.baseURI).href)); const seen = (r) => { const u2 = r.url(); if (r.method() !== "GET" || !/\/assets\/|\/data\//.test(u2)) sent.push(r.method() + " " + u2); }; p.on("request", seen); asked = [];
  await own("mine.pdf", "application/pdf", PDF); await p.fill("#dcv .ofind input", "terminated"); u = await under(p); ok(u && u.line === WANT && /From this device/.test(await text(p, "#dcv .dvsub")), t + "a PDF from the device opens and is marked"); await p.keyboard.press("Escape"); await p.keyboard.press("Escape");
  if (!k) {
    await own("mine.docx", "application/octet-stream", makeDocx(["A memo about Megaspeed &amp; chips.", "&lt;b&gt;bold&lt;/b&gt; second line"])); await p.fill("#dcv .ofind input", "megaspeed"); ok(await until(p, "1 of 1", "#dcv .ofn") && /A memo about Megaspeed & chips\.\n<b>bold<\/b> second line/.test(await text(p, "#dcv .dvtext")) && !/struck out/.test(await text(p, "#dcv .dvtext")), "a Word file opens as its text, without what was deleted from it"); await p.keyboard.press("Escape"); await p.keyboard.press("Escape");
    await own("page.html", "text/html", Buffer.from("<html><body><script>window.__xss=1</script><img src=x onerror='window.__xss=1'><p>Saved Megaspeed page</p></body></html>")); await p.fill("#dcv .ofind input", "megaspeed"); ok(await until(p, "1 of 1", "#dcv .ofn") && !(await p.evaluate(() => window.__xss)), "a saved web page opens and its scripts do not run"); await p.keyboard.press("Escape"); await p.keyboard.press("Escape");
    await own("x.zip", "application/zip", Buffer.from("PK\u0003\u0004zzz")); ok(await until(p, "another kind of file", "#dcv"), "a file OSAP can't read says which it can"); await p.keyboard.press("Escape"); await own("bad.pdf", "application/pdf", Buffer.from("%PDF-1.4 broken")); ok(await until(p, "could not be read", "#dcv"), "a broken PDF says so"); await p.keyboard.press("Escape"); await p.keyboard.press("Escape");
  }
  p.off("request", seen); ok(!asked.length && !sent.length, t + "opening one's own files sends nothing " + JSON.stringify(sent.slice(0, 3))); ok(!(await p.evaluate(() => window.__alert)), t + "a PDF's own script did not run"); ok(!errors.length, t + "no page errors " + JSON.stringify(errors)); await ctx.close();
}
async function reports(k, opts) {
  const { ctx, p, errors } = await start(opts), t = k ? "phone: " : "", rect = () => p.evaluate(() => { const h = CSS.highlights.get("osapf-now"), r = h && [...h][0]; if (!r) return null; const b = r.getBoundingClientRect(), f = document.querySelector(".ofind").getBoundingClientRect(); return { t: r.toString(), top: b.top, below: b.top >= f.bottom - 1, in: b.bottom <= innerHeight }; });
  await p.evaluate(() => document.querySelector("#report-btn").click()); await p.waitForSelector("#brief [data-findin]"); const was = await p.evaluate(() => document.getElementById("report").innerHTML);
  await p.waitForTimeout(500); if (await p.evaluate(() => { const f = document.querySelector("#brief .ofindf"); document.getElementById("brief").scrollTo(0, 3000); window.scrollTo(0, 3000); return !!f; })) { ok(await p.waitForSelector("#brief .ofindf.on", { timeout: 5000 }).then(() => true, () => false), t + "down a long report the Find button stays in reach"); await shot(p, k + "7-report"); await p.click("#brief .ofindf"); } else await p.click("#brief [data-findin]");
  await p.fill("#brief .ofind input", "military"); ok(await until(p, "of", "#brief .ofn"), t + "Find in report counts: " + await text(p, "#brief .ofn")); await p.waitForTimeout(200); let r = await rect(); ok(r && /^military$/i.test(r.t) && r.below && r.in, t + "the match is on screen, clear of the bar " + JSON.stringify(r));
  const own = await p.evaluate(() => { const s = document.createElement("style"); s.textContent = "#brief .noprint,#brief [data-pdf-hide]{display:none!important}"; document.head.appendChild(s); const d = [...document.querySelectorAll("#brief details:not([open])")]; d.forEach((e) => { e.open = true; }); const x = document.getElementById("brief").innerText; d.forEach((e) => { e.open = false; }); s.remove(); return (x.match(/(?<![\p{L}\p{N}])military/giu) || []).length; }), said = +(/of ([\d,]+)/.exec(await text(p, "#brief .ofn")) || [])[1].replace(/,/g, ""); ok(said > 0 && said === own, t + "the count is what the report shows: " + said + " of " + own);
  const at = parseInt(await text(p, "#brief .ofn"), 10); await p.press("#brief .ofind input", "Enter"); await p.waitForTimeout(200); const r2 = await rect(); ok(parseInt(await text(p, "#brief .ofn"), 10) === at + 1 && r2.below && r2.in, t + "Enter goes to the next"); await shot(p, k + "8-find");
  ok(await p.evaluate((w) => document.getElementById("report").innerHTML === w, was), t + "the report's own text is untouched");
  await p.emulateMedia({ media: "print" }); ok(await p.evaluate(() => getComputedStyle(document.querySelector(".ofind")).display === "none" && getComputedStyle(document.querySelector("[data-findin]")).display === "none"), t + "a print has no search bar"); await p.emulateMedia({ media: "screen" });
  if (k) { const w = await p.evaluate(() => [document.documentElement.scrollWidth, document.querySelector(".ofind").getBoundingClientRect().height]); ok(w[0] <= 390 && w[1] < 140, "phone: the bar is small and nothing runs off the side " + JSON.stringify(w)); }
  await p.press("#brief .ofind input", "Escape"); ok(await p.evaluate(() => !document.querySelector(".ofind") && !CSS.highlights.has("osapf-now") && !CSS.highlights.has("osapf-0") && !document.getElementById("brief").hidden), t + "Escape clears the marks and leaves the report open");
  // a panel that redraws itself keeps its search, and closing the report ends it
  await p.evaluate(() => { const b = [...document.querySelectorAll("#brief .bbar button")].find((x) => /Close/.test(x.textContent)); b.click(); const d = document.createElement("div"); d.id = "tpanel"; d.style.cssText = "position:fixed;inset:80px 0 0 0;z-index:9000;background:#fff;overflow:auto"; window.__draw = (n) => { d.innerHTML = '<div class="pkghead"><h2>Report</h2><button type="button" class="x">x</button></div><table><tr><td>grand</td><td>jury</td></tr></table><p>A <b>grand</b> jury' + " sat.</p><p hidden>grand jury</p><details><summary>More</summary><p>Another grand jury.</p></details>" + "<p>grand jury</p>".repeat(n); }; window.__draw(0); document.body.appendChild(d); });
  await p.click("#tpanel [data-findin]"); await p.fill("#tpanel .ofind input", '"grand jury"'); ok(await until(p, "1 of 2", "#tpanel .ofn"), t + "a phrase is found across bold text and in a closed section, not across two cells or in a hidden line: " + await text(p, "#tpanel .ofn"));
  await p.click('#tpanel [data-of="1"]'); ok(await p.evaluate(() => document.querySelector("#tpanel details").open), t + "Next opens a closed section"); await p.evaluate(() => window.__draw(3)); ok(await until(p, "of 5", "#tpanel .ofn") && await p.inputValue("#tpanel .ofind input") === '"grand jury"', t + "the search survives a redraw");
  await p.evaluate(() => { document.getElementById("tpanel").hidden = true; document.getElementById("tpanel").style.display = "none"; document.body.appendChild(document.createElement("i")); }); ok(await p.waitForFunction(() => !window.OSAP_FIND.isOpen() && !CSS.highlights.has("osapf-now"), null, { timeout: 5000 }).then(() => true, () => false), t + "closing the report ends the search");
  ok(!errors.length, t + "no page errors " + JSON.stringify(errors)); await ctx.close();
}
await viewer("", DESK); await viewer("p-", PHONE); await Promise.all([reports("", DESK), reports("p-", PHONE)]);
await browser.close(); server.close(); console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
