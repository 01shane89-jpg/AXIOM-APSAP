// Headless check of the Axiom A mouse pointer (assets/osap-cursor.js; owner 1 Jan 2027: "what if we made the mouse in osap the
// A in the axiom logo?"): the page and the resting map show the white A, clickable things the blue A, also in styles added
// later; the crosshair of a map tool, resize edges, the closed hand while dragging and typing fields keep their own pointers;
// the click point is the peak; Settings turns it off and on at once and remembers it; a phone gets none of it. Run from the repo root: node tests/cursor_smoke.mjs (OUT=dir: pictures)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
const OUT = process.env.OUT || "", root = process.cwd();
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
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
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts }), errors = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.__asapMap && window.OSAP_MEASURE, null, { timeout: 60000 });
  await p.waitForTimeout(3000);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
  await p.waitForTimeout(700);
  return { ctx, p, errors };
}
/* what an element shows: A (white), go (blue A) or the plain word */
const kind = (p, f, a) => p.evaluate(([f, a]) => {
  const el = (0, eval)("(" + f + ")")(a), c = el ? getComputedStyle(el).cursor : "no element";
  return /^url/.test(c) ? (/%2342c5ff/i.test(c) ? "go" : "A") + (/16 2,.*16 2,/.test(c) ? "" : " wrong click point") + ":" + c.split(",").pop().trim() : c;
}, [String(f), a]);
const q = (s) => document.querySelector(s);
const make = (h) => { const d = document.createElement("div"); d.innerHTML = h; document.body.appendChild(d); return d.firstElementChild; };

const { ctx, p, errors } = await open({ viewport: { width: 1400, height: 900 } });
ok(await kind(p, q, "body") === "A:default", "the page shows the white A, its click point at the peak");
ok(await kind(p, () => __asapMap.getContainer()) === "A:grab", "the resting map shows the white A");
ok(await kind(p, make, "<button class=refresh>x</button>") === "go:pointer", "a button shows the blue A");
ok(await kind(p, make, "<a href='#x'>x</a>") === "go:pointer", "a link shows the blue A");
ok(await kind(p, make, "<button class=refresh disabled>x</button>") === "A:default", "a switched-off button shows the white A");
ok(await kind(p, make, "<input type=text>") === "text" && await kind(p, make, "<textarea></textarea>") === "text", "typing fields keep the text bar");
ok(await kind(p, make, "<div contenteditable=true>x</div>") === "text", "an editable box keeps the text bar");
await p.evaluate(() => { const s = document.createElement("style"); s.textContent = ".lateone{cursor:pointer}.latemove{cursor:nwse-resize}@media(min-width:1px){.latetwo{cursor:pointer!important}}"; document.head.appendChild(s); });
await p.waitForTimeout(50);
ok(await kind(p, make, "<div class=lateone>x</div>") === "go:pointer" && await kind(p, make, "<div class=latetwo>x</div>") === "go:pointer", "a style added later gets the blue A too");
ok(await kind(p, make, "<div class=latemove>x</div>") === "nwse-resize", "resize edges keep their arrows");
const left = await p.evaluate(() => { const out = []; const walk = (l) => { for (const r of l) { if (r.style && /^(pointer|default|auto)$/.test(r.style.cursor)) out.push(r.selectorText); if (r.cssRules) walk(r.cssRules); } }; for (const s of document.styleSheets) walk(s.cssRules); return out; });
ok(!left.length, "no rule of the page was missed" + (left.length ? ": " + left.slice(0, 5).join(" | ") : ""));
/* real map states */
await p.evaluate(() => __asapMap.getContainer().style.cursor = "pointer");
ok(await kind(p, () => __asapMap.getContainer()) === "go:pointer", "the map over an item shows the blue A");
ok(await p.evaluate(() => __asapMap.getContainer().style.cursor) === "pointer", "and scripts that read the map's own pointer still read the same word");
await p.evaluate(() => __asapMap.getContainer().style.cursor = "crosshair");
ok(await kind(p, () => __asapMap.getContainer()) === "crosshair", "a tool waiting for a tap keeps the crosshair");
await p.evaluate(() => { __asapMap.getContainer().style.cursor = ""; __asapMap.getContainer().classList.add("area-drawing"); });
ok(await kind(p, () => __asapMap.getContainer()) === "crosshair", "drawing an area keeps the crosshair");
await p.evaluate(() => __asapMap.getContainer().classList.remove("area-drawing"));
const spot = await p.evaluate(() => { const r = __asapMap.getContainer().getBoundingClientRect(); for (let y = r.top + 150; y < r.bottom - 100; y += 25) for (let x = r.left + 100; x < r.right - 100; x += 25) { const e = document.elementFromPoint(x, y); if (e && (e === __asapMap.getContainer() || e.matches(".leaflet-tile,.leaflet-pane,.leaflet-pane canvas,.leaflet-pane>svg"))) return [x, y]; } return null; });
ok(!!spot, "an open piece of map to drag");
if (spot) {
  await p.mouse.move(...spot); await p.mouse.down(); await p.mouse.move(spot[0] + 40, spot[1] + 20, { steps: 5 });
  ok(await kind(p, () => __asapMap.getContainer()) === "grabbing", "dragging the map keeps the closed hand");
  await p.mouse.up();
}
/* the off switch (owner's choice, 1 Jan 2027: "Yes, with an off switch") */
const SW = '#tidy-pop [data-tset="pointer"]', gear = async () => { await p.evaluate(() => { const b = [...document.querySelectorAll('[data-tidy="set"]')]; (b.find((x) => x.getBoundingClientRect().width) || b[0]).click(); }); await p.waitForSelector(SW); };
const plain = async () => await kind(p, q, "body") === "auto" && await kind(p, () => __asapMap.getContainer()) === "grab" && await kind(p, make, "<button class=refresh>x</button>") === "pointer" && await kind(p, make, "<a href='#x'>x</a>") === "pointer";
await gear(); ok(await p.isChecked(SW), "Settings has the switch, on at first");
if (OUT) await p.screenshot({ path: join(OUT, "cursor-settings.png") });
await p.click(SW); ok(await plain(), "switched off: the computer's own pointers are back at once");
await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.__asapMap && window.OSAP_CURSOR, null, { timeout: 60000 }); await p.waitForTimeout(2500);
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(500);
ok(await plain(), "and still off after OSAP opens again");
await gear(); ok(!(await p.isChecked(SW)), "the switch shows off"); await p.click(SW);
ok(await kind(p, q, "body") === "A:default" && await kind(p, () => __asapMap.getContainer()) === "A:grab", "switched on again: the A is back at once");
if (OUT) await p.screenshot({ path: join(OUT, "cursor.png") });
ok(!errors.length, "no page errors" + (errors.length ? ": " + errors[0] : ""));
await ctx.close();

const ph = await open({ ...devices["iPhone 13"] });
ok(!(await ph.p.evaluate(() => !!document.getElementById("osap-cursor-css") || !!window.OSAP_CURSOR)), "a touch-only phone is left alone");
await ph.ctx.close();
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : "all passed"); process.exit(fails ? 1 : 0);
