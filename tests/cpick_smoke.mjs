// Headless check of type-to-find in the header's country picker (assets/osap-cpick.js; Shane 2026-12-09: "I want to be able to
// type in a country here so I don't have to scroll through all of them").
// On a phone (390x844, touch): the drop-down is replaced on screen by a button naming the open country; the header does not
// scroll sideways; a tap opens a full-screen search with the cursor in the box (so an iPhone raises the keyboard); typing
// narrows the list by part of a name ("kor"), other names ("burma", "ivory coast", "uk", "turkey"), codes ("tx", "gbr") and
// word starts in any order ("ko south"); nothing found says so; Cancel and Escape close it and change nothing; tapping a
// match opens that country (the page goes to its address); Enter opens the first match, a US state among them; "Add a country
// to this map" still opens the compare bar. On a wider screen the search is a drop-down under the button.
// External hosts are blocked. Run from the repo root: node tests/cpick_smoke.mjs   (BROWSER=webkit runs it in Safari's engine)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, webkit } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const WK = process.env.BROWSER === "webkit";
const browser = WK ? await webkit.launch() : await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

async function open(vp, hash, mobile) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp, ...(mobile ? { isMobile: !WK, hasTouch: true } : {}) });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + hash, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_CPICK && document.getElementById("ph-cpick"), null, { timeout: 90000 });
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); });
  await p.waitForTimeout(1500);
  return { ctx, p, errors };
}
const names = (p) => p.$$eval("#cpk-list li[data-k] .cpk-nm", (els) => els.map((e) => e.textContent.replace(/^[^\p{L}]+/u, "").trim()));
const vis = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);
async function typeIn(p, text) { await p.fill("#cpk-q", ""); await p.type("#cpk-q", text); await p.waitForTimeout(80); }

