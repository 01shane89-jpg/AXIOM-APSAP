// Headless check of Bills in Congress (assets/osap-bills.js) through the one search box (assets/osap-findall.js):
// the bill list (data/live/congress/<congress>/index.js) is not fetched at start or for a place or a tool, only once a bill is
// typed; "H.R. 1" lists the bill under Bills and Enter opens its card (stage, law number, steps, Congress.gov link); "congress"
// finds the Bills tool, whose list searches by name and initials; Back and Esc; at phone width the window fits the screen with
// tap targets of at least 44 px. Run from the repo root: node tests/bills_smoke.mjs   (playwright + Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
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
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);
const rows = (p) => p.evaluate(() => [...document.querySelectorAll("#srch-list [data-i]")].map((li) => ({ g: li.getAttribute("data-g") || "place", t: li.querySelector("b").textContent, s: (li.querySelector("span") || {}).textContent || "" })));
const heads = (p) => p.evaluate(() => [...document.querySelectorAll("#srch-list .srch-h")].map((h) => h.textContent));

async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [], hits = { ix: 0, chunk: 0 };
  await ctx.route(/^https:\/\/photon\.komoot\.io\//, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"features":[]}' }));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|photon\.komoot\.io)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("t-init")) { sessionStorage.setItem("t-init", "1"); localStorage.setItem("osap-home", "map"); } } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
  p.on("request", (r) => { const u = r.url(); if (/\/data\/live\/congress\/\d+\/index\.js/.test(u)) hits.ix++; if (/\/data\/live\/congress\/\d+\/[a-z]+-\d+\.json/.test(u)) hits.chunk++; });
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_FINDALL && window.OSAP_BILLS, null, { timeout: 60000 }); await p.waitForTimeout(3500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); }); await p.waitForTimeout(300);
  return { ctx, p, errors, hits };
}
async function openBox(p) { await p.evaluate(() => { if (!(window.OSAP_SEARCH && window.OSAP_SEARCH.isOpen())) window.OSAP_ATAK.search(); }); await p.waitForFunction(() => window.OSAP_SEARCH && window.OSAP_SEARCH.isOpen(), null, { timeout: 10000 }); await p.waitForTimeout(150); }
async function type(p, text) { await openBox(p); await p.fill("#srch-q", ""); await p.type("#srch-q", text, { delay: 15 }); await p.waitForTimeout(200); }

