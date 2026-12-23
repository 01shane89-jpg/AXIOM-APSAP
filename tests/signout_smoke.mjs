// Headless check of Sign out: save first, then erase this device (assets/osap-wipe.js signOut, called by assets/osap-tier.js).
// 1. With saved work on the device, Sign out says what is there, offers "Save a copy" (a passphrase-locked backup file) and
//    "Sign out and erase"; Cancel keeps everything.
// 2. Save a copy: short or mismatched passphrases are refused; a good one makes the backup file, and "Save file" marks it saved.
//    The file opens again with OSAP_MOVE.read and the same passphrase, and holds the saved point.
// 3. Sign out and erase: the sign-out runs first, then every localStorage key, IndexedDB database, cache, the service worker
//    and the cookies are gone, except the team-case device key ("dev" in "osap-cases"); the case copies beside it are gone.
// 4. Nothing saved: the screen says so and still erases the map tiles.
// Run from the repo root: node tests/signout_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css", ".woff2": "font/woff2" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path === "blank.html") { res.writeHead(200, { "Content-Type": "text/html" }); res.end("<!doctype html><title>blank</title>"); return; }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const OUT = process.env.OUT || "";

async function kept(pg) {
  return pg.evaluate(async () => {
    const dbs = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [];
    const regs = navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0;
    let caseKeys = [];
    if (dbs.includes("osap-cases")) caseKeys = await new Promise((ok) => { const r = indexedDB.open("osap-cases"); r.onsuccess = () => { const q = r.result.transaction("kv").objectStore("kv").getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; r.onerror = () => ok(["ERR"]); });
    return { ls: Object.keys(localStorage), ss: Object.keys(sessionStorage), dbs, caches: await caches.keys(), regs, cookie: document.cookie, caseKeys };
  });
}
async function seed(pg, work) {
  await pg.goto(base + "blank.html");
  await pg.evaluate(async (work) => {
    if (work) {
      localStorage.setItem("osap-atak-pts", JSON.stringify([{ id: "pzq1", cc: "th", lat: 13.75, lon: 100.5, n: "ZQXPOINT" }, { id: "pzq2", cc: "th", lat: 13.8, lon: 100.6, n: "ZQXTWO" }]));
      localStorage.setItem("osap-routes", JSON.stringify([{ id: "rzq1", n: "ZQXROUTE", pts: [[100.5, 13.75], [100.6, 13.8]] }]));
      localStorage.setItem("osap-cases", JSON.stringify({ v: 1, bind: { czq1: { ws: "w1", since: 1 } } }));
    }
    localStorage.setItem("osap-auth", JSON.stringify({ access_token: "x" }));
    sessionStorage.setItem("osap-rt-link", "ZQX");
    document.cookie = "nf_jwt=ZQXTOKEN; path=/";
    await new Promise((ok, no) => { const r = indexedDB.open("osap-cases", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => { const t = r.result.transaction("kv", "readwrite"); t.objectStore("kv").put({ id: "d".repeat(32), pub: "ZQXPUB" }, "dev"); t.objectStore("kv").put({ id: "czq1", M: { secret: "ZQXCASE" } }, "st/czq1"); t.oncomplete = () => { r.result.close(); ok(); }; }; r.onerror = no; });
    await (await caches.open("osap-tiles")).put("/zqx-tile.png", new Response("tile"));
  }, work);
}
async function openApp(pg) {
  await pg.goto(base, { waitUntil: "domcontentloaded" });
  await pg.waitForFunction(() => window.OSAP_WIPE && window.OSAP_MOVE && window.TSAP, null, { timeout: 60000 });
  await pg.waitForTimeout(1500);
  /* the app's own welcome windows are not part of this check */
  await pg.evaluate(() => document.querySelectorAll('[aria-modal="true"]:not(#sodlg)').forEach((e) => e.remove()));
  await pg.evaluate(() => { window.__out = 0; window.OSAP_WIPE.signOut(() => { window.__out++; return Promise.resolve(); }, { stay: true }); });
}
const txt = (pg) => pg.evaluate(() => document.querySelector("#sodlg .wp").textContent);

// ---------- 1-3: saved work on the device ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage();
  const errors = []; p.on("pageerror", (x) => errors.push(x.message));
  await seed(p, true);
  await openApp(p);
  const t1 = await txt(p);
  ok(!(await p.evaluate(() => document.getElementById("sodlg").hidden)), "Sign out opens the save-first screen");
  ok(/2 map points/.test(t1) && /1 route/.test(t1), "it says what this device holds: " + t1.slice(0, 120));
  ok(/anything you have not saved is gone/.test(t1) && /map tiles/.test(t1), "it says unsaved work and map tiles are erased");
  ok(/Team cases stay on your account/.test(t1), "it says team cases stay on the account");
  ok(await p.$('[data-so="make"]') && await p.$('[data-so="go"]'), "it offers Save a copy and Sign out and erase");
  if (OUT) await p.screenshot({ path: OUT + "/signout-phone.png" });
  await p.click('[data-so="no"]');
  ok(await p.evaluate(() => document.getElementById("sodlg").hidden && !!localStorage.getItem("osap-atak-pts") && window.__out === 0), "Cancel closes it, signs nothing out and keeps the saved work");

  await p.evaluate(() => window.OSAP_WIPE.signOut(() => { window.__out++; return Promise.resolve(); }, { stay: true }));
  await p.fill("[data-so-p1]", "short"); await p.fill("[data-so-p2]", "short"); await p.click('[data-so="make"]');
  ok(/at least 8/.test(await p.textContent("#so-msg")), "a short passphrase is refused");
  await p.fill("[data-so-p1]", "zqx-pass-123"); await p.fill("[data-so-p2]", "zqx-pass-124"); await p.click('[data-so="make"]');
  ok(/not the same/.test(await p.textContent("#so-msg")), "two different passphrases are refused");
  await p.fill("[data-so-p2]", "zqx-pass-123"); await p.click('[data-so="make"]');
  await p.waitForSelector('[data-so="dl"]', { timeout: 30000 });
  ok(true, "a good passphrase makes the backup file and offers Save file");
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 10000 }), p.click('[data-so="dl"]')]);
  const path = await dl.path();
  await p.waitForSelector("#sodlg .sook", { timeout: 5000 }).catch(() => {});
  const t2 = await txt(p);
  ok(/^osap-backup-\d{4}-\d\d-\d\d\.osap$/.test(dl.suggestedFilename()) && /Saved: osap-backup-/.test(t2) && !/not saved is gone/.test(t2), "Save file downloads " + dl.suggestedFilename() + " and the screen says it is saved");
  if (OUT) await p.screenshot({ path: OUT + "/signout-saved-phone.png" });
  const bytes = [...await readFile(path)];
  const back = await p.evaluate(async (b) => { const r = await window.OSAP_MOVE.read(new Blob([new Uint8Array(b)]), "zqx-pass-123"); return JSON.stringify(r.keys || r); }, bytes).catch((e) => "ERR " + e.message);
  ok(/ZQXPOINT/.test(back) && /ZQXROUTE/.test(back), "the file opens with the passphrase and holds the saved work");

  await p.click('[data-so="go"]', { delay: 1300 }); /* hold to confirm (assets/osap-hold.js) */
  await p.waitForFunction(() => window.__out === 1, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(6000);
  ok(await p.evaluate(() => window.__out === 1), "Sign out and erase signs out once");
  const q = await ctx.newPage();
  await q.goto(base + "blank.html");
  const after = await kept(q);
  ok(!after.ls.length, "no localStorage key is left (" + after.ls.join(",") + ")");
  ok(!after.ss.length, "no sessionStorage key is left");
  ok(after.dbs.join() === "osap-cases" && after.caseKeys.join() === "dev", "only the team-case device key is left: dbs " + after.dbs.join(",") + " keys " + after.caseKeys.join(","));
  ok(!after.caches.length, "no cache is left, map tiles included (" + after.caches.join(",") + ")");
  ok(after.regs === 0, "the service worker is gone");
  ok(!/nf_jwt|ZQX/.test(after.cookie), "the sign-in cookie is gone");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
// ---------- 4: nothing saved ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage();
  await seed(p, false);
  await openApp(p);
  const t = await txt(p);
  ok(/Nothing of yours is saved on this device/.test(t) && !(await p.$('[data-so="make"]')) && !/Team cases/.test(t), "nothing saved: no save step, and it says so");
  if (OUT) await p.screenshot({ path: OUT + "/signout-empty-desktop.png" });
  await p.click('[data-so="go"]', { delay: 1300 }); await p.waitForTimeout(6000);
  const q = await ctx.newPage(); await q.goto(base + "blank.html");
  const after = await kept(q);
  ok(!after.caches.length && !after.ls.length, "nothing saved: tiles and settings are still erased");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
