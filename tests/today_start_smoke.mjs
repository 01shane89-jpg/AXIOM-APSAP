// Headless check of the start screen (owner 2026-12-19: "have Axiom open to the today page- but make sure the go to map button is
// very visible"; assets/osap-start.js, assets/osap-today.js): a fresh open lands on Today with no offer card; the Go to map button
// is the first button in Today's header, larger than the others, in its own bright blue; once it scrolls out of sight the same
// button floats at the foot of the screen (and goes again at the top, and when Today closes);
// on a phone it leads the row under the title, wider than My alerts beside it (owner 2026-12-27); a tap on it shows the map; a person who chose Map as the start screen lands on
// the map (also when it was saved as a bare word). The page throws nothing. External hosts are blocked.
// Run from the repo root: node tests/today_start_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const OUT = process.env.SHOT_DIR || "";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

async function launch(opts, ls = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript({ content: "try{if(!localStorage.getItem('t-seeded')){localStorage.setItem('t-seeded','1');var L=" + JSON.stringify(ls) + ";for(var k in L)localStorage.setItem(k,JSON.stringify(L[k]))}}catch(e){}" });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP, null, { timeout: 60000 });
  await p.waitForTimeout(2500);
  return { ctx, p, errors };
}
const st = (p) => p.evaluate(() => {
  const T = document.getElementById("today"), g = T && T.querySelector('#td-head [data-go="map"]'), r = g && g.getBoundingClientRect();
  const btns = T ? [...T.querySelectorAll("#td-head button")].filter((b) => b.getBoundingClientRect().height > 0 && !b.closest(".ohw")) : [];
  const others = btns.filter((b) => b !== g).map((b) => b.getBoundingClientRect().height);
  const sel = T && T.querySelector("#td-head .tdcc"), sr = sel && sel.getBoundingClientRect();
  const f = document.getElementById("td-gofloat"), fr = f && !f.hidden ? f.getBoundingClientRect() : null;
  return { float: fr && { l: fr.left, r: fr.right, t: fr.top, b: fr.bottom, h: fr.height }, floatText: f ? f.textContent.replace(/\s+/g, " ").trim() : "", today: !!(T && !T.hidden), offer: !!document.getElementById("tdoffer"), text: g ? g.innerText.replace(/\s+/g, " ").trim() : "", name: g ? g.textContent.replace(/\s+/g, " ").trim() : "",
    first: !!g && btns[0] === g, r: r && { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }, maxOther: Math.max(0, ...others),
    bg: g ? getComputedStyle(g).backgroundColor : "", fs: g ? parseFloat(getComputedStyle(g).fontSize) : 0, selTop: sr ? sr.top : null, w: innerWidth, h: innerHeight };
});

