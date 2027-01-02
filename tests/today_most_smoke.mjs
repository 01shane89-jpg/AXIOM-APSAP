// Headless check that a country's most reported stories are in Today's Top stories on every plan (owner 2027-01-01; assets/osap-today.js
// withMost, tools/world_lib.mjs mostReported). Planted in the country's news file ("most"): stories whose headlines hold none of the page's
// topic words and none of whose reports is on the page. The first three about the country are listed, by outlets, once each; one about
// another country and a fourth are not; New Mexico counts as the United States; a day-old file adds nothing. Story coverage's file never
// comes, as on the Free plan. On a phone, no sideways scroll, no page errors. External hosts are blocked.
// Run from the repo root: node tests/today_most_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd(), iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const most = (t, n, x = {}) => ({ t, u: "https://most.test/" + n, s: "Outlet " + n, mt: 0, st: 0, n, d: iso(Date.now() - 2 * 36e5), o: ["Outlet " + n, "Second", "Third"], l: ["https://most.test/" + n, "https://most.test/b" + n], ...x });
const planted = [most("Planted: New Mexico commission publishes its findings on a ranch", 900), most("Planted: Peru names a new poet laureate", 890), most("Planted: United States archive opens its doors", 880, { mt: 1 }),
  most("Planted: Americans weigh a new calendar", 870), most("Planted: a fourth United States story", 860)];
let asof = iso(Date.now()).replace("T", " ") + "Z";
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path === "data/live/stories/us.js" || path === "data/live/breaking.js") { res.writeHead(404); res.end(); return; }
  try {
    let body = await readFile(join(root, path));
    if (path === "data/live/news/us.js") { const t = body.toString("utf8"), j = JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;$/, "")); body = "window.ASAP_NEWS=" + JSON.stringify({ ...j, asof, most: planted }) + ";"; }
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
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
const look = () => p.evaluate(() => [...document.querySelectorAll(".tdnews .tdst")].map((a) => ({ t: a.querySelector(".tdsth").textContent, sub: (a.querySelector(".tdsub") || {}).textContent || "", mt: !!a.querySelector(".tdtag.mt") })));
const open = async () => {
  await p.goto("about:blank"); await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP && window.OSAP_EVENTS, null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst").length >= 3, null, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(800);
};
await open();
let g = await look(), P = g.filter((x) => /^Planted/.test(x.t));
ok(P.map((x) => x.t).join("|") === [planted[0].t, planted[2].t, planted[3].t].join("|"), `the three most reported stories about the country are listed, most outlets first (${P.map((x) => x.t.slice(9, 40)).join(" | ")})`);
ok(g[0].t === planted[0].t, "the most reported one leads, and New Mexico counts as the United States");
ok(/900 sources/.test(g[0].sub) && /Outlet 900, Second, Third/.test(g[0].sub), `it says how many outlets and names the first ("${g[0].sub.slice(0, 60)}")`);
ok(P[1].mt && !P[0].mt, "a machine-translated headline says so");
ok(g.length > P.length && g.length <= 9, `the page's own stories fill the rest, nine at most (${g.length})`);
const sx = await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth; });
ok(sx <= 1, `nothing scrolls sideways on a phone (${sx} px)`);
// a story the page already lists is not listed twice
const real = await p.evaluate(() => { const a = [...document.querySelectorAll(".tdnews .tdst")].find((x) => !/^Planted/.test(x.querySelector(".tdsth").textContent) && x.querySelector("a.tdsrcl")), u = a.querySelector("a.tdsrcl").getAttribute("href"), t = a.querySelector(".tdsth").textContent;
  window.ASAP_NEWS.most = [{ t: "United States: " + t, u, s: "X", n: 950, d: new Date(Date.now() - 6e5).toISOString().slice(0, 16), o: ["X"], l: [u] }]; window.OSAP_TODAY.hide(); window.OSAP_TODAY.show(); return t; });
await p.waitForFunction(() => !/Planted/.test((document.querySelector(".tdnews") || {}).textContent || "Planted") && document.querySelector(".tdnews .tdst"), null, { timeout: 15000 }).catch(() => {});
g = await look();
ok(g[0] && g[0].t.replace(/^United States: /, "") === real && g.filter((x) => x.t.replace(/^United States: /, "") === real).length === 1, `a story already on the page is listed once, and leads (${g[0] && g[0].t.slice(0, 50)})`);
asof = iso(Date.now() - 30 * 36e5).replace("T", " ") + "Z";
await open();
ok(!(await look()).some((x) => /^Planted/.test(x.t)), "a news file over a day old adds none");
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
