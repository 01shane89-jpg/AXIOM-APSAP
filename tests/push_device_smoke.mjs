// A push alert all the way to the screen of a device, and what happens when the device's sign-up for alerts ends
// (netlify/functions/osap-push.mjs, tools/webpush.mjs, sw.js, assets/osap-push.js). The page, the server functions, the encryption
// and the service worker are the real ones; only the browser maker's push service is a stand-in, since it needs the internet: it
// takes the encrypted message, and what the device's own key opens is handed to the service worker as the browser would.
// 1. Send a test alert: page -> server -> push service -> device -> a notification on the screen, with OSAP's words.
// 2. The sign-up was withdrawn (410): the test says so, renews it and puts the new one on the server.
// 3. The browser changed the sign-up between visits: opening OSAP puts the new one on the server, without a tap.
// 4. Notifications were turned off: opening OSAP says alerts have stopped, and the watch's button says so too.
// 5. Deleting a watch stops its copy on the server; when that fails the watch is kept and the reader is told.
// 6. pushsubscriptionchange shows a notification asking the reader to open OSAP.
// 7. A pushed alert is kept for My alerts only where the page set that up, and is listed there once.
// Run from the repo root: node tests/push_device_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { memoryStore } from "./codes_store.mjs";
import { b64u, unb64u } from "../tools/webpush.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

/* the device: its key pair, and how it opens a message (RFC 8291, the receiving side) */
const te = new TextEncoder(), td = new TextDecoder();
const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const uaPub = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
const KEYS = { p256dh: b64u(uaPub), auth: b64u(auth) };
const hk = async (salt, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
async function open(body) {
  const salt = body.slice(0, 16), n = body[20], from = body.slice(21, 21 + n);
  const key = await crypto.subtle.importKey("raw", from, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ikm = await hk(auth, new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: key }, ua.privateKey, 256)), Buffer.concat([te.encode("WebPush: info\0"), uaPub, from]), 32);
  const k = await crypto.subtle.importKey("raw", await hk(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
  const p = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: await hk(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12) }, k, body.slice(21 + n)));
  return td.decode(p.slice(0, p.length - 1));
}

/* the server, with the push service's answer set per check */
const ME = { id: "u1-full-00001", email: "a@test", app_metadata: { roles: ["full"] } };
const env = { OSAP_OWNERS: "", OSAP_EARLY_ACCESS: "off" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => /\/\.netlify\/identity\/user$/.test(String(u)) ? Response.json(ME) : realFetch(u, o);
const P = await import("../netlify/functions/osap-push.mjs"), W = await import("../netlify/functions/osap-webpush.mjs");
const lists = memoryStore(), web = memoryStore(), box = []; let dead = new Set(), down = false;
P._test(lists); W._test(web);
P._testWeb(web, async (u, o) => { if (dead.has(u)) return new Response("", { status: 410 }); box.push({ u, body: new Uint8Array(o.body) }); return new Response("", { status: 201 }); });
const saved = async () => ((await lists.get("u/" + ME.id)) || { watches: [] }).watches;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const server = createServer(async (rq, rs) => {
  const u = new URL(rq.url, "http://x"), fn = { "/api/osap-push": P, "/api/osap-webpush": W }[u.pathname];
  if (fn) {
    if (down) { rs.writeHead(503, { "content-type": "application/json" }); rs.end('{"error":"down for the test"}'); return; }
    const b = []; for await (const c of rq) b.push(c);
    const r = await fn.default(new Request("https://osap.test" + rq.url, { method: rq.method, headers: rq.headers, body: b.length ? Buffer.concat(b) : undefined }));
    rs.writeHead(r.status, { "content-type": "application/json" }); rs.end(await r.text()); return;
  }
  const path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(process.cwd(), path)); rs.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); rs.end(body); }
  catch { rs.writeHead(404); rs.end(); }
}).listen(0, "127.0.0.1");
await new Promise((x) => server.once("listening", x));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});

/* ---------- the service worker: a delivered message is shown ---------- */
/* the full Chromium build: the small headless shell can never be allowed notifications */
const full = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ["--headless=new"] } : { channel: "chromium" });
const sctx = await full.newContext({ permissions: ["notifications"] });
const sp = await sctx.newPage();
await sctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (x) => x.abort());
await sp.goto(base + "assets/icons/icon-192.png");
const cdp = await sctx.newCDPSession(sp);
const regs = {}; cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => e.registrations.forEach((r) => { regs[r.scopeURL] = r.registrationId; }));
await cdp.send("ServiceWorker.enable");
await sp.goto(base + "privacy.html").catch(() => {});
await sp.evaluate(async () => { await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready; });
const shown = () => sp.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ t: n.title, b: n.body, u: n.data && n.data.url })));
async function deliver(data) {
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: base.replace(/\/$/, ""), registrationId: regs[base], data });
  for (let i = 0; i < 40; i++) { const n = await shown(); if (n.length) return n; await new Promise((r) => setTimeout(r, 250)); }
  return [];
}

