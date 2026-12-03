// Headless check that the desktop map header (assets/osap-tidy.js) sits on one row on laptop screens: at 1280, 1366 and
// 1440 px every visible header item (title, period, Reports, Settings, country picker, Pin) shares one row, the header is
// one row tall, nothing overlaps and nothing scrolls sideways. Below 1600 px the Light/Gray/Dark buttons are not in the
// header but still work from Settings > Display; at 1920 px they are back in the header. On a 390 px phone the country
// picker still fills its own row. The page throws nothing. External hosts are blocked.
// Run from the repo root: node tests/header_row_smoke.mjs   (needs playwright and Chromium)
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

async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-today", "0"); localStorage.setItem("tfw-theme", "light"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && document.documentElement.classList.contains("tidy") && document.getElementById("tidy-set") && document.getElementById("mycc-hdr"), null, { timeout: 60000 });
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); });
  await p.waitForTimeout(500);
  return { p, ctx, errors };
}
const geom = () => {
  const h = document.querySelector("header"), hr = h.getBoundingClientRect(), items = [];
  for (const c of h.children) {
    const r = c.getBoundingClientRect(); if (getComputedStyle(c).display === "none" || r.width === 0 || r.height === 0) continue;
    items.push({ id: c.id || c.className, l: r.left, r: r.right, t: r.top, b: r.bottom, mid: (r.top + r.bottom) / 2 });
  }
  const th = document.querySelector("header > #theme-seg");
  return { hh: hr.height, items, theme: !!th && getComputedStyle(th).display !== "none", sx: document.documentElement.scrollWidth - document.documentElement.clientWidth };
};

for (const w of [1280, 1366, 1440]) {
  const { p, ctx, errors } = await open({ viewport: { width: w, height: 800 } });
  const g = await p.evaluate(geom);
  const mids = g.items.map((i) => i.mid), spread = Math.max(...mids) - Math.min(...mids);
  ok(spread < 12, `${w} px: every header item on one row (${g.items.map((i) => i.id).join(", ")}; centres within ${Math.round(spread)} px)`);
  ok(g.hh < 70, `${w} px: header is one row tall (${Math.round(g.hh)} px)`);
  const s = [...g.items].sort((a, b) => a.l - b.l); let lap = "";
  for (let i = 1; i < s.length; i++) for (let j = 0; j < i; j++)
    if (s[i].l < s[j].r - 1 && s[i].t < s[j].b - 1 && s[j].t < s[i].b - 1) lap += s[j].id + "/" + s[i].id + " ";
  ok(!lap, `${w} px: no header items overlap` + (lap ? ": " + lap : ""));
  ok(["phone-nav", "mycc-hdr", "tidy-set"].every((id) => g.items.some((i) => i.id === id || String(i.id).startsWith(id))), `${w} px: country picker, Pin and Settings are shown`);
  ok(g.sx <= 0, `${w} px: nothing scrolls sideways`);
  // a late feed puts its name on the data badge ("· Conflict tabs late", assets/osap-health.js .ohx). On a laptop that name
  // wrapped the header to two rows (main 3 Dec, 1280 px); the header copy now leaves it to the badge's pop-up below 1600 px
  const late = await p.evaluate((fn) => { const b = document.querySelector("#osap-health .ohb"); if (!b) return null;
    const x = document.createElement("span"); x.className = "ohx"; x.textContent = "· Fresh News (Cambodia) and 2 key feeds late"; b.appendChild(x);
    const g = (new Function("return " + fn))()(); x.remove(); return g; }, geom.toString());
  if (late) {
    const lm = late.items.map((i) => i.mid);
    ok(Math.max(...lm) - Math.min(...lm) < 12 && late.hh < 70, `${w} px: a late feed's name on the data badge keeps the header on one row (${Math.round(late.hh)} px)`);
  }
  if (w === 1440) {
    ok(!g.theme, "1440 px: the map color buttons are not in the header");
    await p.click("#tidy-set");
    await p.waitForSelector("#tidy-pop #theme-seg button[data-theme-set=dark]", { state: "visible", timeout: 5000 });
    await p.click("#tidy-pop #theme-seg button[data-theme-set=dark]");
    ok(await p.evaluate(() => document.documentElement.getAttribute("data-map") === "dark"), "1440 px: Settings > Display > Dark switches the map colors");
    await p.keyboard.press("Escape"); await p.mouse.click(300, 400); await p.waitForTimeout(300);
    ok(await p.evaluate(() => !!document.querySelector("header > #theme-seg") || !!document.querySelector("#theme-seg")), "1440 px: the color buttons are still in the page after Settings closes");
  }
  ok(errors.length === 0, `${w} px: no page errors` + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  const { p, ctx, errors } = await open({ viewport: { width: 1920, height: 900 } });
  const g = await p.evaluate(geom);
  ok(g.theme, "1920 px: the map color buttons are in the header");
  ok(g.hh < 70, `1920 px: header is one row tall (${Math.round(g.hh)} px)`);
  ok(errors.length === 0, "1920 px: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  const { p, ctx, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const r = await p.evaluate(() => { const n = document.getElementById("phone-nav").getBoundingClientRect(); return { w: n.width, sx: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
  ok(r.w > 340, `390 px phone: the country picker fills its row (${Math.round(r.w)} px)`);
  ok(r.sx <= 0, "390 px phone: nothing scrolls sideways");
  ok(errors.length === 0, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
