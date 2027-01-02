// Headless check of the weekly Easter egg hunt (assets/osap-hunt.js), on a computer and a phone: out of sight before its opening day; after
// it, in the User guide and Search, never opening by itself; a click on an egg starts its clock and no other; answers are marked one by one
// and what was typed is kept; each tool button opens its tool with the card still usable, and the tools used are counted; score and badges
// come back from the account after a reload; closing it is final. The server part is the real function with a stand-in store and account.
// The news story is a fixture. External hosts are blocked. SHOTS=dir saves screenshots.
// Run from the repo root: node tests/hunt_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import hunt, * as FN from "../netlify/functions/osap-hunt.mjs";
import { answers } from "../tools/hunt_pack.mjs"; // the answers stay packed: this repository is public
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd(), SHOTS = process.env.SHOTS || "";
const server = createServer(async (req, res) => {
  if (req.url.startsWith("/api/osap-hunt")) { let b = ""; for await (const x of req) b += x; const r = await hunt(new Request(base + req.url.slice(1), { method: req.method, headers: req.headers, body: b || undefined })); res.writeHead(r.status, { "content-type": "application/json" }); res.end(await r.text()); return; }
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const b = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const DAY = new Date().toISOString().slice(0, 10), U = (i) => "https://news.example.com/" + i, TID = "9e7493c08f0c";
const THREADS = { schema: "osap-threads/1", asof: DAY + " 10:00Z", method: "fixture", cc: "us", hours: 72, threads: [{ id: TID, t: "Fixture story", u: U(0), s: "Outlet 0", d0: DAY + "T01:18", d: DAY + "T03:13", n: 3, r: 3, k: { state: 0, public: 0, other: 3 }, o: { dom: 3, out: 0, unk: 0 }, w: ["fixture"], fp: "0".repeat(64),
  rows: [0, 1, 2].map((i) => ["Outlet " + i, "other", "dom", "us", DAY + "T01:18", U(i), "Fixture story " + i, 0, 0]), parts: [], dev: [], names: [], links: [], lin: { rules: "lineage-v1", o: 3, k: [2, 0], a: [[1, "n", "Outlet 0", 0, "", ""], [2, "n", "Outlet 0", 0, "", ""]] } }] };
let chat = "";   // who the chat board is open to: nobody, until a check below adds its own player (the computer and the phone run at once)
globalThis.Netlify = { env: { get: (k) => (k === "OSAP_HUNT_TESTERS" ? "id:tester" : k === "OSAP_BOARD" ? chat : "") } };
const DB = new Map(); let now = Date.UTC(2027, 0, 8, 0, 0, 30);
FN.useStore(() => ({ get: async (k) => DB.get(k) || null, getWithMetadata: async (k) => (DB.has(k) ? { data: structuredClone(DB.get(k)), etag: "x" } : null), setJSON: async (k, v) => { DB.set(k, structuredClone(v)); return { modified: true }; } }));
FN.useWho(async (r) => ({ id: (r.headers.get("authorization") || "").slice(7) })); FN.useNow(() => now); FN.useStory(async (r, s) => (s && s.cc === "us" && s.id === TID ? THREADS.threads[0] : null));
const H = "#hunt ", K = answers(), ONE = "w1-isle", TWO = "w1-ship", HOT = "w1-fire", SKY = "w1-sun", ECHO = "w1-echo";
async function start(opts, when, query, tester) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts }); await ctx.clock.setSystemTime(new Date(when));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/\/data\/live\/threads\/us\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: "window.OSAP_THREADS=" + JSON.stringify(THREADS) + ";" }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  await ctx.addInitScript((t) => { const set = setInterval(() => { if (window.OSAP_TIER) { clearInterval(set); if (t) window.OSAP_TIER.token = () => Promise.resolve(t); } }, 20); }, tester ? "" : opts.isMobile ? "phone" : "computer");
  if (tester) await ctx.addInitScript(() => { let T; Object.defineProperty(window, "OSAP_TIER", { configurable: true, get: () => T, set: (v) => { T = v; T.hunt = () => true; T.token = () => Promise.resolve("tester"); } }); });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message)); p.setDefaultTimeout(15000);
  await p.goto(base + (query || "") + "#us/news", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_GUIDE && window.OSAP_PHOTOCHECK && window.OSAP_THREADSQ && window.TSAP && window.__asapMap, null, { timeout: 90000 });
  return { ctx, p, errors };
}
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, n + ".png") }); };
const text = (p, s) => p.evaluate((q) => (document.querySelector(q) || {}).textContent || "", s);
async function before() {
  const { ctx, p } = await start({ viewport: { width: 1300, height: 900 } }, "2027-01-07T23:59:00Z", "?hunt=1");
  await p.evaluate(() => window.OSAP_GUIDE.open());
  ok(await p.evaluate(() => window.OSAP_GUIDE.hunt === null && !document.querySelector("[data-ghunt]") && !document.querySelector("#hunt") && !window.OSAP_HUNT) && !(await p.evaluate(() => { window.OSAP_GUIDE.close(); document.querySelector('[data-tidy="set"]').click(); return !!document.querySelector('[data-tp="@hunt"]') || !document.querySelector('[data-tp="@guide"]'); })), "before 8 January, 9 AM in Tokyo, it is nowhere, even with the link");
  await ctx.close();
}
/* the owner and the testers, before the day: in the User guide and in Search with no special link, and the server agrees */
async function team(name, opts) {
  now = Date.UTC(2027, 0, 1, 9);
  const { ctx, p, errors } = await start(opts, "2027-01-01T09:00:00Z", "", true);
  await p.waitForFunction(() => window.OSAP_GUIDE.hunt); await p.waitForTimeout(800);
  ok(!(await p.$("#hunt")), name + ", tester before the day: it does not open by itself");
  await p.evaluate(() => window.OSAP_GUIDE.open()); await p.click("[data-ghunt]"); await p.waitForSelector(H + ".hunteggs");
  const lists = await p.$$eval(H + ".hunteggs", (u) => u.map((x) => x.querySelectorAll("button").length));
  ok(lists.length && lists.every((x) => x === 5) && !errors.length, name + ", tester before the day: the User guide has it, five eggs for each week that is ready");
  await p.click(H + '[data-hunt="close"]'); await p.evaluate(() => { const b = [...document.querySelectorAll('[data-tidy="set"]')]; (b.find((x) => x.getBoundingClientRect().width) || b[0]).click(); });
  await p.click('[data-tp="@hunt"]'); await p.waitForSelector(H + ".hunteggs"); ok(!errors.length, name + ", tester before the day: Settings has its own row for it, and it opens");
  await ctx.close(); now = Date.UTC(2027, 0, 8, 0, 0, 30);
}
async function play(name, opts) {
  const say = (c, m) => ok(c, name + ": " + m), phone = name === "phone";
  const { ctx, p, errors } = await start(opts, "2027-01-08T00:00:30Z");
  const press = (k) => p.click(H + `[data-hunt="${k}"]`), big = async () => { if (await p.$("#hunt.small")) await press("small"); };
  const fill = async (o) => { await big(); for (const k in o) await p.fill(H + `input[name="${k}"]`, String(o[k])); };
  const idle = () => p.waitForFunction(() => { const h = document.querySelector("#hunt"); return h && !h.hasAttribute("aria-busy"); });
  const ans = async (o) => { await fill(o); await p.click(H + "form button"); await idle(); return text(p, "#hunt .huntwon, #hunt .huntmsg"); };
  const hint = async () => { await press("hint"); await idle(); }, go = async () => { await big(); if (!(await p.$(H + '[data-hunt="go"]'))) await hint(); await press("go"); };
  const egg = async (id) => { await p.click(H + `[data-id="${id}"]`); await idle(); }, all = async () => { await big(); await press("all"); };
  const hit = () => p.evaluate(() => { const b = document.querySelector("#hunt .hunthead button").getBoundingClientRect(), e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!(e && e.closest("#hunt")); });
  await p.waitForTimeout(1500); say(!(await p.$("#hunt")) && !(await p.evaluate(() => !!window.OSAP_HUNT)), "open day: it does not open or load by itself");
  await p.evaluate(() => window.OSAP_GUIDE.open()); await p.click("[data-ghunt]"); await p.waitForSelector(H + ".hunteggs"); await idle(); await shot(p, name + "-1");
  say(/0 of 5/.test(await text(p, "#hunt")) && !(await p.evaluate(() => window.OSAP_GUIDE.isOpen())), "the User guide starts it");
  say(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && (() => { const r = document.querySelector("#hunt").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()), "the card fits the screen");
  const R = K.right, W = K.wrong, solved = async (v) => /^Solved/.test(await ans(v)), mins = (n) => { now += n * 6e4; };
  say((await p.$$(H + ".hunteggs button")).length === 5 && !/Clock running/.test(await text(p, "#hunt")), "five eggs, and no clock runs yet");
  // 1
  await egg(ONE); await shot(p, name + "-2"); say(/Clock running/.test(await text(p, H + ".huntclock")) && !(await p.$(H + ".hunthint")) && !(await p.$(H + '[data-hunt="go"]')), "a click on an egg starts its clock: the question alone, no hint and no shortcut");
  await all(); say((await text(p, "#hunt")).split("Clock running").length === 2, "only that egg's clock runs"); await egg(ONE);
  say(/^4 of 5 right/.test(await ans({ ...R[ONE], saw: W[ONE].saw })) && (await p.$$(H + ".bad")).length === 1 && (await p.$$(H + ".good")).length === 4, "one wrong answer: that one is marked, the others are kept as right"); await shot(p, name + "-3");
  await hint(); await hint(); await hint(); say((await p.$$(H + ".hunthint")).length === 3 && !(await p.$(H + '[data-hunt="hint"]')) && await p.inputValue(H + "input[name=name]") === R[ONE].name, "hints come one at a time and keep what was typed");
  await go(); await big(); await p.waitForTimeout(1200); say(await p.evaluate(() => window.__asapMap.getZoom() < 6) && await hit() && await p.inputValue(H + "input[name=name]") === R[ONE].name, "the button opens a wide satellite map, not the answer");
  say(await solved(R[ONE]) && /Satellite base map ✓/.test(await text(p, "#hunt")) && /Search \(not used\)/.test(await text(p, "#hunt")) && /Hints.15/.test(await text(p, ".huntpts")), "solved: the points say which tools were used and what the hints cost"); await shot(p, name + "-4"); await all();
  // 2
  await egg(TWO); await fill({ land: R[TWO].land }); await all(); await egg(TWO); say(await p.inputValue(H + "input[name=land]") === R[TWO].land, "looking at another egg keeps what was typed");
  await p.evaluate(() => { window.OSAP_BASEMAP.set("sat"); document.querySelector('#atk-tools [data-atk="measure"]').click(); }); await p.waitForTimeout(1300); await p.evaluate(() => document.querySelector('#atk-tools [data-atk="measure"]').click()); mins(5);
  say(!(await solved(W[TWO])) && await solved(R[TWO]) && /100 of 100 points/.test(await text(p, "#hunt")) && /New badge/.test(await text(p, "#hunt")), "both tools used, no hint, five minutes: 100 points and new badges"); await shot(p, name + "-5"); await all();
  // 3
  await egg(HOT); await go(); await p.waitForFunction(() => window.OSAP_DISASTERX.list().some((x) => x.id === "heat" && x.on) && document.querySelector(".hdcard")); await p.fill(".hdcard input[type=date]", K.fireDay); say(await p.inputValue(".hdcard input[type=date]") === K.fireDay && await hit(), "the heat layer opens and takes the date, with the card in reach");
  say(await solved(R[HOT]), "solved"); await all(); say(!(await p.evaluate(() => window.OSAP_DISASTERX.list().some((x) => x.id === "heat" && x.on))), "the heat layer is switched off again");
  // 4: read from Photo check, not assumed
  await egg(SKY); await p.evaluate((a) => void window.__asapMap.setView(a, 15, { animate: false }), K.place); await go(); await p.waitForFunction(() => window.OSAP_PHOTOCHECK.isOpen()); await p.fill("#phc-d", K.day); await p.fill("#phc-t", K.time); await p.fill("#phc-o", K.off); await p.press("#phc-o", "Enter"); await p.waitForTimeout(1300);
  const sky = await text(p, "#phc .phc-sun"), up = (sky.match(/elevation (-?[\d.]+)/) || [])[1], az = (sky.match(/azimuth (-?[\d.]+)/) || [])[1]; say(await hit() && await solved({ ...R[SKY], up: up || "90", az: az || "0" }), "solved with what Photo check gives, with the card in reach"); say(!(await p.evaluate(() => window.OSAP_PHOTOCHECK.isOpen())), "solving it closes the tool it opened"); await all();
  // 5: a real trail, here a fixture
  await egg(ECHO); const E = { who: "outlet 0", n: 2, one: "Outlet 2" }; say(/trail first/.test(await ans(E)), "the echo asks for a story first");
  await p.evaluate((id) => window.OSAP_THREADSQ.load("us", () => window.OSAP_THREADSQ.open("us", id)), TID); await p.waitForSelector("#thv [data-thtab=all]"); await p.click("#thv [data-thtab=all]"); await p.waitForTimeout(1200);
  say(/^2 of 3 right/.test(await ans({ ...E, who: "Outlet 2" })) && /2 outlets lead back to Outlet 0/.test(await ans(E)) && /Full basket/.test(await text(p, "#hunt")), "it accepts only the outlet the reports lead back to, and the week is complete");
  await all(); const score = (await text(p, "#hunt")).match(/Your score: (\d+)/)[1]; await p.click(H + '[data-hunt="badge"]'); await p.waitForTimeout(500); await shot(p, name + "-6");
  const [dl] = await Promise.all([p.waitForEvent("download"), press("save")]); say(/\.png$/.test(dl.suggestedFilename()) && +score > 350, "five of five, and a badge saves as a picture");
  // kept on the account, and closed for good
  await p.evaluate(() => localStorage.removeItem("osap-hunt")); await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector(H + ".hunteggs", { timeout: 60000 }); say((await text(p, "#hunt")).includes("Your score: " + score) && /5 of 5/.test(await text(p, "#hunt")), "the score and badges come back from the account, with nothing kept on the device");
  /* Share my score: only while the chat board is open, and it only opens the board, which asks first */
  const tell = H + '[data-hunt="tell"]', none = await p.locator(tell).count(); chat += ",id:" + name; await p.evaluate(() => { window.OSAP_HUNT.close(); window.OSAP_HUNT.open(); }); await idle(); await p.waitForSelector(tell); await p.evaluate(() => { window.__went = []; window.open = (...a) => { window.__went.push(a); return null; }; }); await p.$eval(tell, (e) => e.scrollIntoView({ block: "center" })); await shot(p, name + "-7"); await p.click(tell);
  say(!none && JSON.stringify(await p.evaluate(() => window.__went)) === '[["community.html#share","_blank","noopener"]]', "Share my score is there only while the chat board is open, and opens it");
  say(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "nothing runs off the screen");
  await press("close"); await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.__asapMap && window.OSAP_GUIDE, null, { timeout: 60000 }); await p.waitForTimeout(1500); say(!(await p.$("#hunt")), "once closed it stays closed");
  say(!errors.length, "no page errors" + (errors.length ? ": " + errors.join("; ") : "")); await ctx.close();
}
const one = (f) => f.catch((e) => ok(false, "stopped: " + e.message.slice(0, 400)));
await one(team("computer", { viewport: { width: 1400, height: 900 } })); await one(team("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }));
await Promise.all([one(before()), one(play("computer", { viewport: { width: 1400, height: 900 } })), one(play("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }))]);
await browser.close(); server.close(); console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
