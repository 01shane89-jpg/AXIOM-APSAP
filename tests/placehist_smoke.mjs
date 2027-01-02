// Background on a place in the real page (assets/osap-placehist.js): History on the long-press ring lists the articles near the
// spot, nearest first, with the credit and the "not evidence" line; sources open by section; a wait, a failure and an empty answer
// each say so; the browser never contacts Wikipedia itself; computer, phone and a conflict tab. OSAP's server is answered from
// here with made-up articles. Run from the repo root: node tests/placehist_smoke.mjs   (SHOTS=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const root = process.cwd(), PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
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
const C = [14.81234, 100.61234], W = "https://en.wikipedia.org/wiki/";
const ART = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, title: i === 3 ? "Old Fort <b>" : "Place " + (i + 1), about: i === 3 ? "18th-century fort" : "", text: "Place " + (i + 1) + " is a made-up place. It was founded in 1750 and rebuilt after a fire in 1820.", lat: C[0] + (i === 3 ? 0.005 : 0.08 - i * 0.004), lon: C[1], url: W + "Place_" + (i + 1) }));
const SRC = { id: 4, title: "Old Fort", version: 99, edited: "2026-12-01T00:00:00Z", versionUrl: "https://en.wikipedia.org/w/index.php?oldid=99", total: 3, sources: [
  { n: 1, section: "", title: "Opening report", by: "Doe, Jane", from: "A News", date: "1999", url: "https://a.example/1", copy: "https://web.archive.org/a" },
  { n: 2, section: "History", title: "Shelf book", by: "Kim", from: "", date: "1901", url: "", copy: "" },
  { n: 3, section: "History", title: "Odd link", by: "", from: "", date: "", url: "javascript:alert(1)", copy: "" }] };
