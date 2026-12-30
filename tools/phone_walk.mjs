// The phone walk (rules phonewalk-v1, owner 22 Dec 2026, CEO brief: "after every deploy, a short automatic walk on the live site,
// done the way a stranger does it, on a screen the size and speed of an ordinary phone"). On 21 Dec 2026 a change that passed every
// check left Today redrawing 16 times a second on any country but World; phones could not answer a tap for about eight and a half
// hours, and the owner found it. This walk is what should have.
//   1. Signed out: a plan link shows the sign-in screen and, once that is live, names the plan and its price (tools/tiers.mjs).
//   2. Sign in with the walk's own Free account (WALK_EMAIL, WALK_PASSWORD).
//   3. Today: pick a country that is not World, then: the page must settle and stay mostly free, a story's report must open on a tap,
//      Back must return, a story's tools must answer.
//   4. A plan link, signed in: the plans open with that plan's price.
// A tap counts as answered when the screen shows its result. Limit: LIMIT ms on a processor slowed RATE times. A slow tap is tried
// once more and both times are printed; slow twice is red. Never writes anything: no purchase button is pressed, nothing is saved.
// Exit 0 all passed, 1 something failed, 3 only the signed-out part could run (no account set): never reported as a pass.
// Run: BASE=https://osap.axiom-intelligence-systems.com node tools/phone_walk.mjs      a live site
//      DIR=/path/to/a/build node tools/phone_walk.mjs                                  a local copy with no sign-in (the proof)
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
import { PRICES } from "./tiers.mjs";

