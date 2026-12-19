// Headless check of ?ax=<section> (assets/osap-axopen.js): the Analyst Workstation's Collect tab opens OSAP at the section that
// covers an intelligence discipline (owner 19 Dec 2026: "have those tabs open the OSAP feature").
// Owner (this static server sends every file, as for the owner): ?ax=masint opens Map overlays at MASINT, ?ax=elint at ELINT,
// ?ax=imint the satellite window; the parameter leaves the address at once.
// DENY: with the locked hub file not sent (a non-owner, osap-locked.js 404s it) ?ax=masint and ?ax=elint open nothing and the page
// has no MASINT/ELINT section; an unknown value is ignored.
// Run from the repo root: node tests/axopen_smoke.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

async function visit(ax, { hub = true } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1500, height: 900 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  if (!hub) await ctx.route(/\/assets\/osap-radarhub\.js/, (r) => r.fulfill({ status: 404, body: "" }));
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "?ax=" + ax + "#timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && window.OSAP_AXOPEN, null, { timeout: 90000 });
  const addr = await p.evaluate(() => location.search);
  if (hub || !["masint", "elint"].includes(ax)) await p.waitForFunction((want) => window.OSAP_AXOPEN.last === want, ax, { timeout: 60000 }).catch(() => {});
  else await p.waitForTimeout(8000);
  await p.waitForTimeout(600);
  const st = await p.evaluate(() => {
    const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0;
    return { last: window.OSAP_AXOPEN.last, masint: vis(document.getElementById("ml-locked")), elint: vis(document.getElementById("ml-elint")),
      hubThere: !!window.OSAP_RADARHUB, sat: !!(window.OSAP_SAT && window.OSAP_SAT.isOpen && window.OSAP_SAT.isOpen()) };
  });
  await ctx.close();
  return { addr, errors, ...st };
}

{
  const r = await visit("masint");
  ok(r.last === "masint" && r.masint, `owner ?ax=masint opens the MASINT section (${JSON.stringify(r)})`);
  ok(!/ax=/.test(r.addr), "the ax parameter leaves the address at once");
  ok(!r.errors.length, "no page errors: " + r.errors.join(" | "));
}
{
  const r = await visit("elint");
  ok(r.last === "elint" && r.elint, `owner ?ax=elint opens the ELINT section (${JSON.stringify(r)})`);
}
{
  const r = await visit("imint");
  ok(r.last === "imint" && r.sat, `?ax=imint opens the satellite window (${JSON.stringify(r)})`);
}
{
  const r = await visit("masint", { hub: false });
  ok(r.last === null && !r.masint && !r.hubThere, `DENY: no hub file, ?ax=masint opens nothing (${JSON.stringify(r)})`);
  const e = await visit("elint", { hub: false });
  ok(e.last === null && !e.elint && !e.hubThere, `DENY: no hub file, ?ax=elint opens nothing (${JSON.stringify(e)})`);
}
{
  const r = await visit("nothing-like-this");
  ok(r.last === null && !/ax=/.test(r.addr), "an unknown section is ignored and dropped from the address");
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("axopen smoke: all passed");
