// Headless check of the help chat (assets/osap-help.js; owner 2026-12-13 "place the chatbox on the bottom right in the desk top
// view"; 2027-01-01 "the help buton is covering text"): on a desktop it is a ? in the top row of the screen in view (map
// header, Today, an open report, the full-screen map's strip), covering nothing; it opens the panel at the bottom right, asks the server and shows the answer
// with its buttons; an answer's text is shown as text, never as markup; "Take me to" rings the toolbar button without pressing it;
// "Read in the guide" opens that guide section; the buttons change no saved data and no setting; minimize returns to the button
// and Esc minimizes; it moves into the layout's slot (#osap-help-slot) when there is one; with no server it offers the User
// guide; on a phone the ? button sits in the list sheet's bar at every sheet height, covering no list row (beside the toolbar's
// foot when the map is full screen), and opens a sheet.
// The page throws nothing. External hosts are blocked.
// Run from the repo root: node tests/help_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp" };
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

const ANSWER = { answered: true, mode: "ai", label: "AI generated", plan: "full",
  text: "Tap Measure, then tap points on the map. <img src=x onerror=window.__pwned=1>",
  buttons: [{ k: "tool", id: "Measure", label: "Take me to Measure" }, { k: "guide", id: "measure", label: "Guide: Measure" }, { k: "evil", id: "x", label: "Delete everything" }, { k: "tool", id: "No such tool", label: "Take me to No such tool" }, { k: "walk", id: "nowalk", label: "Show me how: nothing" }] };

async function device(opts, api = true) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1600, height: 900 }, ...opts });
  /* the map start screen (Today's footer): this test works on the map, and the app opens on Today since 2026-12-19 */
  await ctx.addInitScript(() => { try { if (!localStorage.getItem("osap-home")) localStorage.setItem("osap-home", JSON.stringify("map")); } catch (e) {} });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const asked = [];
  if (api) await ctx.route(/\/api\/osap-help$/, async (r) => { asked.push(r.request().postDataJSON()); await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ANSWER) }); });
  const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(base + "index.html");
  await pg.waitForFunction(() => window.OSAP_HELP && document.getElementById("helpchat"), null, { timeout: 30000 });
  await pg.waitForTimeout(1500);
  return { ctx, pg, errs, asked };
}
const rect = (pg, sel) => pg.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, sel);
const overlap = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
// saved work and settings: everything in localStorage except the panel's own minimized flag and the tips' seen/progress record
const saved = (pg) => pg.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== "osap-help-min" && !/tips/i.test(k)) o[k] = localStorage.getItem(k); } return JSON.stringify(o); });

