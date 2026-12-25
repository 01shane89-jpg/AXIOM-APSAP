// Headless check that every "What to watch" line in Today's daily summary (assets/osap-daily.js) opens what it rests on.
// Checks on Thailand: every line is a button; a flashpoint line unfolds the reports that mention it (each linking to its
// original) and folds again; the travel advisory opens the State Department page; a conflict line closes Today and opens
// its conflict tab; a country brief line (only while the brief is 30 days old or less) closes Today and opens the country brief; the list fits a phone screen; and the
// page throws nothing. A flashpoint line written before lines carried their reports finds them in data/live/aiwatch.js.
// The flashpoint checks depend on the live daily summary: on a day with no Flashpoint line for Thailand they are skipped, not failed.
// External hosts are blocked. Run from the repo root: node tests/watch_links_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import vm from "node:vm";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path === "data/live/daily/th.js") { // country brief lines are shown only while the brief is <= 30 days old (briefFresh):
    // date the newest day's brief lines to its own window so the brief link can be checked whatever the data's age, and add a
    // 2-month-old one that must stay hidden
    const sb = { window: {} }; vm.runInNewContext(await readFile(join(root, path), "utf8"), sb);
    const D = sb.window.OSAP_DAILY.th, d0 = D.days[0], day = String(d0.window.to).slice(0, 10), old = new Date(Date.parse(day) - 60 * 864e5).toISOString().slice(0, 10);
    d0.watch = (d0.watch || []).filter((w) => w.from !== "brief").concat([{ from: "brief", text: "Whether the border checkpoints reopen.", refs: [], asof: day, src: [{ title: "Checkpoint talks set for Friday", outlet: "Border Paper", url: "https://example.org/talks", date: day }, { title: "No link", outlet: "Bad", url: "javascript:alert(1)", date: day }] },
      { from: "brief", text: "STALE BRIEF CHECK", refs: [], asof: old }]);
    res.writeHead(200, { "Content-Type": "text/javascript" });
    return res.end("window.OSAP_DAILY=window.OSAP_DAILY||{};window.OSAP_DAILY.th=" + JSON.stringify(D) + ";");
  }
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
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_DAILYQ && window.TSAP, null, { timeout: 60000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelectorAll("#td-daily .dlwbtn").length > 0, null, { timeout: 30000 });
  await p.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
  return { p, ctx, errors };
}
const watch = () => [...document.querySelectorAll("#td-daily .dlw > li")].map((li) => ({ btn: !!li.querySelector(".dlwbtn"), from: (li.querySelector(".dlfrom") || {}).textContent || "", text: li.textContent }));
const btnOf = (p, re) => p.evaluateHandle((src) => [...document.querySelectorAll("#td-daily .dlwbtn")].find((b) => new RegExp(src).test((b.querySelector(".dlfrom") || {}).textContent || "")), re);
// Today can redraw its list while the page settles (a late data file), which takes the button just found out of the page
// (main, 15 Dec 2026: "elementHandle.tap: Element is not attached to the DOM"): find it again and press the new one
async function pressBtn(p, re, how) {
  for (let k = 0; ; k++) {
    const b = await btnOf(p, re);
    if (!(await b.evaluate((x) => !!x))) return false;
    try { await (how === "tap" ? b.tap({ timeout: 5000 }) : b.click({ timeout: 5000 })); return true; }
    catch (e) { if (k >= 4 || !/not attached|detached/i.test(String(e && e.message))) throw e; await p.waitForTimeout(300); }
  }
}

