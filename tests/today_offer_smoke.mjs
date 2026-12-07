// Headless check of the start screen (Shane 2026-12-07: "I think we open to the map and have a popup on opening that will take
// them to the today page if they want"; assets/osap-start.js, assets/osap-today.js): a fresh open lands on the map with a small
// card under the header offering Today for the country on screen; Open Today opens it, Not now and the x close the card; "Don't
// show this again" keeps it away on the next open; a person who chose Today as the start screen still lands on Today, with no
// card; one who chose Map gets no card; the card waits while the first-run setup is open and the tips wait for the card; on a
// phone it fits under the header. The page throws nothing. External hosts are blocked.
// Run from the repo root: node tests/today_offer_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const OUT = process.env.SHOT_DIR || "";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// ls: localStorage to seed once per context (a context is one device; each new page is a fresh open of the app)
async function device(opts = {}, ls = {}, extra = "") {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1366, height: 800 }, ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript({ content: "window.OSAP_TODAY_OFFER_TEST=1;" + extra + "try{if(!localStorage.getItem('t-seeded')){localStorage.setItem('t-seeded','1');var L=" + JSON.stringify(ls) + ";for(var k in L)localStorage.setItem(k,JSON.stringify(L[k]))}}catch(e){}" });
  return ctx;
}
async function launch(ctx, hash = "") {
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + hash, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP, null, { timeout: 60000 });
  return { p, errors };
}
const st = (p) => p.evaluate(() => {
  const o = document.getElementById("tdoffer"), T = document.getElementById("today"), h = document.querySelector("header");
  const r = o && o.getBoundingClientRect(), hb = h.getBoundingClientRect().bottom;
  return { today: !!(T && !T.hidden), offer: !!o, text: o ? o.innerText.replace(/\s+/g, " ").trim() : "", r: r && { l: r.left, r: r.right, t: r.top, b: r.bottom }, hb, w: innerWidth, h: innerHeight,
    btn: o ? Math.min(...[...o.querySelectorAll("button")].map((b) => b.getBoundingClientRect().height)) : 0, sx: document.documentElement.scrollWidth - document.documentElement.clientWidth };
});
const waitOffer = (p) => p.waitForSelector("#tdoffer", { timeout: 15000 }).then(() => true, () => false);

