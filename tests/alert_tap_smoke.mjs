// A tapped alert opens its story (sw.js notificationclick, index.html tapPick/tapOpen/wShowAlert; owner 28 Dec 2026: "I got the
// alert but I clicked on it and it just disappeared"). An iPhone may bring OSAP forward, or open its front page, without the
// notification's address, so each case is run with and without it. On a phone-sized page with the real service worker:
// 1. OSAP open: a story alert opens the story in place, a test alert opens My alerts on that alert. No reload.
// 2. OSAP closed: the address opens the story or the alert; with the address dropped, the page still opens it.
// 3. The tap never reaches OSAP: the newest unread alert is offered with an Open button.
// 4. The story has left the feed: My alerts says so and shows what the alert said.
// 5. A page that does not answer is sent to the address; with saved work locked (no alerts kept) the tap is not kept either.
// Every tapped alert stays listed in My alerts, marked read. The taps are planted: a headless browser shows no notifications.
// Run from the repo root: node tests/alert_tap_smoke.mjs   (BROWSER_CHANNEL, CHROME as elsewhere; SHOT_DIR saves pictures)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".webp": "image/webp", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const server = createServer(async (rq, rs) => {
  const path = normalize(decodeURIComponent(new URL(rq.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(process.cwd(), path)); rs.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); rs.end(body); }
  catch { rs.writeHead(404); rs.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0; const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { if (!localStorage.getItem("t-seed")) { localStorage.setItem("t-seed", "1"); localStorage.setItem("osap-home", JSON.stringify("today")); localStorage.setItem("osap-last-cc", JSON.stringify("jp")); localStorage.setItem("asap-push-topic", JSON.stringify("osap-0123456789abcdef01")); } });
const errs = [];
async function open(u) {
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message)); p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.dismiss(); });
  await p.goto(base + u, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_WATCH && window.TSAP && document.readyState === "complete", null, { timeout: 60000 });
  return p;
}
let p = await open("#jp/timeline");
await p.waitForFunction(() => navigator.serviceWorker.controller && window.OSAP_WATCH.matches({}).length > 3, null, { timeout: 60000 });
await p.evaluate(() => caches.open("osap-alerts"));
const sw = ctx.serviceWorkers()[0];
const ks = await p.evaluate(() => { const by = {}; window.OSAP_WATCH.matches({ layers: ["news"] }).forEach((m) => { if (!by[m.gk] && !/not translated/.test(m.rt)) by[m.gk] = m; }); return Object.values(by).slice(0, 5).map((m) => ({ k: m.k, t: m.rt })); });
// what the push service delivers, then a finger on the notification it made (as sw.js hands it over)
const push = (t, b, u) => sw.evaluate(async ([t, b, u]) => {
  let data = null; const show = self.registration.showNotification; self.registration.showNotification = async (x, o) => { data = o.data; };
  const e = new Event("push"), w = []; e.data = { json: () => ({ t, b, u }) }; e.waitUntil = (q) => w.push(q); self.dispatchEvent(e); await Promise.all(w); self.registration.showNotification = show; return data;
}, [t, b, u]);
const tap = (data, o = {}) => sw.evaluate(async ([data, o]) => {
  const got = { opened: null, sent: null }, W = self.clients.openWindow, M = self.clients.matchAll;
  self.clients.openWindow = async (u) => { got.opened = u; return null; };
  if (o.deaf) self.clients.matchAll = async () => [{ url: self.registration.scope, focus: async () => null, postMessage() {}, navigate: async (u) => { got.sent = u; } }];
  const e = new Event("notificationclick"), w = []; e.notification = { close() {}, data }; e.waitUntil = (q) => w.push(q); self.dispatchEvent(e); await Promise.all(w);
  self.clients.openWindow = W; self.clients.matchAll = M; return got;
}, [data, o]);
const story = (i) => "./?wopen=" + encodeURIComponent(ks[i].k) + "#jp/timeline";
const isStory = (p, i) => p.waitForFunction((t) => { const e = [...document.querySelectorAll("#tl-pkg, #rv-pkg")].find((x) => x.getBoundingClientRect().height > 0); return !!e && !(window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) && document.getElementById("watchdlg").hidden && e.textContent.includes(t); }, ks[i].t.slice(0, 40), { timeout: 25000 }).then(() => true, () => false);
const isAlert = (p, t) => p.waitForFunction((t) => { const e = document.querySelector("#watchdlg:not([hidden]) .tlrow.wtapped"); if (!e || !e.textContent.includes(t)) return false; const r = e.getBoundingClientRect(), m = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e.contains(m); }, t, { timeout: 25000 }).then(() => true, () => false);
const listed = async (p, t) => { await p.evaluate(() => window.OSAP_WATCH.open()); await p.waitForTimeout(500); const r = await p.evaluate((t) => { const e = [...document.querySelectorAll("#watchdlg .whits .tlrow")].find((x) => x.textContent.includes(t)); return e ? (e.classList.contains("new") ? "new" : "read") : "gone"; }, t); await p.click("#watchdlg .x"); return r; };

