// Headless check that OSAP opened with no signal shows the CURRENT release, not an older one (owner 10 Dec 2026: the iPhone in
// airplane mode showed an old-looking layout with the header's raw Period / Credits / Country brief / theme buttons).
// A phone that updated keeps the previous release's saved copies until the new release's warm-up finishes, and a phone can stop
// the worker before that (iOS does). caches.match() looks through the caches oldest first, so the offline page and app files
// came from the OLDEST release still saved. This check installs release A, moves the site to B and then C, opens each online,
// goes offline before C's warm-up and reloads: the page, its scripts and the font must be C's, and release A must be gone.
// Run from the repo root: node tests/sw_offline_shell_smoke.mjs   (BROWSER=webkit runs it in Safari's engine, as on an iPhone)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, webkit } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const root = process.cwd();
let release = "A", down = false;
const sw0 = await readFile(join(root, "sw.js"), "utf8");
const server = createServer(async (req, res) => {
  if (down) { req.socket.destroy(); return; }   // no signal: Playwright's offline switch does not reach the service worker's own requests
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  res.setHeader("Cache-Control", "no-cache");
  if (path === "sw.js") {   // each release has its own VERSION, as a deploy that changes assets/ does
    res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(sw0.replace(/const VERSION = "[^"]*"/, `const VERSION = "rel${release}"`)); return;
  }
  if (path === "index.html") {   // the page says which release it is
    const html = (await readFile(join(root, path), "utf8")).replace("<head>", `<head><meta name="osap-release" content="${release}">`);
    res.writeHead(200, { "Content-Type": "text/html" }); res.end(html); return;
  }
  if (path === "assets/osap-tidy.js") {   // an app script that changed between the releases
    const js = await readFile(join(root, path), "utf8");
    res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(`window.OSAP_TIDY_RELEASE="${release}";\n` + js); return;
  }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
const browser = process.env.BROWSER === "webkit" ? await webkit.launch() : await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
// the phone stops the worker before its warm-up finishes (iOS does): here the warm-up is never asked for
await ctx.addInitScript(() => { const post = ServiceWorker.prototype.postMessage; ServiceWorker.prototype.postMessage = function (m, t) { if (m === "warm" || (m && m.warm)) return; return post.call(this, m, t); }; });
await ctx.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("osap-home", "map"); sessionStorage.setItem("osap-today", "0"); } });
const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
const rel = async () => { for (let i = 0; ; i++) { try {   // a release taking over reloads the page once: read again after it
  await p.waitForFunction(() => window.__asapMap && window.OSAP_TIDY_RELEASE, null, { timeout: 60000 });
  return await p.evaluate(() => ({ page: (document.querySelector('meta[name="osap-release"]') || {}).content, tidy: window.OSAP_TIDY_RELEASE }));
} catch (e) { if (i > 3) throw e; await p.waitForTimeout(1000); } } };
const shells = () => p.evaluate(() => caches.keys().then((ks) => ks.filter((k) => k.startsWith("asap-shell-")).sort()));

// release A installed (the phone's warm-up never ran: it was stopped before it finished)
await p.goto(base + "#ww/map");
await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 60000 });
await p.reload(); await p.waitForFunction(() => window.__asapMap && window.OSAP_TIDY_RELEASE, null, { timeout: 60000 });
ok((await rel()).page === "A", "release A open", await rel());

// the site moves to a new release; the phone opens it online and the new worker takes over (a slow answer can show the saved
// page once, as on a phone, so the page is opened again until the new release shows)
async function moveTo(r) {
  release = r;
  // the update check is asked again until the new release is saved: with a slow answer (CI runners, 5 failures 10-13 Dec) the
  // page's own check, started by its last load, is still asking for the old sw.js, and WebKit then either folds this check into
  // it (no new release found) or drops it as "Script sw.js load failed" when the page reloads under it. A phone does the same and
  // finds the release on its next open; what this test checks is what the phone shows offline after that.
  for (let i = 0; ; i++) {
    await p.evaluate(() => navigator.serviceWorker.getRegistration().then((g) => g && g.update())).catch((e) => console.log("update check cut short, asking again: " + String(e.message || e).split("\n")[0]));
    try { await p.waitForFunction(async (r) => (await caches.keys()).includes("asap-shell-rel" + r), r, { timeout: 15000 }); break; }
    catch (e) { if (i >= 5) throw e; }
  }
  await p.waitForFunction(() => navigator.serviceWorker.controller && navigator.serviceWorker.controller.state === "activated", null, { timeout: 30000 });
  let on;
  for (let i = 0; i < 5; i++) { await p.reload().catch(() => {});   // opened again: the page on screen is never taken away by the release itself
    await p.waitForTimeout(3000); on = await rel(); if (on.page === r && on.tidy === r) break; }
  return on;
}
let on = await moveTo("B");
ok(on.page === "B" && on.tidy === "B", "release B open online", on);
on = await moveTo("C");
ok(on.page === "C" && on.tidy === "C", "release C open online", on);
const kept = await shells();
ok(kept.join() === "asap-shell-relB,asap-shell-relC", "only the newest earlier release is kept beside the current one (they piled up on phones whose warm-up never finished)", kept);
// no signal, before B's warm-up has run
await ctx.setOffline(true); down = true;
await p.reload({ waitUntil: "load" }).catch(() => {});
await p.waitForTimeout(1500);
const off = await rel();
const cur = "C";
ok(off.page === cur, "offline: the page is the current release, not an older saved one", off);
ok(off.tidy === cur, "offline: app scripts are the current release's", off);
const ui = await p.evaluate(() => ({ rail: !!document.querySelector(".atak-rail, #atak-rail, [data-atak]"), creditsShown: (() => { const b = document.getElementById("credits-btn"); return !!(b && b.offsetParent); })(),
  font: getComputedStyle(document.body).fontFamily }));
ok(!ui.creditsShown, "offline: the header is tidied as online (Credits is not a loose header button)", ui);
const fontOk = await p.evaluate(() => document.fonts.ready.then(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family)));
ok(fontOk.some((f) => /Plex/i.test(f)), "offline: IBM Plex fonts load", fontOk.slice(0, 5));
// WebKit reports a refused request (outside hosts are blocked here; the worker's update check with no signal) as a page error
const real = errs.filter((m) => !/due to access control checks/.test(m));
ok(!real.length, "no page errors", real.slice(0, 3));
await ctx.setOffline(false);
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