/* ---------- phone ---------- */
{
  const { ctx, p, errors } = await open({ width: 390, height: 844 }, "#th/timeline", true);
  ok(await p.evaluate(() => document.documentElement.classList.contains("phone")), "phone layout is on at 390 px");
  ok(!(await vis(p, "#ph-country")) && (await vis(p, "#ph-cpick")), "the drop-down is hidden and the search button is shown in its place");
  const lab = await p.evaluate(() => [document.querySelector("#ph-cpick .cpk-l").textContent, (() => { const s = document.getElementById("ph-country"); return s.options[s.selectedIndex].textContent; })()]);
  ok(lab[0] === lab[1] && /Thailand/.test(lab[0]), `the button names the open country ("${lab[0]}")`);
  const g = await p.evaluate(() => { const b = document.getElementById("ph-cpick").getBoundingClientRect(); return { sx: document.documentElement.scrollWidth - document.documentElement.clientWidth, l: b.left, r: b.right, h: b.height }; });
  ok(g.sx <= 0 && g.l >= 0 && g.r <= 390 && g.h >= 40, `the button fits the header and is a full-size tap target (${Math.round(g.l)}..${Math.round(g.r)}, ${Math.round(g.h)} px tall, page overflow ${g.sx})`);

  await p.tap("#ph-cpick"); await p.waitForTimeout(250);
  ok(await vis(p, "#cpk-pan"), "a tap opens the search");
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === "cpk-q"), "the cursor is in the search box at once (the keyboard comes up)");
  const pr = await p.evaluate(() => { const r = document.getElementById("cpk-pan").getBoundingClientRect(); return [r.left, r.top, r.width, r.height, innerWidth, innerHeight]; });
  ok(pr[0] === 0 && pr[1] === 0 && Math.abs(pr[2] - pr[4]) <= 1 && Math.abs(pr[3] - pr[5]) <= 1, `on a phone the search fills the screen (${pr.map(Math.round).join(",")})`);
  ok(await p.evaluate(() => parseFloat(getComputedStyle(document.getElementById("cpk-q")).fontSize) >= 16), "the search box text is 16 px or more (an iPhone does not zoom in on it)");
  const all = await names(p);
  ok(all.length > 200 && all.includes("Thailand") && all.includes("Colorado"), `with nothing typed every entry is listed (${all.length})`);
  ok(await p.evaluate(() => { const c = document.querySelector("#cpk-list .cpk-cur"), l = document.getElementById("cpk-list"); if (!c) return false; const a = c.getBoundingClientRect(), b = l.getBoundingClientRect(); return a.top >= b.top && a.bottom <= b.bottom; }), "the open country is marked and in view");

  const cases = [
    ["kor", (n) => n.length === 2 && n.includes("North Korea") && n.includes("South Korea"), "part of a name"],
    ["ko south", (n) => n[0] === "South Korea", "word starts in any order"],
    ["burma", (n) => n[0] === "Myanmar", "an older name"],
    ["ivory coast", (n) => n[0] === "Côte d'Ivoire", "an English name for Côte d'Ivoire"],
    ["cote d", (n) => n[0] === "Côte d'Ivoire", "accents ignored"],
    ["uk", (n) => n[0] === "United Kingdom", "an abbreviation"],
    ["turkey", (n) => n[0] === "Türkiye", "Turkey finds Türkiye"],
    ["gbr", (n) => n[0] === "United Kingdom", "a three-letter code"],
    ["tx", (n) => n[0] === "Texas", "a US state code"],
    ["CONGO", (n) => n.slice(0, 2).sort().join() === "DR Congo,Republic of the Congo", "both Congos, any case"],
  ];
  for (const [q, test, what] of cases) { await typeIn(p, q); const n = await names(p); ok(test(n), `"${q}" (${what}): ${n.slice(0, 4).join(", ")}`); }
  await typeIn(p, "xyzzy");
  ok((await names(p)).length === 0 && /No country or state matches/.test(await p.textContent("#cpk-list")), "a name that matches nothing says so");

  await p.tap("#cpk-pan .cpk-x"); await p.waitForTimeout(150);
  ok(!(await vis(p, "#cpk-pan")) && (await p.evaluate(() => document.getElementById("ph-country").value)) === "th", `Cancel closes the search and changes nothing (${await vis(p, "#cpk-pan")} ${p.url().replace(base, "")})`);
  await p.tap("#ph-cpick"); await p.waitForTimeout(150);
  ok(await p.evaluate(() => document.getElementById("cpk-q").value === ""), "the search opens empty again");
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok(!(await vis(p, "#cpk-pan")), "Escape closes the search");

  /* Add a country to this map: the compare entry still opens the compare bar and leaves the country as it was */
  if (await p.$("#xa-bar")) {
    await p.tap("#ph-cpick"); await p.waitForTimeout(150);
    const act = await p.$("#cpk-list li.cpk-act");
    ok(!!act, "Add a country to this map is in the list");
    if (act) { await act.tap(); await p.waitForTimeout(300); ok(await p.evaluate(() => document.getElementById("xa-bar").classList.contains("xa-open") && document.getElementById("ph-country").value === "th"), "picking it opens the compare bar and keeps Thailand"); }
    await p.evaluate(() => document.getElementById("xa-bar").classList.remove("xa-open"));
  }

  /* tap a match: that country opens */
  await p.tap("#ph-cpick"); await p.waitForTimeout(150);
  await typeIn(p, "japa");
  await Promise.all([p.waitForURL(/#jp(\/|$)/, { timeout: 30000 }).catch(() => {}), p.tap("#cpk-list li[data-k]")]);
  ok(/#jp(\/|$)/.test(p.url()), `tapping Japan opens Japan (${p.url().replace(base, "")})`);
  await p.waitForFunction(() => window.OSAP_CPICK && /Japan/.test(document.querySelector("#ph-cpick .cpk-l").textContent), null, { timeout: 90000 }).catch(() => {});
  ok(/Japan/.test(await p.textContent("#ph-cpick .cpk-l")), "after it opens, the button names Japan");

  /* Enter opens the first match, here a US state. Opening a country reloads the page (and the start-up may load it once more),
     so wait for the new page to settle; waitForFunction outlives a navigation where evaluate does not */
  await p.waitForLoadState("load").catch(() => {}); await p.waitForTimeout(2500);
  await p.waitForFunction(() => { if (!window.OSAP_CPICK || !document.getElementById("ph-cpick")) return false; if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); return true; }, null, { timeout: 90000 });
  await p.waitForTimeout(500);
  await p.tap("#ph-cpick"); await p.waitForTimeout(150);
  await typeIn(p, "colorad");
  await Promise.all([p.waitForURL(/#us(\/|$)/, { timeout: 30000 }).catch(() => {}), p.keyboard.press("Enter")]);
  await p.waitForFunction(() => window.OSAP_CPICK && /Colorado/.test(document.querySelector("#ph-cpick .cpk-l").textContent), null, { timeout: 90000 }).catch(() => {});
  ok(/#us(\/|$)/.test(p.url()) && /Colorado/.test(await p.textContent("#ph-cpick .cpk-l")), `Enter on "colorad" opens Colorado (${p.url().replace(base, "")})`);
  ok(errors.length === 0, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}

/* ---------- wider screen ---------- */
{
  const { ctx, p, errors } = await open({ width: 1280, height: 800 }, "#th/timeline", false);
  ok(await vis(p, "#ph-cpick"), "desktop: the search button is in the header");
  await p.click("#ph-cpick"); await p.waitForTimeout(200);
  const r = await p.evaluate(() => { const b = document.getElementById("ph-cpick").getBoundingClientRect(), q = document.getElementById("cpk-pan").getBoundingClientRect(); return { bb: b.bottom, pt: q.top, w: q.width, h: q.height, ih: innerHeight }; });
  ok(r.pt >= r.bb && r.pt - r.bb < 12 && r.w < 700 && r.h < r.ih, `desktop: the search drops down under the button (${Math.round(r.pt)} under ${Math.round(r.bb)}, ${Math.round(r.w)}x${Math.round(r.h)})`);
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === "cpk-q"), "desktop: typing goes straight into the box");
  await p.keyboard.type("fra");
  await p.keyboard.press("ArrowDown"); await p.keyboard.press("ArrowUp");
  ok((await names(p))[0] === "France", "desktop: \"fra\" lists France first");
  await p.mouse.click(640, 700); await p.waitForTimeout(150);
  ok(!(await vis(p, "#cpk-pan")) && (await p.evaluate(() => document.getElementById("ph-country").value)) === "th", `desktop: a click outside closes it and changes nothing (${await vis(p, "#cpk-pan")} ${p.url().replace(base, "")})`);
  ok(errors.length === 0, "desktop: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}

await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "ALL PASS");
process.exit(fails ? 1 : 0);
