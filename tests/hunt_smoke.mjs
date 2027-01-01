// Headless check of the Easter egg hunt (assets/osap-hunt.js), on a computer and a phone: out of sight before its opening day; after it, in
// the User guide and Search, never opening by itself; each tool button opens its tool with the card still usable; wrong answers bring the
// hint; the shadow is really drawn on the map; the last clue reads the story the player opened; progress is kept; closing it is final.
// The news story is a fixture. External hosts are blocked. SHOTS=dir saves screenshots.
// Run from the repo root: node tests/hunt_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { answers } from "../tools/hunt_pack.mjs"; // the answers stay packed: this repository is public
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd(), SHOTS = process.env.SHOTS || "";
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const b = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const DAY = new Date().toISOString().slice(0, 10), U = (i) => "https://news.example.com/" + i, TID = "9e7493c08f0c";
const THREADS = { schema: "osap-threads/1", asof: DAY + " 10:00Z", method: "fixture", cc: "us", hours: 72, threads: [{ id: TID, t: "Fixture story", u: U(0), s: "Outlet 0", d0: DAY + "T01:18", d: DAY + "T03:13", n: 3, r: 3, k: { state: 0, public: 0, other: 3 }, o: { dom: 3, out: 0, unk: 0 }, w: ["fixture"], fp: "0".repeat(64),
  rows: [0, 1, 2].map((i) => ["Outlet " + i, "other", "dom", "us", DAY + "T01:18", U(i), "Fixture story " + i, 0, 0]), parts: [], dev: [], names: [], links: [], lin: { rules: "lineage-v1", o: 3, k: [2, 0], a: [[1, "n", "Outlet 0", 0, "", ""], [2, "n", "Outlet 0", 0, "", ""]] } }] };
