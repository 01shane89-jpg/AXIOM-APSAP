// Home country (Shane 2026-11-23: "Users complaining that even with countries set their account still defaults to Thailand").
// A fresh open goes, in this order, to: the country a link names ("#kh/timeline"); the person's own country when "Use my
// location" is on; the last country viewed when it is one of My countries (or when no countries are pinned); else the first of
// My countries; else World on a device with nothing chosen yet; Thailand only for an older device with settings but no country
// ever saved. A last country of Thailand saved by the old default (no My countries) becomes World once (2026-11-26).
// Before this fix a stale "osap-last-cc" of Thailand (saved by an earlier open that fell back to it), an old bare "#timeline"
// link, or the sign-in bookkeeping keys that the sign-in screen saves before the first real open all put people on Thailand
// even after they had picked their countries.
// Fixes: #916 (pins and stale last country), #934 (Map start screen), #942 (old default Thailand becomes World once).
// 2026-12-03 (Shane: a user "still opening on thailand but switching to their countries after they kill the app and open
// again"): the first open after a new release runs the start-up from the older release the phone had saved; when the new
// release took over, the page reloaded keeping the older start-up's country for the rest of that open. Section 13.
// 2026-11-29: nothing chosen is World on every device and start screen; the Map start screen saves the last country; a plain
// address reopened in the same tab is not Thailand; devices the old fallback left on Thailand become World once more.
// Run from the repo root: node tests/home_country_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
// files served in place of the repo's own (section 13: an older release still saved on the phone)
let OVER = {};
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = path in OVER ? OVER[path] : await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream", "Cache-Control": "no-cache" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
let failed = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) failed++; }

// store: localStorage values (already JSON text) written before the page's first script, once per context
async function open(hash, store, ctx) {
  const own = !ctx;
  ctx = ctx || await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: "block" });
  if (own && store) await ctx.addInitScript((s) => {
    if (window.top !== window || localStorage.getItem("zz-test-seeded")) return;
    for (const k in s) localStorage.setItem(k, s[k]);
    localStorage.setItem("zz-test-seeded", "1");
  }, store);
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await page.goto(base + hash);
  await page.waitForFunction(() => window.TSAP && window.TSAP.country && window.OSAP_TODAY, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(800);
  const s = await page.evaluate(() => ({ cc: window.TSAP && window.TSAP.country, hash: location.hash, last: JSON.parse(localStorage.getItem("osap-last-cc") || "null") }));
  return { ctx, page, s, errors };
}
const J = JSON.stringify;
const pins = (p) => J({ pins: p, role: "analyst" });

