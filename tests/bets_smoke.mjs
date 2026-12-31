// The betting-market watch in a real browser (assets/osap-bets.js, Data sets > Betting markets), on made-up trades run through the
// real rules (tools/bets_lib.mjs) and served in place of the stored file, which is sealed. Checks: the list says a mark is not proof;
// how often marks came true; the kind and country filters; one market's price line, marked bets, reports before and after; heavy
// news said plainly; no account named; Back; text from the data is escaped; a file that cannot be read says so and never "no bets";
// and nothing scrolls sideways on a 390 px phone.
// Run from the repo root: node tests/bets_smoke.mjs   (needs playwright and Chromium). SHOTS=<dir> writes screenshots, FLAGS=<file> shows a real file.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import * as L from "../tools/bets_lib.mjs";
import { TRADES, FIRST, T } from "../tools/bets_planted.mjs";
import { COUNTRIES } from "../tools/geo_cc.mjs";
const root = process.cwd(), SHOTS = process.env.SHOTS || "", TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const b = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const places = L.placer(COUNTRIES), iso = (h) => new Date((T + h * L.H) * 1000).toISOString().slice(0, 16), rows = [];
for (let i = 0; i < 14; i++) rows.push(["cu", iso(-40 + i * 2), `US warship ${i} nears Cuba as strike threat grows`, "", "Test Wire", "https://example.org/" + i]);
rows.push(["cu", iso(40), "US missiles strike Cuba <img src=x onerror=window.__xss=1>", "", "Test Wire", "https://example.org/x"]);
const market = (c, q, shift) => L.flagsOf(L.purchases(TRADES), (w) => FIRST[w] || null, T - 5 * L.DAY).map((f) => ({ ...f, id: L.idOf(f, c), c, q, et: q, slug: "test", cc: places(q), acts: L.actsOf(q), st: "open", now: 0.31, found: T, t1: f.t1 + shift }));
const flags = [...market("0x1", "US strike on Cuba by December 31? <img src=x onerror=window.__xss=1>", 0), ...market("0x2", "Will Japan sign a peace treaty by March?", -9e4).filter((f) => f.k === "new")];
for (const f of flags) { f.ser = Array.from({ length: 60 }, (_, i) => [T - 2 * L.DAY + i * 7200, 0.08 + (i > 24 ? (i - 24) * 0.007 : 0)]); f.move = L.priceMove(f.ser, f); const n = L.reportsNear(f, f, rows, places); if (n) f.news = n; }
const FIX = { schema: 1, rules: L.RULES, asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z", days: 90, news: 1, markets: 900, trades: 43000, read: 7, unread: 0, unknown: 0, record: L.RECORD, tally: {}, flags, first: {} };
const body = process.env.FLAGS ? await readFile(process.env.FLAGS, "utf8") : "window.OSAP_BETS=" + JSON.stringify(FIX) + ";";
async function open(opts, broken) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/\/data\/live\/bets\/flags\.js/, (r) => (broken ? r.fulfill({ status: 500, body: "" }) : r.fulfill({ contentType: "text/javascript", body })));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "index.html#jp/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_BETSQ && window.OSAP_EMPTY && window.TSAP && window.TSAP.setView, null, { timeout: 60000 });
  await p.evaluate(() => window.TSAP.setView("bets"));
  await p.waitForFunction(() => { const e = document.querySelector("#bets .btx"); return e && !/Loading/.test(e.textContent); }, null, { timeout: 30000 });
  return { ctx, p, errors };
}
const txt = (p) => p.evaluate(() => document.querySelector("#bets").textContent), press = (p, s) => p.evaluate((q) => document.querySelector("#bets " + q).click(), s), rowsN = (p) => p.evaluate(() => document.querySelectorAll("#bt-list .tlrow").length);
const shot = async (p, n) => { if (SHOTS) await (await p.$("#bets")).screenshot({ path: join(SHOTS, n + ".png") }); };
if (process.env.FLAGS) {
  for (const [n, o] of [["real", { viewport: { width: 1300, height: 1000 }, deviceScaleFactor: 2 }], ["real-phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) { const { ctx, p } = await open(o); await shot(p, n + "-list"); if (SHOTS) await p.screenshot({ path: join(SHOTS, n + "-page.png") }); const k = await rowsN(p); for (let i = 0; i < Math.min(k, 3); i++) { await p.evaluate((j) => document.querySelectorAll("#bt-list .tlrow")[j].click(), i); await shot(p, n + "-" + i); await press(p, "[data-btback]"); } await ctx.close(); }
} else {
  {
    const { ctx, p, errors } = await open({ viewport: { width: 1300, height: 1000 } }); let t = await txt(p); await shot(p, "bets-list");
    ok(/A marked bet is a reason to look, not proof of a leak/.test(t) && /places no bets/.test(t), "the list says what a mark is not, and that OSAP places no bets");
    ok(/48%/.test(t) && /but half were wrong/.test(t) && (t.match(/Not shown/g) || []).length === 3, "how often each kind came true, with only one better than the odds");
    ok(await rowsN(p) === 2, "one row a market"); await press(p, '[data-btkind="major"]'); ok(await rowsN(p) === 1, "the kind filter"); await press(p, '[data-btkind=""]');
    await press(p, "#bt-only"); ok(await rowsN(p) === 1 && /Japan sign/.test(await p.evaluate(() => document.querySelector("#bt-list").textContent)), "only markets that name this country"); await press(p, "#bt-only");
    await press(p, '[data-bt^="0x1"]'); t = await txt(p); await shot(p, "bets-one");
    ok(/Yes, heavily\. OSAP held 14 matching reports/.test(t) && /explains this bet as well as a leak would/.test(t), "heavy reporting before the bet is said plainly");
    ok(t.indexOf("Before the first bet") < t.indexOf("After the first bet") && /missiles strike Cuba/.test(t), "reports before and after the bet are apart");
    ok(await p.evaluate(() => document.querySelectorAll("#bets svg .btp").length) === 8 && await p.evaluate(() => document.querySelectorAll("#bets svg .btn").length) >= 6, "the bets and the reports are on the price line");
    ok(/Other explanations to rule out/.test(t) && /An account is an address, not a person/.test(t) && /0x0000…0007/.test(t), "ordinary explanations, and accounts only as addresses");
    ok(/no clear improvement on the odds/.test(t) && /better than the odds, and about half/.test(t), "each mark carries its own record");
    await p.evaluate(() => window.TSAP.setView("timeline")); await p.evaluate(() => window.TSAP.setView("bets")); await p.waitForSelector("#bets [data-btback]"); ok(true, "a redraw of the page keeps the reader where they were");
    await press(p, "[data-btback]"); await p.evaluate(() => { const b = [...document.querySelectorAll("#bt-list .tlrow")].find((x) => /Japan/.test(x.textContent)); b.click(); }); ok(/Not that OSAP holds/.test(await txt(p)) && /does not show the information was secret/.test(await txt(p)), "no report before the bet is not called a leak");
    ok(!(await p.evaluate(() => window.__xss)), "text from the data is escaped"); ok(!errors.length, "no script errors " + errors.join(" | ")); await ctx.close();
  }
  {
    const { ctx, p } = await open({ viewport: { width: 1300, height: 900 } }, true); const down = await p.waitForSelector("#bets [data-empty=down]", { timeout: 15000 }).then(() => true, () => false);
    ok(down && await p.evaluate(() => !!document.querySelector("#bets [data-btagain]")), "a file that cannot be read says so"); await ctx.close();
  }
  {
    const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); const flat = () => p.evaluate(() => { const e = document.querySelector("#bets"); return e.scrollWidth <= e.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; });
    const a = await flat(); await p.evaluate(() => document.documentElement.setAttribute("data-sheet", "full")); await press(p, '[data-bt^="0x1"]'); await shot(p, "bets-phone"); ok(a && await flat(), "nothing scrolls sideways on a phone"); ok(await p.evaluate(() => document.documentElement.getAttribute("data-sheet") === "full"), "opening a market on a phone keeps the panel up"); ok(!errors.length, "no script errors on a phone"); await ctx.close();
  }
}
await browser.close(); server.close(); process.exit(fails ? 1 : 0);
