// Headless check that Today is never drawn again under a finger (28 Dec 2026: "see on map" failed on main because the story it was
// tapping was replaced as older reports finished loading). Here the older reports (data/history/th.js) are held back until a story
// is pressed: the button must stay put, the release must open that story's report, and the new list must come in afterwards. Then
// the same while Today is being scrolled. A change the person makes (the sort) is drawn at once. External hosts are blocked.
// The news is made up here (dated from now) and every other live file is absent, so a quiet or odd news day cannot fail the check: on
// 29 Dec 2026 it failed on the day's own Thailand news, with nothing wrong in the page.
// Run from the repo root: node tests/today_hold_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
/* six stories of the last hours, each from three outlets, and forty older reports for the history file that arrives late */
const at = (h) => new Date(Date.now() - h * 36e5).toISOString().slice(0, 16);
const item = (title, h, outlet, n) => ({ title, date: at(h), link: "https://example.org/" + outlet.toLowerCase().replace(/\W/g, "") + "/" + n, outlet, lang: "en", via: "RSS", state: false, geo: null });
const STORIES = [["Bomb blast hits police checkpoint in Yala, two officers wounded", "Yala police checkpoint bomb blast wounds two officers", "Two officers wounded as bomb hits checkpoint in Yala"],
  ["Gunmen shoot village defence volunteer dead in Narathiwat", "Village defence volunteer shot dead by gunmen in Narathiwat", "Narathiwat gunmen kill village defence volunteer"],
  ["Flood cuts main road in Chiang Rai after heavy rain", "Heavy rain floods Chiang Rai, main road cut", "Chiang Rai main road cut by flood water"],
  ["Police seize two million meth pills in Mae Sai raid", "Mae Sai raid: police seize two million meth pills", "Two million meth pills seized by police in Mae Sai"],
  ["Factory fire in Samut Prakan forces residents to evacuate", "Residents evacuate as factory fire burns in Samut Prakan", "Samut Prakan factory fire: residents told to evacuate"],
  ["Soldiers find landmines near Surin border crossing", "Landmines found by soldiers near Surin border crossing", "Surin border crossing: soldiers find landmines"]];
