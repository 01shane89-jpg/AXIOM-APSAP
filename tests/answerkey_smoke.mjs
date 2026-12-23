// Headless check of the answer key of known switch-offs (assets/osap-answerkey.js, rules answerkey-v1, owner only). The sealed
// file /locked/live-answerkey/answerkey.json is replaced by a made-up file built here (stand-in ids; one entry carries markup and a
// javascript: link); every other outside host is blocked.
//   - A closed "Answer key and grade check" section sits under Aircraft gone quiet; opening it shows the tally per grade ("too
//     few" until a grade has enough on the key), the events on the key, and the entries with quote and source link.
//   - Markup in an entry is text and a javascript: link is never a link.
//   - Pop-up line: OSAP_ANSWERKEY.line gives a line for a ship on the key (by IMO) and an aircraft (by hex), "" otherwise.
//   - Planted case failed: the tally is hidden and the section says why.
//   - Not the owner (the app file is a 404): no section, no errors.
// Run from the repo root: node tests/answerkey_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const now = Math.floor(Date.now() / 1000);
const src = { type: "advisory", publisher: "Stand-in agency", title: "Stand-in release", date: "2025-04-16", url: "https://example.test/release" };
const row = (n, on) => ({ n, on_key: on, enough: on >= 5, rate: on >= 5 ? on / n : null });
const file = (proofOk) => JSON.stringify({ schema: "osap-answerkey-out/1", rules: "answerkey-v1", built: new Date().toISOString(), key_updated: "2026-12-16",
  claims: { ais_off: "turned off its AIS", adsb_off: "turned off its transponder" },
  entries: [
    { id: "ak-s-1", kind: "sea", imo: "9228538", name: "STAND-IN ONE", claim: "ais_off", quote: "turned off its AIS while loading", source: src },
    { id: "ak-s-2", kind: "sea", mmsi: "299999555", name: "<img src=x onerror=alert(1)>", claim: "ais_off", quote: "<b>bold</b> claim text here", source: { ...src, url: "javascript:alert(1)" } },
    { id: "ak-a-1", kind: "air", hex: "a00099", name: "STAND-IN AIR", claim: "adsb_off", quote: "turned off its transponder over the sea", source: src },
  ],
  matches: [{ key: "sea:299999101@" + now, kind: "sea", id: "299999101", t: now - 3600, grade: "Moderate", name: "STAND-IN ONE", on: [{ id: "ak-s-1", by: "imo", in_window: null }] }],
  calibration: { min_on_key: 5, order: { air: "too_few", sea: "too_few" }, table: {
    air: { High: row(3, 0), Moderate: row(4, 0), Low: row(9, 0), explained: row(0, 0), none: row(2, 0) },
    sea: { High: row(2, 0), Moderate: row(5, 1), Low: row(7, 0), explained: row(3, 0), none: row(0, 0) } } },
  seen: 35, inputs: { key: "ok", entries: 3, air: "ok", sea: "ok", events: 12 }, proof: { ok: proofOk },
  note: "Source claims, not facts. The key labels and counts; it never sets or changes a grade." });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function page(opts, serve) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base + "locked/live-answerkey/answerkey.json")) return serve === "notowner" ? r.fulfill({ status: 404, body: "" }) : r.fulfill({ status: 200, contentType: "application/json", body: file(serve !== "proofbad") });
    if (serve === "notowner" && /\/assets\/osap-answerkey\.js/.test(u)) return r.fulfill({ status: 404, body: "" });
    if (u.startsWith(base)) return r.continue();
    return r.abort();
  });
  const p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(String(e.message || e)));
  p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && document.getElementById("ml-panel"), null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errs };
}
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const { ctx, p, errs } = await page(opts, true);
  await p.waitForFunction(() => document.querySelector("#ml-airdark #ml-answerkey") && window.OSAP_ANSWERKEY.data(), null, { timeout: 30000 }).catch(() => {});
  ok(await p.evaluate(() => { const d = document.querySelector("#ml-airdark #ml-answerkey"); return !!d && !d.open; }), name + ": a closed section under Aircraft gone quiet");
  await p.evaluate(() => { if (window.OSAP_RADARHUB) window.OSAP_RADARHUB.open(); const s = document.querySelector("#ml-answerkey summary"); s.scrollIntoView({ block: "center" }); }); await p.waitForTimeout(500);
  await p.click("#ml-answerkey summary"); await p.waitForTimeout(600);
  const txt = await p.evaluate(() => document.getElementById("ak-body").textContent.replace(/\s+/g, " "));
  ok(/Aircraft/.test(txt) && /Ships/.test(txt) && /too few/.test(txt) && /Too few events on the key to judge/.test(txt), name + ": the tally per grade says too few to judge");
  ok(/STAND-IN ONE/.test(txt) && /inside|IMO/.test(txt) && /3 source claims/.test(txt) && /not facts/.test(txt), name + ": events on the key and the entries are listed, claims not facts");
  ok(await p.evaluate(() => !document.querySelector("#ak-body img") && !document.querySelector("#ak-body b b") && !document.querySelector('#ak-body a[href^="javascript"]') && document.querySelectorAll('#ak-body a[href="https://example.test/release"]').length === 2), name + ": markup is text, a javascript: link is not a link");
  ok(await p.evaluate(() => [...document.querySelectorAll('#ak-body a')].every((a) => a.rel.includes("noopener"))), name + ": source links open safely");
  if (name === "phone") {
    ok(await p.evaluate(() => document.querySelector("#ml-answerkey summary").getBoundingClientRect().height >= 44), "phone: the section's heading is a 44 px target");
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: nothing scrolls sideways");
  }
  if (OUT) { await p.evaluate(() => document.querySelector("#ml-answerkey").scrollIntoView({ block: "start" })); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/answerkey-${name}.png` }); }
  const lines = await p.evaluate(() => [window.OSAP_ANSWERKEY.line("sea", { imo: "9228538", mmsi: "1" }), window.OSAP_ANSWERKEY.line("air", { hex: "A00099" }), window.OSAP_ANSWERKEY.line("sea", { imo: "1234567", mmsi: "2" }), window.OSAP_ANSWERKEY.line("sea", { mmsi: "299999555" })]);
  ok(/On the answer key/.test(lines[0]) && /not a fact/.test(lines[0]) && /On the answer key/.test(lines[1]) && lines[2] === "" && /On the answer key/.test(lines[3]), name + ": pop-up lines by IMO, by hex and by MMSI; none for others");
  ok(errs.length === 0, name + ": no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // planted case failed
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "proofbad");
  await p.waitForFunction(() => document.querySelector("#ml-answerkey") && window.OSAP_ANSWERKEY.data(), null, { timeout: 30000 });
  await p.evaluate(() => { const d = document.querySelector("#ml-answerkey"); d.open = true; }); await p.waitForTimeout(600);
  const t = await p.evaluate(() => document.getElementById("ak-body").textContent);
  ok(/planted case did not fire/.test(t) && !/Proposed grade/.test(t), "planted case failed: the tally is hidden and the section says why");
  ok(errs.length === 0, "planted case failed: no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // not the owner
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "notowner");
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !window.OSAP_ANSWERKEY && !document.getElementById("ml-answerkey")), "not the owner: no section");
  ok(errs.length === 0, "not the owner: no page errors " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
