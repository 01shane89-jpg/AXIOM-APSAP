// Headless check of "Named in this report" on the full-page report (assets/osap-entities.js, owner 2026-12-21): the entities a
// report names, grouped, with how many reports name each; suggestions marked and separate; a possibly private person counted and never
// listed; tapping one shows every report naming it, newest first, with its days and countries; confirm, merge with a reason and take
// back go to the server and change the page only when it agrees; Free sees a locked line and no file is asked for. Desktop and phone.
// The index is built here by the real rules from planted rows; the decisions run the real commands on an in-memory store.
// Run from the repo root: node tests/entities_report_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { build } from "../tools/entity_index_lib.mjs";
import { run as decide, read, readLog } from "../tools/entity_decisions.mjs";
import { rulesForPage } from "../tools/tiers.mjs";
import { memoryStore } from "./codes_store.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd(), cat = JSON.parse(readFileSync("data/entities/catalogue.json", "utf8"));
const rows = Array.from({ length: 60 }, (_, i) => [i % 3 ? "ir" : "us", "2026-12-" + String(1 + (i % 20)).padStart(2, "0") + "T0" + (i % 10) + ":00", "Planted report " + i + ": Iran and <b>Hezbollah</b> talk", "", "Outlet " + i, "https://outlet.test/" + i, "", i % 5 ? "" : "g"]);
rows.push(["il", "2026-12-20T23:00", "IRGC drill reported", "", "Outlet X", "https://outlet.test/x", "", "m"]);
const ix = build(cat, rows, { built: "2026-12-21T00:38:00Z" }), store = memoryStore();
let failSave = false;
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html", json = (o, s = 200) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
  const m = /^data\/live\/entities\/(\w+)\.json$/.exec(path);
  if (m) return json(m[1] === "_index" ? ix.index : ix.shards[m[1]]);
  if (path === "api/osap-entities") {
    if (req.method === "GET") return json(req.url.includes("log=1") ? { log: await readLog(store, "u") } : await read(store, "u"));
    let b = ""; for await (const c of req) b += c;
    if (failSave) return json({}, 500);
    try { return json(await decide(store, "u", JSON.parse(b))); } catch (e) { return json({ error: e.message }, e.status || 500); }
  }
  if (path === "api/news-archive") return json({ total: 2, exact: true, next: null, results: [{ title: "An old report", link: "https://old.test/1", outlet: "Old Outlet", cc: ["ir"], date: "2014-05-01T00:00", flags: "" }, { title: "Bad link", link: "javascript:alert(1)", outlet: "x", cc: [], date: "2013-05-01", flags: "" }] });
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const REPORT = { id: "planted", title: "Iran and the Revolutionary Guard warn Hezbollah", detail: "Talks were held at the Ministry of Marine Works on Tuesday. Neighbor Jane Exampleperson slept through it.", url: "https://outlet.test/7", news: true };

