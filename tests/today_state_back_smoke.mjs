// Headless check of the way back from a US state on Today (assets/osap-today.js; QA note 2027-01-01: "the page is stuck on new
// mexico news after I searched it up, but it won't switch back to US news once I cleared the search"). Searching "new mexico"
// offers the state; opening it adds its own outlets' news to the United States' page. Today then names the state, and the
// "All U.S. news" button, the country list and a My countries chip each go back to the whole United States.
// Run from the repo root: node tests/today_state_back_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd(), now = new Date(Date.now() - 3600e3).toISOString().slice(0, 16);
const NM = { title: "Police investigate shooting in Santa Fe, New Mexico", summary: "", date: now, link: "https://example.org/nm-1", outlet: "Test Outlet", lang: "en", via: "RSS" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path === "data/live/news/us-states/nm.js") { res.writeHead(200, { "Content-Type": "text/javascript" });
    return res.end("window.ASAP_NEWS_ST=" + JSON.stringify({ asof: now.replace("T", " ") + "Z", st: "NM", sources: [], items: [NM] }) + ";"); }
  if (/^data\/history\/us-states\//.test(path)) { res.writeHead(404); return res.end(); }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const state = (p) => p.evaluate(() => {
  const s = document.getElementById("td-cc"), b = document.querySelector("[data-allus]"), r = b && b.getBoundingClientRect(), t = document.getElementById("today");
  return { st: new URLSearchParams(location.search).get("st"), hash: location.hash, today: window.OSAP_TODAY.isOpen(), picked: s.options[s.selectedIndex].textContent,
    nm: ((window.ASAP_NEWS && window.ASAP_NEWS.items && window.ASAP_NEWS.items.us) || []).some((i) => i.st === "NM"),
    btn: !!r && r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.height >= 40, wide: t.scrollWidth > t.clientWidth };
});
const ready = async (p) => { await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_MYCC && document.getElementById("td-cc") && document.getElementById("nq-q"), null, { timeout: 60000 }); await p.waitForTimeout(1500); };
const move = async (p, act) => { await Promise.all([p.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {}), act()]); await ready(p); return state(p); };
async function walk(name, opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); localStorage.setItem("osap-setup", "done"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" }); await ready(p);
  let R = await state(p);
  ok(R.today && R.picked === "United States" && !R.btn && !R.nm, name + ": the United States, no way-back button: " + JSON.stringify(R));
  const openNM = async () => { await p.fill("#nq-q", "new mexico"); await p.waitForSelector(".fa-hints [data-fa]", { timeout: 20000 });
    return move(p, () => p.locator(".fa-hints [data-fa]", { hasText: "New Mexico" }).first().click()); };
  const inNM = (R) => R.today && R.st === "NM" && R.nm && R.picked === "New Mexico" && R.btn && !R.wide;
  const inUS = (R) => R.today && R.st === null && !R.nm && R.picked === "United States" && !R.btn && /^#us\//.test(R.hash);
  R = await openNM(); if (OUT) await p.screenshot({ path: OUT + "/state-" + name + ".png" });
  ok(inNM(R), name + ": the search opens New Mexico, and Today says so: " + JSON.stringify(R));
  const back = await p.$("[data-allus]");
  R = back ? await move(p, () => back.click()) : R; ok(inUS(R), name + ": All U.S. news goes back: " + JSON.stringify(R));
  if (!inNM(R)) await openNM();
  R = await move(p, () => p.evaluate(() => { const s = document.getElementById("td-cc"); s.value = "us"; s.dispatchEvent(new Event("change", { bubbles: true })); }));
  ok(inUS(R), name + ": picking United States in the country list goes back: " + JSON.stringify(R));
  if (!R.st) await openNM();
  R = await move(p, () => p.evaluate(() => window.OSAP_MYCC.go("us")));
  ok(inUS(R), name + ": the My countries chip goes back: " + JSON.stringify(R));
  if (!R.st) await openNM();
  R = await move(p, () => p.evaluate(() => { const s = document.getElementById("td-cc"); s.value = "fr"; s.dispatchEvent(new Event("change", { bubbles: true })); }));
  ok(R.today && R.st === null && R.picked === "France", name + ": another country still opens from a state: " + JSON.stringify(R));
  ok(!errors.length, name + ": no page errors " + JSON.stringify(errors));
  await ctx.close();
}
await Promise.all([walk("computer", { viewport: { width: 1440, height: 778 } }), walk("phone", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })]);
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("today state back smoke ok");