const OUTLETS = ["Bangkok Post", "The Nation", "Thai PBS"], js = (o) => JSON.stringify(o);
const NEWS = STORIES.flatMap((t, i) => t.map((x, k) => item(x, 1 + i + k * 0.3, OUTLETS[k], "s" + i)));
const OLDER = Array.from({ length: 40 }, (_, i) => item(["Police arrest suspect in Pattani shooting", "Roadside bomb defused in Songkhla", "Storm damages homes in Loei", "Protest held outside ministry in Bangkok"][i % 4] + ", report " + (i + 1), 50 + i * 5, OUTLETS[i % 3], "h" + i));
const MADE = {
  "data/live/news/th.js": "window.ASAP_NEWS=" + js({ asof: at(0).replace("T", " ") + "Z", sources: OUTLETS.map((o) => ({ cc: "th", source: o, ok: true, n: 6, newest: at(1) })), items: { th: NEWS } }) + ";",
  "data/history/th.js": 'window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST["th"]=' + js({ news: NEWS.concat(OLDER), updated: at(0).replace("T", " ") + "Z", social: [] }) + ";",
};
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (MADE[path] || /^data\/(live|history)\//.test(path)) { res.writeHead(MADE[path] ? 200 : 404, { "Content-Type": "text/javascript" }); return res.end(MADE[path] || ""); }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

async function open() {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  let let_in; const gate = new Promise((r) => { let_in = r; });
  await ctx.route(/\/data\/history\/th\.js/, async (r) => { await gate; await r.continue().catch(() => {}); });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-today", "1"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => document.querySelectorAll("#today .tdnews .tdsth").length >= 3, null, { timeout: 90000 });
  await p.waitForTimeout(5000);   // the other late files are in and drawn
  const n0 = await p.evaluate(() => { const b = document.querySelector("#td-body"); window.__b = b.firstElementChild; return window.TSAP.records.length; });
  return { ctx, p, errors, let_in, n0 };
}
const same = (p) => p.evaluate(() => window.__b.isConnected);
const more = (p, n0) => p.waitForFunction((n) => window.TSAP.records.length > n, n0, { timeout: 30000 });
const redrawn = (p) => p.waitForFunction(() => !window.__b.isConnected, null, { timeout: 15000 }).then(() => true, () => false);

{ /* pressed */
  const { ctx, p, errors, let_in, n0 } = await open();
  const at = await p.evaluate(() => { const b = document.querySelector("#today .tdnews .tdsth"); b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, t: b.textContent.trim() }; });
  await p.waitForTimeout(1500);
  await p.mouse.move(at.x, at.y); await p.mouse.down(); let_in(); await more(p, n0); await p.waitForTimeout(3500);   // past the 2 s look for new reports
  ok(await same(p), "older reports arrive while a story is pressed: Today is not drawn again under the finger");
  await p.mouse.up(); await p.waitForTimeout(1200);
  const pg = await p.evaluate(() => { const e = document.getElementById("td-page"); return e && !e.hidden ? e.textContent : ""; });
  ok(pg.includes(at.t.replace(/…$/, "").slice(0, 40)), "letting go opens that story's report (" + at.t.slice(0, 50) + ")");
  ok(await redrawn(p), "and the older reports are then drawn in");
  /* a late file can give the pressed report a new id: the story still opens it, by its link, and an id with no report never opens another one */
  const old = await p.evaluate(() => {
    const T = document.getElementById("td-page").querySelector("[data-pgback]"); T.click();
    const b = [...document.querySelectorAll("#today .tdnews .tdsth")].find((x) => x.getAttribute("data-recu")), t = b.textContent.trim().replace(/…$/, "").slice(0, 40);
    const rp = () => document.getElementById("td-rp").textContent, u = b.getAttribute("data-recu");
    b.setAttribute("data-rec", "news-gone"); b.click(); const byLink = rp().includes(t) || document.getElementById("td-page").getAttribute("data-rec") !== "news-gone" && rp().length > 100; T.click();
    b.setAttribute("data-recu", "https://example.org/none"); b.click(); const none = rp(); T.click(); b.setAttribute("data-recu", u);
    return { byLink, none };
  });
  ok(old.byLink, "a story holding an id that is gone opens its report by its link");
  ok(old.none === "", "an id and a link nothing matches open no other report");
  ok(!errors.length, "pressed: no page errors " + errors.slice(0, 2).join(" | "));
  await ctx.close();
}
{ /* scrolled */
  const { ctx, p, errors, let_in, n0 } = await open();
  await p.mouse.move(195, 500); let_in(); let kept = true, came = 0;
  for (let i = 0; i < 100 && (!came || Date.now() - came < 3500); i++) { await p.mouse.wheel(0, i % 10 < 5 ? 60 : -60); await p.waitForTimeout(120); if (!came && (await p.evaluate((n) => window.TSAP.records.length > n, n0))) came = Date.now(); kept = kept && (await same(p)); }
  ok(came && kept, "older reports arrive while Today is scrolled: nothing moves until the scrolling stops");
  ok(await redrawn(p), "and they are drawn in once it has stopped");
  await p.mouse.wheel(0, 60); await p.waitForTimeout(100);
  const s = await p.evaluate(() => { const q = document.querySelector("#today [data-tdsort]"); if (!q) return null; const b = document.querySelector("#td-body").firstElementChild; q.selectedIndex = (q.selectedIndex + 1) % q.options.length; q.dispatchEvent(new Event("change", { bubbles: true })); return !b.isConnected; });
  ok(s, "a new sort order, picked right after a scroll, is drawn at once");
  ok(!errors.length, "scrolled: no page errors " + errors.slice(0, 2).join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
