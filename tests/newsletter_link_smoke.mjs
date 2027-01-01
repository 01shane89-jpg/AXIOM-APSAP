// Headless check of the links to our newsletter (owner 2026-12-31: "put more effort into making our substack visible"): one small
// card on Today and one line in Settings. Both open the Substack in a new tab with utm_source=osap, are big enough to tap, and
// OSAP itself stays open. Nothing is asked of Substack before the tap. Desktop and phone, no sideways scroll, no page errors.
// External hosts are blocked. Run from the repo root: node tests/newsletter_link_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd(), URL_WANTED = "https://claimtrail.substack.com/?utm_source=osap";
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

async function run(label, opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const asked = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { if (/substack/.test(r.request().url())) asked.push(r.request().url()); return r.abort(); });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_TIDY && window.TSAP, null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelector(".tdnews .tdst") && document.querySelector(".tdnl a"), null, { timeout: 60000 });
  const info = (sel) => p.evaluate((s) => { const l = [...document.querySelectorAll(s)], a = l[0], b = a && a.getBoundingClientRect();
    return a ? { n: l.length, href: a.href, target: a.target, rel: a.rel, h: b.height, w: b.width } : { n: 0 }; }, sel);
  const good = (i) => i.n === 1 && i.href === URL_WANTED && i.target === "_blank" && /noopener/.test(i.rel);
  // the press opens a new tab on the newsletter, and OSAP stays where it was
  const press = async (sel) => { const n = asked.length, pop = ctx.waitForEvent("page", { timeout: 10000 }).catch(() => null);
    await p.click(sel); const t = await pop; for (let i = 0; i < 50 && asked.length === n; i++) await p.waitForTimeout(100);
    if (t) await t.close(); return !!t && asked[n] === URL_WANTED && p.url().startsWith(base); };

  const card = await info(".tdnl a");
  ok(good(card), `${label}: Today has one newsletter link, to Substack in a new tab, marked as from OSAP (${card.href})`);
  ok(card.h >= (opts.hasTouch ? 40 : 32), `${label}: it is big enough to tap (${Math.round(card.h)} px)`);
  ok(await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth <= t.clientWidth; }), `${label}: Today does not scroll sideways`);
  ok(await p.evaluate(() => { const rail = document.querySelector("#td-body .tdc2"); return rail && rail.lastElementChild.classList.contains("tdnl"); }), `${label}: it comes last in the rail, after the warnings`);
  ok(asked.length === 0, `${label}: nothing is asked of Substack before the tap`);
  if (process.env.SHOTS) { await p.evaluate(() => document.querySelector(".tdnl").scrollIntoView({ block: "center" })); await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.SHOTS}/${label}-today.png` }); }
  ok(await press(".tdnl a"), `${label}: pressing it opens the newsletter and leaves OSAP open`);

  await p.click("#today [data-tdset]");
  await p.waitForSelector("#tidy-pop:not([hidden])", { timeout: 10000 });
  const line = await info("#tidy-pop a[data-tp='@newsletter']");
  ok(good(line) && line.h >= 40, `${label}: Settings has the same link (${Math.round(line.h || 0)} px)`);
  if (process.env.SHOTS) { await p.evaluate(() => document.querySelector("#tidy-pop a[data-tp]").scrollIntoView({ block: "center" })); await p.screenshot({ path: `${process.env.SHOTS}/${label}-settings.png` }); }
  ok(await press("#tidy-pop a[data-tp='@newsletter']") && await p.evaluate(() => document.getElementById("tidy-pop").hidden), `${label}: pressing it opens the newsletter and closes Settings`);
  ok(errors.length === 0, `${label}: no page errors` + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await Promise.all([run("desktop", { viewport: { width: 1440, height: 900 } }),
  run("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })]);
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
