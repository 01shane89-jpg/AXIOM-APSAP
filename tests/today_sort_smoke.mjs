// Headless check of the sort menu on Today's Top stories (owner 2026-12-21: "a drop down ... newest to oldest, oldest to newest,
// or most reported on"; assets/osap-today.js sortStories). Most reported is the default; Newest first and Oldest first order the
// stories by their latest report, the first one still leads, and the choice is kept after a reload. Desktop and phone, no
// sideways scroll, no page errors. External hosts are blocked. Run from the repo root: node tests/today_sort_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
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
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  const open = async () => {
    await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
    await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
    await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
    await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst").length >= 4, null, { timeout: 30000 });
    /* the grouped stories settle as the news and Story coverage's file finish loading: wait for two reads 2 s apart to match */
    let last = "";
    for (let i = 0; i < 15; i++) { const now = await p.evaluate(() => [...document.querySelectorAll(".tdnews .tdsth")].map((x) => x.textContent).join("|")); if (now === last) break; last = now; await p.waitForTimeout(2000); }
  };
  const read = () => p.evaluate(() => [...document.querySelectorAll(".tdnews .tdst")].map((a) => ({ t: a.querySelector(".tdsth").textContent, ms: +a.dataset.ms || 0, lead: a.classList.contains("tdlead") })));
  await open();
  const sel = await p.evaluate(() => { const s = document.querySelector(".tdnews .tdh select[data-tdsort]"); return s && { v: s.value, o: [...s.options].map((o) => o.textContent), name: s.getAttribute("aria-label"), h: s.getBoundingClientRect().height }; });
  ok(sel && sel.v === "most" && sel.o.join("|") === "Most reported|Newest first|Oldest first", `${label}: Top stories has a sort menu, Most reported by default (${sel && sel.o.join(", ")})`);
  ok(sel && sel.name === "Sort stories" && sel.h >= (opts.hasTouch ? 40 : 32), `${label}: it is named for screen readers and big enough to tap (${sel && Math.round(sel.h)} px)`);
  const most = await read();
  await p.selectOption(".tdnews select[data-tdsort]", "new"); await p.waitForTimeout(300);
  const nw = await read();
  ok(nw.length === most.length && nw.every((s, i) => !i || nw[i - 1].ms >= s.ms) && nw[0].lead, `${label}: Newest first puts the latest report on top, and it leads`);
  await p.waitForTimeout(2500);
  ok(await p.evaluate(() => document.activeElement && document.activeElement.hasAttribute("data-tdsort")), `${label}: the menu keeps focus after a pick, through the next re-draw`);
  await p.selectOption(".tdnews select[data-tdsort]", "old"); await p.waitForTimeout(300);
  const old = await read();
  ok(old.every((s, i) => !i || old[i - 1].ms <= s.ms) && old[0].lead && old[0].t !== nw[0].t, `${label}: Oldest first reverses it`);
  await p.selectOption(".tdnews select[data-tdsort]", "most"); await p.waitForTimeout(300);
  const back = await read();
  ok(back.map((s) => s.t).join("|") === most.map((s) => s.t).join("|"), `${label}: Most reported brings back the first order`);
  await p.selectOption(".tdnews select[data-tdsort]", "old"); await p.waitForTimeout(300);
  await open();
  const kept = await p.evaluate(() => document.querySelector(".tdnews select[data-tdsort]").value);
  ok(kept === "old", `${label}: the choice is kept after a reload (${kept})`);
  const sx = await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth; });
  ok(sx <= 1, `${label}: nothing scrolls sideways (${sx} px)`);
  ok(errors.length === 0, `${label}: no page errors` + (errors.length ? ": " + errors.join(" | ") : ""));
  if (process.env.SHOTS) { await p.evaluate(() => { const t = document.getElementById("today"); t.scrollTop = t.querySelector(".tdnews").offsetTop - 8; }); await p.screenshot({ path: `${process.env.SHOTS}/today-sort-${label}.png` }); }
  await ctx.close();
}
await run("desktop", { viewport: { width: 1440, height: 900 } });
await run("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
