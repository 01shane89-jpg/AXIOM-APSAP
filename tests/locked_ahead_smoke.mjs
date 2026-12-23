// Headless check of how the page asks for the owner-only app files (index.html OSAP_LOCKED_TAG and LOCKED_AHEAD, weekly speed run
// 23 Dec 2026). Each written tag used to hold the page up until its own answer came back, one after another. Now the first tag asks
// about the others together (HEAD, no file sent), and a file already answered 404 is left out. This checks, with stand-in files (no owner-only code is read or run here):
//   - an account without access: every file is asked about, many at a time, few are asked for again, and none runs;
//   - the owner: every file is fetched once and runs, in page order, while the page is still being read (as a written tag does);
//   - named access to one file: that one runs, the others do not.
// The server decides each request, as before; tests/signin_first_smoke.mjs checks that a signed-out start asks for none.
// Run from the repo root: node tests/locked_ahead_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const TAGS = [...(await readFile("index.html", "utf8")).matchAll(/<script>OSAP_LOCKED_TAG\("([^"]+)"\)<\/script>/g)].map((m) => m[1]);
let allow = () => false, asked = [], got = [], open = 0, most = 0;
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (TAGS.includes(p)) {
    (req.method === "HEAD" ? asked : got).push(p); most = Math.max(most, ++open);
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
  allow = who; asked = []; got = []; most = 0;
  const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", JSON.stringify("map")); } catch (e) {} });
  const p = await ctx.newPage();
  await p.goto(base + "#th", { waitUntil: "domcontentloaded", timeout: 60000 });
  const ran = await p.evaluate(() => window.__ran || []);
  await ctx.close();
  return { ran, asked: [...asked], got: [...got], most };
}
const once = (a) => a.length === TAGS.length && new Set(a).size === TAGS.length;
ok(TAGS.length > 10, `${TAGS.length} owner-only files are written in by the page`);
{
  const r = await start(() => false);
  // a tag the page reaches before its answer is in asks for its own file, so a few may be asked twice on a quick machine
  const all = new Set([...r.got, ...r.asked]);
  ok(all.size === TAGS.length && new Set(r.asked).size === r.asked.length && r.got.length <= TAGS.length / 3, `no access: every file is asked about, and few tags wait for their own answer (${r.asked.length} together, ${r.got.length} by its own tag)`);
  ok(r.most > 3, `no access: they are asked for together, not one after another (${r.most} at a time)`);
  ok(r.ran.length === 0, "no access: none runs");
}
{
  const r = await start(() => true);
  ok(once(r.got), `owner: each file is fetched once (${r.got.length})`);
  ok(r.ran.map((x) => x[0]).join() === TAGS.join(), `owner: all ${TAGS.length} run, in page order`);
  ok(r.ran.every((x) => x[1] === "loading"), "owner: each runs in its place while the page is still being read");
}
{
  const one = TAGS[Math.floor(TAGS.length / 2)], r = await start((p) => p === one);
  ok(r.ran.length === 1 && r.ran[0][0] === one, "named access to one file: only that one runs");
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