await p.waitForTimeout(3000);   // the page takes taps 1.5 s after it has loaded (wStart); an earlier one goes by the address
// 1. open
await p.evaluate(() => { window.__same = 1; });
let n = await push("OSAP watch: One", ks[0].t, story(0)), g = await tap(n);
ok(await isStory(p, 0) && !g.opened, "open: a story alert opens its story", g);
ok(await p.evaluate(() => window.__same === 1), "open: without reloading OSAP");
if (process.env.SHOT_DIR) await p.screenshot({ path: join(process.env.SHOT_DIR, "tap-story.png") });
ok(await listed(p, "OSAP watch: One") === "read", "open: the alert stays in My alerts, marked read");
n = await push("OSAP test alert", "Sent by OSAP's server.", "./"); g = await tap(n);
ok(await isAlert(p, "OSAP test alert") && !g.opened, "open: a test alert opens My alerts on that alert", g);
if (process.env.SHOT_DIR) await p.screenshot({ path: join(process.env.SHOT_DIR, "tap-test.png") });
await p.click("#watchdlg .x");
n = await push("OSAP watch: Gone", "What the alert said.", "./?wopen=nosuchstory1#jp/timeline"); await tap(n);
ok(await isAlert(p, "What the alert said.") && /no longer in OSAP's feed/.test(await p.textContent("#w-home")), "a story that left the feed: My alerts says so and shows the alert");
await p.click("#watchdlg .x");
// brought forward with the tap only in the cache (the message never came)
n = await push("OSAP watch: Forward", ks[1].t, story(1)); await tap(n, { deaf: 1 }).then((r) => { g = r; });
ok(g.sent === new URL(story(1), base).href, "a page that does not answer is sent to the address", g);
await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
ok(await isStory(p, 1), "brought forward with no address: the story still opens");
await p.close();

// 2. closed
const shut = async (u, t, b) => { const x = await push(t, b, u); return { n: x, g: await tap(x) }; };
let r = await shut(story(2), "OSAP watch: Two", ks[2].t);
ok(r.g.opened === new URL(story(2), base).href, "closed: OSAP is opened at the story", r.g);
p = await open(r.g.opened.slice(base.length)); ok(await isStory(p, 2), "closed: the story opens"); ok(await listed(p, "OSAP watch: Two") === "read", "closed: it stays in My alerts, marked read"); await p.close();
r = await shut(story(3), "OSAP watch: Three", ks[3].t);
p = await open("index.html"); ok(await isStory(p, 3), "closed, address dropped: the story still opens"); await p.close();
r = await shut("./", "OSAP test alert two", "Second test.");
p = await open(r.g.opened.slice(base.length)); ok(await isAlert(p, "OSAP test alert two") && !/walert/.test(p.url()), "closed: a test alert opens My alerts on that alert"); await p.close();
r = await shut("./", "OSAP test alert three", "Third test.");
p = await open("index.html"); ok(await isAlert(p, "OSAP test alert three"), "closed, address dropped: the test alert is still shown"); await p.close();

// 3. no tap reached OSAP
await push("OSAP watch: Four", ks[4].t, story(4));
p = await open("index.html");
ok(await p.waitForSelector("#wtoast:not([hidden]) >> text=OSAP watch: Four", { timeout: 25000 }).then(() => true, () => false), "no tap reached OSAP: the alert that just came is offered");
if (process.env.SHOT_DIR) await p.screenshot({ path: join(process.env.SHOT_DIR, "tap-offer.png") });
await p.click("#wtoast [data-w-openhit]").catch((e) => ok(false, "Open can be pressed", e.message)); ok(await isStory(p, 4), "its Open button opens the story");

// 5. locked: no alerts kept, so no tap kept
await p.evaluate(() => Promise.all([caches.delete("osap-alerts"), caches.delete("osap-tap")])); await tap({ url: story(0), at: 1 }, { deaf: 1 });
ok(!(await p.evaluate(() => caches.has("osap-tap"))), "with saved work locked, the tap is not kept");
ok(!errs.length, "no page errors or pop-up boxes", errs);
await browser.close(); server.close();
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
