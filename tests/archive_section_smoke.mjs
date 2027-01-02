// Headless check of the Archive section (assets/osap-archive.js -> /api/news-archive?v=2, the word index). On a stand-in API:
// ?archive=1 opens it over the map with the archive's range in the header; Today's Archive button opens it too; an operator key
// types into the query; a search sends v=2 with the query, the countries picked (as cc: terms) and the flags to hide; results
// come day by day with the earliest report OSAP holds, GDELT named on its rows, Original and Wayback links; picking a report
// shows its trail (asked for as a phrase) and provenance (release, day file and record SHA-256); Load more sends the cursor;
// the original page is checked when a report is opened, and a dead one is marked with the archived copy as the main button; a
// highlighted search word keeps 7:1 contrast; Add to folder files a report in the folder tree with its provenance and the tree's Open
// reopens it; a Free account is told it needs the Full plan and offered the plans; a headline holding markup stays text; on a phone the
// filters and a report open as sheets. No page errors.
// Run from the repo root: node tests/archive_section_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd();
const SHA = (c) => c.repeat(64);
const res = (i, d, title, extra = {}) => ({ cc: ["th"], date: d + "T0" + (i % 10) + ":15", title, orig: "", outlet: "outlet" + i + ".example", link: "https://outlet" + i + ".example/story-" + i,
  wayback: "https://web.archive.org/web/" + d.replace(/-/g, "") + "/https://outlet" + i + ".example/story-" + i, flags: "", topics: [], day: d, archived_at: "2026-12-13T06:43:00Z",
  source: "news-index", sha256: SHA(String(i % 10)), collection: "osap", day_sha256: SHA("d"), release: "newsarc-" + d, ...extra });