{
  const { p, ctx, errors } = await open({ viewport: { width: 1400, height: 900 } });
  const L = await p.evaluate(watch);
  ok(!L.some((x) => /STALE BRIEF CHECK/.test(x.text)) && L.some((x) => /^Country brief/.test(x.from)), "a 2-month-old country brief line is left out, a current one is shown");
  ok(L.length > 0 && L.every((x) => x.btn), `every What to watch line is tappable (${L.filter((x) => x.btn).length}/${L.length})`);

  const fp = await btnOf(p, "^Flashpoint");
  if (await fp.evaluate((b) => !!b)) {
    await pressBtn(p, "^Flashpoint"); await p.waitForFunction(() => document.querySelector("#td-daily .dlwgo.open .dlwrep a"), null, { timeout: 15000 }).catch(() => {});
    const r = await p.evaluate(() => { const li = document.querySelector("#td-daily .dlwgo.open"); return li ? { n: li.querySelectorAll(".dlwrep a").length, http: [...li.querySelectorAll(".dlwrep a")].every((a) => /^https?:/.test(a.href) && a.target === "_blank"), exp: li.querySelector(".dlwbtn").getAttribute("aria-expanded") } : null; });
    ok(r && r.n > 0 && r.http && r.exp === "true", `a flashpoint line unfolds its reports with links to the originals (${r && r.n})`);
    await pressBtn(p, "^Flashpoint"); await p.waitForTimeout(200);
    ok(await p.evaluate(() => !document.querySelector("#td-daily .dlwgo.open")), "tapping it again folds the reports away");
  } else console.log("SKIP no Flashpoint line in Thailand's What to watch today (live data), so the unfold checks wait for one");

  const adv = await btnOf(p, "^Government advisory");
  if (await adv.evaluate((b) => !!b)) {
    await pressBtn(p, "^Government advisory"); await p.waitForTimeout(200);
    const o = await p.evaluate(() => window.__opened);
    ok(o.length === 1 && /^https:\/\/travel\.state\.gov\//.test(o[0]), "the travel advisory opens the State Department page: " + o[0]);
  } else ok(false, "Thailand has a travel advisory line");

  // 23 Dec 2026: a country brief line opened the brief but named none of the reports it rests on
  const src = () => p.evaluate(() => { const b = [...document.querySelectorAll("#td-daily .dlsrcb")].find((x) => /source/.test(x.textContent)), li = b && b.closest("li");
    return b && { t: b.textContent.trim(), exp: b.getAttribute("aria-expanded"), links: [...li.querySelectorAll(".dlwrep a")].map((a) => a.href), today: window.OSAP_TODAY.isOpen() }; });
  const s0 = await src(); ok(s0 && /^1 source/.test(s0.t) && s0.exp === "false" && !s0.links.length, "a country brief line says how many sources it rests on: " + JSON.stringify(s0));
  await p.evaluate(() => [...document.querySelectorAll("#td-daily .dlsrcb")].find((x) => /source/.test(x.textContent)).click());
  const s1 = await src(); ok(s1 && s1.exp === "true" && s1.today && s1.links.join() === "https://example.org/talks", "it unfolds them without leaving Today, safe links only: " + JSON.stringify(s1));

  await pressBtn(p, "^Conflict tab"); await p.waitForTimeout(1500);
  const cf = await p.evaluate(() => ({ today: window.OSAP_TODAY.isOpen(), cf: document.documentElement.getAttribute("data-cf"), list: !!document.getElementById("cf-list") }));
  ok(!cf.today && cf.cf === "thailand-cambodia" && cf.list, `a conflict line closes Today and opens its conflict tab (${cf.cf})`);

  await p.evaluate(() => window.OSAP_TODAY.show());
  await p.waitForFunction(() => document.querySelectorAll("#td-daily .dlwbtn").length > 0, null, { timeout: 15000 });
  await pressBtn(p, "^Country brief"); await p.waitForTimeout(800);
  const br = await p.evaluate(() => ({ today: window.OSAP_TODAY.isOpen(), brief: document.documentElement.classList.contains("briefing") }));
  ok(!br.today && br.brief, "a country brief line closes Today and opens the country brief");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  const { p, ctx, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const hasFp = await pressBtn(p, "^Flashpoint", "tap");
  if (hasFp) await p.waitForTimeout(1500);
  const w = await p.evaluate(() => { const d = document.getElementById("td-daily"); return { sw: d.scrollWidth, cw: d.clientWidth, open: !!d.querySelector(".dlwgo.open .dlwrep") }; });
  if (hasFp) ok(w.open && w.sw <= w.cw + 1, `phone: a tap unfolds the reports and nothing runs off the screen (${w.sw}/${w.cw})`);
  else ok(w.sw <= w.cw + 1, `phone: nothing runs off the screen (${w.sw}/${w.cw}; no Flashpoint line today to unfold)`);
  // the [1] [2] source links were 14 x 15 px tap targets on a phone (UI review 22 Nov 2026): at least 24 x 24, neighbours never overlap
  // (a mouse keeps the small links)
  const t = await p.evaluate(() => { const a = [...document.querySelectorAll("#td-daily a.dlref")].filter((e) => e.getClientRects().length), b = a.map((e) => e.getBoundingClientRect());
    let lap = 0; for (let i = 1; i < b.length; i++) if (Math.abs(b[i].top - b[i - 1].top) < 2 && b[i].left < b[i - 1].right - 0.5) lap++;
    return { n: a.length, w: Math.min(...b.map((x) => x.width)), h: Math.min(...b.map((x) => x.height)), lap, lh: a[0] && getComputedStyle(a[0].parentElement).lineHeight }; });
  ok(t.n > 0 && t.w >= 24 && t.h >= 24 && !t.lap, `phone: source links are at least 24 x 24 px tap targets and never overlap (${JSON.stringify(t)})`);
  ok(!errors.length, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