const DIR = process.env.DIR || "", LIMIT = Number(process.env.LIMIT || 1000), RATE = Number(process.env.RATE || 4), CC = "us", CCQ = "united states";
const EMAIL = process.env.WALK_EMAIL || "", PASSWORD = process.env.WALK_PASSWORD || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
let base = (process.env.BASE || "https://osap.axiom-intelligence-systems.com").replace(/\/*$/, "/"), server = null;
if (DIR) {
  server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
    try { const b = await readFile(join(DIR, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(b); }
    catch {
      // the trails are kept sealed on a branch of their own (tools/tiers.mjs PAID_BRANCHES), never in the repository: a local copy gets
      // one made from its own stored stories, so Go deeper has something to open
      const cc = (/^data\/live\/threads\/([a-z]{2,3})\.js$/.exec(path) || [])[1], t = cc && (await madeTrails(cc));
      if (t) { res.writeHead(200, { "Content-Type": "text/javascript" }); return res.end(t); }
      res.writeHead(404); res.end();
    }
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/`;
}
async function madeTrails(cc) {
  try {
    const w = {}; new Function("window", await readFile(join(DIR, `data/live/stories/${cc}.js`), "utf8"))(w);
    const threads = w.OSAP_STORIES.stories.filter((x) => (x.src || []).length > 1).map((x, i) => ({ id: "t" + i, t: x.t, u: x.u, s: x.s, d0: x.d0, d: x.d, n: x.src.length, r: x.src.length, k: x.k, o: x.o, w: [], fp: "0".repeat(64),
      rows: x.src.map((r) => r.slice(0, 9)), parts: [], dev: [], names: [], links: [] }));
    return "window.OSAP_THREADS=" + JSON.stringify({ schema: "osap-threads/1", asof: w.OSAP_STORIES.asof, method: "Made up for a test.", cc, hours: 72, threads }) + ";";
  } catch { return null; }
}
const rows = [], note = (m) => console.log("note: " + m);
function ok(pass, step, detail = "") { rows.push({ step, pass: !!pass, detail }); console.log((pass ? "PASS " : "FAIL ") + step + (detail ? " (" + detail + ")" : "")); return !!pass; }
const visible = (sel) => { const e = document.querySelector(sel); if (!e || e.hidden || !e.getClientRects().length) return false; return getComputedStyle(e).visibility !== "hidden"; };

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
if (DIR) await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
const p = await ctx.newPage();
const cdp = await ctx.newCDPSession(p);
const slow = (on) => cdp.send("Emulation.setCPUThrottlingRate", { rate: on ? RATE : 1 });
const until = (fn, arg, ms) => p.waitForFunction(fn, arg, { timeout: ms, polling: 50 }).then(() => true, () => false);

/** one finger on the middle of sel, then how long until answered() is true on the page */
async function press(sel, answered, arg) {
  const at = await p.evaluate((s) => { const e = [...document.querySelectorAll(s)].find((x) => x.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: "center" });
    const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  if (!at) return { ms: null };
  await p.waitForTimeout(300); // the finger comes down after the scroll has stopped
  const t0 = Date.now(); await p.touchscreen.tap(at.x, at.y);
  return { ms: (await until(answered, arg, 8000)) ? Date.now() - t0 : Infinity };
}
/** a step that is one tap; undo puts the screen back so a slow tap can be tried again */
async function tap(step, sel, answered, arg, undo) {
  await slow(true);
  let a = await press(sel, answered, arg), said = a.ms;
  if (a.ms != null && a.ms > LIMIT && undo) { note(`${step}: ${a.ms === Infinity ? "no answer in 8 s" : a.ms + " ms"}, trying once more`); await undo(); a = await press(sel, answered, arg); }
  await slow(false);
  return ok(a.ms != null && a.ms <= LIMIT, step, a.ms == null ? "not on screen: " + sel : (said !== a.ms ? "first " + said + " ms, then " : "") + (a.ms === Infinity ? "no answer in 8 s" : a.ms + " ms"));
}
const shown = visible.toString();
const sees = new Function("sel", `return (${shown})(sel)`), gone = new Function("sel", `return !(${shown})(sel)`);

async function signedOut() {
  await p.goto(base + "?plan=mid&src=phone-walk", { waitUntil: "domcontentloaded" });
  const up = await until(sees, "#tierdlg.trwall input[name=email]", 20000);
  if (!ok(up, "a plan link, signed out: the sign-in screen comes up")) return false;
  const card = await p.evaluate(() => { const d = document.querySelector("#tierdlg .trasked"); return d ? d.textContent : null; });
  ok(!!card && card.includes("OSAP Full") && card.includes(PRICES.full), "the sign-in screen names the plan and its price", card ? "" : "the plan is not on the card");
  return true;
}
async function signIn() {
  await p.fill("#tierdlg input[name=email]", EMAIL); await p.fill("#tierdlg input[name=password]", PASSWORD);
  await p.tap("#tierdlg button[type=submit]");
  const inn = await until(() => { const b = document.getElementById("tierdlg"); return !!(window.OSAP_TODAY && window.TSAP && window.OSAP_TIER && window.OSAP_TIER.tier && (!b || !b.classList.contains("trwall"))); }, null, 60000);
  const why = inn ? "" : await p.evaluate(() => (document.querySelector("#tierdlg h2, #tierdlg .trmsg") || {}).textContent || "").catch(() => "");
  if (!ok(inn, "signing in opens OSAP", why)) return false;
  // the plan the link asked for opens by itself once
  const plans = await until(() => { const b = document.getElementById("tierdlg"); return !!b && !b.hidden && !!b.querySelector('[data-tr-buy="full"]'); }, null, 15000);
  const text = plans ? await p.evaluate(() => document.getElementById("tierdlg").textContent) : "";
  ok(plans && text.includes("Mid plan, which is no longer sold") && text.includes(PRICES.full), "the plan link opens the plans with the right name and price");
  await p.evaluate(() => { const x = document.querySelector("#tierdlg .x"); if (x) x.click(); });
  return true;
}
async function today() {
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_CPICK && window.TSAP, null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await until(sees, "#td-cpick", 30000); await p.waitForTimeout(1500);
  // a country that is not World, picked the way a person does
  await tap("Today: the country button opens the search", "#td-cpick", sees, "#tdcpk-pan", async () => { await p.keyboard.press("Escape"); await p.waitForTimeout(300); });
  await p.fill("#tdcpk-q", CCQ).catch(() => {}); await p.waitForTimeout(300);
  await p.tap("#tdcpk-list li[data-k='0']").catch(() => {});
  const on = await until((cc) => { const s = document.getElementById("td-cc"); return !!s && s.value === cc && window.OSAP_TODAY && window.OSAP_TODAY.isOpen() && document.querySelectorAll(".tdnews .tdst button.tdsth").length >= 3; }, CC, 60000);
  if (!ok(on, "Today opens on the United States with its stories")) return;
  await until(() => !!document.querySelector(".tdnews [data-tdtool]"), null, 20000);
  await p.waitForTimeout(3000); // the last pictures and files settle
  await slow(true);
  const m = await p.evaluate(() => new Promise((done) => {
    let draws = 0, busy = 0;
    const mo = new MutationObserver((l) => { if (l.some((r) => r.type === "childList" && r.addedNodes.length)) draws++; });
    mo.observe(document.getElementById("today"), { childList: true, subtree: true });
    const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) busy += e.duration; }); po.observe({ type: "longtask" });
    setTimeout(() => { mo.disconnect(); po.disconnect(); done({ draws, busy: Math.round(busy) }); }, 5000);
  }));
  await slow(false);
  // the 21 Dec loop drew about 80 times in 5 s; live data can still bring a few late redraws
  ok(m.draws <= 15 && m.busy < 2500, "Today settles and leaves the phone free to answer", `${m.draws} redraws, ${m.busy} ms busy in 5 s`);
  const back = async () => { await p.evaluate(() => { const b = document.querySelector("#td-page:not([hidden]) [data-pgback]"); if (b) b.click(); }); await p.waitForTimeout(300); };
  await tap("a story opens its report", ".tdnews .tdst button.tdsth", sees, "#td-page #td-rp .pkgt", back);
  await tap("Back returns to Today", "#td-page [data-pgback]", gone, "#td-page", null);
  // the trail opens on every plan (owner 2026-12-30)
  await p.evaluate(() => { window.__walk = document.body.querySelectorAll("[role=dialog]:not([hidden])").length; });
  await tap("a story's Go deeper answers", ".tdnews [data-tdtool=deep]", () => { const t = document.getElementById("tierdlg"); if (t && !t.hidden) return true;
    return [...document.querySelectorAll("[role=dialog]")].filter((d) => !d.hidden && d.getClientRects().length).length > 0; }, null, null);
}

let partial = false;
try {
  if (DIR) await p.goto(base + "#timeline", { waitUntil: "domcontentloaded" }), await today();
  else if (await signedOut()) {
    if (!EMAIL || !PASSWORD) { partial = true; console.log("::warning title=Phone walk::Only the signed-out part ran. WALK_EMAIL and WALK_PASSWORD are not set, so nothing after sign-in was checked."); }
    else if (await signIn()) await today();
  }
} catch (e) { ok(false, "the walk finished", String(e && e.message || e).split("\n")[0]); }
if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT }).catch(() => {});
await browser.close(); if (server) server.close();
const bad = rows.filter((r) => !r.pass);
if (process.env.OUT) await writeFile(process.env.OUT, JSON.stringify({ rules: "phonewalk-v1", base: DIR ? "local copy" : base, at: new Date().toISOString(), partial, rows }, null, 1));
console.log(bad.length ? bad.length + " of " + rows.length + " FAILED" : partial ? "signed-out part passed; the rest did not run" : "ALL PASS");
process.exit(bad.length ? 1 : partial ? 3 : 0);
