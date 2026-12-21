// Headless check of the story tools on Today's Top stories (owner 2026-12-21: "I want every story to have the options that OSAP
// claims to have- and i dont want to have to look for the feature"; assets/osap-today.js toolsHtml). Every story shows Go deeper,
// Claim trail and Share this trail (and Claim ledger where one follows it), or says why it has none yet; Go deeper opens the story
// in layers and Claim trail plays it on the map. On a plan without them (Mid) the buttons still show, marked Mid, and open the
// plans instead, and the separate-voices count says Mid. Desktop and phone, no sideways scroll, no page errors. External hosts are
// blocked. Run from the repo root: node tests/today_story_tools_smoke.mjs   (needs playwright)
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
  await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst").length >= 4 && window.OSAP_THREADSQ && window.OSAP_THREADSQ.get("us"), null, { timeout: 60000 });
  await p.waitForFunction(() => document.querySelector(".tdnews [data-tdtool]"), null, { timeout: 20000 }).catch(() => {});
  const g = await p.evaluate(() => [...document.querySelectorAll(".tdnews .tdst")].map((a) => ({ t: a.querySelector(".tdsth").textContent,
    tools: [...a.querySelectorAll("[data-tdtool]")].map((b) => b.getAttribute("data-tdtool")), no: (a.querySelector(".tdactsno") || {}).textContent || "",
    h: Math.min(...[...a.querySelectorAll("[data-tdtool]")].map((b) => b.getBoundingClientRect().height)) })));
  const withT = g.filter((x) => x.tools.length);
  ok(g.every((x) => x.tools.length || /second outlet|most-carried stories/.test(x.no)), `${label}: every story shows its tools or says why it has none yet (${withT.length} of ${g.length} with tools)`);
  ok(withT.length >= 1 && withT.every((x) => x.tools.includes("deep") && x.tools.includes("map") && x.tools.includes("share")), `${label}: a story OSAP follows has Go deeper, Claim trail and Share this trail (${withT[0] ? withT[0].tools.join(", ") : "none"})`);
  ok(withT.every((x) => x.h >= (opts.hasTouch ? 40 : 32)), `${label}: the buttons are big enough to tap (${withT[0] ? Math.round(withT[0].h) : 0} px)`);
  // Go deeper opens the story in layers
  await p.click(".tdnews [data-tdtool=deep]");
  await p.waitForSelector("#thv h2", { timeout: 10000 }).catch(() => {});
  const deep = await p.evaluate(() => { const v = document.querySelector("#thv"); return v ? { h: (v.querySelector("h2") || {}).textContent || "", tabs: v.querySelectorAll("[data-thtab]").length } : null; });
  ok(deep && deep.h && deep.tabs >= 5, `${label}: Go deeper opens the story in layers ("${deep ? deep.h.slice(0, 50) : "nothing"}")`);
  await p.evaluate(() => window.OSAP_THREADSQ.close());
  // Claim trail plays it on the map
  await p.click(".tdnews [data-tdtool=map]");
  await p.waitForFunction(() => window.OSAP_TRAILMAP.isOpen(), null, { timeout: 10000 }).catch(() => {});
  ok(await p.evaluate(() => window.OSAP_TRAILMAP.isOpen() && !window.OSAP_TODAY.isOpen()), `${label}: Claim trail plays the trail on the map`);
  await p.evaluate(() => { window.OSAP_TRAILMAP.close(); window.OSAP_TODAY.show(); });
  await p.waitForSelector(".tdnews [data-tdtool]", { timeout: 20000 }).catch(() => {});
  // a plan without Mid: the tools still show, marked Mid, and open the plans
  await p.evaluate(() => { window.__plans = 0; window.OSAP_TIER = Object.assign({}, window.OSAP_TIER || {}, { on: () => true, allows: () => false, open: () => { window.__plans++; } }); window.dispatchEvent(new Event("osap-plan")); });
  await p.waitForFunction(() => document.querySelector(".tdnews [data-tdtool] .tdmid"), null, { timeout: 5000 }).catch(() => {});
  const lk = await p.evaluate(() => ({ mid: document.querySelectorAll(".tdnews [data-tdtool] .tdmid").length, tools: document.querySelectorAll(".tdnews [data-tdtool]").length, voices: [...document.querySelectorAll(".tdnews .tdcovt")].some((x) => /at most \d+ separate/.test(x.textContent)) }));
  ok(lk.tools > 0 && lk.mid === lk.tools, `${label}: on a plan without Mid every tool still shows, marked Mid (${lk.mid} of ${lk.tools})`);
  await p.click(".tdnews [data-tdtool=deep]"); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__plans === 1 && !document.querySelector("#thv")), `${label}: pressing one opens the plans, not the tool`);
  ok(!lk.voices, `${label}: the separate-voices count is held back on that plan`);
  const sx = await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth; });
  ok(sx <= 1, `${label}: nothing scrolls sideways (${sx} px)`);
  ok(errors.length === 0, `${label}: no page errors` + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await run("desktop", { viewport: { width: 1440, height: 900 } });
await run("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
