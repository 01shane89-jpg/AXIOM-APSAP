// Headless check of how the page asks for the owner-only app files (index.html OSAP_LOCKED_TAG and LOCKED_AHEAD, 24 Dec 2026).
// Each written tag used to hold the page up until its own file came, one after another, so the owner's header (the gear,
// Reports, the account) came seconds late. Now, once the first file has been answered (sent or refused), all the later ones are
// asked for together; each tag takes the copy on its way, and a tag whose file is refused holds nothing up. With stand-in files (no owner-only code is read or run here), sent with the server's own headers:
//   - the owner: the files are asked for together and all run in page order while the page is still being read;
//   - an account without access: the refusals are asked for together too, and none runs;
//   - named access to one file: that one runs, the others do not.
// The server decides each request, as before; tests/signin_first_smoke.mjs checks that a signed-out start asks for none.
// Run from the repo root: node tests/locked_ahead_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const TAGS = [...(await readFile("index.html", "utf8")).matchAll(/<script>OSAP_LOCKED_TAG\("([^"]+)"\)<\/script>/g)].map((m) => m[1]);
let allow = () => false, got = [], open = 0, most = 0;
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (TAGS.includes(p)) {
    got.push(p); most = Math.max(most, ++open);
    await new Promise((r) => setTimeout(r, 150)); open--;
    // the same headers as netlify/edge-functions/osap-locked.js
    if (!allow(p)) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); return res.end("not found"); }
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "private, no-store" });
    return res.end(`(window.__ran = window.__ran || []).push([${JSON.stringify(p)}, document.readyState]);`);
  }
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function start(who) {
  allow = who; got = []; most = 0;
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", JSON.stringify("map")); } catch (e) {} });
  const p = await ctx.newPage();
  await p.goto(base + "#jp/timeline", { waitUntil: "domcontentloaded", timeout: 60000 });
  const ran = await p.evaluate(() => window.__ran || []), gear = await p.evaluate(() => !!document.querySelector("#tidy-set"));
  await ctx.close();
  return { ran, gear, got: [...got], most };
}
ok(TAGS.length > 10, `${TAGS.length} owner-only files are written in by the page`);
{
  const r = await start(() => true);
  // Chrome's look-ahead over written markup may ask once more for a no-store file it already holds; nothing waits for that copy
  ok(new Set(r.got).size === TAGS.length && r.got.length <= TAGS.length * 2, `owner: every file is asked for, none more than twice (${r.got.length})`);
  ok(r.most > 3, `owner: they are asked for together, not one after another (${r.most} at a time)`);
  ok(r.ran.map((x) => x[0]).join() === TAGS.join(), `owner: all ${TAGS.length} run, in page order`);
  ok(r.ran.every((x) => x[1] === "loading"), "owner: each runs in its place while the page is still being read");
  ok(r.gear, "owner: the header has its Settings gear");
}
{
  const r = await start(() => false);
  // a tag the page reaches before its refusal is in asks for its own file, so a file can be asked about twice
  ok(new Set(r.got).size === TAGS.length && r.got.length <= TAGS.length * 2, `no access: every file is asked about, none more than twice (${r.got.length})`);
  ok(r.most > 3, `no access: together, not one after another (${r.most} at a time)`);
  ok(r.ran.length === 0 && r.gear, "no access: none runs, and the header is complete");
}
{
  const one = TAGS[Math.floor(TAGS.length / 2)], r = await start((p) => p === one);
  ok(r.ran.length === 1 && r.ran[0][0] === one, "named access to one file: only that one runs");
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
