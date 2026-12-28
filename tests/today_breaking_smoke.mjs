// Headless check of breaking stories on Today (owner 2026-12-28, the US strike on Havana; assets/osap-today.js withBreaking,
// tools/breaking_lib.mjs). data/live/breaking.js, planted here, names the stories many outlets have only just started to report: they lead
// Top stories in the file's order, above stories more outlets have carried, with a Breaking tag that gives the outlet count; a line
// already on the page about the same story is not shown twice; a file over 3 hours old marks nothing. On a country and on World, on a
// phone, with no sideways scroll and no page errors. External hosts are blocked. Run from the repo root: node tests/today_breaking_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const br = (t, n, x = {}) => ({ t, u: "https://breaking.test/" + n, s: "Outlet " + n, mt: 0, st: 0, n, d0: iso(Date.now() - 40 * 6e4), l: ["https://breaking.test/" + n], ...x });
const planted = { schema: "breaking-v2", asof: new Date().toISOString().slice(0, 16) + "Z", areas: { us: [br("Planted strike on a harbour", 17), br("Planted building collapse", 19, { mt: 1 })], ww: [br("Planted strike on a harbour", 17, { cc: "us" })] } };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  // Story coverage's file never comes: the page then groups reports by itself, and the breaking story shares one link of several with such a
  // group (CI, 28 Dec 2026: with the file still loading, the story was listed twice)
  if (path === "data/live/stories/us.js") { res.writeHead(404); res.end(); return; }
  if (path === "data/live/breaking.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end("window.OSAP_BREAKING=" + JSON.stringify(planted) + ";"); return; }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
const look = () => p.evaluate(() => [...document.querySelectorAll(".tdnews .tdst")].map((a) => ({ t: a.querySelector(".tdsth").textContent, brk: (a.querySelector(".tdtag.brk") || {}).textContent || "", mt: !!a.querySelector(".tdtag.mt") })));
const ready = async (hash) => {
  await p.goto(base + hash, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP, null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst").length >= 3 && document.querySelector(".tdnews .tdtag.brk"), null, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(800);
};
await ready("#us/timeline");
let g = await look();
ok(/harbour/.test(g[0].t) && /collapse/.test(g[1].t), `the breaking stories lead, in the file's order (${g.slice(0, 3).map((x) => x.t.slice(0, 40)).join(" | ")})`);
ok(g[0].brk === "Breaking · 17 outlets in 3 hours", `the tag says how many outlets in how long ("${g[0].brk}")`);
ok(g[1].mt && !g[0].mt, "a machine-translated headline still says so");
ok(g.slice(2).length > 0 && g.slice(2).every((x) => !x.brk), `the stories below carry no mark (${g.length - 2})`);

// a breaking story the page already lists: its line gives way to the one that leads
const dup = await p.evaluate(() => {
  const a = [...document.querySelectorAll(".tdnews .tdst")].slice(2).find((x) => x.querySelector("a.tdsrcl")), u = a.querySelector("a.tdsrcl").getAttribute("href"), t = a.querySelector(".tdsth").textContent;
  window.OSAP_BREAKING.areas.us = [{ t, u, s: "X", n: 12, d0: new Date(Date.now() - 6e5).toISOString().slice(0, 16), l: [u] }];
  window.OSAP_TODAY.hide(); window.OSAP_TODAY.show(); return t;
});
await p.waitForFunction((t) => { const a = document.querySelector(".tdnews .tdst"); return a && a.querySelector(".tdtag.brk") && a.querySelector(".tdsth").textContent === t; }, dup, { timeout: 15000 }).catch(() => {});
g = await look();
ok(g[0].t === dup && g.filter((x) => x.t === dup).length === 1, `a story already on the page moves to the top and is listed once (${g.filter((x) => x.t === dup).length} of "${dup.slice(0, 50)}", first "${g[0].t.slice(0, 50)}")`);

await p.evaluate(() => { window.OSAP_BREAKING.asof = new Date(Date.now() - 4 * 36e5).toISOString().slice(0, 16) + "Z"; window.OSAP_TODAY.hide(); window.OSAP_TODAY.show(); });
await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst").length && !document.querySelector(".tdnews .tdtag.brk"), null, { timeout: 15000 }).catch(() => {});
ok((await look()).every((x) => !x.brk), "a file over 3 hours old marks nothing");

await p.goto("about:blank"); await ready("#ww/timeline");
g = await look();
ok(g[0] && /harbour/.test(g[0].t) && !!g[0].brk, `it leads World too (${g[0] ? g[0].t : "no stories"})`);
const sx = await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth; });
ok(sx <= 1, `nothing scrolls sideways on a phone (${sx} px)`);
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
