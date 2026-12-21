// Headless check of the way in and out of a conflict tab (assets/osap-conflicts.js leave/syncBack, Shane 2026-10-20: hard to
// move between the Deep South view and plain Thailand; the open conflict could not be turned off in Data sets; Malaysia kept
// Thailand's Deep South tab open). With a conflict tab open, a "‹ Thailand" link sits before the title and the country picker
// names the tab as a sub-area ("Thailand › Deep South"); the link, picking plain Thailand, or tapping the open conflict's Data
// sets row again gives back the country view; picking a sub-area opens its tab; another country never opens Thailand's tab.
// Desktop and phone. Run from the repo root: node tests/cf_back_smoke.mjs   (needs playwright and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const state = () => {
  const bk = document.getElementById("cf-back"), pc = document.getElementById("ph-country");
  return { title: document.getElementById("hdr-title").textContent, cf: document.documentElement.getAttribute("data-cf"), pc: pc.value,
    btn: (document.getElementById("ph-cpick") || {}).textContent || "", back: bk && !bk.hidden && bk.offsetWidth > 0 ? bk.textContent : "", rail: !!document.getElementById("cf-rail") && !document.getElementById("cf-rail").hidden,
    subs: Array.from(pc.querySelectorAll("option.cfsub")).map((o) => o.value), afterTh: (() => { const o = pc.querySelector('option[value="th"]'); return o && o.nextElementSibling ? o.nextElementSibling.value : ""; })() };
};
// the drop-down sits hidden under the type-to-search picker button (assets/osap-cpick.js), which fires its "change" on a pick
const pick = (p, v) => p.evaluate((v) => { const s = document.getElementById("ph-country"); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, v);
async function newPage(viewport) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); sessionStorage.setItem("osap-today", "0"); } catch (e) {} });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  return { ctx, p, errors };
}
const openTab = (p) => p.evaluate(() => document.querySelector('#view-seg [data-view="cf-thailand-deep-south"]').click()).then(() => p.waitForTimeout(1500));
for (const [name, viewport] of [["desktop", { width: 1500, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
  const { ctx, p, errors } = await newPage(viewport);
  await p.goto(base + "#timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && document.querySelector('#view-seg [data-view="cf-thailand-deep-south"]') && document.querySelector("#ph-country option.cfsub"), null, { timeout: 60000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
  let s = await p.evaluate(state);
  ok(!s.cf && !s.back && s.pc === "th", `${name}: Thailand view, no back link (pc=${s.pc})`);
  ok(s.subs.includes("cfsub:thailand-deep-south") && /^cfsub:/.test(s.afterTh), `${name}: Deep South listed as a sub-area under Thailand (${s.subs.join(", ")})`);

  await pick(p, "cfsub:thailand-deep-south");
  await p.waitForFunction(() => document.documentElement.getAttribute("data-cf") === "thailand-deep-south", null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(1500);
  s = await p.evaluate(state);
  ok(s.cf === "thailand-deep-south" && s.rail, `${name}: picking "Thailand › Deep South" opens the Deep South tab`);
  ok(s.back === "\u2039 Thailand", `${name}: back link shows "${s.back}"`);
  ok(s.pc === "cfsub:thailand-deep-south" && /Thailand \u203A Deep South/.test(s.btn), `${name}: picker names the open sub-area (${s.pc}, button "${s.btn}")`);
  if (OUT) await p.screenshot({ path: `${OUT}/cf-back-${name}.png` });

  await p.click("#cf-back"); await p.waitForTimeout(1500);
  s = await p.evaluate(state);
  ok(!s.cf && !s.rail && !s.back && s.pc === "th" && s.title === "Master timeline" && !/Deep South/.test(s.btn), `${name}: one tap on the back link gives back the Thailand view (title "${s.title}", picker "${s.btn}")`);

  await openTab(p);
  s = await p.evaluate(state);
  ok(s.cf === "thailand-deep-south" && s.pc === "cfsub:thailand-deep-south", `${name}: opening the tab from Data sets also updates the picker`);
  await pick(p, "th"); await p.waitForTimeout(1500);
  s = await p.evaluate(state);
  ok(!s.cf && s.pc === "th" && !s.back, `${name}: picking plain Thailand in the picker closes the tab`);

  await pick(p, "cfsub:thailand-cambodia"); await p.waitForTimeout(2000);
  await pick(p, "cfsub:thailand-deep-south"); await p.waitForTimeout(2000);
  s = await p.evaluate(state);
  ok(s.cf === "thailand-deep-south" && s.back, `${name}: one sub-area to another directly`);
  await p.click("#cf-back"); await p.waitForTimeout(1500);
  s = await p.evaluate(state);
  ok(!s.cf && s.title === "Master timeline", `${name}: back after two sub-areas returns to the view before them ("${s.title}")`);

  // Data sets: the open conflict's row closes it when tapped again
  await openTab(p);
  await p.evaluate(() => { const b = document.querySelector('#atk-tools [data-atk="datasets"]') || document.querySelector(".mlctl .mlbtn"); if (b) b.click(); });
  await p.waitForFunction(() => document.querySelector('#ml-ds [data-dsopen="cf-thailand-deep-south"][aria-pressed="true"]'), null, { timeout: 10000 }).catch(() => {});
  const row = await p.evaluate(() => { const r = document.querySelector('#ml-ds [data-dsopen="cf-thailand-deep-south"]'); return r ? { pressed: r.getAttribute("aria-pressed"), title: r.title, mark: getComputedStyle(r, "::after").content } : null; });
  ok(row && row.pressed === "true" && /^Close .*back to Thailand$/.test(row.title) && /\u2715/.test(row.mark), `${name}: open conflict's Data sets row says it closes (${JSON.stringify(row)})`);
  await p.evaluate(() => document.querySelector('#ml-ds [data-dsopen="cf-thailand-deep-south"]').click()); await p.waitForTimeout(1500);
  s = await p.evaluate(state);
  ok(!s.cf && !s.back && s.pc === "th", `${name}: tapping the open conflict in Data sets again closes it`);
  ok(!errors.length, `${name}: no page errors ${errors.slice(0, 3).join(" | ")}`);
  await ctx.close();
}
{ // a country switch keeps the open tab in the address (#my/cf-thailand-deep-south): Malaysia must not open Thailand's tab
  const { ctx, p } = await newPage({ width: 390, height: 844 });
  await p.goto(base + "#my/cf-thailand-deep-south", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.country === "my" && window.OSAP_CONFLICTS && document.getElementById("cf-back"), null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  const s = await p.evaluate(() => ({ cf: document.documentElement.getAttribute("data-cf"), title: document.getElementById("hdr-title").textContent, hash: location.hash }));
  ok(!s.cf && !/Deep South/.test(s.title) && s.hash === "#my/timeline", `Malaysia opened with Thailand's tab in the address shows Malaysia's own view (${JSON.stringify(s)})`);
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