const GD = { collection: "gdelt", source: "gdelt", flags: "xu", via: { name: "The GDELT Project", url: "https://www.gdeltproject.org/" }, release: "gdeltarc-2016-09-29", coverage: { files: 96, missing: 2 } };
let mode = "full";
const calls = [];
const server = createServer(async (req, rs) => {
  const u = new URL(req.url, "http://x"), path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path === "api/news-archive") {
    const p = u.searchParams;
    if (p.has("check")) { calls.push({ check: p.get("check") }); rs.writeHead(200, { "Content-Type": "application/json" });
      return rs.end(JSON.stringify(/outlet1\.example/.test(p.get("check")) ? { link: "gone", why: "The site says the page is not found.", code: 404 } : { link: "ok", code: 200 })); }
    rs.writeHead(!p.get("q") || mode === "full" ? 200 : 402, { "Content-Type": "application/json" });
    if (!p.get("q")) return rs.end(JSON.stringify({ on: true, need: "full", first: "2013-04-01", last: "2026-11-14", days: 4976, n: 66881822,
      collections: { osap: { n: 1103407 }, gdelt: { n: 65778415 } } }));
    calls.push(Object.fromEntries(p));
    if (mode !== "full") return rs.end(JSON.stringify({ error: "Searching the archive needs the full plan.", need: "full" }));
    const q = p.get("q");
    if (/^"/.test(q)) return rs.end(JSON.stringify({ total: 2, exact: false, months: {}, results: [res(1, "2016-09-29", "School guard gunned down in Narathiwat", GD), res(2, "2016-09-29", "School guard gunned down in Narathiwat", { outlet: "second.example" })], next: null, not_indexed: [], failed: [] }));
    const page = p.get("cursor") ? [res(7, "2016-11-04", "Two men shot dead in Narathiwat")] :
      [res(1, "2016-09-29", "School guard gunned down in Narathiwat", GD), res(2, "2016-09-29", "School guard gunned down in Narathiwat"), res(3, "2016-10-27", 'Narathiwat <img src=x onerror="window.__x=1"> gunman')];
    return rs.end(JSON.stringify({ rules: "wix-v1", order: p.get("order"), total: 4, exact: true, months: { "2016-09": 2, "2016-10": 1, "2016-11": 1 }, results: page,
      next: p.get("cursor") ? null : 3, held_back: 0, failed: [], not_indexed: [{ collection: "osap", from: "2026-11-01", to: "2026-11-14", days: 14 }] }));
  }
  try { const body = await readFile(join(root, path)); rs.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); rs.end(body); }
  catch { rs.writeHead(404); rs.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const errors = [];
async function page(vp, url, extra = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp, ...extra });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.dismiss());
  await p.goto(base + url, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_ARCHIVE, null, { timeout: 90000 });
  return { ctx, p };
}
/* desktop */
let { ctx, p } = await page({ width: 1600, height: 1000 }, "?archive=1");
await p.waitForFunction(() => window.OSAP_ARCHIVE.isOpen(), null, { timeout: 30000 });
await p.waitForFunction(() => /66\.9 M reports/.test((document.querySelector(".arcsub") || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
ok(/1 Apr 2013 to 14 Nov 2026/.test(await p.textContent(".arctop")), "?archive=1 opens the Archive with the archive's range in the header");
await p.fill("#arc-q", "narathiwat");
await p.click('[data-arc-key="1"]');
ok(/narathiwat\s+OR\s*$/.test(await p.inputValue("#arc-q")), "an operator key types into the query");
await p.fill("#arc-q", "narathiwat gunman");
await p.fill("#arc-cc", "Thailand"); await p.press("#arc-cc", "Enter");
await p.check('[data-arc-hide="g"]');
await p.click('[data-arc="search"]');
await p.waitForSelector(".arcrow", { timeout: 15000 }); await p.waitForTimeout(600);
const first = calls.find((c) => c.order === "oldest" && !c.cursor && !/^"/.test(c.q));
ok(first && first.v === "2" && first.q === "(narathiwat gunman) cc:th" && first.hide === "g", "a search sends v=2, the query with the country as cc:, and the flags to hide");
ok((await p.textContent(".arcsum")).includes("4 reports"), "the total shows");
ok(/Earliest report OSAP holds/i.test(await p.textContent(".arcfirst")) && (await p.textContent(".arcfirst")).includes("School guard"), "the earliest report OSAP holds leads");
ok((await p.$$eval(".arcday", (h) => h.map((x) => x.textContent))).join("|") === "29 SEP 2016 · 2 REPORTS|27 OCT 2016 · 1 REPORT", "reports come day by day");
ok(await p.$eval(".arcrow", (r) => !!r.querySelector('a[href^="https://www.gdeltproject.org"]') && !!r.querySelector('a[href^="https://web.archive.org/"]')), "a GDELT row names GDELT and carries its Wayback link");
ok(await p.evaluate(() => !window.__x && /<img/.test(document.querySelectorAll(".arcrow")[2].textContent)), "markup in a headline stays text");
await p.waitForSelector(".arcprov", { timeout: 10000 }); await p.waitForTimeout(800);
const prov = await p.textContent(".arcprov");
ok(/gdeltarc-2016-09-29/.test(prov) && /94 of 96 source files/.test(prov) && /dddddddd/.test(prov) && /13 Dec 2026 0643Z/.test(prov), "provenance: release, day file coverage, SHA-256s and sealed time");
await p.waitForFunction(() => /Original gone/.test((document.querySelector(".arcacts") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
ok(calls.some((c) => c.check === "https://outlet1.example/story-1"), "opening a report checks whether its original page is still there");
ok(await p.$eval(".arcacts", (s) => { const a = s.querySelectorAll("a"); return a.length === 3 && a[0].classList.contains("arcpri") && /Wayback/.test(a[0].textContent) && a[1].href === "https://archive.ph/https://outlet1.example/story-1" && /Original gone/.test(a[2].textContent) && !a[2].classList.contains("arcpri"); }),
  "a dead original: the Wayback copy becomes the main button, archive.today is offered too, and the original is marked gone");
ok(await p.$eval(".arcrow", (r) => !!r.querySelector('a[href="https://archive.ph/https://outlet1.example/story-1"]')), "each report also links its archive.today captures, for when the Wayback Machine will not connect");
ok(await p.$eval(".arcrow", (r) => /Original gone/.test(r.textContent)) && /Original gone/.test(await p.textContent(".arcfirst")), "the dead original is marked on its row and on the earliest report");
ok(await p.evaluate(() => { const m = document.querySelector("#archive mark"); if (!m) return false;
  const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number), L = (c) => { const v = rgb(c).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const keep = m.parentNode.style.color; m.parentNode.style.color = "#fff";   // dark theme: the text around it is white
  const cs = getComputedStyle(m), a = L(cs.color), b = L(cs.backgroundColor); m.parentNode.style.color = keep; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 7; }), "a highlighted search word reads clearly (contrast 7:1 or more)");
/* Add to folder: the report goes into the analyst's folder tree with its sealed provenance, and the tree's Open brings it back */
const fid = await p.evaluate(() => window.OSAP_PLACES && window.OSAP_PLACES.newFolder ? window.OSAP_PLACES.newFolder("") : "");
ok(!!fid, "the folder tree is there to file into");
if (fid) {
  await p.evaluate(() => window.OSAP_ARCHIVE.show()); await p.waitForTimeout(200);
  await p.waitForSelector(".arcacts select[data-arc-fold]", { timeout: 5000 }).catch(() => {});
  await p.selectOption(".arcacts select[data-arc-fold]", fid).catch(() => {});
  await p.waitForTimeout(300);
  const id = "1".repeat(32);
  const got = await p.evaluate(([id, fid]) => ({ in: window.OSAP_PLACES.foldersOf("ar:" + id), rec: JSON.parse(localStorage.getItem("osap-arc-filed") || "{}")[id] }), [id, fid]);
  ok(got.in.indexOf(fid) >= 0 && got.rec && got.rec.release === "gdeltarc-2016-09-29" && got.rec.sha256 === "1".repeat(64) && got.rec.day_sha256 === "d".repeat(64) && /^https:\/\/web\.archive\.org\//.test(got.rec.wayback),
    "Add to folder files the report in the tree with its release, day file and record SHA-256 and its links");
  ok(/^In /.test(await p.$eval(".arcacts select[data-arc-fold] option", (o) => o.textContent)), "the picker then says which folder it is in");
  await p.evaluate(() => window.OSAP_ARCHIVE.hide()); await p.waitForTimeout(400);
  const btn = await p.$('#deskl [data-plar="' + id + '"]');
  ok(!!btn && /School guard.*Archive report/.test(await p.evaluate((b) => b.closest(".plr").textContent, btn)), "the desktop folder column lists it as an Archive report with Open");
  if (btn) { await btn.evaluate((b) => b.click()); await p.waitForTimeout(300); ok(await p.evaluate(() => window.OSAP_ARCHIVE.isOpen()), "its Open goes back to the Archive"); await p.evaluate(() => window.OSAP_ARCHIVE.hide()); }
  ok(await p.evaluate((id) => window.OSAP_ARCHIVE.openFiled(id) && window.OSAP_ARCHIVE.isOpen(), id) && /School guard/.test(await p.textContent(".arctrail")), "the tree's Open reopens the filed report in the Archive");
}
ok(calls.some((c) => /^"School guard gunned down in Narathiwat"$/.test(c.q) && c.from === "2016-09-26"), "the trail asks for the headline as a phrase, from three days before");
await p.waitForFunction(() => /2 outlets/.test((document.querySelector(".arctrail") || {}).textContent || ""), null, { timeout: 10000 }).catch(() => {});
ok(/2 outlets/.test(await p.textContent(".arctrail")), "the trail lists who carried it");
await p.click('[data-arc="more"]'); await p.waitForTimeout(800);
ok(calls.some((c) => c.cursor === "3") && (await p.$$(".arcrow")).length === 4, "Load more sends the cursor and adds the next reports");
ok(await p.isVisible('[data-arc="csv"]'), "the loaded reports can be exported");
if (OUT) await p.screenshot({ path: OUT + "/archive-desktop.png" });
await p.keyboard.press("Escape");
ok(!(await p.evaluate(() => window.OSAP_ARCHIVE.isOpen())), "Escape leaves the Archive");
await p.evaluate(() => window.OSAP_TODAY && window.OSAP_TODAY.show()); await p.waitForTimeout(2500);
const tb = await p.$('#today [data-go="@archive"]');
ok(!!tb, "Today has an Archive button");
if (tb) { await tb.click(); await p.waitForTimeout(300); ok(await p.evaluate(() => window.OSAP_ARCHIVE.isOpen() && !window.OSAP_TODAY.isOpen()), "it opens the Archive in place of Today"); }
mode = "free";
await p.fill("#arc-q", "narathiwat"); await p.press("#arc-q", "Enter"); await p.waitForTimeout(800);
ok(/needs the Full plan/.test(await p.textContent(".arcmid")) && await p.isVisible('[data-arc="plans"]'), "a Free account is told it needs the Full plan and offered the plans");
mode = "full";
await ctx.close();
/* phone */
({ ctx, p } = await page({ width: 390, height: 844 }, "?archive=1", { isMobile: true, hasTouch: true }));
await p.waitForFunction(() => window.OSAP_ARCHIVE.isOpen(), null, { timeout: 30000 });
ok(!(await p.isVisible(".arcfilt")), "phone: the filters start folded away");
await p.click('[data-arc="sheetfilters"]');
ok(await p.isVisible(".arcfilt") && await p.isVisible(".arcveil"), "phone: Filters opens a sheet");
await p.click('[data-arc="apply"]').catch(() => {});
await p.fill("#arc-q", "narathiwat"); await p.press("#arc-q", "Enter");
await p.waitForSelector(".arcrow", { timeout: 15000 });
ok(!(await p.isVisible(".arcside")), "phone: the report panel waits for a tap");
await p.click(".arcrow .arcpick"); await p.waitForTimeout(800);
ok(await p.isVisible(".arcside .arcprov"), "phone: a report opens as a sheet with its provenance");
if (OUT) await p.screenshot({ path: OUT + "/archive-phone.png" });
await ctx.close();
/* phone: the way in from Today (hidden there until 2027-01-01; owner: "Is the archive on phone?") */
({ ctx, p } = await page({ width: 390, height: 844 }, "", { isMobile: true, hasTouch: true }));
await p.evaluate(() => window.OSAP_TODAY.show()); await p.waitForTimeout(2500);
const pb = p.locator('#today .tdtop [data-go="@archive"]');
ok(await pb.isVisible(), "phone: Today shows the Archive button");
ok(await p.evaluate(() => document.querySelector("#today .tdtop").scrollWidth <= 390), "phone: the top of Today still fits the screen");
if (await pb.isVisible()) { await pb.tap(); await p.waitForTimeout(300); ok(await p.evaluate(() => window.OSAP_ARCHIVE.isOpen()), "phone: a tap opens the Archive"); }
await ctx.close();
ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
await browser.close(); server.close();
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