/* ---------- desktop ---------- */
{
  const { ctx, pg, errs, asked } = await device({});
  const topq = () => pg.evaluate(() => { const b = document.getElementById("hc-topq"); if (!b || !b.getClientRects().length) return null;
    const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const lap = [...b.parentNode.children].filter((x) => { if (x === b || getComputedStyle(x).position === "absolute") return false; const q = x.getBoundingClientRect(); return q.width && q.height && q.left < r.right - 1 && r.left < q.right - 1 && q.top < r.bottom - 1 && r.top < q.bottom - 1; }).map((x) => x.id || x.className);
    return { host: b.parentNode.id || b.parentNode.className || b.parentNode.tagName, hit: !!e && !!e.closest("#hc-topq"), lap: lap.join(), inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, n: document.querySelectorAll("#hc-topq").length }; });
  const clear = async (host, what) => { const q = await topq(); ok(q && host.test(q.host) && q.hit && q.inside && !q.lap && q.n === 1 && !(await pg.isVisible("#helpchat .hc-fab")), `desktop, ${what}: one ? in the top row, over nothing, no floating Help button ${JSON.stringify(q)}`); };
  for (const w of [1024, 1280, 1366, 1600]) { await pg.setViewportSize({ width: w, height: 900 }); await pg.waitForTimeout(250); await clear(/HEADER|hdr|top/i, `map at ${w} px`); }
  await pg.evaluate(() => document.getElementById("fs-btn").click()); await pg.waitForTimeout(400);
  await clear(/^atk-bar$/, "full-screen map");
  await pg.evaluate(() => document.getElementById("fs-btn").click());
  await pg.evaluate(() => window.OSAP_TODAY.show()); await pg.waitForTimeout(600);
  for (const w of [1024, 1280, 1600]) { await pg.setViewportSize({ width: w, height: 900 }); await pg.waitForTimeout(250); await clear(/tdtop/, `Today at ${w} px`); }
  await pg.evaluate(() => window.OSAP_TODAY.hide());
  await pg.click("#tidy-rep"); await pg.click("#tidy-pop button >> text=/country/i >> nth=0");
  await pg.waitForFunction(() => document.documentElement.classList.contains("briefing") && document.querySelector("#brief .bbar #hc-topq"), null, { timeout: 15000 }).catch(() => {});
  await pg.waitForTimeout(800); await clear(/bbar/, "an open report");
  await pg.click("#brief .bbar button >> text=Close"); await pg.waitForTimeout(400);
  await clear(/HEADER|hdr|top/i, "back on the map after the report");
  ok(!(await pg.isVisible("#helpchat .hc-panel")), "desktop: starts as the button, the map stays clear");
  if (OUT) await pg.screenshot({ path: OUT + "/help-desk-closed.png" });
  const before = await saved(pg);
  await pg.click("#hc-topq");
  ok(await pg.isVisible("#helpchat .hc-panel") && (await pg.evaluate(() => document.activeElement && document.activeElement.id)) === "hc-in", "desktop: opens the panel with the question box focused");
  ok(!(await pg.$("#helpchat .hc-chip")) && (await pg.textContent("#helpchat .hc-intro p")).trim() === "Ask how to find or use anything in OSAP.", "clean: one short line, no extra words (owner 13 Dec)");
  await pg.fill("#hc-in", "How do I measure a distance?");
  await pg.press("#hc-in", "Enter");
  await pg.waitForSelector("#helpchat .hc-b", { timeout: 5000 });
  ok(asked.length === 1 && asked[0].q === "How do I measure a distance?" && Object.keys(asked[0]).join() === "q", "only the question is sent");
  const ans = await pg.textContent("#helpchat .hc-a:last-child");
  ok(/Tap Measure/.test(ans) && /<img src=x/.test(ans) && !(await pg.evaluate(() => window.__pwned)) && !(await pg.$("#helpchat .hc-a img")), "the answer is shown as text, never as markup");
  ok(/AI generated/.test(ans), "the answer carries its AI label");
  const labels = await pg.$$eval("#helpchat .hc-b", (b) => b.map((x) => x.textContent));
  ok(labels.join("|") === "Take me to Measure|Guide: Measure", "only buttons that work here are shown (unknown kind, missing tool, missing walk dropped)");
  if (OUT) await pg.screenshot({ path: OUT + "/help-desk-answer.png" });
  const pressedBefore = await pg.evaluate(() => [...document.querySelectorAll('#atk-tools [aria-pressed="true"]')].map((b) => b.getAttribute("aria-label")).join());
  await pg.click("#helpchat .hc-b >> text=Take me to Measure");
  await pg.waitForTimeout(500);
  ok(await pg.isVisible("#tipspot") || await pg.isVisible("#tipcall"), "Take me to rings the toolbar button");
  ok(await pg.evaluate(() => [...document.querySelectorAll('#atk-tools [aria-pressed="true"]')].map((b) => b.getAttribute("aria-label")).join()) === pressedBefore, "Take me to does not press the tool");
  await pg.evaluate(() => window.OSAP_TIPS && window.OSAP_TIPS.close());
  await pg.click("#helpchat .hc-b >> text=Guide: Measure");
  await pg.waitForTimeout(400);
  ok(await pg.evaluate(() => window.OSAP_GUIDE.isOpen()), "Read in the guide opens the guide");
  ok(await pg.evaluate(() => { const s = document.querySelector('[data-gsec="measure"]'), b = document.querySelector("#guidedlg .gbody"); return s && Math.abs(s.offsetTop - b.offsetTop - b.scrollTop) < 40; }), "at the Measure section");
  await pg.evaluate(() => window.OSAP_GUIDE.close());
  ok((await saved(pg)) === before, "no saved data or setting changed by asking or by the buttons");
  await pg.click("#helpchat .hc-min");
  ok(!(await pg.isVisible("#helpchat .hc-panel")) && await pg.isVisible("#hc-topq") && !(await pg.isVisible("#helpchat .hc-fab")), "minimize returns to the ? in the top row");
  await pg.click("#hc-topq"); await pg.keyboard.press("Escape");
  ok(!(await pg.isVisible("#helpchat .hc-panel")), "Esc minimizes");
  // the layout's slot under the info box
  await pg.evaluate(() => { const s = document.createElement("div"); s.id = "osap-help-slot"; s.style.cssText = "position:fixed;right:0;bottom:0;width:360px;height:420px"; document.body.appendChild(s); });
  await pg.waitForTimeout(300);
  ok(await pg.evaluate(() => document.getElementById("helpchat").parentElement.id === "osap-help-slot"), "moves into the layout's slot when it appears");
  ok(errs.length === 0, "desktop: no page errors" + (errs.length ? ": " + errs.join(" | ") : ""));
  await ctx.close();
}

