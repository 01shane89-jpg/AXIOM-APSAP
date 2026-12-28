// An alert that covers a region, on the page: the form offers the countries tied to this one's security and the rest of its region,
// says why for each with a source, lets any be taken off or added, saves one alert, and OSAP on this device checks the others too.
// Run from the repo root: node tests/region_alert_smoke.mjs   (needs the playwright package and Chromium; SHOT_DIR saves pictures)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".webp": "image/webp", ".woff2": "font/woff2" };
let noList = false;
const server = createServer(async (rq, rs) => {
  const path = normalize(decodeURIComponent(new URL(rq.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { if (noList && /basemap\/regions\.js/.test(path)) throw 0; const body = await readFile(join(process.cwd(), path)); rs.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); rs.end(body); }
  catch { rs.writeHead(404); rs.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errs = [];
async function open(vp, cc) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: vp.width < 700, deviceScaleFactor: process.env.SHOT_DIR ? 2 : 1, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(base + "#" + cc + "/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_WATCH && window.TSAP, null, { timeout: 60000 }); await p.waitForTimeout(1500);
  await p.evaluate(() => window.OSAP_WATCH.open("new"));
  return p;
}
const shot = async (p, n) => { if (process.env.SHOT_DIR) { await p.evaluate(() => document.querySelector("#w-region").scrollIntoView()); await p.screenshot({ path: join(process.env.SHOT_DIR, n + ".png") }); } };
const list = (p) => p.evaluate(() => window.OSAP_WATCH.list());

for (const [name, vp] of [["phone", { width: 390, height: 844 }], ["computer", { width: 1440, height: 900 }]]) {
  const p = await open(vp, "jp");
  await p.waitForSelector("[data-w-set]", { timeout: 15000 });
  ok(/Japan only/.test(await p.textContent("#w-covers")) && !(await p.isChecked('[data-w-set="tie"]')), name + ": the form starts with this country only");
  await shot(p, name + "-start");
  await p.click('[data-w-set="tie"]');
  let t = await p.textContent("#w-covers");
  ok(/One alert for \d+ countries/.test(t) && /South Korea|North Korea/.test(t) && /United States/.test(t) && await p.inputValue("#w-name") === "Japan and region", name + ": one tick adds the countries tied to its security: " + t);
  await p.click('[data-w-set="reg"]'); await p.click("#w-region summary");
  const why = await p.evaluate(() => { const l = document.querySelector('[data-w-also="us"]').closest("label"); return { t: l.textContent, a: l.querySelector("a").href }; });
  ok(/treaty/i.test(why.t) && /^https:/.test(why.a), name + ": it says why, with a source");
  await p.click('[data-w-also="us"]'); await p.selectOption("#w-addcc", "au");
  t = await p.textContent("#w-covers");
  ok(!/United States/.test(t) && /Australia/.test(t) && /Mongolia/.test(t) && await p.evaluate(() => document.querySelector("#w-region details").open), name + ": one is taken off, another added, and the list stays open");
  ok(await p.evaluate(() => { const b = document.querySelector("#watchdlg .cbox"); return b.scrollWidth <= b.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; }), name + ": nothing runs off the side");
  await shot(p, name + "-region");
  await p.evaluate(() => { const c = document.getElementById("w-pushnext"); if (c) c.checked = false; }); await p.click("#wform [type=submit]");
  const l = await list(p);
  ok(l.length === 1 && l[0].cc === "jp" && l[0].also.includes("au") && l[0].also.includes("cn") && !l[0].also.includes("us") && !l[0].also.includes("jp"), name + ": it is saved as one alert");
  ok(/Japan, .*Australia/.test(await p.textContent("#w-home .wlist")) && !(await p.$("[data-w-zero]")), name + ": My alerts names every country it covers");
  ok(/Not checked on this device yet: .*Australia/.test(await p.textContent("[data-w-left]")) && !/found nothing/.test(await p.textContent("#w-home")), name + ": until the others are checked it says so, and does not say nothing was found");
  await shot(p, name + "-saved");
  if (name === "phone") {
    const got = await p.waitForFunction(() => Object.keys(window.OSAP_WATCH.list()[0].alsoAt || {}).length >= 1, null, { timeout: 90000 }).then(() => true, () => false);
    const x = (await list(p))[0];
    ok(got && x.base && x.checked, "phone: OSAP on this device then checks the other countries too (" + Object.keys(x.alsoAt || {}).join(", ") + ")");
    ok((await p.evaluate(() => JSON.parse(localStorage.getItem("asap-watch-hits") || "[]").length)) === 0, "phone: what is already there in them is noted, not announced");
  }
  await p.context().close();
}
{ // up to 20, then it says so
  const p = await open({ width: 390, height: 844 }, "ir"); await p.waitForSelector("[data-w-set]");
  await p.click('[data-w-set="tie"]'); await p.click("#w-region summary");
  ok(await p.isChecked('[data-w-set="reg"]'), "where every country of the region is also a security tie, one tick shows both");
  for (let i = 0; i < 12; i++) { const v = await p.evaluate(() => document.querySelector("#w-addcc").options[1].value); await p.selectOption("#w-addcc", v); if (await p.textContent("#w-regmsg")) break; }
  ok(/up to 20 countries/.test(await p.textContent("#w-regmsg")) && /One alert for 20 countries/.test(await p.textContent("#w-covers")), "a twenty-first country is refused, and it says so");
  await p.context().close();
}
{ // the list cannot be had: the alert still works for one country
  noList = true; const p = await open({ width: 390, height: 844 }, "jp");
  await p.waitForFunction(() => /did not load/.test(document.querySelector("#w-region").textContent), null, { timeout: 15000 }).catch(() => {});
  await p.evaluate(() => { const c = document.getElementById("w-pushnext"); if (c) c.checked = false; }); await p.click("#wform [type=submit]");
  const l = await list(p); ok(l.length === 1 && !l[0].also, "without the region list the form says so and still saves a one-country alert");
}
ok(!errs.length, "no page errors" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
await browser.close(); server.close();
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
