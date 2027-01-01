// Headless check of Bills in Congress (assets/osap-bills.js) through the one search box (assets/osap-findall.js):
// the bill list (data/live/congress/<congress>/index.js) is not fetched at start or for a place or a tool, only once a bill is
// typed; "H.R. 1" lists the bill under Bills and Enter opens its card (stage, law number, steps, Congress.gov link); "congress"
// finds the Bills tool, whose list searches by name and initials; Back and Esc; at phone width the window fits the screen with
// tap targets of at least 44 px. The money trail: the lobbying and money files are not fetched until "Show lobbying reports and
// committee money" is tapped; then the reports that name the bill (each linked to lda.gov) and the sponsor's and cosponsors'
// committee money show, with what each does not say. Run from the repo root: node tests/bills_smoke.mjs   (playwright + Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

// the newest Congress with a full bill list and its lobbying file; a newer one that is still filling up (a new Congress meets on
// 3 January of an odd year) is left out, so the app reads this one, as it does before the new list exists
const congs = readdirSync("data/live/congress").filter((d) => /^\d+$/.test(d)).sort((a, b) => a - b);
const cong = congs.filter((d) => existsSync(`data/live/congress/${d}/lobby.json`) && existsSync(`data/live/congress/${d}/index.js`) && readFileSync(`data/live/congress/${d}/index.js`, "utf8").split("\n").length > 1000).pop();
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  const errors = [], hits = { ix: 0, chunk: 0 };
  await ctx.route(/^https:\/\/photon\.komoot\.io\//, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"features":[]}' }));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|photon\.komoot\.io)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("t-init")) { sessionStorage.setItem("t-init", "1"); localStorage.setItem("osap-home", "map"); } } catch (e) {} });
  await ctx.route((u) => { const m = /\/data\/live\/congress\/(\d+)\/index\.js$/.exec(u.pathname); return !!m && +m[1] > +cong; }, (r) => r.fulfill({ status: 404, body: "" }));
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept());
  p.on("request", (r) => { const u = r.url(); if (u.includes(`/data/live/congress/${cong}/index.js`)) hits.ix++; if (/\/data\/live\/congress\/\d+\/[a-z]+-\d+\.json/.test(u)) hits.chunk++; });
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

// ---------- the money trail (phone) ----------
{
  const LB = JSON.parse(await readFile(`data/live/congress/${cong}/lobby.json`, "utf8")), MN = JSON.parse(await readFile("data/live/congress/money.json", "utf8"));
  const id = Object.keys(LB.bills).filter((k) => LB.bills[k].nf > 1).sort((a, b) => LB.bills[b].nf - LB.bills[a].nf)[0];
  // give this record a fixed sponsor and two cosponsors from the money file, one of each party, plus one id with no money,
  // so the money part is checked the same way whatever the live record holds (records written in layout 2,
  // tools/congress_lib.mjs REC_V, carry their own member ids, which changes the counts)
  const ids = Object.keys(MN.members), dem = ids.find((k) => MN.members[k].party === "Democrat"), rep = ids.find((k) => MN.members[k].party === "Republican");
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  let trailHits = 0;
  p.on("request", (r) => { if (/\/data\/live\/congress\/(money\.json|\d+\/lobby\.json)/.test(r.url())) trailHits++; });
  await ctx.route(new RegExp(`/data/live/congress/${cong}/${id.replace(/\d+$/, "")}-\\d+\\.json$`), async (route) => {
    const j = JSON.parse(await readFile(new URL(route.request().url()).pathname.slice(1), "utf8"));
    if (j[id]) Object.assign(j[id], { spb: rep, csb: [dem, ids.find((k) => k !== dem && k !== rep), "X999999"] });
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(j) });
  });
  await p.evaluate((id) => window.OSAP_BILLS.open(id), id);
  await p.waitForFunction(() => /Lobbying and committee money/.test((document.querySelector("#bil .bil-main") || {}).textContent || ""), null, { timeout: 30000 }).catch(() => {});
  ok(trailHits === 0, `trail: opening a card (${id}) does not fetch the lobbying or money files`);
  ok(/connections, not cause/.test(await p.textContent("#bil .bil-main")), "trail: the card says these records show connections, not cause");
  await p.click("#bil [data-bil=trail]");
  await p.waitForFunction(() => /Committee money to its sponsor/.test((document.querySelector("#bil .bil-main") || {}).textContent || ""), null, { timeout: 30000 }).catch(() => {});
  const T = await p.evaluate(() => { const m = document.querySelector("#bil .bil-main"); return { t: m.textContent, lda: [...m.querySelectorAll('a[href^="https://lda.gov/filings/public/filing/"]')].length, fec: [...m.querySelectorAll('a[href^="https://www.fec.gov/data/candidate/"]')].length, cos: m.querySelectorAll(".bil-cos li").length }; });
  ok(trailHits === 2, "trail: one tap fetches the two files once, " + trailHits);
  ok(T.lda === Math.min(10, LB.bills[id].nf) && /report.* name this bill/.test(T.t), `trail: the reports that name it are listed, each linked to lda.gov (${T.lda})`);
  ok(/covers every issue on it that quarter, not this bill alone/.test(T.t) && /for or against/.test(T.t), "trail: it says a report's amount is the whole report and does not say for or against");
  ok(/Sponsor: /.test(T.t) && /\((R|D|I)-[A-Z]{2}\)/.test(T.t) && T.cos === 2 && /1 cosponsor has no committee money/.test(T.t), "trail: the sponsor's and cosponsors' committee money, members tagged alike, a missing one counted");
  ok(/not tied to this or any bill/.test(T.t) && /individual people is not included/.test(T.t), "trail: it says the money is not tied to the bill and leaves out individual donors");
  const fit = await p.evaluate(() => ({ sw: document.querySelector("#bil").scrollWidth, cw: document.querySelector("#bil").clientWidth }));
  ok(fit.sw <= fit.cw, "trail: the card still fits the phone screen " + JSON.stringify(fit));
  if (OUT) { await p.evaluate(() => { const h = [...document.querySelectorAll("#bil h4")].find((x) => /Lobbying/.test(x.textContent)); h.scrollIntoView(); }); await p.waitForTimeout(200); await p.screenshot({ path: OUT + "/bills-trail-phone.png" });
    await p.evaluate(() => [...document.querySelectorAll("#bil h5")].find((x) => /Committee money/.test(x.textContent)).scrollIntoView()); await p.waitForTimeout(200); await p.screenshot({ path: OUT + "/bills-money-phone.png" }); }
  ok(errors.length === 0, "trail: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
