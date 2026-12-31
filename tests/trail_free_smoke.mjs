// The trail behind a story, on every plan (owner 30 Dec 2026: two plans, Free and Full; tools/tiers.mjs). A Free account opens Go
// deeper on a country's Today and on World, reads every tab, shares it and plays it on the map; Story coverage and the claim
// ledger stay Full and their files are never received; signed out nothing is. The trails here are made up from the stored stories,
// and the server answers as the edge gate does: 401 signed out, 402 for a file the plan does not open.
// Run from the repo root: node tests/trail_free_smoke.mjs   (needs the playwright package and Chromium; OUT=dir keeps screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import fs from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { rulesForPage, tierOfPath, allows } from "../tools/tiers.mjs";
const OUT = process.env.OUT || "", root = process.cwd();
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const read = (f, k) => { const w = {}; new Function("window", fs.readFileSync(join(root, f), "utf8"))(w); return w[k]; };
const DAY = new Date().toISOString().slice(0, 10);
// a country's trail file: one trail for each story Today can show there, each carrying that story's own link and a second outlet
const stories = (cc) => { try { return read(`data/live/stories/${cc}.js`, "OSAP_STORIES").stories; } catch { return []; } };
const WORLD = stories("ww");
function trails(cc) {
  const T = [...WORLD, ...(cc === "ww" ? [] : stories(cc))].filter((s) => (s.src || []).length > 1).map((s, n) => ({ id: "t" + n, t: s.t, u: s.u, s: s.s, d0: s.d0, d: s.d, n: s.src.length, r: s.src.length, k: s.k, o: s.o, w: ["test"], fp: "0".repeat(64),
    rows: s.src.map((r) => r.slice(0, 9)), parts: [], dev: [], names: [], links: [] }));
  return { schema: "osap-threads/1", asof: DAY + " 10:00Z", method: "Made up for a test.", cc, hours: 72, threads: T };
}

let plan = "free", signedIn = true, served = [];
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (/^(data|source)\//.test(path) && !signedIn) { res.writeHead(401); res.end("/* osap-locked */"); return; }
  if (/^(data|source)\//.test(path) && !allows(plan, tierOfPath(path))) { res.writeHead(402); res.end("/* osap-locked */"); return; }
  if (/^data\/live\/(threads|stories|ledger|trail-day)/.test(path)) served.push(path);
  const m = /^data\/live\/threads\/([a-z]{2,3})\.js$/.exec(path); if (m) { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end("window.OSAP_THREADS=" + JSON.stringify(trails(m[1])) + ";"); return; }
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
const sheet = (p) => p.evaluate(() => { const e = document.querySelector("#tierdlg"); return !!e && !e.hidden && e.getClientRects().length > 0; });
const DEEP = ".tdnews [data-tdtool=deep]:visible";
for (const [name, hash, vp] of [["World, desktop", "#ww/timeline", null], ["World, phone", "#ww/timeline", { width: 390, height: 844 }], ["a country, desktop", "#us/timeline", null]]) {
  const { ctx, p, errors } = await open("free", hash, vp);
  await p.waitForSelector(DEEP, { timeout: 60000 }).catch(() => {});
  const g = await p.evaluate(() => ({ deep: document.querySelectorAll(".tdnews [data-tdtool=deep]").length, marked: document.querySelectorAll(".tdnews [data-tdtool=deep] .tdmid, .tdnews [data-tdtool=map] .tdmid, .tdnews [data-tdtool=share] .tdmid").length, mid: /\bMid\b/.test(document.getElementById("today").textContent), day: /Today's full trail/.test(document.getElementById("today").textContent) }));
  if (/^World/.test(name)) ok(await p.evaluate(() => { const s = [...document.querySelectorAll(".tdnews .tdst")].find((a) => a.querySelector(".tdtag.brk")); return !s || !!s.querySelector("[data-tdtool=deep]"); }), `Free, ${name}: a story breaking now has Go deeper too`);
  ok(g.deep > 0 && !g.marked && !g.mid && !g.day, `Free, ${name}: Go deeper is on ${g.deep} stories with no plan mark ` + JSON.stringify(g));
  await p.locator(DEEP).first().click(); await p.waitForSelector("#thv .thtabs", { timeout: 15000 }).catch(() => {});
  ok(!(await sheet(p)) && await p.locator("#thv .thtabs").count() === 1, `Free, ${name}: the trail opens, not the plans sheet`);
  const lens = {};
  for (const tab of ["parts", "dev", "check", "conn", "all"]) { await p.locator(`#thv .thtabs [data-thtab="${tab}"]`).click(); await p.waitForTimeout(200); lens[tab] = await p.evaluate(() => document.querySelector("#thv .thbody").innerText.length); }
  ok(Object.values(lens).every((n) => n > 30), `Free, ${name}: every tab has something to read ` + JSON.stringify(lens));
  ok(await p.locator("#thv .thbody ul.ths > li").count() > 1 && !/part of the (Mid|Full) plan/.test(await p.evaluate(() => document.querySelector("#thv").innerText)), `Free, ${name}: All reports lists the reports, and nothing says the trail is paid`);
  ok(await p.locator("#thv [data-thshare]").count() === 1 && await p.locator("#thv [data-thmap]").count() === 1, `Free, ${name}: Share this trail and Play on the map are offered`);
  if (OUT) await p.screenshot({ path: join(OUT, `trail-${name.replace(/\W+/g, "-")}.png`) });
  ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `Free, ${name}: nothing runs off the side`);
  await p.locator("#thv [data-thmap]").click(); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => window.OSAP_TRAILMAP.isOpen()), `Free, ${name}: the trail plays on the map`);
  ok(served.some((f) => /threads\//.test(f)) && !served.some((f) => /stories|ledger|trail-day/.test(f)), `Free, ${name}: trail files received; no Story coverage, claim ledger or old one-a-day file ` + JSON.stringify([...new Set(served)]));
  ok(!errors.length, `Free, ${name}: no page errors ` + (errors[0] || ""));
  await ctx.close();
}
{ // the paid neighbours keep their lock
  const { ctx, p, errors } = await open("free", "#us/timeline");
  await p.waitForSelector("#td-cover", { state: "attached", timeout: 60000 }); await p.waitForTimeout(2500);
  const t = await p.evaluate(() => (document.querySelector("#td-cover") || {}).innerText || "");
  ok(/part of the Full plan/.test(t) && /Follow the trail/.test(t) && !/\bMid\b/.test(t), "Free: Story coverage says it is Full and points to Follow the trail: " + t.slice(0, 160));
  ok(!errors.length, "Free, Story coverage: no page errors " + (errors[0] || "")); await ctx.close();
}
{ // signed out: asked for by hand, a trail is refused
  signedIn = false; served = []; const r = await fetch(`http://127.0.0.1:${server.address().port}/data/live/threads/us.js`); ok(r.status === 401 && !served.length, "signed out: a trail is refused"); signedIn = true;
}
{
  const { ctx, p, errors } = await open("full", "#us/timeline"); await p.waitForSelector("#td-cover .cvlist", { timeout: 60000 }).catch(() => {});
  ok(await p.locator("#td-cover .cvlist").count() > 0 && !served.includes("data/live/trail-day.js"), "Full: Story coverage opens"); ok(!errors.length, "Full: no page errors " + (errors[0] || "")); await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : "all passed"); process.exit(fails ? 1 : 0);
