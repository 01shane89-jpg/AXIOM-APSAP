// Headless check of Today > What the news is missing (assets/osap-attention.js). On made-up data/live/spikes.js and needs.js
// served in place of the stored ones: the lead names the country with the fewest headlines per million people in need, the table
// is ordered lowest first, the country being viewed is added and marked when it is not in the top rows, a country name from the
// data is escaped, the "For scale" line and the caution about OSAP's own outlet mix are on the card, the OCHA link opens safely,
// and a country button goes to that country's Today. Then on the stored files on a 390 px phone: the card draws and nothing
// scrolls sideways. External hosts are blocked. Writes screenshots to SHOTS (default: none).
// Run from the repo root: node tests/attention_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd(), SHOTS = process.env.SHOTS || "";
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch (e) { res.writeHead(404); res.end(); }
});
server.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const d = (v) => new Array(15).fill(v);
const SPIKES = { asof: "2026-12-01T02:00Z", totals: d(20000), countries: {
  sd: { d: d(20) }, ne: { d: d(5) }, ss: { d: d(30) }, mm: { d: d(60) }, so: { d: d(50) }, af: { d: d(100) }, cd: { d: d(120) },
  ua: { d: d(900) }, kr: { d: d(1000) }, br: { d: d(950) } } };
const NEEDS = { src: "https://humanitarianaction.info/", rules: "attn-v1", year: 2026, by: {
  sd: { pin: 30e6, plan: "Sudan plan" }, ne: { pin: 4e6 }, ss: { pin: 9e6 }, mm: { pin: 20e6 }, so: { pin: 6e6 }, af: { pin: 22e6 }, cd: { pin: 21e6 }, ua: { pin: 12e6 } } };
const js = (k, v) => "window." + k + "=" + JSON.stringify(v) + ";\n";

async function open(cc, opts, fixture = true, patch) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  if (fixture) {
    await ctx.route(/\/data\/live\/spikes\.js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: js("OSAP_SPIKES", SPIKES) }));
    await ctx.route(/\/data\/live\/needs\.js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: js("ASAP_NEEDS", NEEDS) }));
  }
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + (cc === "th" ? "#th/timeline" : `#${cc}/timeline`), { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_ATTNQ && window.TSAP, null, { timeout: 60000 });
  if (patch) await p.evaluate(patch);
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForSelector("#td-cover [data-cvview=attn]", { timeout: 30000 }); await p.click("#td-cover [data-cvview=attn]"); // a view of Story coverage
  await p.waitForFunction(() => { const e = document.getElementById("td-attn"); return e && !e.hidden && e.querySelector("table"); }, null, { timeout: 30000 });
  return { p, ctx, errors };
}
{
  const { p, ctx, errors } = await open("ua", { viewport: { width: 1400, height: 1000 } }, true, () => {
    const c = (window.OSAP_COUNTRIES || []).find((x) => x && x.id === "ne"); if (c) c.name = "Niger<img src=x onerror=window.__xss=1>"; });
  const c = await p.evaluate(() => { const e = document.getElementById("td-attn");
    return { lead: e.querySelector(".atlead").textContent, rows: [...e.querySelectorAll("tbody tr")].map((r) => [r.querySelector("[data-atgo]").getAttribute("data-atgo"), r.className]),
      foot: [...e.querySelectorAll(".atfoot")].map((x) => x.textContent).join(" "), a: (() => { const a = e.querySelector(".atfoot a"); return a ? [a.href, a.target, a.rel] : null; })(),
      xss: !!window.__xss, img: !!e.querySelector("img") }; });
  ok(/^Sudan: 30 million people need aid, and 280 headlines in the last 14 days\. For scale/.test(c.lead), `the lead names the widest gap (${c.lead})`);
  ok(/South Korea|Korea/.test(c.lead) && /14,000/.test(c.lead), "the lead gives the most-covered country in the same days for scale");
  ok(c.rows.slice(0, 6).map((r) => r[0]).join() === "sd,ne,mm,ss,af,cd", `rows ordered by headlines per million in need, lowest first (${c.rows.map((r) => r[0])})`);
  ok(c.rows.length === 7 && c.rows[6][0] === "ua" && /atme/.test(c.rows[6][1]), "the country being viewed is added at the end and marked");
  ok(!c.xss && !c.img, "a country name from the data is shown as text, never run");
  ok(/Most headlines in the same days: .*14,000/.test(c.foot) && /not all the world's press/.test(c.foot) && /never a ruling on any outlet/.test(c.foot) && /attn-v1/.test(c.foot), "the scale line, the caution about OSAP's outlet mix and the rules version are on the card");
  ok(c.a && c.a[0] === "https://humanitarianaction.info/" && c.a[1] === "_blank" && /noopener/.test(c.a[2]), "the OCHA source link opens in a new tab safely");
  if (SHOTS) { await p.locator("#td-attn").scrollIntoViewIfNeeded(); await p.locator("#td-attn").screenshot({ path: SHOTS + "/attention-ua.png" }); }
  await p.click('#td-attn [data-atgo="sd"]');
  await p.waitForFunction(() => /^#sd\//.test(location.hash), null, { timeout: 20000 }).catch(() => {});
  ok(/^#sd\//.test(await p.evaluate(() => location.hash)), "a country button goes to that country");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  const { p, ctx, errors } = await open("sd", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, false);
  const t = await p.evaluate(() => document.getElementById("td-attn").textContent);
  ok(/What the news is missing/.test(t) && /people need aid/.test(t) && /Per million in need/.test(t), "stored files: the card draws with a lead and the table");
  const sx = await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth; });
  ok(sx <= 1, `phone: nothing scrolls sideways (${sx} px)`);
  if (SHOTS) { await p.locator("#td-attn").scrollIntoViewIfNeeded(); await p.locator("#td-attn").screenshot({ path: SHOTS + "/attention-phone.png" }); }
  ok(!errors.length, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("attention smoke: all passed");
