// Headless check of type-to-find on the Today screen's country drop-down (assets/osap-cpick.js attach(), drawn by
// assets/osap-today.js; owner 2026-12-18: "the coutry drop down on the today page needs a type it in box like on the map page").
// Today opens (osap-home "today"); its drop-down #td-cc is hidden and a button naming the open country stands in its place; a
// tap opens a search over Today (full screen on a phone, a drop-down under the button on a wider screen) with the cursor in the
// box; typing narrows the list ("jap", "burma", "uk"); Escape closes it and leaves Today open on the same country; Enter or a
// tap opens the pick, and Today comes back on that country with the button naming it. The map header's picker still works.
// External hosts are blocked. Run from the repo root: node tests/today_cpick_smoke.mjs   (BROWSER=webkit runs it in Safari's engine)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, webkit } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const WK = process.env.BROWSER === "webkit";
const browser = WK ? await webkit.launch() : await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

async function ready(p) {
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_CPICK && window.TSAP, null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.getElementById("td-cpick"), null, { timeout: 30000 });
  await p.waitForTimeout(500);
}
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#timeline", { waitUntil: "domcontentloaded" });
  await ready(p);
  return { ctx, p, errors };
}
const names = (p) => p.$$eval("#tdcpk-list li[data-k] .cpk-nm", (els) => els.map((e) => e.textContent.replace(/^[^\p{L}]+/u, "").trim()));
const vis = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);
/* the panel is on top of Today: the point at its search box belongs to the panel */
const onTop = (p) => p.evaluate(() => { const q = document.getElementById("tdcpk-q"), r = q.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && document.getElementById("tdcpk-pan").contains(e); });
async function typeIn(p, text) { await p.fill("#tdcpk-q", ""); await p.type("#tdcpk-q", text); await p.waitForTimeout(80); }
const sel = (p) => p.evaluate(() => document.getElementById("td-cc").value);
const label = (p) => p.evaluate(() => document.querySelector("#td-cpick .cpk-l").textContent);

