// Headless check of the Easter egg hunt (assets/osap-hunt.js), on a computer and a phone: out of sight before its opening day; after it, in
// the User guide and Search, never opening by itself; each tool button opens its tool with the card still usable; wrong answers bring the
// hint; the sun's height is read from Photo check; the last clue reads the story the player opened; progress is kept; closing it is final.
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
  await p.waitForFunction(() => window.OSAP_GUIDE && window.OSAP_PHOTOCHECK && window.OSAP_THREADSQ && window.TSAP && window.__asapMap, null, { timeout: 90000 });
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
  const ans = async (v) => { await big(); if (await p.$(H + "select")) await p.selectOption(H + "select", v); else await p.fill(H + "input", v); await p.click(H + "form button"); return text(p, "#hunt .huntwon, #hunt .huntmsg"); };
  const go = async () => { await big(); if (await p.$(H + '[data-hunt="hint"]')) await press("hint"); await press("go"); };
  const hit = () => p.evaluate(() => { const b = document.querySelector("#hunt .hunthead button").getBoundingClientRect(), e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!(e && e.closest("#hunt")); });
  await p.waitForTimeout(1500); say(!(await p.$("#hunt")) && !(await p.evaluate(() => !!window.OSAP_HUNT)), "open day: it does not open or load by itself");
  await p.evaluate(() => window.OSAP_GUIDE.open()); await p.click("[data-ghunt]"); await p.waitForSelector("#hunt"); await shot(p, name + "-1");
  say(/0 of 5/.test(await text(p, "#hunt")) && !(await p.evaluate(() => window.OSAP_GUIDE.isOpen())), "the User guide starts it");
  say(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && (() => { const r = document.querySelector("#hunt").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()), "the card fits the screen");
  const near = (at, d) => p.evaluate(([a, d]) => { const c = window.__asapMap.getCenter(); return Math.abs(c.lat - a[0]) < d && Math.abs(c.lng - a[1]) < d; }, [at, d]), solved = async (v) => /^Solved/.test(await ans(v));
  // 1
  say(/Not quite/.test(await ans(K.isleNot[0])) && !(await p.$(H + ".hunthint")), "one wrong answer: try again"); await ans(K.isleNot[1]); say(!!(await p.$(H + ".hunthint")), "a second one brings the hint");
  await go(); say(await near(K.isleAt, .01) && await hit(), "1: the button goes to the place, with the card in reach"); say(await solved(K.isle), "1: solved"); await press("next");
  // 2
  await go(); say(await near(K.wreck, .01), "2: the button goes to the place"); say(!(await solved(K.shipNot[0])) && await solved(K.ship[0]), "2: solved"); await press("next");
  // 3
  await go(); await p.waitForFunction(() => window.OSAP_DISASTERX.list().some((x) => x.id === "heat" && x.on) && document.querySelector(".hdcard")); await p.fill(".hdcard input[type=date]", K.fireDay); say(await p.inputValue(".hdcard input[type=date]") === K.fireDay && await hit(), "3: the heat layer opens and takes the date, with the card in reach"); await shot(p, name + "-2");
  say(!(await solved(K.fireNot[0])) && await solved(K.fire[0]), "3: solved"); await press("next"); say(!(await p.evaluate(() => window.OSAP_DISASTERX.list().some((x) => x.id === "heat" && x.on))), "3: the heat layer is switched off again");
  // 4: the height is read from Photo check, not assumed
  await go(); await p.waitForFunction(() => window.OSAP_PHOTOCHECK.isOpen()); await p.fill("#phc-d", K.day); await p.fill("#phc-t", K.time); await p.fill("#phc-o", K.off); await p.press("#phc-o", "Enter"); await p.waitForTimeout(500); await shot(p, name + "-3");
  const el = ((await text(p, "#phc .phc-sun")).match(/elevation (-?[\d.]+)/) || [])[1]; say(await hit(), "4: the card stays in reach"); say(await solved(el || "90"), "4: solved with the height Photo check gives"); await press("next"); say(!(await p.evaluate(() => window.OSAP_PHOTOCHECK.isOpen())), "4: the next clue closes the tool it opened");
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