/* ---------- the page ---------- */
const TOPIC = "osap-abcdefghijklmnop12345678", WATCH = { id: "wdev001", name: "Quake watch", cc: "th", area: null, layers: [], kw: [], minSev: 1, on: true, created: Date.now() };
const ep = (n) => "https://fcm.googleapis.com/fcm/send/device-" + n;
async function visit({ have = null, perm = "granted", watches = [WATCH], topic = TOPIC }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (x) => x.abort());
  await ctx.addInitScript(({ have, perm, watches, topic, KEYS }) => {
    localStorage.setItem("osap-home", "map");
    if (!localStorage.getItem("asap-watches")) localStorage.setItem("asap-watches", JSON.stringify(watches));
    if (topic) localStorage.setItem("asap-push-topic", JSON.stringify(topic));
    const mk = (e) => ({ endpoint: e, toJSON: () => ({ endpoint: e, keys: KEYS }), unsubscribe: () => { cur = null; return Promise.resolve(true); } });
    let cur = have && mk(have), made = 0;
    window.PushManager = function () {};
    window.Notification = { permission: perm, requestPermission: () => Promise.resolve(perm) };
    const reg = { showNotification: () => { window.__local = true; return Promise.resolve(); }, pushManager: { getSubscription: () => Promise.resolve(cur),
      subscribe: () => { cur = mk("https://fcm.googleapis.com/fcm/send/device-new" + (++made)); return Promise.resolve(cur); } } };
    Object.defineProperty(navigator, "serviceWorker", { value: { register: () => Promise.resolve(reg), addEventListener() {}, controller: null, ready: Promise.resolve(reg) } });
  }, { have, perm, watches, topic, KEYS });
  const p = await ctx.newPage(); p.errs = []; p.says = []; p.on("pageerror", (x) => p.errs.push(x.message));
  p.on("dialog", (d) => { p.says.push(d.message()); d.accept(); });
  await p.goto(base + "#th", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_WATCH && window.OSAP_PUSH && window.TSAP, null, { timeout: 60000 });
  await p.evaluate(() => { window.OSAP_TIER = Object.assign({}, window.OSAP_TIER || {}, { token: () => Promise.resolve("ME") }); });
  return p;
}
const click = (p, s) => p.evaluate((s) => document.querySelector(s).click(), s);
const says = (p, s, re) => p.waitForFunction(({ s, re }) => new RegExp(re).test((document.querySelector(s) || {}).textContent || ""), { s, re }, { timeout: 10000 }).then(() => true, () => false);
const panel = async (p) => { await p.evaluate(() => { window.OSAP_WATCH.open(); window.OSAP_PUSH.open("wdev001"); }); await p.waitForSelector("#watchdlg [data-push-send]", { timeout: 10000 }); };

// 1. a test alert reaches the screen
let p = await visit({ have: ep(1) });
await panel(p); await click(p, "#watchdlg [data-push-test]");
ok(await says(p, "#push-test-out", "Send this watch to OSAP from this device first") && !box.length, "before the watch is sent, the test says to send it first");
await click(p, "#watchdlg [data-push-send]"); await says(p, "#watchdlg .wnotif", "Status:\\s*On\\.");
await click(p, "#watchdlg [data-push-test]");
ok(await says(p, "#push-test-out", "^Sent\\."), "Send a test alert says it was sent");
ok(box.length === 1 && box[0].u === ep(1) && !(await p.evaluate(() => window.__local)), "it went out through the push service, not shown by the page itself");
const got = await deliver(box.length ? await open(box[0].body) : "{}");
ok(got.length === 1 && got[0].t === "OSAP test alert" && /same way a real alert travels/.test(got[0].b), "the device opens the message and the notification is on the screen");
ok(!p.errs.length, "no page errors" + (p.errs.length ? ": " + p.errs.join(" | ") : ""));

// 2. withdrawn sign-up: said, renewed, and the server has the new one
dead.add(ep(1)); await lists.delete("t/" + ME.id);
await click(p, "#watchdlg [data-push-test]");
ok(await says(p, "#watchdlg .pushbox .note", "had expired\\. OSAP renewed it"), "a withdrawn sign-up is said to have expired and renewed");
ok((await saved())[0].wp.endpoint === ep("new1"), "the watch on the server now sends to the renewed sign-up");
await p.context().close();

// 3. changed between visits: opening OSAP repairs it
p = await visit({ have: ep(3) });
ok((await p.evaluate(() => window.OSAP_PUSH.heal())) === "renewed" && (await saved())[0].wp.endpoint === ep(3), "opening OSAP puts a changed sign-up on the server without a tap");
ok((await saved())[0].name === "Quake watch" && (await saved())[0].ntfy === false && (await saved()).length === 1, "and leaves the rest of the watch as it was");
ok(!(await p.evaluate(() => document.getElementById("pushnote"))), "and says nothing when all is well");
await p.context().close();

