// The "Leaving OSAP" card (assets/osap-leave.js) in the real app: a link to a flagged site (a .ru address, a named state outlet)
// stops on the card instead of opening; Open archived copy opens the Wayback Machine copy, Open site anyway opens the site,
// Cancel and Escape open nothing and give focus back; an ordinary outlet opens at once with no card; window.open is covered too;
// the card fits a 390 px phone. Outside hosts answer with a stand-in page, so nothing leaves the machine.
// Run from the repo root: node tests/leave_smoke.mjs   (SHOTS=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2" };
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

async function run(vp, phone) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp, isMobile: !!phone, hasTouch: !!phone });
  const opened = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
    if (r.request().resourceType() === "document") { opened.push(r.request().url()); return r.fulfill({ status: 200, contentType: "text/html", body: "<title>outside</title>" }); }
    return r.abort();
  });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#us/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_LEAVE && document.body, null, { timeout: 60000 });
  await p.evaluate(() => {
    const d = document.createElement("div"); d.id = "leavetest";
    d.style.cssText = "position:fixed;left:8px;top:8px;z-index:99999;background:#fff;padding:6px;display:flex;flex-direction:column;gap:6px";
    d.innerHTML = '<a id="lt-ru" href="https://tass.ru/politika/1" target="_blank" rel="noopener noreferrer">TASS story</a>' +
      '<a id="lt-rt" href="https://www.rt.com/news/1/" target="_blank" rel="noopener noreferrer"><span>RT story</span></a>' +
      '<a id="lt-bbc" href="https://www.bbc.com/news/1" target="_blank" rel="noopener noreferrer">BBC story</a>';
    document.body.appendChild(d);
  });
  const card = () => p.evaluate(() => { const b = document.getElementById("leavedlg"); return !!b && !b.hidden; });
  const settle = () => p.waitForTimeout(500);

  // a .ru link: the card, nothing opened yet
  await p.click("#lt-ru"); await settle();
  ok(await card(), "a .ru link stops on the Leaving OSAP card");
  ok(opened.length === 0, "nothing opened before the reader chooses");
  const txt = await p.evaluate(() => document.querySelector("#leavedlg .lp").innerText);
  ok(/tass\.ru/.test(txt) && /Russia/.test(txt) && /archived copy/i.test(txt), "the card names the site, the country and the archived copy");
  ok(await p.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-leave") === "archive"), "Open archived copy has focus");
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/leave-" + (phone ? "phone" : "desk") + ".png" });
  const fit = await p.evaluate(() => { const r = document.querySelector("#leavedlg .lp").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
  ok(fit, "the card fits the screen (" + vp.width + " px)");
  const pop1 = ctx.waitForEvent("page", { timeout: 8000 }).catch(() => null);
  await p.click('#leavedlg [data-leave="archive"]'); await pop1; await settle();
  ok(opened.some((u) => u === "https://web.archive.org/web/https://tass.ru/politika/1") && !opened.some((u) => /^https:\/\/tass\.ru/.test(u)), "Open archived copy opens the Wayback Machine copy, never the site");
  ok(!(await card()), "the card closes");

  // a named state outlet on a .com: card; Cancel opens nothing; Escape too
  opened.length = 0;
  await p.click("#lt-rt span"); await settle();
  ok(await card(), "an RT link (state media on .com) stops on the card");
  await p.click('#leavedlg [data-leave="cancel"]'); await settle();
  ok(!(await card()) && opened.length === 0, "Cancel opens nothing");
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === "lt-rt"), "focus goes back to the link");
  await p.click("#lt-rt"); await settle();
  await p.keyboard.press("Escape"); await settle();
  ok(!(await card()) && opened.length === 0, "Escape opens nothing");

  // Open site anyway
  await p.click("#lt-rt"); await settle();
  const pop2 = ctx.waitForEvent("page", { timeout: 8000 }).catch(() => null);
  await p.click('#leavedlg [data-leave="site"]'); await pop2; await settle();
  ok(opened.includes("https://www.rt.com/news/1/"), "Open site anyway opens the site");

  // an ordinary outlet: no card
  opened.length = 0;
  const pop3 = ctx.waitForEvent("page", { timeout: 8000 }).catch(() => null);
  await p.click("#lt-bbc"); await pop3; await settle();
  ok(!(await card()) && opened.includes("https://www.bbc.com/news/1"), "an ordinary outlet opens at once, no card");

  // window.open from a script (osap-et.js and the record view use it)
  opened.length = 0;
  await p.evaluate(() => window.open("https://www.presstv.ir/Detail/1", "_blank", "noopener,noreferrer")); await settle();
  ok(await card() && opened.length === 0, "window.open to a flagged site stops on the card too");
  await p.keyboard.press("Escape"); await settle();

  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await run({ width: 1360, height: 900 }, false);
await run({ width: 390, height: 844 }, true);
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