// 1. a new device: the map, then the card; Open Today opens Today
{
  const ctx = await device({}, { "osap-setup": "done" });
  const { p, errors } = await launch(ctx);
  const got = await waitOffer(p), s = await st(p);
  ok(got && !s.today, "a fresh open lands on the map, and the offer of Today shows");
  ok(/^Today for World/.test(s.text) && /Weather, alerts and the top stories/.test(s.text) && /Open Today/.test(s.text) && /Not now/.test(s.text) && /Don't show this again/.test(s.text), "the card names the country and says what Today holds: " + s.text);
  ok(s.r && s.r.t >= s.hb && s.r.l >= 0 && s.r.r <= s.w && s.btn >= 40, "the card sits under the header, inside the screen, its buttons 40 px tall " + JSON.stringify(s.r));
  if (OUT) await p.screenshot({ path: OUT + "/offer-desktop.png" });
  await p.click('#tdoffer [data-of="go"]'); await p.waitForTimeout(400);
  const s2 = await st(p);
  ok(s2.today && !s2.offer, "Open Today opens Today and the card goes");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await p.close();
  // 2. the next open: Not now closes it and stays on the map; the x the same
  const b = await launch(ctx);
  ok(await waitOffer(b.p) && !(await st(b.p)).today, "the next open is on the map again, with the card (Today was not made the start screen)");
  await b.p.click('#tdoffer .tdlink[data-of="no"]'); await b.p.waitForTimeout(300);
  let s3 = await st(b.p);
  ok(!s3.offer && !s3.today, "Not now closes the card and stays on the map");
  await b.p.close();
  const c1 = await launch(ctx);
  await waitOffer(c1.p); await c1.p.click('#tdoffer .tdox'); await c1.p.waitForTimeout(300);
  s3 = await st(c1.p);
  ok(!s3.offer && !s3.today, "the x closes the card and stays on the map");
  await c1.p.close();
  const c2 = await launch(ctx);
  await waitOffer(c2.p); await c2.p.keyboard.press("Escape"); await c2.p.waitForTimeout(300);
  s3 = await st(c2.p);
  ok(!s3.offer && !s3.today, "Escape closes the card and stays on the map");
  const c = c2;
  // the card is not shown again later in the same visit (a country change reloads in this tab)
  await c.p.evaluate(() => { location.hash = "jp/timeline"; location.reload(); });
  await c.p.waitForFunction(() => window.OSAP_TODAY && window.TSAP, null, { timeout: 60000 }); await c.p.waitForTimeout(3500);
  ok(!(await st(c.p)).offer, "a reload in the same visit (country change) does not offer again");
  await c.p.close();
  // 3. Don't show this again
  const d = await launch(ctx);
  await waitOffer(d.p); await d.p.check('#tdoffer input[data-of="off"]'); await d.p.click('#tdoffer .tdlink[data-of="no"]'); await d.p.waitForTimeout(300);
  await d.p.close();
  const e = await launch(ctx); await e.p.waitForTimeout(4000);
  const s4 = await st(e.p);
  ok(!s4.offer && !s4.today, "after Don't show this again the next open is on the map with no card");
  // 4. Today chosen as the start screen (Today's footer): Today opens, no card
  await e.p.evaluate(() => { window.OSAP_TODAY.show(); document.querySelector('#today [data-home="today"]').click(); localStorage.removeItem("osap-today-offer"); });
  await e.p.close();
  const f = await launch(ctx); await f.p.waitForTimeout(4000);
  const s5 = await st(f.p);
  ok(s5.today && !s5.offer, "a person who chose Today as the start screen lands on Today, with no card");
  // 5. Map chosen in the footer: the map, no card
  await f.p.evaluate(() => document.querySelector('#today [data-home="map"]').click());
  await f.p.close();
  const g = await launch(ctx); await g.p.waitForTimeout(4000);
  const s6 = await st(g.p);
  ok(!s6.today && !s6.offer, "a person who chose Map as the start screen lands on the map, with no card");
  await ctx.close();
}
// 6. the first-run setup comes first; the card waits for it, and the tips wait for the card
{
  const ctx = await device({}, {}, "window.OSAP_SETUP_TEST=1;");
  const { p, errors } = await launch(ctx);
  await p.waitForSelector("#mycc-setup", { state: "visible", timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(3000);
  const a = await p.evaluate(() => { const m = document.getElementById("mycc-setup"); return { setup: !!(m && !m.hidden && m.getBoundingClientRect().height > 2), offer: !!document.getElementById("tdoffer") }; });
  ok(a.setup && !a.offer, "while the first-run setup is open the card waits " + JSON.stringify(a));
  await p.evaluate(() => { const b = document.querySelector('#mycc-setup [data-mcs="skip"]'); if (b) b.click(); else document.getElementById("mycc-setup").hidden = true; });
  ok(await waitOffer(p), "once the setup closes, the card shows");
  ok(await p.evaluate(() => { window.OSAP_TIPS && window.OSAP_TIPS.check && window.OSAP_TIPS.check(); return !document.getElementById("tipcard"); }), "a tip does not show over the card");
  ok(errors.length === 0, "setup: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 7. phone
{
  const ctx = await device({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, { "osap-setup": "done" });
  const { p, errors } = await launch(ctx, "#th");
  const got = await waitOffer(p), s = await st(p);
  ok(got && /^Today for Thailand/.test(s.text), "phone: a link to a country offers Today for that country");
  ok(s.r && s.r.t >= s.hb && s.r.l >= 0 && s.r.r <= s.w && s.r.b < s.h && s.btn >= 40 && s.sx <= 0, "phone: the card fits under the header, buttons 40 px, nothing sideways " + JSON.stringify(s.r));
  if (OUT) await p.screenshot({ path: OUT + "/offer-phone.png" });
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
