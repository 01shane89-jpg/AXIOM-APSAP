// The Free plan's one full trail a day, in a real browser (assets/osap-threads.js loadDay, assets/osap-coverage.js dayHtml,
// assets/osap-today.js dayOf). A Free account sees "Today's full trail" on Today, and Go deeper opens every tab of it with the
// trail on the map and Share; any other story's trail opens the plans sheet and no threads file is ever received. Mid never asks
// for the day's file. The server here answers as the edge gate does: 402 for a file the plan does not open (tools/tiers.mjs).
// Run from the repo root: node tests/trail_day_smoke.mjs   (needs the playwright package and Chromium; OUT=dir keeps screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import fs from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { rulesForPage, tierOfPath, allows } from "../tools/tiers.mjs";
import { dayTrail } from "../tools/trail_day.mjs";
const OUT = process.env.OUT || "", root = process.cwd();
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const read = (f, k) => { const w = {}; new Function("window", fs.readFileSync(join(root, f), "utf8"))(w); return w[k]; };
let world; try { world = read("data/live/stories/ww.js", "OSAP_STORIES").stories; } catch (e) { console.log("SKIP: no stored World story coverage"); process.exit(0); }
const cache = {}, threadsOf = (cc) => { if (!(cc in cache)) try { cache[cc] = read(`data/live/threads/${cc}.js`, "OSAP_THREADS").threads; } catch (e) { cache[cc] = []; } return cache[cc]; };
const DAY = dayTrail(null, world, threadsOf, Date.now(), { asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z", method: "Test", hours: 72 });
if (!DAY) { console.log("SKIP: no stored story qualifies for the day's trail"); process.exit(0); }
const T0 = DAY.threads[0];

let plan = "free", served = [];
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (/^(data|source)\//.test(path) && !allows(plan, tierOfPath(path))) { res.writeHead(402); res.end("/* osap-locked */"); return; }
  if (/^data\/live\/(threads\/|trail-day)/.test(path)) served.push(path);
  if (path === "data/live/trail-day.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end("window.OSAP_TRAIL_DAY=" + JSON.stringify(DAY) + ";"); return; }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
async function open(tier, hash, vp) {
  plan = tier; served = [];
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp || { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-auth", JSON.stringify({ access_token: "tok", refresh_token: "tok", until: Date.now() + 36e5 })); } catch (e) {} });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const acct = { gate: true, signedIn: true, uid: "u1", email: "tester@example.com", tier, owner: false, staff: null, qa: null, terms: { version: 999, accepted: true, at: "2026-12-21T00:00:00Z" }, rules: { ...rulesForPage(), course: null }, stripe: null };
  await ctx.route(/\/api\/osap-account/, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(acct) }));
  await ctx.route(/\/\.netlify\/identity\//, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ id: "u1", email: acct.email, app_metadata: { roles: [tier] }, access_token: "tok", refresh_token: "tok", expires_in: 3600 }) }));
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/${hash}`, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_TIER && window.OSAP_TIER.on() && window.OSAP_THREADSQ, null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) (window.OSAP_TODAY.show || window.OSAP_TODAY.open)(); });
  return { ctx, p, errors };
}
const txt = (p, s) => p.evaluate((s) => (document.querySelector(s) || {}).innerText || "", s);
const sheet = (p) => p.evaluate(() => { const e = document.querySelector("#tierdlg"); return !!e && !e.hidden && e.getClientRects().length > 0; });

for (const [name, vp] of [["desktop", null], ["phone", { width: 390, height: 844 }]]) {
  const { ctx, p, errors } = await open("free", "", vp);
  await p.waitForSelector("#td-cover .cvday", { timeout: 60000 }).catch(() => {});
  const card = await txt(p, "#td-cover");
  ok(/Today's full trail/.test(card) && /part of the Mid plan/.test(card), `Free ${name}: Story coverage shows the day's trail and says the rest is Mid`);
  if (OUT) { await p.locator("#td-cover").scrollIntoViewIfNeeded(); await p.screenshot({ path: join(OUT, `day-card-${name}.png`) }); }
  await p.locator("#td-cover [data-cvdeep]").first().click();
  await p.waitForSelector("#thv .thtabs", { timeout: 10000 });
  const lens = {};
  for (const tab of ["parts", "dev", "check", "conn", "all"]) { await p.locator(`#thv .thtabs [data-thtab="${tab}"]`).click(); lens[tab] = (await txt(p, "#thv .thbody")).length; }
  ok(Object.values(lens).every((n) => n > 80), `Free ${name}: every tab of the trail opens ` + JSON.stringify(lens));
  ok(await p.locator("#thv .thbody ul.ths > li").count() === T0.rows.length, `Free ${name}: All reports lists every report the trail holds`);
  ok(await p.locator("#thv [data-thshare]").count() === 1 && await p.locator("#thv [data-thmap]").count() === 1, `Free ${name}: Share this trail and Play on the map are offered`);
  if (OUT) await p.screenshot({ path: join(OUT, `day-trail-${name}.png`) });
  if (name === "desktop") {
    ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), "Free: nothing runs off the side");
    // a link to another story's trail: the plans, not the trail
    const go = await p.evaluate(() => { document.querySelector('#thv [data-thtab="conn"]').click(); const n = [...document.querySelectorAll("#thv [data-thname]")]; for (const b of n) { const nm = b.getAttribute("data-thname"); [...document.querySelectorAll("#thv [data-thname]")].find((x) => x.getAttribute("data-thname") === nm).click(); const g = document.querySelector("#thv [data-thgo]"); if (g) { g.click(); return true; } } return false; });
    if (go) ok(await sheet(p) && !(await p.evaluate(() => window.OSAP_THREADSQ.isOpen())), "Free: Go deeper on a connected story opens the plans sheet");
    else console.log("NOTE no connected story with a trail in the stored data");
    // called directly, another story's trail says it is Mid and shows no report
    const other = await p.evaluate(([cc, id]) => { window.OSAP_THREADSQ.open(cc === "us" ? "gb" : "us", id); const t = document.querySelector("#thv .thbody").innerText, n = document.querySelectorAll("#thv ul.ths li").length; window.OSAP_THREADSQ.close(); return { t, n }; }, [DAY.cc, T0.id]);
    ok(/part of the Mid plan/.test(other.t) && other.n === 0, "Free: any other trail opened directly shows no report and names the plan");
  }
  ok(!served.some((f) => /threads\//.test(f)) && served.includes("data/live/trail-day.js"), `Free ${name}: the one trail file is received and no threads file`);
  ok(!errors.length, `Free ${name}: no page errors ` + (errors[0] || ""));
  await ctx.close();
}
{ // the trail on the map, from the day's file alone
  const { ctx, p, errors } = await open("free", "");
  await p.waitForSelector("#td-cover .cvday", { timeout: 60000 });
  await p.locator("#td-cover [data-cvdeep]").first().click(); await p.locator("#thv [data-thmap]").click(); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => window.OSAP_TRAILMAP.isOpen()), "Free: the day's trail plays on the map");
  ok(!errors.length, "Free: no page errors on the map " + (errors[0] || "")); await ctx.close();
}
{ // a country's Today: a story the Free plan has no trail for shows its tools marked Mid, never "Loading"
  const { ctx, p } = await open("free", "#" + (DAY.cc === "us" ? "gb" : "us") + "/timeline"); await p.waitForTimeout(6000);
  const t = await p.evaluate(() => [...document.querySelectorAll(".tdacts")].map((e) => e.innerText));
  ok(!t.some((x) => /Loading Go deeper/.test(x)), `Free: no story waits for a trail its plan cannot load (${t.length} stories)`);
  const d = await txt(p, "#td-cover"); ok(/Today's full trail/.test(d) && !/Loading/.test(d), "Free: the day's trail shows on a country's Today too");
  const b = p.locator(".tdacts .tdtool:has(.tdmid)").first();
  if (await b.count()) { await b.click(); ok(await sheet(p), "Free: a story tool marked Mid opens the plans sheet"); }
  await ctx.close();
}
{
  const { ctx, p } = await open("mid", ""); await p.waitForSelector("#td-cover .cvlist", { timeout: 60000 });
  ok(!/Today's full trail/.test(await txt(p, "#td-cover")) && !served.includes("data/live/trail-day.js"), "Mid: full Story coverage, and the day's file is never asked for"); await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : "all passed"); process.exit(fails ? 1 : 0);