// 1. the reported case: countries pinned, but an earlier open had fallen back to Thailand and saved it as the last country
{
  const { ctx, s, errors } = await open("", { "osap-setup": "\"done\"", "osap-mycc": pins(["jp", "kr"]), "osap-last-cc": J("th"), "osap-auth": J({ e: "x" }) });
  ok(s.cc === "jp" && s.hash === "#jp/timeline", "My countries Japan, Korea with a stale last country of Thailand opens Japan (" + s.cc + ", " + s.hash + ")");
  ok(s.last === "jp", "and Japan is then saved as the last country (" + s.last + ")");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.slice(0, 2).join(" | ") : ""));
  // a second fresh open (new tab, same device) stays on Japan
  const again = await open("", null, ctx);
  ok(again.s.cc === "jp", "the next fresh open stays on Japan (" + again.s.cc + ")");
  await ctx.close();
}
// 2. moving between pinned countries is remembered: the last one viewed wins over the first pin
{
  const { ctx, s } = await open("", { "osap-setup": "\"done\"", "osap-mycc": pins(["jp", "kr"]), "osap-last-cc": J("kr") });
  ok(s.cc === "kr", "last viewed Korea, one of My countries, opens Korea (" + s.cc + ")");
  await ctx.close();
}
// 3. an old bare "#timeline" link (it meant Thailand when Thailand was the only country) opens the person's own choice
{
  const { ctx, s } = await open("#timeline", { "osap-setup": "\"done\"", "osap-mycc": pins(["vn"]) });
  ok(s.cc === "vn", "a bare #timeline link with My countries Vietnam opens Vietnam (" + s.cc + ")");
  await ctx.close();
}
// 4. a link that names a country still wins over everything saved
{
  const { ctx, s } = await open("#kh/timeline", { "osap-setup": "\"done\"", "osap-mycc": pins(["jp"]), "osap-last-cc": J("jp") });
  ok(s.cc === "kh", "a link to Cambodia opens Cambodia even with Japan saved (" + s.cc + ")");
  await ctx.close();
}
// 5. no pins: the last country viewed is kept as before
{
  const { ctx, s } = await open("", { "osap-theme": J("dark"), "osap-last-cc": J("fr") });
  ok(s.cc === "fr", "no My countries, last viewed France opens France (" + s.cc + ")");
  await ctx.close();
}
// 6. a new account: the sign-in screen and the first-run setup save their own bookkeeping (signed in, plan, setup pending)
//    before the person has chosen anything. That is not a choice, so the open is World, not Thailand.
{
  const { ctx, s } = await open("", { "osap-setup": "\"pending\"", "osap-auth": J({ e: "x" }), "osap-gated": "1", "osap-tier-plan": J({ t: "full" }) });
  ok(s.cc === "ww", "a new signed-in account with nothing chosen opens World, not Thailand (" + s.cc + ")");
  await ctx.close();
}
// 7. setup skipped, nothing chosen: World
{
  const { ctx, s } = await open("", { "osap-setup": "\"skipped\"" });
  ok(s.cc === "ww", "setup skipped with nothing chosen opens World (" + s.cc + ")");
  await ctx.close();
}
// 8. an older device with a real setting but no country ever saved opens World too (until 2026-11-29 it fell back to Thailand
//    and saved it, Shane "the opening OSAP on Thailand thing still not fixed"), and World is then the saved last country
{
  const { ctx, s } = await open("", { "osap-theme": J("dark") });
  ok(s.cc === "ww" && s.last === "ww", "an older device with settings but no country ever saved opens World and keeps it (" + s.cc + ", last " + s.last + ")");
  await ctx.close();
}
// 9. a person who pinned Thailand and views it keeps it
{
  const { ctx, s } = await open("", { "osap-setup": "\"done\"", "osap-mycc": pins(["th", "jp"]), "osap-last-cc": J("th") });
  ok(s.cc === "th" && s.hash === "#timeline", "My countries Thailand, Japan with Thailand last viewed opens Thailand (" + s.cc + ")");
  await ctx.close();
}
// 10. the "Map" start screen (Settings: start on Map) picks the country the same way. Until 2026-11-25 it skipped the choice
//     altogether, so every open of it was Thailand and saved Thailand as the last country (Shane: "Thailand is still the default")
{
  const { ctx, s } = await open("", { "osap-home": J("map"), "osap-setup": "\"done\"", "osap-mycc": pins(["jp"]), "osap-last-cc": J("jp") });
  ok(s.cc === "jp" && s.last === "jp", "Map start screen with My countries Japan opens Japan and keeps it saved (" + s.cc + ", last " + s.last + ")");
  await ctx.close();
}
{
  const { ctx, s } = await open("", { "osap-home": J("map"), "osap-theme": J("dark"), "osap-last-cc": J("fr") });
  ok(s.cc === "fr", "Map start screen, no pins, last viewed France opens France (" + s.cc + ")");
  await ctx.close();
}
{
  const { ctx, s } = await open("#alerts", { "osap-home": J("map"), "osap-mycc": pins(["vn"]) });
  ok(s.cc === "vn" && s.hash === "#vn/alerts", "Map start screen keeps the tab of a bare #alerts link, on the chosen country (" + s.hash + ")");
  await ctx.close();
}
{
  const { ctx, s } = await open("#kh/alerts", { "osap-home": J("map"), "osap-mycc": pins(["jp"]) });
  ok(s.cc === "kh" && s.hash === "#kh/alerts", "Map start screen leaves a link to Cambodia's alerts as it is (" + s.hash + ")");
  await ctx.close();
}
{
  const { ctx, s } = await open("", { "osap-home": J("map"), "osap-theme": J("dark") });
  ok(s.cc === "ww" && s.last === "ww", "Map start screen with nothing chosen on an older device opens World (" + s.cc + ", last " + s.last + ")");
  await ctx.close();
}
// the Map start screen never opens Today, which is what saved the last country: a country picked there is now kept too
{
  const { ctx, s, page } = await open("", { "osap-home": J("map"), "osap-theme": J("dark") });
  await page.evaluate(() => { location.hash = "jp/timeline"; location.reload(); });
  await page.waitForFunction(() => window.TSAP && window.TSAP.country === "jp", null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(800);
  const again = await open("", null, ctx);
  ok(again.s.cc === "jp", "Map start screen: Japan picked, the next fresh open is Japan (" + again.s.cc + ", was " + s.cc + ")");
  await ctx.close();
}
// the same tab opened again at the plain address (a sign-in reload or bookmark landing on "/") keeps the choice, not Thailand
{
  const { ctx, page } = await open("", { "osap-theme": J("dark"), "osap-last-cc": J("kr"), "osap-start-mig2": "1" });
  await page.goto(base); await page.waitForFunction(() => window.TSAP && window.TSAP.country, null, { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(800);
  const s = await page.evaluate(() => ({ cc: window.TSAP.country, hash: location.hash }));
  ok(s.cc === "kr" && s.hash === "#kr/timeline", "the plain address opened again in the same tab stays on Korea (" + s.cc + ", " + s.hash + ")");
  await ctx.close();
}
{
  const { ctx, page } = await open("", null);
  await page.goto(base); await page.waitForFunction(() => window.TSAP && window.TSAP.country, null, { timeout: 30000 }).catch(() => {}); await page.waitForTimeout(800);
  const s = await page.evaluate(() => window.TSAP.country);
  ok(s === "ww", "the plain address opened again in the same tab with nothing chosen is World, not Thailand (" + s + ")");
  await ctx.close();
}
// 11. the Thailand that every open before 2026-11-15 saved by default (no My countries) is forgotten once, so those people get
//     World (Shane 2026-11-26 "thailand is still the default location for users"); a person who then picks Thailand keeps it
{
  const { ctx, s } = await open("", { "osap-theme": J("dark"), "osap-last-cc": J("th") });
  ok(s.cc === "ww", "an older device whose saved last country is the old Thailand default, no My countries, opens World (" + s.cc + ")");
  const p2 = await ctx.newPage();
  await p2.goto(base + "#th/timeline"); await p2.waitForFunction(() => window.TSAP && window.TSAP.country, null, { timeout: 30000 }).catch(() => {}); await p2.waitForTimeout(800); await p2.close();
  const again = await open("", null, ctx);
  ok(again.s.cc === "th", "after choosing Thailand, the next fresh open stays on Thailand (" + again.s.cc + ")");
  await ctx.close();
}
{
  const { ctx, s } = await open("", { "osap-theme": J("dark"), "osap-last-cc": J("th"), "osap-mycc": pins(["th"]) });
  ok(s.cc === "th", "Thailand pinned in My countries is kept (" + s.cc + ")");
  await ctx.close();
}
{
  const { ctx, s } = await open("", { "osap-theme": J("dark"), "osap-last-cc": J("th"), "osap-start-mig2": "1" });
  ok(s.cc === "th", "once forgotten, a later Thailand choice is kept on every open (" + s.cc + ")");
  await ctx.close();
}
// 12. the reported case of 2026-11-29: a device the old fallback had put on Thailand after the first one-time step
//     ("osap-start-mig1" set, last country Thailand, no My countries) is moved to World once more
{
  const { ctx, s } = await open("", { "osap-theme": J("dark"), "osap-last-cc": J("th"), "osap-start-mig1": "1" });
  ok(s.cc === "ww" && s.last === "ww", "a device stuck on Thailand by the old fallback opens World (" + s.cc + ", last " + s.last + ")");
  await ctx.close();
}
// 13. a new release taking over during a fresh open: the phone first runs the start-up saved from its older release. Here the
//     older release is one that still put people on Thailand. Once the new release takes over, the page loads once more and
//     the new start-up chooses: My countries Japan, in the same open, not only after the app is closed and opened again.
{
  const OLD_START = (await readFile(join(root, "assets/osap-start.js"), "utf8")).replace(/return mine \|\| \(last [^\n]*/, 'return last || "th";');
  const OLD_SW = (await readFile(join(root, "sw.js"), "utf8")).replace(/const VERSION = "[^"]*"/, 'const VERSION = "older0release"');
  ok(OLD_START.includes('return last || "th";'), "the stand-in older release's start-up is built");
  const settle = async (p, until) => { await p.waitForFunction(until || (() => window.TSAP && window.TSAP.country && window.OSAP_TODAY), null, { timeout: 45000 }).catch(() => {}); await p.waitForTimeout(800); return p.evaluate(() => ({ cc: window.TSAP && window.TSAP.country, hash: location.hash })); };
  // a phone with the older release installed and My countries Japan (an older open had saved Thailand as the last country)
  async function olderPhone() {
    OVER = { "sw.js": OLD_SW, "assets/osap-start.js": OLD_START };
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    const p = await ctx.newPage();
    await p.goto(base + "#th/timeline");
    await p.evaluate(() => { localStorage.setItem("osap-setup", '"done"'); localStorage.setItem("osap-mycc", JSON.stringify({ pins: ["jp"], role: "analyst" })); localStorage.setItem("osap-last-cc", '"th"'); localStorage.setItem("osap-start-mig2", "1"); });
    await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 }).catch(() => {});
    await p.close();
    return ctx;
  }
  // the new release is published; the phone opens the app at hash
  async function newRelease(ctx, hash, until) {
    OVER = {};
    const p = await ctx.newPage(); let loads = 0; p.on("load", () => loads++);
    await p.goto(base + hash);
    await p.waitForFunction(() => window.TSAP && window.TSAP.country, null, { timeout: 45000 }).catch(() => {});
    for (let i = 0; i < 40 && loads < 2; i++) await p.waitForTimeout(500);
    const s = await settle(p, until);
    await p.waitForTimeout(2000);
    return { p, s, loads };
  }
  {
    const ctx = await olderPhone();
    /* Today as the start screen (Today's footer): since 2026-12-07 a fresh open lands on the map unless the person chose Today */
    await ctx.addInitScript(() => { try { if (!localStorage.getItem("osap-home")) localStorage.setItem("osap-home", JSON.stringify("today")); } catch (e) {} });
    let p = await ctx.newPage(); await p.goto(base);
    const old = await settle(p);
    ok(old.cc === "th", "stand-in: the older release saved on the phone opens Thailand (" + old.cc + ")");
    await p.close();
    const r = await newRelease(ctx, "", () => window.TSAP && window.TSAP.country === "jp" && window.OSAP_TODAY);
    ok(r.s.cc === "jp" && r.s.hash === "#jp/timeline", "the first open after a new release ends on My countries Japan in the same open (" + r.s.cc + ", " + r.s.hash + ")");
    ok(r.loads === 2, "it loads once more when the new release takes over, and only once (" + r.loads + " loads)");
    ok(await r.p.evaluate(() => window.OSAP_TODAY.isOpen()), "Today is open on Japan after that load");
    await r.p.close();
    p = await ctx.newPage(); await p.goto(base);
    const again = await settle(p);
    ok(again.cc === "jp", "and the next open is Japan too (" + again.cc + ")");
    await ctx.close();
  }
  // a link that names a country is kept through that load
  {
    const ctx = await olderPhone();
    const r = await newRelease(ctx, "#kh/timeline");
    ok(r.s.cc === "kh" && r.s.hash === "#kh/timeline" && r.loads === 2, "a link to Cambodia opened as a new release takes over stays on Cambodia (" + r.s.cc + ", " + r.loads + " loads)");
    await ctx.close();
  }
}
await browser.close(); server.close();
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