/* ---------- no server (GitHub Pages copy) ---------- */
{
  const { ctx, pg, errs } = await device({}, false);
  await pg.evaluate(() => window.OSAP_HELP.ask("How do I measure a distance?"));
  await pg.waitForSelector("#helpchat .hc-b", { timeout: 5000 });
  ok(/Open the User guide/.test(await pg.textContent("#helpchat .hc-a:last-child")), "no server: offers the User guide");
  ok(errs.length === 0, "no server: no page errors");
  await ctx.close();
}

/* ---------- phone ---------- */
// owner 2026-12-17 ("the help button is infront of the pannel"): the floating ? lay over the Timeline and Reports cards when
// the list sheet was pulled up. Now it sits in the sheet's bar, so at every sheet height it is inside the bar and over no list
// row; with no bar on screen (full-screen map) it floats beside the toolbar's foot as before.
{
  const { ctx, pg, errs } = await device({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  ok(!(await pg.isVisible("#helpchat .hc-fab")), "phone: no floating ? while the sheet bar is on screen");
  const tools = await rect(pg, "#atk-tools"), legend = await rect(pg, ".lgctl");
  for (const st of ["bar", "half", "full"]) {
    if (st !== "bar") { await pg.tap("#rail-handle .grab"); await pg.waitForTimeout(500); }
    const sheet = await pg.evaluate(() => document.documentElement.getAttribute("data-sheet"));
    const q = await rect(pg, "#hc-barq"), bar = await rect(pg, "#rail-handle");
    const rows = await pg.evaluate(() => [...document.querySelectorAll(".rail .tlrow, .rail tr[data-id], .rail ol.cfl>li")].map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }).filter((r) => r.b > r.t));
    ok(sheet === st, "phone: sheet is at " + st + " (" + sheet + ")");
    ok(q && q.w >= 44 && q.h >= 44, "phone " + st + ": the ? in the sheet bar is at least 44 px");
    ok(q && bar && q.t >= bar.t - 1 && q.b <= bar.b + 1 && q.l >= 0 && q.r <= 390, "phone " + st + ": the ? is inside the sheet bar, on screen");
    ok(q && !rows.some((r) => overlap(q, r)), "phone " + st + ": the ? covers no list row (" + rows.length + " rows)");
    // the map's toolbar and Legend sit under the sheet once it is pulled up; at bar height they are on screen beside it
    if (st === "bar") ok(q && !overlap(q, tools) && !overlap(q, legend), "phone bar: it covers neither the toolbar nor the Legend");
    const hit = q && await pg.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && !!e.closest("#hc-barq"); }, [q.l + q.w / 2, q.t + q.h / 2]);
    ok(hit, "phone " + st + ": nothing lies on top of the ?");
    if (OUT) await pg.screenshot({ path: OUT + "/help-phone-" + st + ".png" });
  }
  const before = await pg.evaluate(() => document.documentElement.getAttribute("data-sheet"));
  await pg.tap("#hc-barq");
  const panel = await rect(pg, "#helpchat .hc-panel");
  ok(panel && panel.w >= 389 && Math.abs(panel.b - 844) < 2, "phone: the ? opens help as a sheet across the bottom");
  ok(await pg.evaluate(() => document.documentElement.getAttribute("data-sheet")) === before, "phone: tapping the ? does not move the list sheet");
  ok(await pg.getAttribute("#hc-barq", "aria-expanded") === "true", "phone: the ? says help is open");
  if (OUT) await pg.screenshot({ path: OUT + "/help-phone-open.png" });
  await pg.tap("#helpchat .hc-min");
  ok(!(await pg.isVisible("#helpchat .hc-panel")) && await pg.isVisible("#hc-barq"), "phone: minimize goes back to the ? in the bar");
  // full-screen map: no sheet bar, so the ? floats beside the toolbar's foot
  await pg.evaluate(() => document.documentElement.classList.add("mapfull"));
  await pg.waitForTimeout(300);
  const fab = await rect(pg, "#helpchat .hc-fab"), tools2 = await rect(pg, "#atk-tools"), legend2 = await rect(pg, ".lgctl");
  ok(await pg.isVisible("#helpchat .hc-fab") && !(await pg.isVisible("#hc-barq")), "phone full-screen map: the ? floats instead");
  ok(fab && fab.w >= 44 && fab.h >= 44 && fab.b <= 844 && fab.r <= 390, "phone full-screen map: it is 44 px and on screen");
  ok(fab && !overlap(fab, tools2) && !overlap(fab, legend2), "phone full-screen map: it covers neither the toolbar nor the Legend");
  await pg.evaluate(() => document.documentElement.classList.remove("mapfull"));
  await pg.waitForTimeout(300);
  ok(await pg.isVisible("#hc-barq") && !(await pg.isVisible("#helpchat .hc-fab")), "phone: back in the sheet bar after full-screen map");
  ok(errs.length === 0, "phone: no page errors" + (errs.length ? ": " + errs.join(" | ") : ""));
  await ctx.close();
}

await browser.close();
server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