async function start(opt, hash) {
  const ctx = await browser.newContext(Object.assign({ serviceWorkers: "block" }, opt)), asked = [], wiki = [], errors = [], st = { next: null };
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    if (/wikipedia\.org/.test(r.request().url())) wiki.push(r.request().url());
    return r.request().resourceType() === "image" ? r.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PNG }) : r.abort();
  });
  await ctx.route(/\/api\/place-history/, (r) => {
    const b = JSON.parse(r.request().postData()); asked.push({ b, url: r.request().url() });
    const a = st.next || (b.page ? [200, SRC] : [200, { at: [b.lat, b.lon], km: 10, articles: ART }]); st.next = null;
    return r.fulfill({ status: a[0], contentType: "application/json", body: JSON.stringify(a[1]) });
  });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + (hash || "#th"), { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_PLACEHIST && window.OSAP_ATAK && document.getElementById("atk-tools"), null, { timeout: 60000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
  await p.waitForTimeout(500);
  const hist = async () => { await p.evaluate((c) => { window.__asapMap.setView(c, 13, { animate: false }); window.OSAP_ATAK.ring(c[0], c[1]); }, C); await p.click('#atk-ring [data-rk="hist"]'); await p.waitForTimeout(500); };
  const text = () => p.evaluate(() => { const e = [...document.querySelectorAll(".ph")].find((x) => x.getBoundingClientRect().height > 20); return e ? e.innerText : ""; });
  return { ctx, p, asked, wiki, errors, st, hist, text };
}
const shot = (p, n) => (process.env.SHOTS ? p.screenshot({ path: process.env.SHOTS + "/placehist-" + n + ".png" }) : null);
async function desktop() {
  const { ctx, p, asked, wiki, errors, st, hist, text } = await start({ viewport: { width: 1400, height: 900 } });
  await hist(); let t = await text();
  ok(/Background, not evidence/i.test(t) && /Wikipedia contributors, CC BY-SA 4\.0/.test(t), "computer: the list says it is background, not evidence, and credits Wikipedia");
  ok(asked.length === 1 && asked[0].b.lat === 14.812 && asked[0].b.lon === 100.612 && !/14\.8/.test(asked[0].url), "the spot goes to OSAP rounded, in the body and not in the address");
  const names = await p.evaluate(() => [...document.querySelectorAll(".ph-a h3")].map((x) => x.textContent));
  ok(names[0] === "Old Fort <b>" && names[1] === "Place 8" && names.length === 6, "nearest first, six to start, names shown as text (" + names.join(", ") + ")");
  ok(/550 m N · 18th-century fort/.test(t), "distance and direction from the exact spot");
  ok(await p.evaluate(() => [...document.querySelectorAll(".ph a")].every((a) => a.target === "_blank" && /noopener/.test(a.rel) && /^https:/.test(a.href))), "every link opens outside, in a new tab");
  await shot(p, "desktop");
  await p.click('.ph [data-ph="all"]'); ok(await p.evaluate(() => document.querySelectorAll(".ph-a").length === 8), "Show 2 more lists the rest");
  await p.click('.ph [data-ph="src:4"]'); await p.waitForTimeout(300); t = await text();
  ok(/Opening section/i.test(t) && /History/.test(t) && /Opening report Doe, Jane · A News · 1999 Archived copy/.test(t) && /Shelf book Kim · 1901 Not linked in the article/.test(t) && /OSAP has not checked/.test(t), "sources by section, with author, outlet, date and the archived copy");
  ok(await p.evaluate(() => !document.querySelector('.ph a[href^="javascript"]') && document.activeElement.getAttribute("data-ph") === "src:4"), "no unsafe link; the keyboard stays on the button");
  await shot(p, "sources");
  await p.click('.ph [data-ph="src:4"]'); await p.click('.ph [data-ph="src:4"]'); ok(asked.length === 2, "closing and opening the sources asks once");
  await p.click('.ph [data-ph="map:4"]'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => [...document.querySelectorAll("#map .leaflet-tooltip")].some((x) => x.textContent === "Old Fort <b>")), "Show on map marks the place by name");
  await p.click("#rail-feat .rfback"); await p.waitForTimeout(500); ok(await p.evaluate(() => !document.querySelector("#map .leaflet-tooltip") && !window.OSAP_PLACEHIST.state()), "Back takes the mark off and returns the panel");
  st.next = [503, { error: "busy", wait: 2 }]; await hist(); t = await text();
  ok(/no more requests/.test(t) && /Try again in \d s/.test(t) && await p.evaluate(() => document.querySelector('.ph [data-ph="again"]').disabled), "Wikipedia busy: says so and counts down");
  await p.waitForFunction(() => !document.querySelector('.ph [data-ph="again"]').disabled, null, { timeout: 8000 }); await p.click('.ph [data-ph="again"]'); await p.waitForTimeout(300); ok(/Old Fort/.test(await text()), "then Try again works");
  st.next = [502, { error: "x" }]; await hist(); ok(/We couldn.t look\. Wikipedia did not answer/.test(await text()) && !/found nothing/.test(await text()), "a failure is not shown as nothing here");
  st.next = [200, { km: 100, articles: [] }]; await hist(); ok(/We looked and found nothing\. No English Wikipedia article placed within 100 km/.test(await text()), "nothing found: says how far it looked");
  ok(!wiki.length, "the browser never contacted Wikipedia"); ok(!errors.length, "no page errors " + errors.join("; "));
  await ctx.close();
}
async function phone() {
  const { ctx, p, errors, hist, text } = await start({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await hist();
  ok(/Old Fort/.test(await text()) && await p.evaluate(() => document.documentElement.getAttribute("data-sheet") !== "bar"), "phone: the drag-up sheet opens with the list");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".ph .mlbtn2")].every((b) => b.getBoundingClientRect().height >= 44)), "phone: fits the width, buttons are big enough to tap");
  await shot(p, "phone"); ok(!errors.length, "phone: no page errors " + errors.join("; "));
  await ctx.close();
}
async function conflict() {
  const { ctx, p, errors, hist, text } = await start({ viewport: { width: 1400, height: 900 } });
  await p.evaluate(() => { const b = document.querySelector('#view-seg button[data-view^="cf"], #view-seg button[data-cf]'); if (b) b.click(); else document.querySelector("#view-seg button[data-view]:last-child").click(); });
  await p.waitForTimeout(1500);
  console.log("conflict tab: " + await p.evaluate(() => document.documentElement.getAttribute("data-cf")));
  /* the panel out of sight, as on a tab that hides it: the list must still be seen */
  await p.addStyleTag({ content: ".rail{display:none!important}" });
  await hist(); ok(/Old Fort/.test(await text()) && await p.isVisible("#placehist"), "with the Details panel hidden the list opens over the map");
  await shot(p, "box"); await p.keyboard.press("Escape"); ok(!(await p.isVisible("#placehist")), "Escape closes it"); ok(!errors.length, "no page errors " + errors.join("; "));
  await ctx.close();
}
await Promise.all([desktop(), phone(), conflict()]);
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "placehist smoke: all passed"); process.exit(fails ? 1 : 0);
