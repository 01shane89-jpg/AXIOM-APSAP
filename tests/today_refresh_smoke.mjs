// Headless check that Today can get newer data (QA note 2026-12-21, iPhone, World: "Data is not refreshing"). The news, alerts
// and weather files are read once, when the page loads; a phone keeps the app alive in the background, so coming back hours
// later showed the same headlines, and Today had no Refresh. Now a Refresh button sits beside "news read", and coming back after
// 30 minutes or more with Today open does the same by itself. It must not reload after a short absence, with no signal, with a
// report open or with words half typed in the search. Each case asks the server for the news file with ?fresh= and reloads on
// Today, or does neither. External hosts are blocked. Run from the repo root: node tests/today_refresh_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
let fresh = 0, newer = false;
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (/^data\/live\/news\/ww\.js$/.test(path) && u.searchParams.has("fresh")) { fresh++; newer = true; }
  try {
    let body = await readFile(join(root, path));
    /* the refresh job has written a newer news file since the page loaded: its read time moves on */
    if (/^data\/live\/news\/ww\.js$/.test(path) && newer) body = body.toString("utf8").replace(/("?asof"?\s*:\s*")[^"]+(")/, "$12026-12-21 23:59Z$2");
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 797 }, isMobile: true, hasTouch: true });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
async function ready() {
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_TODAY.isOpen() && document.querySelectorAll("#today .tdnews button.tdsth").length >= 3, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { window.__same = 1; });
}
/* the app goes to the background and comes back after this many minutes */
const away = (min) => p.evaluate((m) => {
  const see = (v) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v }); document.dispatchEvent(new Event("visibilitychange")); };
  const now = Date.now; see("hidden"); Date.now = () => now() + m * 6e4; see("visible"); Date.now = now;
}, min);
const reloaded = (ms) => p.waitForFunction(() => !window.__same, null, { timeout: ms }).then(() => true, () => false);

await p.goto(base + "#ww/timeline", { waitUntil: "domcontentloaded" }); await ready();
const b = await p.evaluate(() => { const x = document.querySelector("#today .tdnews [data-tdrefresh]"); if (!x) return null; const r = x.getBoundingClientRect(), t = document.getElementById("today"); return { h: r.height, inside: r.right <= innerWidth, sx: t.scrollWidth - t.clientWidth }; });
ok(b && b.h >= 40 && b.inside && b.sx <= 1, `Today's Top stories has a Refresh button a thumb can hit (${JSON.stringify(b)})`);
if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/today-refresh.png` });

await away(5);
ok(!(await reloaded(2500)) && fresh === 0, "back after 5 minutes: left as it was");
await p.evaluate(() => document.querySelector("#today .tdnews button.tdsth").click()); await away(45);
ok(!(await reloaded(2500)) && fresh === 0, "back after 45 minutes with a report open: the report stays");
await p.keyboard.press("Escape");
const typed = await p.evaluate(() => { const q = document.getElementById("nq-q"); if (!q) return false; q.value = "port blast"; return q.getClientRects().length > 0; });
await away(45);
ok(typed && !(await reloaded(2500)) && fresh === 0, "back after 45 minutes with a search half typed: the words stay");
await p.evaluate(() => { document.getElementById("nq-q").value = ""; });
await ctx.setOffline(true); await away(45);
ok(!(await reloaded(2500)) && fresh === 0, "back after 45 minutes with no signal: left as it was");
await ctx.setOffline(false);

const before = await p.evaluate(() => window.ASAP_NEWS && window.ASAP_NEWS.asof);
await away(45);
ok(await reloaded(20000) && fresh >= 1, `back after 45 minutes: Today asks for the newest files and reloads (${fresh} fresh request)`);
await ready();
const after = await p.evaluate(() => window.ASAP_NEWS && window.ASAP_NEWS.asof);
ok(before && after === "2026-12-21 23:59Z" && after !== before, `and shows them, still on Today (news read ${before} -> ${after})`);
const f0 = fresh;
await p.evaluate(() => { const x = document.querySelector("#today [data-tdrefresh]"); if (x) x.click(); });
ok(await reloaded(20000) && fresh > f0, "the Refresh button does the same at once");
await ready();
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