async function run(label, opts, plan) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts }), asked = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  if (plan) await ctx.route(/\/api\/osap-account/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ gate: true, uid: "u1", owner: false, beta: null, tier: plan, signedIn: true, email: "t@x.test", rules: rulesForPage(), stripe: null }) }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message)); p.on("request", (r) => { if (/data\/(live\/)?entities\/|api\/osap-entities/.test(r.url())) asked.push(r.url()); });
  await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_ENTITIES && window.TSAP && window.TSAP.records.some((r) => r.news), null, { timeout: 90000 });
  if (plan) await p.waitForFunction(() => window.OSAP_TIER.on(), null, { timeout: 20000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForSelector(".tdnews button.tdsth", { timeout: 60000 }); ok(asked.length === 0, `${label}: nothing is read before a report is opened`);
  /* Top stories are drawn again as the news files finish loading: wait until the list stands still, or the tap lands on a row being replaced */
  for (let i = 0, last = ""; i < 15; i++) { const now = await p.evaluate(() => [...document.querySelectorAll(".tdnews .tdsth")].map((x) => x.textContent).join("|")); if (now === last) break; last = now; await p.waitForTimeout(2000); }
  await p.locator(".tdnews button.tdsth").first().click(); await p.waitForSelector("#td-rp [data-named]:not([hidden])", { timeout: 15000 }).catch(() => {});
  ok(await p.$("#td-rp [data-named]:not([hidden])"), `${label}: a full-page report has the panel`);
  if (plan === "free") {
    ok(/Full plan/.test(await p.textContent("[data-named]")) && await p.$("[data-entplans]") && !(await p.$("[data-ent]")), `${label}: Free sees that it is on the Full plan, and no names`);
    await p.waitForTimeout(500); ok(asked.length === 0, `${label}: and no entity file or decision is asked for`);
    ok(!errors.length, `${label}: no page errors ${errors.join(" | ")}`); await ctx.close(); return;
  }
  // a planted report, so what it names is known; the panel is the page's own
  await p.evaluate((r) => window.OSAP_ENTITIES.fill(document.querySelector("#td-rp [data-named]"), r, "us"), REPORT);
  await p.waitForFunction(() => /61|60/.test((document.querySelector('[data-named] .entx') || {}).textContent || ""), null, { timeout: 15000 }).catch(() => {});
  const g = () => p.evaluate(() => [...document.querySelectorAll("[data-named] [data-ent]")].map((b) => ({ t: b.querySelector(".entn").textContent, n: (b.querySelector(".entx") || {}).textContent || "", sug: b.classList.contains("entsug") })));
  let c = await g(), by = (n) => c.find((x) => x.t === n);
  ok(by("Iran") && by("Iran").n === "60 reports" && by("Hezbollah") && by("Islamic Revolutionary Guard Corps") && by("Islamic Revolutionary Guard Corps").n === "1 report", `${label}: the entities it names, each with its count (${c.map((x) => x.t + " " + x.n).join("; ")})`);
  ok(by("Ministry of Marine Works") && by("Ministry of Marine Works").sug, `${label}: a name not on the list is marked suggested`);
  ok(c.filter((x) => x.sug).length === 1, `${label}: two listed names joined by "and" are not suggested as one`);
  const txt = await p.textContent("[data-named]"); ok(!/Exampleperson/.test(txt) && /1 other name/.test(txt), `${label}: a possibly private person is counted, not named`);
  await p.locator("[data-named] [data-ent]", { hasText: "Hezbollah" }).click(); await p.waitForSelector("#ent-view .entrs", { timeout: 15000 });
  const v = await p.evaluate(() => { const q = (s) => [...document.querySelectorAll("#ent-view " + s)]; return { h: q("h1")[0].textContent, n: q(".entrs li").length, d: q(".entrs li .ents").map((x) => Date.parse(x.textContent.match(/\d+ \w{3} \d{4} \d\d:\d\d UTC/)[0])), sum: q(".entsum")[0].textContent, bars: q(".entbars rect").length, dots: q(".entmap circle").length, b: q(".entrs b").length, here: /you are reading/.test(document.querySelector("#ent-view").textContent), sx: document.querySelector("#ent-view").scrollWidth - document.querySelector("#ent-view").clientWidth, foc: document.activeElement.hasAttribute("data-entclose") }; });
  ok(v.h === "Hezbollah" && /60 reports/.test(v.sum) && v.n === 25, `${label}: tapping one opens the reports naming it (${v.sum})`);
  ok(v.d.every((x, i) => !i || x <= v.d[i - 1]), `${label}: newest first`);
  ok(v.bars === 20 && v.dots === 2, `${label}: with its days (${v.bars}) and countries (${v.dots})`);
  ok(v.b === 0, `${label}: a headline's markup is shown as text`);
  ok(v.sx <= 1 && v.foc, `${label}: nothing scrolls sideways (${v.sx} px), focus is on Back`);
  await p.click("[data-entmore]"); await p.click("[data-entmore]"); ok(await p.locator("#ent-view .entrs li").count() === 60, `${label}: Show more reaches every report`);
  ok(/the report you are reading/.test(await p.textContent("#ent-view")), `${label}: the open report is pointed out`);
  await p.click("[data-entarc]"); await p.waitForFunction(() => /2 reports since April 2013/.test(document.querySelector("#ent-view").textContent), null, { timeout: 5000 }).catch(() => {});
  ok(await p.evaluate(() => /An old report/.test(document.querySelector(".entarc").textContent) && ![...document.querySelectorAll("#ent-view a")].some((a) => /^javascript/i.test(a.getAttribute("href")))), `${label}: every year is searched in the Archive, and an unsafe link is dropped`);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/entity-view-${label}.png` });
  await p.keyboard.press("Escape");
  ok(await p.evaluate(() => !window.OSAP_ENTITIES.isOpen() && !document.getElementById("td-page").hidden), `${label}: Escape goes back to the report, which stays open`);
  // decisions
  const sug = () => p.locator("[data-named] [data-ent]", { hasText: "Ministry of Marine Works" });
  await sug().click(); failSave = true; await p.click('[data-entcmd="confirm"]'); await p.waitForSelector(".entsay", { timeout: 5000 });
  ok(/Nothing changed/.test(await p.textContent(".entsay")) && (await read(store, "u")).items.every((x) => x.status === "none"), `${label}: a decision that is not saved says so and changes nothing`);
  failSave = false; await p.click('[data-entcmd="confirm"]'); await p.waitForFunction(() => /Confirmed/.test((document.querySelector(".entsay") || {}).textContent || ""), null, { timeout: 5000 });
  c = await g(); ok(!by("Ministry of Marine Works").sug, `${label}: a confirmed name is no longer a suggestion`);
  await p.click("[data-entsame]"); await p.fill('.entsame input[name="q"]', "hezb"); await p.locator("[data-entpick]", { hasText: "Hezbollah" }).first().click();
  await p.click('.entsame button[type="submit"]'); ok((await readLog(store, "u")).length % 5 === 1, `${label}: a merge without a reason is not sent`);
  await p.fill(".entsame textarea", "Planted reason"); await p.click('.entsame button[type="submit"]'); await p.waitForFunction(() => /now shown with Hezbollah/.test((document.querySelector(".entsay") || {}).textContent || ""), null, { timeout: 5000 }).catch(() => {});
  c = await g(); ok(!by("Ministry of Marine Works") && by("Hezbollah") && /Merged by you/.test(await p.textContent("#ent-view")), `${label}: merged names show as one`);
  await p.click("[data-entlog]"); await p.waitForFunction(() => /Planted reason/.test(document.querySelector("#ent-view").textContent), null, { timeout: 5000 }).catch(() => {}); ok(/Merged\s+Ministry of Marine Works/.test(await p.textContent("#ent-view")), `${label}: the decision record shows what was merged and why`);
  await p.click("#ent-view .entm [data-entback]"); await p.waitForFunction(() => /Taken back/.test((document.querySelector(".entsay") || {}).textContent || ""), null, { timeout: 5000 }).catch(() => {});
  await p.click("[data-entclose]"); c = await g(); ok(by("Ministry of Marine Works") && by("Ministry of Marine Works").sug, `${label}: taking it back makes it a suggestion again`);
  await sug().click(); await p.click('[data-entcmd="reject"]'); await p.waitForSelector("[data-named] [data-entback]", { timeout: 5000 }).catch(() => {});
  c = await g(); ok(!by("Ministry of Marine Works"), `${label}: a name marked as not an entity is not offered again`);
  await p.click("[data-named] [data-entback]"); await p.waitForFunction(() => [...document.querySelectorAll("[data-named] .entsug")].length === 1, null, { timeout: 5000 }).catch(() => {}); c = await g(); ok(by("Ministry of Marine Works"), `${label}: unless that is taken back`);
  const px = await p.evaluate(() => { const g = document.getElementById("td-page"); return g.scrollWidth - g.clientWidth; }); ok(px <= 1, `${label}: the report page does not scroll sideways (${px} px)`);
  ok(!errors.length, `${label}: no page errors ${errors.join(" | ")}`); await ctx.close();
}
const DESK = { viewport: { width: 1440, height: 900 } }, PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
try { await run("desktop", DESK); await run("phone", PHONE); await run("free", DESK, "free"); } catch (e) { console.log("FAIL stopped: " + e.message); fails++; }
await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