// ---------- desktop ----------
{
  const { ctx, p, errors, hits } = await open({ viewport: { width: 1400, height: 900 } });
  ok(hits.ix === 0, "desktop: the bill list is not fetched at start");
  await type(p, "hospital"); await p.waitForTimeout(300);
  ok(hits.ix === 0, "desktop: nor for a tool's name");
  await type(p, "H.R. 1");
  await p.waitForFunction(() => [...document.querySelectorAll('#srch-list [data-g="bill"]')].length > 0, null, { timeout: 30000 }).catch(() => {});
  let R = await rows(p);
  ok(hits.ix === 1, "desktop: typing a bill number fetches the bill list once");
  ok((await heads(p)).includes("Bills"), "desktop: matches are listed under Bills");
  ok(R[0] && R[0].g === "bill" && /^H\.R\. 1 · /.test(R[0].t) && /Became law/.test(R[0].s), "desktop: H.R. 1 is the first match, with its stage", );
  console.log("   first row:", JSON.stringify(R[0]));
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => { const m = document.querySelector("#bil .bil-main"); return m && /Steps so far/.test(m.textContent); }, null, { timeout: 15000 }).catch(() => {});
  ok(await shown(p, "#bil") && !(await shown(p, "#srch")), "desktop: Enter opens the bill's card and closes Search");
  const card = await p.evaluate(() => { const m = document.querySelector("#bil .bil-main"); return { t: m.textContent, steps: m.querySelectorAll(".bil-steps li").length, done: m.querySelectorAll(".bil-road li.done").length, road: m.querySelectorAll(".bil-road li").length, link: (m.querySelector('a[href*="congress.gov/bill/"]') || {}).href || "" }; });
  ok(/Became law/.test(card.t) && /P\.L\. 119-21/.test(card.t), "desktop: the card says it became law, with its public law number");
  ok(card.road === 6 && card.done === 6, "desktop: every step of its road is done");
  ok(card.steps >= 3, "desktop: its steps are listed, " + card.steps);
  ok(/\/119th-congress\/house-bill\/1$/.test(card.link), "desktop: Open on Congress.gov links the bill");
  ok(/Sponsor/.test(card.t) && /never says what a bill would do/.test(await p.textContent("#bil .bil-foot")), "desktop: sponsor shown, and the card says what it is not");
  ok(hits.chunk === 1, "desktop: the card fetched one bill file");
  if (OUT) await p.screenshot({ path: OUT + "/bills-card-desktop.png" });
  // back to the list, then search there by initials
  await p.click("#bil [data-bil=back]"); await p.waitForTimeout(200);
  ok(await shown(p, "#bil-q") && /bills and resolutions of the \d+th Congress/.test(await p.textContent("#bil .bil-main")), "desktop: Back shows the list, newest steps first");
  await p.fill("#bil-q", "ndaa"); await p.waitForTimeout(400);
  const L = await p.evaluate(() => [...document.querySelectorAll("#bil .bil-list button")].map((b) => b.textContent));
  ok(L.length > 0 && L.some((t) => /National Defense Authorization Act/i.test(t)), "desktop: \"ndaa\" finds the defense authorization bills");
  await p.fill("#bil-q", "zzqx nothing"); await p.waitForTimeout(400);
  ok(/No bill matches/.test(await p.textContent("#bil .bil-main")), "desktop: no match says how to search");
  if (OUT) { await p.fill("#bil-q", "appropriations"); await p.waitForTimeout(400); await p.screenshot({ path: OUT + "/bills-list-desktop.png" }); }
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok(!(await shown(p, "#bil")), "desktop: Esc closes it");
  // the tool, by a common word
  await type(p, "congress"); R = await rows(p);
  const ti = R.findIndex((r) => r.t === "Bills in Congress");
  ok(ti >= 0, "desktop: \"congress\" finds the Bills in Congress tool");
  if (ti >= 0) { await p.click(`#srch-list [data-i="${ti}"]`); await p.waitForTimeout(400); }
  ok(await shown(p, "#bil") && await p.evaluate(() => document.activeElement && document.activeElement.id === "bil-q"), "desktop: picking it opens the list with the cursor in its search box");
  ok(hits.ix === 1, "desktop: the bill list was fetched only once");
  await p.keyboard.press("Escape");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}

// ---------- phone ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.evaluate(() => window.OSAP_BILLS.open("hr1"));
  await p.waitForFunction(() => /Steps so far/.test((document.querySelector("#bil .bil-main") || {}).textContent || ""), null, { timeout: 30000 }).catch(() => {});
  const fit = await p.evaluate(() => { const b = document.querySelector("#bil .bil-box").getBoundingClientRect(); return { w: b.width, l: b.left, sw: document.querySelector("#bil").scrollWidth, cw: document.querySelector("#bil").clientWidth }; });
  ok(fit.l >= 0 && fit.w <= 390 && fit.sw <= fit.cw, "phone: the card fits the screen width " + JSON.stringify(fit));
  const small = await p.evaluate(() => [...document.querySelectorAll("#bil button:not([hidden]), #bil a.bil-b")].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [e.textContent.trim() || e.getAttribute("aria-label"), Math.round(r.width), Math.round(r.height)]; }).filter((x) => x[1] < 44 || x[2] < 44));
  ok(small.length === 0, "phone: tap targets are at least 44 px " + JSON.stringify(small));
  if (OUT) await p.screenshot({ path: OUT + "/bills-card-phone.png" });
  await p.click("#bil [data-bil=back]"); await p.waitForTimeout(300);
  await p.fill("#bil-q", "farm"); await p.waitForTimeout(400);
  const small2 = await p.evaluate(() => [...document.querySelectorAll("#bil .bil-list button")].slice(0, 10).filter((e) => e.getBoundingClientRect().height < 44).length);
  ok(small2 === 0, "phone: list rows are at least 44 px tall");
  if (OUT) await p.screenshot({ path: OUT + "/bills-list-phone.png" });
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
