// Headless check of "Nobody's reporting this" (assets/osap-quiet.js) on Today and on the map. The live-quiet file is replaced by
// tests/fixtures/quiet/quiet.json (a real build of 1 Dec 2026 plus one made-up "reported" place whose headline carries markup);
// every other outside host is blocked.
//   - Today shows the card with the unreported place first, its instrument kinds and "named, but not about an event like this";
//     the reported place is not on the card.
//   - "Show on map" closes Today, switches the layer on, centres the place and opens its pop-up with the signals and the caveat.
//   - Markup in a headline is shown as text and a javascript: link is never a link.
//   - File missing: the card says it could not load, and the page has no errors. A 390 px phone: nothing scrolls sideways.
// Run from the repo root: node tests/quiet_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const FIX = await readFile("tests/fixtures/quiet/quiet.json", "utf8");
const DATA = JSON.parse(FIX), FIRST = DATA.items.find((i) => i.cov !== "reported"), REP = DATA.items.find((i) => i.cov === "reported");

const browser = await chromium.launch();
async function page(opts, serve) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem("asap-today-open", "1"); } catch (e) {} });
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base)) return r.continue();
    if (/raw\.githubusercontent\.com\/.+\/live-quiet\/quiet\.json/.test(u)) return serve ? r.fulfill({ status: 200, contentType: "application/json", body: FIX }) : r.fulfill({ status: 404, body: "" });
    return r.abort();
  });
  const p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(String(e.message || e)));
  p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(base + "index.html#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_QUIETQ, null, { timeout: 60000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show && window.OSAP_TODAY.show(); });
  return { ctx, p, errs };
}

{
  const { ctx, p, errs } = await page({ viewport: { width: 1280, height: 900 } }, true);
  await p.waitForSelector("#td-quiet .qti", { timeout: 60000 });
  const card = await p.$eval("#td-quiet", (e) => e.innerText);
  ok(/Nobody's reporting this/.test(card), "Today has the card");
  ok(card.includes(FIRST.near[0]) && /GPS jamming began/.test(card) && /Ship position jump/.test(card), "the unreported place is on the card with its instrument kinds");
  ok(/about an event like this|No headline names this area/.test(card), "it says what the news check found");
  ok(!card.includes("Testville"), "a place the news reported is not on the card");
  ok(/OSAP does not rule/.test(card) && /quiet-v1/.test(card), "caveat and rules on the card");
  if (OUT) { await p.$eval("#td-quiet", (e) => e.scrollIntoView()); await (await p.$("#td-quiet")).screenshot({ path: OUT + "/quiet-today.png" }); }
  await p.click('#td-quiet [data-quiet="' + FIRST.id + '"]');
  await p.waitForSelector(".qtpop", { timeout: 15000 });
  const st = await p.evaluate(() => ({ on: window.OSAP_QUIET.on(), today: window.OSAP_TODAY.isOpen(), c: window.__asapMap.getCenter(), pop: (document.querySelector(".qtpop") || {}).innerText || "" }));
  ok(st.on && !st.today, "Show on map closes Today and switches the layer on");
  ok(Math.abs(st.c.lat - FIRST.la) < 1.5 && Math.abs(st.c.lng - FIRST.lo) < 3, "the map is centred on the place");
  ok(/possible spoofing/.test(st.pop) && /Names looked for/.test(st.pop) && /not a finding/.test(st.pop), "the pop-up lists the signals, the names looked for and the caveat");
  if (OUT) await p.screenshot({ path: OUT + "/quiet-map.png" });
  // the reported place, with markup in its headline
  await p.evaluate((id) => window.OSAP_QUIET.show(id), REP.id);
  await p.waitForFunction(() => /Testville/.test((document.querySelector(".qtpop") || {}).innerText || ""), null, { timeout: 15000 });
  const x = await p.evaluate(() => { const e = document.querySelector(".qtpop"); return { img: !!e.querySelector("img"), js: [...e.querySelectorAll("a")].some((a) => /^javascript:/i.test(a.getAttribute("href") || "")), txt: e.innerText }; });
  ok(!x.img && !x.js && /<img src=x/.test(x.txt), "headline markup is shown as text; a javascript: link is never a link");
  ok(!errs.length, "no page errors: " + errs.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errs } = await page({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, false);
  await p.waitForFunction(() => /Could not load/.test((document.querySelector("#td-quiet") || {}).innerText || ""), null, { timeout: 60000 });
  ok(true, "file missing: the card says it could not load");
  const wide = await p.evaluate(() => { const t = document.querySelector("#td-quiet"); return t.scrollWidth > t.clientWidth + 1 || document.documentElement.scrollWidth > document.documentElement.clientWidth + 1; });
  ok(!wide, "390 px phone: nothing scrolls sideways");
  ok(!errs.length, "no page errors: " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
