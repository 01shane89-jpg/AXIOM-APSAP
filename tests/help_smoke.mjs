// Headless check of the help chat (assets/osap-help.js; owner 2026-12-13 "place the chatbox on the bottom right in the desk top
// view"): on a desktop it sits at the bottom right as a Help button, opens to the panel, asks the server and shows the answer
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
  const fab = await rect(pg, "#helpchat .hc-fab");
  ok(fab && fab.r > 1600 - 40 && fab.b > 900 - 80, "desktop: the Help button sits at the bottom right");
  ok(!(await pg.isVisible("#helpchat .hc-panel")), "desktop: starts as the button, the map stays clear");
  if (OUT) await pg.screenshot({ path: OUT + "/help-desk-closed.png" });
  const before = await saved(pg);
  await pg.click("#helpchat .hc-fab");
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
  ok(!(await pg.isVisible("#helpchat .hc-panel")) && await pg.isVisible("#helpchat .hc-fab"), "minimize returns to the Help button");
  await pg.click("#helpchat .hc-fab"); await pg.keyboard.press("Escape");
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
