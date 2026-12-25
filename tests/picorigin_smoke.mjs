// Where this picture ran before (assets/osap-picorigin.js) in a real browser. A made-up picture-reuse archive stands in for the
// live-prints branch (window.OSAP_PRINTS_URL, files u/k/<xx>.json and u/g/<yy>.json, as tools/prints_reuse.mjs writes them).
// Every outside host is blocked; the outlets' pictures are answered with OSAP's own logo.
//   - A news report whose picture ran 12 days earlier in another outlet: under the picture, "This picture ran before this
//     report", the earliest use OSAP holds (date, outlet, headline), and the list of every use with this report marked.
//   - The same report with a picture filed under /2019/06/17/: the old file date is called out, with "not when it was taken".
//   - A news report with no group and an undated picture address: nothing is shown (no empty box, no spinner).
//   - The archive cannot be reached: nothing is shown, no page error; the report opens as before.
//   - Never the words fake, false, misused or "first use".
//   - A 390 px phone: nothing scrolls sideways. No page errors. OUT=dir saves screenshots.
// Run from the repo root: node tests/picorigin_smoke.mjs   (playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import crypto from "node:crypto";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd();
const FIX = new Map();
let down = false;
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path.startsWith("__prints/")) {
    const k = path.slice(9);
    if (down) { res.writeHead(503); return res.end(); }
    res.writeHead(200, { "Content-Type": "application/json" }); return res.end(FIX.get(k) || "{}");
  }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const key = (s) => crypto.createHash("sha1").update(String(s)).digest("hex").slice(0, 16);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function start(vp) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp || { width: 1360, height: 900 } });
  /* the map start screen (Today's footer): this test works on the map, and the app opens on Today since 2026-12-19 */
  await ctx.addInitScript(() => { try { if (!localStorage.getItem("osap-home")) localStorage.setItem("osap-home", JSON.stringify("map")); } catch (e) {} });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const logo = await readFile(join(root, "assets/logo.png"));
  await ctx.route(/^https:\/\/(pics|img)\.example\.org\//, (r) => r.fulfill({ contentType: "image/png", body: logo }));
  // outlet pictures load through OSAP's relay (assets/osap-pic.js, /api/pic?u=...), stood in for here as the outlet would answer
  await ctx.route(/\/api\/pic\?/, (r) => (/^https:\/\/(pics|img)\.example\.org\//.test(new URL(r.request().url()).searchParams.get("u") || "") ? r.fulfill({ contentType: "image/png", body: logo }) : r.fulfill({ status: 502, body: "" })));
  await ctx.addInitScript((u) => { window.OSAP_PRINTS_URL = u; }, base + "__prints/");
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.records && window.TSAP.records.length && window.OSAP_PICORIGIN, null, { timeout: 60000 });
  return { p, ctx, errors };
}
// two news reports from the page's own data. The page rebuilds its records after loading (new ids), so a report is found by its
// link each time it is opened, and its picture and date are set then, so the check does not depend on live data.
async function settled(p) {
  // the page rebuilds its records as its data files arrive: wait until the list has stayed the same for 3 seconds
  await p.evaluate(() => new Promise((done) => {
    let last = window.TSAP.records, same = 0, n = 0;
    const t = setInterval(() => { n++; if (window.TSAP.records === last) same++; else { same = 0; last = window.TSAP.records; } if (same >= 6 || n > 80) { clearInterval(t); done(); } }, 500);
  }));
}
async function pick(p) {
  await settled(p);
  return p.evaluate(() => {
    const L = window.TSAP.records.filter((r) => r.layer === "news" && /^https:\/\//.test(r.url || ""));
    return L.length < 2 ? null : [L[0].url, L[1].url];
  });
}
async function open(p, url, img, ts) {
  await p.evaluate(([u, i, t]) => {
    const r = window.TSAP.records.find((x) => x.url === u && x.layer === "news"); r.img = i; r.ts = t;
    window.TSAP.setView("timeline"); window.TSAP.select(r.id, true);
  }, [url, img, ts]);
  // the check fills in after two small file reads: wait for it (or for the box to stay empty when nothing is expected)
  await p.waitForFunction(() => { const b = document.querySelector("[data-picorigin]"); return b && (!b.hidden || window.__poWaited); }, null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(600);
}
const boxText = (p) => p.evaluate(() => { const b = document.querySelector("[data-picorigin]"); return b && !b.hidden ? b.innerText : ""; });

{
  const { p, ctx, errors } = await start();
  const R = await pick(p);
  ok(!!R, "two news reports to open");
  if (R) {
    // the archive: report 0 is in a group whose first use is 12 days earlier in another outlet
    const k = key(R[0]), gid = 4242;
    FIX.set("u/k/" + k.slice(0, 2) + ".json", JSON.stringify({ [k]: gid }));
    FIX.set("u/g/" + (gid % 256).toString(16).padStart(2, "0") + ".json", JSON.stringify({ [gid]: { n: 3, o: 3, std: 0, m: [
      ["2026-11-20T09:00", "in", "Hindustan Times", "https://ht.example.org/a", "Missile attack on tanker off Khasab", "https://img.example.org/a.jpg"],
      ["2026-12-01T10:00", "ar", "El Destape", "https://ed.example.org/b", "Tankers hit mines", "https://img.example.org/b.jpg"],
      ["2026-12-02T08:00", "th", "Report outlet", R[0], "This report", "https://pics.example.org/news/a.jpg"]] } }));
    await open(p, R[0], "https://pics.example.org/news/a.jpg", "2026-12-02T08:00");
    let t = await boxText(p);
    ok(/Where this picture ran/i.test(t) && /This picture ran before this report/.test(t), "earlier use is called out under the picture");
    t = t.replace(/\s+/g, " ");
    ok(/Earliest use OSAP holds: 20 Nov 2026, Hindustan Times, “Missile attack on tanker off Khasab”, 11 days before this report/.test(t), "earliest use: date, outlet, headline, days before (" + t.replace(/\s+/g, " ").slice(0, 220) + ")");
    ok(/Every use OSAP holds \(3 stories, 3 outlets\)/.test(t), "every use: count of stories and outlets");
    await p.click("[data-picorigin] summary");
    const rows = await p.$$eval("[data-picorigin] .poh-list li", (l) => l.map((x) => x.innerText.replace(/\s+/g, " ")));
    ok(rows.length === 3 && /Hindustan Times/.test(rows[0]) && /this report/.test(rows[2]), "the list: earliest first, this report marked");
    const links = await p.$$eval("[data-picorigin] .poh-list a", (l) => l.map((a) => a.target + " " + a.rel));
    ok(links.length === 3 && links.every((x) => /_blank noopener noreferrer/.test(x)), "each story opens in a new tab, no referrer");
    ok(!/\bfake\b|\bfalse\b|misused|first use\b/i.test(t), "never 'fake', 'false', 'misused' or 'first use'");
    if (OUT) await p.screenshot({ path: OUT + "/picorigin-reuse.png", fullPage: false });

    // the same report with an old file date in the picture's address
    await open(p, R[0], "https://pics.example.org/d/2019/06/17/4/3191234.jpg", "2026-12-02T08:00");
    t = await boxText(p);
    ok(/The picture's file is dated 17 Jun 2019/.test(t) && /7 years before this report/.test(t) && /not when it was taken/.test(t), "old file date called out with its caveat");
    ok(/This picture ran before this report/.test(t), "both checks show together");
    if (OUT) await p.screenshot({ path: OUT + "/picorigin-old-file.png", fullPage: false });

    // a report with no group and a same-week dated address: nothing at all (a recent folder date says nothing new)
    await open(p, R[1], "https://pics.example.org/wp-content/uploads/2026/12/b.jpg", "2026-12-03T08:00");
    await p.waitForTimeout(500);
    ok(await p.evaluate(() => { const b = document.querySelector("[data-picorigin]"); return !!b && b.hidden; }), "no group and a same-month folder date: nothing shown");
    // a Reuters-style file name gives the exact filing time, shown even when recent
    await open(p, R[1], "https://pics.example.org/reuters/2026-12-02T070925Z_1_LYNX_RTRMADP_3_X.JPG", "2026-12-03T08:00");
    await p.waitForTimeout(500);
    t = await boxText(p);
    ok(/file name carries 2 Dec 2026 07:09Z/.test(t), "an exact filing time in the file name is shown (" + t.replace(/\s+/g, " ").slice(0, 120) + ")");
    // a report with no group and no dated address: nothing at all
    await open(p, R[1], "https://pics.example.org/news/b.jpg", "2026-12-03T08:00");
    await p.waitForTimeout(500);
    ok(await p.evaluate(() => { const b = document.querySelector("[data-picorigin]"); return !!b && b.hidden && !b.innerHTML; }), "no group, no file date: the box stays hidden and empty");
    ok(await p.evaluate(() => !!document.querySelector(".pkgpic img")), "the report's picture is still shown");

    // archive down (report 1 now has a group, but no file can be read): nothing shown, no error
    const k1 = key(R[1]);
    FIX.set("u/k/" + k1.slice(0, 2) + ".json", JSON.stringify({ [k1]: 4242, ...(k1.slice(0, 2) === k.slice(0, 2) ? { [k]: gid } : {}) }));
    down = true;
    await p.evaluate(() => { window.OSAP_PICORIGIN._forget(); });
    await open(p, R[1], "https://pics.example.org/news/b.jpg", "2026-12-03T08:00");
    t = await boxText(p);
    ok(t === "", "archive unreachable: nothing shown, no spinner");
    down = false;
  }
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- a phone ----------
{
  const { p, ctx, errors } = await start({ width: 390, height: 844 });
  const R = await pick(p);
  if (R) {
    // the archive from above still answers for report 0
    await open(p, R[0], "https://pics.example.org/d/2019/06/17/4/3191234.jpg", "2026-12-02T08:00"); await p.waitForTimeout(400);
    const t = await boxText(p);
    ok(/This picture ran before this report/.test(t), "phone: the check shows in the report sheet");
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "phone: nothing scrolls sideways");
    if (OUT) await p.screenshot({ path: OUT + "/picorigin-phone.png", fullPage: false });
  }
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
