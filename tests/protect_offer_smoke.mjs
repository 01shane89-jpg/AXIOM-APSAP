// Headless check of the one-time Protected mode suggestion (assets/osap-safety.js, Shane 2026-12-16: Protected mode stays
// opt-in, made easy to find). Signed in with Protected mode off: the card shows once; Not now and Learn more are remembered so
// it never shows again on that device; Turn on switches Protected mode on; signed out, or already on: no card.
// Run from the repo root: node tests/protect_offer_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".woff2": "font/woff2" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
/* a page as a real visitor sees it (not a headless scan), with the sign-in answered by the test */
async function open(ctx, { signedIn, protect, welcome = false }) {
  await ctx.addInitScript(([pr, wl]) => {
    try { Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }); } catch (e) {}
    try { if (pr) localStorage.setItem("osap-protect", "1"); if (!wl) localStorage.setItem("osap-setup", "skipped"); } catch (e) {}
  }, [protect, welcome]);
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (x) => errors.push(x.message));
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_SAFETY && window.OSAP_TIER && window.OSAP_PROTECT, null, { timeout: 60000 });
  await p.evaluate((s) => { window.OSAP_TIER.signedIn = () => s; window.OSAP_SAFETY.offer(); }, signedIn);
  return { p, errors };
}
const card = (p) => p.evaluate(() => !!document.getElementById("protoffer"));
const newCtx = () => browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 860 } });
{
  const ctx = await newCtx(); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const { p, errors } = await open(ctx, { signedIn: false, protect: false });
  ok(!(await card(p)), "signed out: no suggestion");
  ok(errors.length === 0, "signed out: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const ctx = await newCtx(); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const { p } = await open(ctx, { signedIn: true, protect: false, welcome: true });
  await p.waitForTimeout(2000);
  const sheet = await p.evaluate(() => [...document.querySelectorAll('[aria-modal="true"],[role="dialog"]')].some((e) => !e.hidden && e.getClientRects().length));
  ok(sheet, "a fresh device shows the welcome choices first");
  await p.evaluate(() => window.OSAP_SAFETY.offer());
  ok(!(await card(p)), "the suggestion waits while another window is open");
  ok(await p.evaluate(() => !localStorage.getItem("osap-protect-offer")), "waiting does not count as asked");
  await ctx.close();
}
{
  const ctx = await newCtx(); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const { p, errors } = await open(ctx, { signedIn: true, protect: false });
  ok(await card(p), "signed in, Protected mode off: the suggestion shows");
  const txt = await p.evaluate(() => document.getElementById("protoffer").textContent);
  ok(/Turn on/.test(txt) && /Not now/.test(txt) && /Settings/.test(txt), "it offers Turn on and Not now, and names Settings");
  await p.click('#protoffer [data-po="no"]');
  ok(!(await card(p)), "Not now closes it");
  ok(/^no /.test(await p.evaluate(() => localStorage.getItem("osap-protect-offer")) || ""), "Not now is remembered on this device");
  ok(await p.evaluate(() => localStorage.getItem("osap-protect") !== "1"), "Not now leaves Protected mode off");
  await p.evaluate(() => window.OSAP_SAFETY.offer());
  ok(!(await card(p)), "asked once: it does not show again");
  ok(errors.length === 0, "Not now: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const ctx = await newCtx(); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const { p } = await open(ctx, { signedIn: true, protect: false });
  await Promise.all([p.waitForEvent("load"), p.click('#protoffer [data-po="on"]')]);
  ok(await p.evaluate(() => localStorage.getItem("osap-protect") === "1"), "Turn on switches Protected mode on");
  await p.waitForFunction(() => window.OSAP_PROTECT, null, { timeout: 60000 });
  ok(await p.evaluate(() => window.OSAP_PROTECT.on()), "after the reload the page is in Protected mode");
  await ctx.close();
}
{
  const ctx = await newCtx(); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const { p } = await open(ctx, { signedIn: true, protect: false });
  await p.click('#protoffer [data-po="more"]');
  ok(await p.evaluate(() => { const d = document.getElementById("safedlg"); return !!d && !d.hidden; }), "Learn more opens Staying hidden online");
  ok(!(await card(p)) && /^more /.test(await p.evaluate(() => localStorage.getItem("osap-protect-offer")) || ""), "Learn more counts as asked");
  await ctx.close();
}
{
  const ctx = await newCtx(); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const { p } = await open(ctx, { signedIn: true, protect: true });
  ok(!(await card(p)), "Protected mode already on: no suggestion");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
