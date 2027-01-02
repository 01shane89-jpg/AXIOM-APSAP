// Headless check of the switch between a count of sources and the list of outlets (owner 2026-12-29; assets/osap-srcs.js,
// docs/SOURCE_COUNT_CHECK.md). As usual, Today, Story coverage, Go deeper, the claim ledger and the timeline's grouped events give
// their counts. Switched to outlets, each names outlets and none of them gives a count of outlets, sources or voices; the choice
// lasts over a reload, and switching back brings the counts back. The page throws nothing. External hosts are blocked.
// Run from the repo root: node tests/source_count_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd(), SHOTS = process.env.SHOTS || "";
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const read = async (f, k) => { const w = {}; new Function("window", await readFile(join(root, f), "utf8"))(w); return w[k]; };
const TH = (await read("data/live/threads/us.js", "OSAP_THREADS")).threads[0];
if (!TH) { console.log("SKIP no thread in the stored file"); process.exit(0); }
let LG = null; // a country with a claim ledger in the stored data
for (const f of (await readdir(join(root, "data/live/ledger")).catch(() => [])).filter((f) => /^[a-z]{2}\.js$/.test(f)).sort()) {
  const l = ((await read("data/live/ledger/" + f, "OSAP_LEDGER")) || {}).ledgers; if (l && l.length) { LG = { cc: f.slice(0, 2), id: l[0].id }; break; }
}
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 1000 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
const COUNT = /\b\d[\d,]*\+? (?:other |more |separate |state media )?(?:outlets?|sources?|voices?)\b/i;
async function load() {
  await p.goto(base + "?r=" + Math.random() + "#us/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_SRCS && window.OSAP_TODAY && window.OSAP_THREADSQ && window.OSAP_LEDGERQ && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelectorAll("#td-cover .cvlist > li.cvth").length > 0 && document.querySelectorAll(".tdnews .tdcov").length > 0, null, { timeout: 40000 });
}
// OSAP's own lines on each screen, without the headlines it quotes
const today = () => p.evaluate(() => [...document.querySelectorAll(".tdnews .tdcov, .tdnews .tdsub, .tdnews .tdbrk")].map((x) => x.innerText).join("\n"));
const cover = () => p.evaluate(() => [...document.querySelectorAll("#td-cover .cvmeta, #td-cover .cvkey, #td-cover .cvbrk")].map((x) => x.innerText).join("\n"));
const own = (sel) => p.evaluate((s) => { const c = document.querySelector(s).cloneNode(true); c.querySelectorAll("h2, a[href], li b, .thclaim, .ldt, .lds, .ldstep").forEach((n) => n.remove()); return c.textContent; }, sel);
async function deep() {
  await p.evaluate((id) => new Promise((f) => window.OSAP_THREADSQ.load("us", () => { window.OSAP_THREADSQ.open("us", id); f(); })), TH.id);
  await p.waitForSelector("#thv .thpart", { timeout: 20000 }); let s = await own("#thv");
  await p.click('#thv [data-thtab="check"]').catch(() => {}); await p.waitForSelector("#thv .thck", { timeout: 5000 }); s += "\n" + await own("#thv");
  if (SHOTS) await p.locator("#thv .thp").screenshot({ path: `${SHOTS}/deep-${await p.evaluate(() => window.OSAP_SRCS.list())}.png` });
  await p.click("#thv .thx"); return s;
}
async function ledger() {
  await p.evaluate((l) => window.OSAP_LEDGERQ.open(l.cc, l.id), LG);
  await p.waitForFunction(() => document.querySelector("#ldv .ldsec, #ldv section, #ldv h3"), null, { timeout: 20000 }); const s = await own("#ldv");
  if (SHOTS) await p.locator("#ldv").screenshot({ path: `${SHOTS}/ledger-${await p.evaluate(() => window.OSAP_SRCS.list())}.png` });
  await p.keyboard.press("Escape"); return s;
}
const hit = (s) => (COUNT.exec(s) || [""])[0], NAME = TH.rows[0][0];
async function screens() { return { "Today's top stories": await today(), "Story coverage": await cover(), "Go deeper": await deep(), ...(LG ? { "The claim ledger": await ledger() } : {}) }; }

await load();
for (const [k, s] of Object.entries(await screens())) ok(COUNT.test(s), `${k} gives its counts as usual ("${hit(s)}")`);
const set = (v) => p.evaluate((x) => window.OSAP_SRCS.set(x), v);
await set("outlets"); await p.waitForTimeout(1500);
const live = await today(); ok(!COUNT.test(live), `an open Today changes by itself (${hit(live) || "no count left"})`);
await load(); ok(await p.evaluate(() => window.OSAP_SRCS.list()), "the choice lasts over a reload");
const L = await screens();
for (const [k, s] of Object.entries(L)) ok(s.length > 20 && !COUNT.test(s), `${k} gives no count (${hit(s) ? s.slice(Math.max(0, COUNT.exec(s).index - 60), COUNT.exec(s).index + 60) : "none"})`);
ok(L["Go deeper"].includes(NAME.replace(/\s*\(via [^)]*\)$/, "")), `Go deeper names the outlets (${NAME})`);
if (SHOTS) { await p.evaluate(() => document.querySelector(".tdnews").scrollIntoView()); await p.screenshot({ path: SHOTS + "/today-list.png" }); await p.locator("#td-cover").screenshot({ path: SHOTS + "/cover-list.png" }); }
// the timeline's grouped events, on the map screen
await p.evaluate(() => { localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-ui", "classic"); });
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-ui", "classic"); localStorage.setItem("asap-period", JSON.stringify({ p: "all" })); } catch (e) {} });
await p.goto(base + "?r=ev#us/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.OSAP_EVENTS && window.OSAP_EVENTS.list().length, null, { timeout: 90000 });
const evRow = async () => { await p.waitForFunction(() => [...document.querySelectorAll(".evrow .tls")].length > 0, null, { timeout: 30000 });
  // the row's own text is OSAP's line for the event; a click on it opens the event
  return p.evaluate(() => { const t = document.querySelector(".evrow .tls"); t.click(); return t.textContent; }); };
const line = await evRow(); await p.waitForSelector(".evnote", { state: "attached", timeout: 15000 });
const note = await p.evaluate(() => document.querySelector(".evnote").textContent.slice(0, 200));
ok(!/\+\d+ more/.test(line) && !COUNT.test(note) && / reports from \S/.test(note), `a grouped event on the timeline names its outlets (${line.slice(0, 60)}; ${note.slice(23, 110)})`);
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
await set("count"); await load(); ok(COUNT.test(await cover()), "switching back brings the counts back");
const t = await p.evaluate(() => { const S = window.OSAP_SRCS; S.set("outlets"); const r = [S.names(["A (via Bing News search)", "A", "B on MSN", "C"]), S.names(["1", "2", "3", "4", "5", "6", "7"]), S.names(["A", "B"], true), S.names([])]; S.set("nonsense"); r.push(S.list()); S.set("count"); return r; });
ok(JSON.stringify(t) === JSON.stringify(["A, B and C", "1, 2, 3, 4, 5, 6 and others", "A, B and others", "several outlets", true]), `one outlet is named once, a long list ends "and others" (${JSON.stringify(t)})`);
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