// 1. a new computer: Today, the big blue Go to map first in the header, and it stays on screen when Today scrolls
{
  const { ctx, p, errors } = await launch({ viewport: { width: 1366, height: 800 } }, { "osap-setup": "done" });
  const s = await st(p);
  ok(s.today && !s.offer, "a fresh open lands on Today, with no offer card");
  ok(/^Go to map/.test(s.text), "the button reads Go to map: " + s.text);
  ok(s.first, "Go to map is the first button in Today's header");
  ok(s.r && s.r.h >= 48 && s.r.h > s.maxOther && s.fs >= 17, "Go to map is taller than every other header button and its text is 17 px or more " + JSON.stringify({ h: s.r && s.r.h, other: s.maxOther, fs: s.fs }));
  ok(s.bg === "rgb(11, 87, 208)", "Go to map has its own bright blue " + s.bg);
  ok(s.r && s.r.t >= 0 && s.r.b <= s.h && s.r.l >= 0 && s.r.r <= s.w, "Go to map is on screen " + JSON.stringify(s.r));
  if (OUT) await p.screenshot({ path: OUT + "/today-desktop.png" });
  ok(!s.float, "at the top of Today no floating copy shows");
  await p.click('#td-head [data-go="map"]'); await p.waitForTimeout(600);
  const s3 = await st(p);
  const mapUp = () => p.evaluate(() => { const m = document.getElementById("map"); return !!m && m.getBoundingClientRect().height > 100; });
  ok(!s3.today && !s3.float && await mapUp(), "a tap on Go to map shows the map, with no floating copy left over");
  await p.evaluate(() => window.OSAP_TODAY.show()); await p.waitForTimeout(400);
  await p.evaluate(() => { document.getElementById("today").scrollTop = 1500; }); await p.waitForTimeout(300);
  const s2 = await st(p);
  ok(s2.float && s2.float.t >= 0 && s2.float.b <= s2.h && s2.float.h >= 48 && /Go to map/.test(s2.floatText), "after Today scrolls, Go to map floats at the foot of the screen " + JSON.stringify(s2.float));
  if (OUT) await p.screenshot({ path: OUT + "/today-desktop-scrolled.png" });
  await p.evaluate(() => { document.getElementById("today").scrollTop = 0; }); await p.waitForTimeout(300);
  ok(!(await st(p)).float, "back at the top the floating copy goes");
  await p.evaluate(() => { document.getElementById("today").scrollTop = 1500; }); await p.waitForTimeout(300);
  await p.click("#td-gofloat"); await p.waitForTimeout(600);
  const s4 = await st(p);
  ok(!s4.today && !s4.float && await mapUp(), "a tap on the floating Go to map shows the map");
  ok(errors.length === 0, "no page errors " + errors.join(" | "));
  await ctx.close();
}
// 2. a phone: Go to map and My alerts fill the row under the title, above the country; Go to map is the wider one
{
  const { ctx, p, errors } = await launch({ ...devices["Pixel 7"] }, { "osap-setup": "done" });
  const s = await st(p);
  ok(s.today && !s.offer, "phone: a fresh open lands on Today");
  const mine = await p.evaluate(() => { const r = document.querySelector("#td-head .tdmine").getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width }; });
  ok(s.r && s.r.w >= s.w * 0.5 && s.r.w > mine.w * 1.2 && mine.r - s.r.l >= s.w * 0.9 && mine.l >= s.r.r && s.r.h >= 48, "phone: Go to map leads its row, wider than My alerts, and is 48 px tall " + JSON.stringify([s.r, mine]));
  ok(s.r && s.selTop != null && s.r.b <= s.selTop + 1, "phone: Go to map sits above the country " + JSON.stringify({ b: s.r && s.r.b, sel: s.selTop }));
  ok(s.r && s.r.r <= s.w && (await p.evaluate(() => document.getElementById("today").scrollWidth <= innerWidth)), "phone: nothing runs off the side");
  if (OUT) await p.screenshot({ path: OUT + "/today-phone.png" });
  await p.evaluate(() => { document.getElementById("today").scrollTop = 2000; }); await p.waitForTimeout(300);
  const s2 = await st(p);
  const help = await p.evaluate(() => { const h = [...document.querySelectorAll("button,a")].find((b) => /^\s*\?\s*Help\s*$/.test(b.textContent) && b.getBoundingClientRect().height > 0); const r = h && h.getBoundingClientRect(); return r && { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
  ok(s2.float && s2.float.l >= 0 && s2.float.r <= s2.w && s2.float.b <= s2.h, "phone: after scrolling, Go to map floats inside the screen " + JSON.stringify(s2.float));
  ok(!help || !s2.float || help.r <= s2.float.l || help.l >= s2.float.r || help.b <= s2.float.t || help.t >= s2.float.b, "phone: the floating button does not cover Help " + JSON.stringify({ help, f: s2.float }));
  if (OUT) await p.screenshot({ path: OUT + "/today-phone-scrolled.png" });
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 3. Map chosen as the start screen (Today's footer): the map, no Today, no card
{
  const { ctx, p, errors } = await launch({ viewport: { width: 1366, height: 800 } }, { "osap-setup": "done", "osap-home": "map" });
  const s = await st(p);
  ok(!s.today && !s.offer, "Map as the start screen lands on the map, with no card");
  ok(errors.length === 0, "map start: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 4. a bare map (older settings and scripts wrote it without JSON) still counts as the Map start screen
{
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1366, height: 800 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-setup", JSON.stringify("done")); localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP, null, { timeout: 60000 }); await p.waitForTimeout(2500);
  ok(!(await st(p)).today && errors.length === 0, "a bare map saved as the start screen also lands on the map " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