/* ---------- phone ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: !WK, hasTouch: true });
  ok(!(await vis(p, "#td-cc")) && (await vis(p, "#td-cpick")), "phone: Today's drop-down is hidden and the search button is shown in its place");
  const cc0 = await sel(p), name0 = await p.evaluate(() => { const s = document.getElementById("td-cc"); return s.options[s.selectedIndex].textContent; });
  ok((await label(p)) === name0, `phone: the button names the open country ("${await label(p)}")`);
  const g = await p.evaluate(() => { const b = document.getElementById("td-cpick").getBoundingClientRect(), t = document.getElementById("today"); return { sx: t.scrollWidth - t.clientWidth, l: b.left, r: b.right, h: b.height }; });
  ok(g.sx <= 0 && g.l >= 0 && g.r <= 390 && g.h >= 40, `phone: the button fits Today's header and is a full-size tap target (${Math.round(g.l)}..${Math.round(g.r)}, ${Math.round(g.h)} px, overflow ${g.sx})`);
  await p.tap("#td-cpick"); await p.waitForTimeout(250);
  ok(await vis(p, "#tdcpk-pan"), "phone: a tap opens the search");
  /* Today opens while the app is still loading, so its header can change (the plan chip arriving) just after the tap: the
     search stays open and Today's header is drawn again once it closes */
  await p.evaluate(() => { document.getElementById("td-head").setAttribute("data-h", "changed"); window.OSAP_TODAY.refresh(); }); await p.waitForTimeout(300);
  ok(await vis(p, "#tdcpk-pan"), "phone: a header change while the search is open leaves it open");
  ok(await onTop(p), "phone: the search sits on top of Today");
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === "tdcpk-q"), "phone: the cursor is in the search box at once");
  const pr = await p.evaluate(() => { const r = document.getElementById("tdcpk-pan").getBoundingClientRect(); return [r.left, r.top, r.width, r.height, innerWidth, innerHeight]; });
  ok(pr[0] === 0 && pr[1] === 0 && Math.abs(pr[2] - pr[4]) <= 1 && Math.abs(pr[3] - pr[5]) <= 1, `phone: the search fills the screen (${pr.map(Math.round).join(",")})`);
  const all = await names(p);
  ok(all.length > 150, `phone: with nothing typed every country is listed (${all.length})`);
  for (const [q, want] of [["jap", "Japan"], ["burma", "Myanmar"], ["uk", "United Kingdom"]]) {
    await typeIn(p, q); const n = await names(p);
    ok(n[0] === want, `phone: "${q}" lists ${want} first (${n.slice(0, 3).join(", ")})`);
  }
  await typeIn(p, "zzqx");
  ok(/No country matches/.test(await p.textContent("#tdcpk-list")), "phone: a name that matches nothing says so");
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok(!(await vis(p, "#tdcpk-pan")) && (await p.evaluate(() => window.OSAP_TODAY.isOpen())) && (await sel(p)) === cc0, "phone: Escape closes the search and Today stays open on the same country");
  await p.tap("#td-cpick"); await p.waitForTimeout(200);
  await typeIn(p, "jap");
  await Promise.all([p.waitForEvent("load", { timeout: 60000 }), p.tap("#tdcpk-list li[data-k='0']")]);
  await ready(p);
  ok((await sel(p)) === "jp" && /Japan/.test(await label(p)), `phone: tapping Japan opens Today on Japan (button "${await label(p)}")`);
  ok(errors.length === 0, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
/* ---------- desktop ---------- */
{
  const { ctx, p, errors } = await open({ viewport: { width: 1440, height: 900 } });
  ok(await vis(p, "#td-cpick") && !(await vis(p, "#td-cc")), "desktop: the search button is in Today's header");
  const cc0 = await sel(p);
  /* Today's header changing between the press and the release (it does while the app loads) must not lose the click: the button
     stays until the release, and the header is drawn again after the search closes */
  const at = await p.locator("#td-cpick").boundingBox();
  await p.mouse.move(at.x + at.width / 2, at.y + at.height / 2); await p.mouse.down();
  await p.evaluate(() => { document.getElementById("td-head").setAttribute("data-h", "changed"); window.OSAP_TODAY.refresh(); }); await p.waitForTimeout(300);
  await p.mouse.up(); await p.waitForTimeout(200);
  ok(await vis(p, "#tdcpk-pan"), "desktop: a header change in the middle of a click still opens the search");
  await p.keyboard.press("Escape");
  ok(await p.waitForFunction(() => document.getElementById("td-head").getAttribute("data-h") !== "changed", null, { timeout: 5000 }).then(() => true, () => false), "desktop: the header is drawn again afterwards");
  await p.click("#td-cpick"); await p.waitForTimeout(200);
  const r = await p.evaluate(() => { const b = document.getElementById("td-cpick").getBoundingClientRect(), q = document.getElementById("tdcpk-pan").getBoundingClientRect(); return { bb: b.bottom, pt: q.top, w: q.width, h: q.height }; });
  ok(r.pt >= r.bb && r.pt - r.bb < 12 && r.w < 800, `desktop: the search drops down under the button (${Math.round(r.pt)} under ${Math.round(r.bb)}, ${Math.round(r.w)}x${Math.round(r.h)})`);
  ok(await onTop(p), "desktop: the search sits on top of Today");
  await p.keyboard.type("fra"); await p.waitForTimeout(80);
  ok((await names(p))[0] === "France", "desktop: typing goes straight into the box and \"fra\" lists France first");
  /* the title in Today's header, which does nothing when pressed: since Today put news first (2026-12-19), the bottom right corner holds Warnings rows,
     and a click there opens a report and leaves Today */
  await p.click("#td-head .tdbrand b"); await p.waitForTimeout(200);
  ok(!(await vis(p, "#tdcpk-pan")) && (await sel(p)) === cc0, "desktop: a click outside closes it and changes nothing");
  await p.click("#td-cpick"); await p.waitForTimeout(150);
  await p.keyboard.type("vietn");
  await Promise.all([p.waitForEvent("load", { timeout: 60000 }), p.keyboard.press("Enter")]);
  await ready(p);
  ok((await sel(p)) === "vn" && /Vietnam/.test(await label(p)), `desktop: Enter on "vietn" opens Today on Vietnam (button "${await label(p)}")`);
  ok(await p.evaluate(() => document.querySelectorAll(".tdcpk-pan").length === 1), "desktop: one Today search panel on the page");
  /* Today draws its header again: the new drop-down gets its own button and the old panel goes */
  await p.evaluate(() => { const h = document.getElementById("td-head"); h.removeAttribute("data-h"); window.OSAP_TODAY.hide(); window.OSAP_TODAY.show(); });
  await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelectorAll(".tdcpk-pan").length === 1 && document.querySelectorAll("#td-cpick").length === 1), "desktop: after Today redraws there is still one button and one panel");
  ok(await p.evaluate(() => document.getElementById("ph-cpick") && document.getElementById("cpk-pan")), "desktop: the map header's picker is still there");
  ok(errors.length === 0, "desktop: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