// 4. notifications turned off: told, on opening and in the watch list
p = await visit({ have: null, perm: "denied" });
ok((await p.evaluate(() => window.OSAP_PUSH.heal())) === "told" && await says(p, "#pushnote", "Alerts to this device have stopped.*turned off in this device's settings"), "with notifications turned off, opening OSAP says alerts have stopped and why");
if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
await click(p, "#pushnote [data-pn-fix]");
ok(await says(p, "#watchdlg .wnotif", "Stopped on this device"), "Fix alerts opens that watch, which says it has stopped");
await p.evaluate(() => window.OSAP_WATCH.open());
ok(await says(p, '#watchdlg [data-push-open="wdev001"]', "Push: stopped, fix"), "the watch list's button says it has stopped");
await p.context().close();
p = await visit({ have: null, topic: "" });
ok((await p.evaluate(() => window.OSAP_PUSH.heal())) === "skip", "a device that never set up push alerts is not asked about");

await p.context().close(); p = await visit({ have: null });
ok((await p.evaluate(() => { window.OSAP_PROTECT = Object.assign({}, window.OSAP_PROTECT, { on: () => true }); return window.OSAP_PUSH.heal(); })) === "skip" && (await saved())[0].wp.endpoint === ep(3), "in Protected mode nothing is renewed");

// 5. deleting a watch
await p.context().close(); p = await visit({ have: ep(3) });
down = true; await p.evaluate(() => window.OSAP_WATCH.open()); await click(p, '#watchdlg [data-w-del="wdev001"]'); await p.waitForTimeout(1500);
ok((await p.evaluate(() => window.OSAP_WATCH.list().length)) === 1 && p.says.some((s) => /Not deleted: its push alerts could not be stopped/.test(s)), "when the server cannot stop the alerts the watch is kept, and the reader is told");
down = false; await click(p, '#watchdlg [data-w-del="wdev001"]'); await p.waitForTimeout(1500);
ok((await p.evaluate(() => window.OSAP_WATCH.list().length)) === 0 && !(await saved()).length, "deleting a watch stops its push alerts on the server too");
ok(!p.errs.length, "no page errors at the end" + (p.errs.length ? ": " + p.errs.join(" | ") : ""));

// 6. the service worker's own notice when the browser changes the sign-up
await sp.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close()));
const sw = sctx.serviceWorkers()[0];
if (sw) await sw.evaluate(() => { self.dispatchEvent(new ExtendableEvent("pushsubscriptionchange")); });
let note = []; for (let i = 0; i < 20 && !note.length; i++) { note = await shown(); await new Promise((r) => setTimeout(r, 200)); }
ok(note.some((n) => /Open OSAP to keep your alerts coming/.test(n.t)), "when the browser changes the sign-up, the device is told to open OSAP");

// 7. what a push said is in My alerts when OSAP opens
const kept = () => sp.evaluate(async () => (await caches.has("osap-alerts")) ? (await (await caches.open("osap-alerts")).keys()).length : -1);
const push = async (t, u) => { await sp.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).forEach((n) => n.close())); return deliver(JSON.stringify({ t, b: "Body of " + t, u })); };
ok((await push("Alert one", "./?wopen=push-key-1#th/timeline")).some((n) => n.t === "Alert one") && (await kept()) === -1, "without the page's box (never set up, or saved work locked) the alert shows and nothing is kept");
await sp.evaluate(() => caches.open("osap-alerts"));
await push("Alert two", "./?wopen=push-key-2#th/timeline"); await push("Alert two again", "./?wopen=push-key-2#th/timeline");
ok((await kept()) === 2, "with it, each alert is kept until OSAP opens");
const mp = await sctx.newPage(); await mp.addInitScript(() => { localStorage.setItem("asap-push-topic", JSON.stringify("osap-abcdefghijklmnop12345678")); localStorage.setItem("osap-home", "map"); });
await mp.goto(base + "#th", { waitUntil: "domcontentloaded" }); await mp.waitForFunction(() => window.OSAP_WATCH && window.OSAP_WATCH.unread() > 0, null, { timeout: 60000 });
await mp.evaluate(() => window.OSAP_WATCH.open());
ok((await mp.$$eval('#w-home [data-w-openhit="push-key-2"]', (b) => b.length)) === 1 && /Alert two[\s\S]*Sent to this device/.test(await mp.textContent("#w-home")) && (await kept()) === 0, "My alerts lists it once, and the kept copy is gone");
await push("Alert three", "./"); await mp.waitForFunction(() => /Alert three/.test(document.querySelector("#w-home").textContent), null, { timeout: 10000 }).then(() => ok(true, "one that arrives while My alerts is open is added at once"), () => ok(false, "one that arrives while My alerts is open is added at once"));

await browser.close(); await full.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