const H = "#hunt ", K = answers();
async function start(opts, when, query) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts }); await ctx.clock.setSystemTime(new Date(when));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/\/data\/live\/threads\/us\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: "window.OSAP_THREADS=" + JSON.stringify(THREADS) + ";" }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message)); p.setDefaultTimeout(15000);
  await p.goto(base + (query || "") + "#us/news", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_GUIDE && window.OSAP_ILLUM && window.OSAP_PHOTOCHECK && window.OSAP_THREADSQ && window.TSAP && window.__asapMap, null, { timeout: 90000 });
  return { ctx, p, errors };
}
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, n + ".png") }); };
const text = (p, s) => p.evaluate((q) => (document.querySelector(q) || {}).textContent || "", s);
async function before() {
  const { ctx, p } = await start({ viewport: { width: 1300, height: 900 } }, "2027-01-14T23:59:00Z", "?hunt=1");
  await p.evaluate(() => window.OSAP_GUIDE.open());
  ok(await p.evaluate(() => window.OSAP_GUIDE.hunt === null && !document.querySelector("[data-ghunt]") && !document.querySelector("#hunt") && !window.OSAP_HUNT), "before 15 January, 9 AM in Tokyo, it is nowhere, even with the link");
  await ctx.close();
}
async function play(name, opts) {
  const say = (c, m) => ok(c, name + ": " + m), phone = name === "phone";
  const { ctx, p, errors } = await start(opts, "2027-01-15T00:00:30Z");
  const press = (k) => p.click(H + `[data-hunt="${k}"]`), big = async () => { if (await p.$("#hunt.small")) await press("small"); };
  const ans = async (v) => { await big(); await p.fill(H + "input", v); await p.click(H + "form button"); return text(p, "#hunt .huntwon, #hunt .huntmsg"); };
  const go = async () => { await big(); if (await p.$(H + '[data-hunt="hint"]')) await press("hint"); await press("go"); };
  const hit = () => p.evaluate(() => { const b = document.querySelector("#hunt .hunthead button").getBoundingClientRect(), e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!(e && e.closest("#hunt")); });
  await p.waitForTimeout(1500); say(!(await p.$("#hunt")) && !(await p.evaluate(() => !!window.OSAP_HUNT)), "open day: it does not open or load by itself");
  await p.evaluate(() => window.OSAP_GUIDE.open()); await p.click("[data-ghunt]"); await p.waitForSelector("#hunt"); await shot(p, name + "-1");
  say(/0 of 5/.test(await text(p, "#hunt")) && !(await p.evaluate(() => window.OSAP_GUIDE.isOpen())), "the User guide starts it");
  say(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && (() => { const r = document.querySelector("#hunt").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()), "the card fits the screen");
  // 1: the night tool, on a phone too, where an open report is the whole page
  say(/Not quite/.test(await ans(K.late[0])) && !(await p.$(H + ".hunthint")), "one wrong answer: try again"); await ans(K.late[2]); say(!!(await p.$(H + ".hunthint")), "a second one brings the hint");
  await go(); await p.waitForSelector("#brief input[name=start]"); await p.fill("#brief input[name=start]", K.night); await p.click("#brief form button[type=submit]");
  await p.waitForFunction((t) => ((document.querySelector("#brief table.ilt tbody tr") || {}).textContent || "").includes(t), K.moonRow); await shot(p, name + "-2");
  say((await text(p, "#brief table.ilt tbody tr")).includes(K.moonRow) && await hit(), "Night illumination gives the time, with the card in reach"); say(/^Solved/.test(await ans(K.moon)), "and that solves it");
  await press("next"); say(await p.evaluate(() => !document.documentElement.classList.contains("briefing")), "the next clue closes the tool it opened");
  // 2, 3
  await go(); say(await p.evaluate((a) => { const c = window.__asapMap.getCenter(); return Math.abs(c.lat - a[0]) < .001 && Math.abs(c.lng - a[1]) < .001; }, K.grid), "the canal button goes to the grid"); await ans(K.canal[1]); await press("next");
  await go(); await p.waitForFunction(() => window.OSAP_DISASTERX.list().some((x) => x.id === "heat" && x.on)); say(await hit(), "the heat layer opens, with the card in reach"); say(/Not quite/.test(await ans(K.lavaNot[1])) && /^Solved/.test(await ans(K.lava)), "the first day with heat solves it"); await press("next");
  say(!(await p.evaluate(() => window.OSAP_DISASTERX.list().some((x) => x.id === "heat" && x.on))), "the heat layer is switched off again");
  // 4: the shadow, drawn on the map
  say(await p.evaluate(async () => { const i = document.querySelector("#hunt img"); await i.decode(); return i.naturalWidth > 300; }), "the satellite picture is shown");
  await go(); await p.waitForFunction(() => window.OSAP_PHOTOCHECK.isOpen()); await p.fill("#phc-d", K.day); await p.fill("#phc-o", K.off); await p.click('#phc [data-phc="draw"]'); await p.waitForTimeout(700);
  for (const [lat, lon] of [K.foot, K.tip]) { const q = await p.evaluate(([a, b]) => { const m = window.__asapMap, c = m.latLngToContainerPoint([a, b]), r = m.getContainer().getBoundingClientRect(); return [r.left + c.x, r.top + c.y]; }, [lat, lon]); await (phone ? p.touchscreen.tap(...q) : p.mouse.click(...q)); await p.waitForTimeout(600); }
  await shot(p, name + "-3"); const run = ((await text(p, "#phc .phc-runs b")).match(/\d\d:\d\d/) || [""])[0];
  say(run.slice(0, 4) === K.shadow[0].slice(0, 4), "the shadow drawn on the map gives the time" + (run ? "" : ": nothing read")); say(/^Solved/.test(await ans(run || "0:00")), "and that solves it"); await press("next");
  // 5: a real trail, here a fixture
  say(/trail first/.test(await ans("Outlet 0")), "the last clue asks for a story first");
  await p.evaluate((id) => window.OSAP_THREADSQ.load("us", () => window.OSAP_THREADSQ.open("us", id)), TID); await p.waitForSelector("#thv [data-thtab=all]"); await p.click("#thv [data-thtab=all]"); await shot(p, name + "-4");
  say(/Not that one/.test(await ans("Outlet 2")) && /^Solved\. 2 outlets lead back to Outlet 0/.test(await ans("outlet 0")), "it accepts only the outlet the reports lead back to");
  await press("next"); await p.waitForTimeout(500); await shot(p, name + "-5");
  const [dl] = await Promise.all([p.waitForEvent("download"), press("save")]); say(/\.png$/.test(dl.suggestedFilename()) && /5 of 5/.test(await text(p, "#hunt")), "five of five, and the badge saves as a picture");
  // kept, and closed for good
  await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector("#hunt", { timeout: 60000 }); say(/5 of 5/.test(await text(p, "#hunt")), "a reload keeps the card and the progress");
  await press("close"); await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.__asapMap && window.OSAP_GUIDE, null, { timeout: 60000 }); await p.waitForTimeout(1500); say(!(await p.$("#hunt")), "once closed it stays closed");
  say(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : "")); await ctx.close();
}
const one = (f) => f.catch((e) => ok(false, "stopped: " + e.message.slice(0, 400)));
await Promise.all([one(before()), one(play("computer", { viewport: { width: 1400, height: 900 } })), one(play("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }))]);
await browser.close(); server.close(); console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
