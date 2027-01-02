// Headless check of the story tools on Today's Top stories (owner 2026-12-21: "I want every story to have the options that OSAP
// claims to have- and i dont want to have to look for the feature"; assets/osap-today.js toolsHtml). Every story shows one button, Follow the trail
// (31 Dec 2026: it replaced five), which opens the story in layers with the map, sharing and the source inside, or the report's own
// trail where OSAP groups no story. A plan without the claim ledger (Free) keeps it,
// unmarked; the separate-voices count is held back. Desktop and phone, no sideways scroll, no page errors. External hosts are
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
  const g = await p.evaluate(() => [...document.querySelectorAll(".tdnews .tdst")].map((a) => { const b = [...a.querySelectorAll(".tdacts button")];
    return { deep: !!a.querySelector("[data-tdtool=deep]"), txt: b.map((x) => x.textContent.trim()), h: Math.min(...b.map((x) => x.getBoundingClientRect().height)) }; }));
  const withT = g.filter((x) => x.deep);
  ok(g.every((x) => x.txt.join() === "Follow the trail"), `${label}: every story has one trail button, Follow the trail (${g.length} stories) ${JSON.stringify(g.filter((x) => x.txt.length !== 1).slice(0, 2))}`);
  ok(withT.length >= 1, `${label}: ${withT.length} of ${g.length} stories open their whole trail`);
  ok(g.every((x) => x.h >= (opts.hasTouch ? 40 : 32)), `${label}: the button is big enough to tap (${g[0] ? Math.round(g[0].h) : 0} px)`);
  // the button opens the story in layers, with the map, sharing and the source inside
  await p.click(".tdnews [data-tdtool=deep]");
  await p.waitForSelector("#thv h2", { timeout: 10000 }).catch(() => {});
  const deep = await p.evaluate(() => { const v = document.querySelector("#thv"); return v ? { h: (v.querySelector("h2") || {}).textContent || "", name: v.querySelector(".thtrail").textContent, tabs: v.querySelectorAll("[data-thtab]").length, acts: ["share", "map", "source"].filter((k) => v.querySelector("[data-th" + k + "]")).length } : null; });
  ok(deep && deep.h && deep.name === "Follow the trail" && deep.tabs >= 5 && deep.acts === 3, `${label}: it opens the story in layers, with the map, sharing and the source inside ${JSON.stringify(deep)}`);
  await p.click("#thv [data-thmap]");
  await p.waitForFunction(() => window.OSAP_TRAILMAP.isOpen(), null, { timeout: 10000 }).catch(() => {});
  ok(await p.evaluate(() => window.OSAP_TRAILMAP.isOpen() && !window.OSAP_TODAY.isOpen()), `${label}: Play on the map plays the trail on the map`);
  await p.evaluate(() => { window.OSAP_TRAILMAP.close(); window.OSAP_TODAY.show(); });
  await p.waitForSelector(".tdnews [data-tdtool]", { timeout: 20000 }).catch(() => {});
  // a story with no grouped one opens the report's own trail: the story found under another country, the card's other outlets, or why there are none
  if (await p.$(".tdnews .tdacts [data-follow]")) { await p.click(".tdnews .tdacts [data-follow]"); await p.waitForSelector("#flwv [data-flwno], #flwv [data-flwcard], #flwv [data-pkgdeepgo], #flwv [data-flwledger]", { timeout: 15000 }).catch(() => {});
    ok(await p.evaluate(() => !!document.querySelector("#flwv [data-flwno], #flwv [data-flwcard], #flwv [data-pkgdeepgo], #flwv [data-flwledger]")), `${label}: a story OSAP does not group shows the story it is part of or its other outlets, or says why there are none`); await p.keyboard.press("Escape"); }
  // the Free plan: the trail is there unmarked and opens
  await p.evaluate(() => { window.__plans = 0; window.OSAP_TIER = Object.assign({}, window.OSAP_TIER || {}, { on: () => true, allows: (t) => t === "free", open: () => { window.__plans++; } }); window.dispatchEvent(new Event("osap-plan")); });
  await p.waitForFunction(() => ![...document.querySelectorAll(".tdnews .tdcovt")].some((x) => /at most \d+ separate/.test(x.textContent)), null, { timeout: 20000 }).catch(() => {}); await p.waitForSelector(".tdnews [data-tdtool=deep]", { timeout: 20000 }).catch(() => {});
  const lk = await p.evaluate(() => ({ deep: document.querySelectorAll(".tdnews [data-tdtool=deep]").length, marked: document.querySelectorAll(".tdnews .tdacts .tdmid").length, mid: /\bMid\b/.test(document.getElementById("today").textContent), voices: [...document.querySelectorAll(".tdnews .tdcovt")].some((x) => /at most \d+ separate/.test(x.textContent)) }));
  ok(lk.deep > 0 && !lk.marked && !lk.mid, `${label}: on Free the trail carries no plan mark, and Mid is named nowhere ${JSON.stringify(lk)}`);
  await p.click(".tdnews [data-tdtool=deep]"); await p.waitForSelector("#thv h2", { timeout: 10000 }).catch(() => {});
  ok(await p.evaluate(() => window.__plans === 0 && document.querySelectorAll("#thv [data-thtab]").length >= 5), `${label}: on Free it opens the story, not the plans`);
  await p.evaluate(() => window.OSAP_THREADSQ.close());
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
