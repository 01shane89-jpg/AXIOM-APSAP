// Headless check of an outage where OSAP's host still answers, but with a server error (sw.js broke). Until 30 Dec 2026 a phone that
// held a full copy of OSAP opened it with no signal, yet showed the host's error page when the host answered 503.
//   1. signed in, the host answers 503 to everything: OSAP opens from the saved copy and the data badge says so at once;
//   2. the same with a sign-in that has run out (it lasts an hour), and with the host not answering at all: it opens, still signed in;
//   3. a file this device never saved, and owner-only paths, get the error itself: nothing is made up;
//   4. signed out (401), not in the plan (402) and not there or locked (404) are real answers: a saved copy never replaces them;
//   5. signed out, an outage says so and keeps the app shut, though an earlier account left copies; and once the host is back, new data shows and the badge clears.
// Netlify Identity is a stand-in; the account function is the real one. Outside hosts are blocked.
// Run from the repo root: node tests/sw_host_error_smoke.mjs   (needs playwright, Chromium, and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { TERMS_VERSION } from "../tools/terms.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const root = process.cwd();
// mode: up, 503 (every answer), gone (no answer). dataSt: what the data gate answers when it is not 200.
let base = "", mode = "up", dataSt = 0, n = 1;
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString().slice(0, 19) + "Z";
const server = createServer(async (req, res) => {
  if (mode === "gone") { req.socket.destroy(); return; }
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  const send = (st, type, b) => { res.writeHead(st, { "content-type": type, "cache-control": "no-cache" }); res.end(b); };
  if (mode === "503") return send(503, "text/html", "<h1>HOST ERROR 503</h1>");
  const json = (st, o) => send(st, "application/json", JSON.stringify(o));
  if (p === ".netlify/identity/user") return req.headers.authorization === "Bearer tok"
    ? json(200, { id: "u1", email: "a@test", app_metadata: { roles: ["full"], osap_seen: new Date().toISOString(), osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } }) : json(401, {});
  if (p === ".netlify/identity/token") return json(200, { access_token: "tok", refresh_token: "r2", expires_in: 3600 });
  if (p === "api/osap-account") {
    const r = await ACCOUNT(new Request(base + req.url.slice(1), { headers: req.headers })); return send(r.status, "application/json", await r.text());
  }
  if (/^(data|source)\//.test(p)) {
    if (dataSt) return send(dataSt, "text/plain", "/* osap-locked */");
    if (!/nf_jwt=tok/.test(req.headers.cookie || "")) return send(401, "text/plain", "/* osap-locked */");
    if (p === "data/live/sw-test.js") return send(200, "text/javascript", `window.SWT=${n};`);
    if (p === "data/live/health.json") return json(200, { v: 1, asof: iso(5), amberMin: 40, downMin: 60, feeds: [{ id: "quakes", name: "Earthquakes (USGS)", key: true, maxMin: 90, asof: iso(6) }] });
  }
  try { send(200, TYPES[extname(p)] || "application/octet-stream", await readFile(join(root, p))); } catch { send(404, "text/plain", "not found"); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
globalThis.Netlify = { env: { get: () => undefined } };
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addCookies([{ name: "nf_jwt", value: "tok", url: base }]);
await ctx.addInitScript(() => { if (!localStorage.getItem("seeded")) { localStorage.setItem("seeded", "1"); localStorage.setItem("osap-gated", "1"); localStorage.setItem("osap-last-cc", '"us"');
  localStorage.setItem("osap-auth", JSON.stringify({ access_token: "tok", refresh_token: "r1", until: Date.now() + 3000e3 })); } });
let p; const errs = [];
// a fresh open of the app, as a tap on its icon
async function open() {
  if (p) await p.close();
  p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(base).catch(() => {});
  await p.waitForFunction(() => (window.OSAP_TODAY && OSAP_TODAY.isOpen() && document.getElementById("osap-boot").classList.contains("gone")) || document.querySelector("#tierdlg.trwall:not([hidden])") || document.getElementById("osap-signin-fail") || /HOST ERROR/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(2500);
  return p.evaluate(() => { const b = document.querySelector("#today .ohb") || document.querySelector(".ohb");
    return { today: !!(window.OSAP_TODAY && OSAP_TODAY.isOpen()), wall: !!document.querySelector("#tierdlg.trwall:not([hidden])"), error: /HOST ERROR/.test(document.body.innerText),
      auth: !!localStorage.getItem("osap-auth"), told: (document.getElementById("osap-signin-fail") || {}).innerText || "", app: typeof window.L !== "undefined", badge: b ? b.className + " " + b.textContent : "", title: b ? b.title : "" }; });
}
const get = (u) => p.evaluate((u) => fetch(u).then(async (r) => ({ st: r.status, saved: r.headers.get("x-osap-saved-copy"), why: r.headers.get("x-osap-saved-why"), text: (await r.text()).slice(0, 40) }), () => ({ st: 0 })), u);

let s = await open();
await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
s = await open();   // the second open runs through the worker, which saves what it loads
ok(s.today && !s.error && / ok /.test(" " + s.badge.replace(/Data/i, " Data")), "the host is up: OSAP opens with a fresh data badge", s);
await get("data/live/sw-test.js");
await p.evaluate(() => navigator.serviceWorker.ready.then((r) => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = done; r.active.postMessage("warm", [c.port2]); })));

mode = "503"; s = await open();
ok(s.today && !s.error && !s.wall && s.auth, "the host answers 503: OSAP opens from the saved copy, still signed in", s);
ok(/amber/.test(s.badge) && /saved copy/i.test(s.badge) && /server is having trouble/.test(s.title), "the badge says this is a saved copy at once, though it is minutes old");
let r = await get("data/live/sw-test.js");
ok(r.st === 200 && r.text === "window.SWT=1;", "a data file comes from the saved copy", r);
r = await get("data/live/sw-test.js?fresh=1");
ok(r.st === 200 && r.saved === "1" && r.why === "host-error", "Refresh now gets the saved copy, marked with why", r);
r = await get("data/live/never-saved.js");
ok(r.st === 503, "a data file this device never saved gets the error itself", r);
r = await get("locked/live-air/dark.json");
ok(r.st === 503 && !r.saved, "an owner-only path gets the error itself", r);
const kept = await p.evaluate(async () => { const out = []; for (const k of await caches.keys()) { const c = await caches.open(k); for (const q of await c.keys()) { const x = await c.match(q); if (x && x.status >= 400) out.push(q.url); } } return out; });
ok(!kept.length, "no error answer is ever saved", kept.slice(0, 3));

const runOut = () => p.evaluate(() => { const a = JSON.parse(localStorage.getItem("osap-auth")); a.until = Date.now() - 1000; localStorage.setItem("osap-auth", JSON.stringify(a)); });
await runOut(); s = await open();
ok(s.today && s.auth && !s.error && !s.wall, "503 with a sign-in that ran out: OSAP still opens, and the sign-in is kept", s);
mode = "gone"; s = await open();
ok(s.today && s.auth && !s.wall, "the host does not answer at all: OSAP opens as before", s);

mode = "up"; n = 2; s = await open();
r = await get("data/live/sw-test.js");
ok(s.today && !/saved copy|offline copy/i.test(s.badge) && r.text === "window.SWT=2;", "the host is back: new data, and the badge clears", { badge: s.badge, r });
for (const st of [401, 402, 404]) {
  dataSt = st; r = await get("data/live/sw-test.js"); const f = await get("data/live/sw-test.js?fresh=1");
  ok(r.st === st && f.st === st && !f.saved, st + " is passed on, though a saved copy is on the device", [r.st, f.st]);
}
dataSt = 0;
await p.evaluate(() => localStorage.removeItem("osap-auth")); await ctx.clearCookies(); mode = "503"; s = await open();
ok(/server is having trouble/.test(s.told) && !s.today && !s.app && !s.error, "signed out during an outage: a plain notice, and the app stays shut", s);
s = await open(); ok(/server is having trouble/.test(s.told) && !s.today && !s.app, "and again on the next open");
mode = "up"; s = await open();
ok(s.wall && !s.told && !s.today, "the host is back: the sign-in screen", s);
ok(!errs.length, "no page errors", errs.slice(0, 3));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
