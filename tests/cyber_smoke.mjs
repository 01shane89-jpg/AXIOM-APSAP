// The cyber attack trail in a real browser (assets/osap-cyber.js, Data sets > Cyber and internet outages), on made-up documents run
// through the real rules (tools/cyber_lib.mjs) and served in place of the stored file, which is sealed. Checks: the list and search;
// one attack's documents oldest first, each with its original and Follow the trail; what is not held; which attacks share a flaw or
// a supplier, with a document on each side; one flaw's page; Back; text from the data is escaped; the internet outage table is still
// there; a file that cannot be read says so and never "no attacks"; and nothing scrolls sideways on a 390 px phone.
// Run from the repo root: node tests/cyber_smoke.mjs   (needs playwright and Chromium). SHOTS=<dir> writes screenshots.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import * as L from "../tools/cyber_lib.mjs";
const root = process.cwd(), SHOTS = process.env.SHOTS || "", TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const b = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const nm = L.flawNames(["PlantIIS (CVE-2026-99999)"], new Set()), known = { products: new Set(), attackers: L.attackersFrom({ plain: ["ShinyHunters"] }, []), flaws: new Map([["plantiis", "PlantIIS"]]), ...nm };
const doc = (kind, src, title, date, o) => L.docOf({ kind, src, title, link: "https://example.org/" + encodeURIComponent(title), date: date + "T08:00Z", ...o }, known, ["ShinyHunters"]);
const docs = [doc("press", "The Daily Test", "Alphacorp Hacked via PlantIIS Vulnerability", "2026-12-12"), doc("company", "Alphacorp status page", "Alphacorp: Security incident <img src=x onerror=window.__xss=1>", "2026-12-10", { victim: "Alphacorp", text: "revoked all API keys" }),
  doc("press", "Second Outlet", "Betabank confirms cyberattack exploiting PlantIIS flaw", "2026-12-14"), doc("press", "Second Outlet", "Gammashop says Alphacorp breach exposed 2 million customer records", "2026-12-15"),
  doc("research", "Test Labs", "PlantIIS (CVE-2026-99999): what we saw", "2026-12-09"), doc("press", "Third Outlet", "ShinyHunters claims theft as Deltaco discloses data breach", "2026-12-16")];
const cases = L.buildCases(docs, null, Date.parse("2026-12-20")), FIX = { schema: L.SCHEMA, rules: L.RULES, asof: new Date().toISOString().slice(0, 16).replace("T", " ") + "Z", days: 180, gap: 45, docs, cases, loose: L.looseDocs(docs),
  facts: { "flaw:plantiis": { t: "Planted flaw", d: "2026-12-09", r: 1, u: "https://nvd.nist.gov/vuln/detail/CVE-2026-99999" } }, cov: [["press", "The Daily Test", 1, 2], ["company", "Alphacorp", 0, 0]], notice: "MITRE notice" };
async function open(opts, broken) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/\/data\/live\/cyber\/attacks\.js/, (r) => (broken ? r.fulfill({ status: 500, body: "" }) : r.fulfill({ contentType: "text/javascript", body: "window.OSAP_CYBER=" + JSON.stringify(FIX) + ";" })));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "index.html#jp/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_CYBERQ && window.OSAP_EMPTY && window.OSAP_FOLLOW && window.TSAP && window.TSAP.setView, null, { timeout: 60000 });
  await p.evaluate(() => window.TSAP.setView("cyber"));
  await p.waitForFunction(() => { const e = document.querySelector("#cyb .cyx"); return e && !/Loading/.test(e.textContent); }, null, { timeout: 30000 });
  return { ctx, p, errors };
}
const txt = (p) => p.evaluate(() => document.querySelector("#cyb").textContent);
const press = (p, s) => p.evaluate((q) => document.querySelector("#cyb " + q).click(), s);
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, n + ".png") }); };
{
  const { ctx, p, errors } = await open({ viewport: { width: 1300, height: 1000 } });
  let t = await txt(p);
  ok(/4 attacks from 6 documents/.test(t) && /Grouped by fixed rules, not checked by a person/.test(t), "the list says how many attacks and documents, and that nobody checked them");
  ok(/Not read on the last run: Alphacorp/.test(t), "a source that did not answer is named"); ok(await p.evaluate(() => /Internet outages/.test(document.getElementById("railo") ? document.getElementById("railo").textContent : document.body.textContent)), "the internet outage part is still there");
  await p.fill("#cy-q", "betabank"); ok(await p.evaluate(() => document.querySelectorAll("#cy-list .tlrow").length) === 1, "search finds one attack");
  await p.fill("#cy-q", "zzz"); ok(/does not mean no attack happened/.test(await txt(p)), "an empty search says what it does not mean");
  await p.fill("#cy-q", ""); await press(p, '[data-cycase^="alphacorp"]'); t = await txt(p); await shot(p, "cyber-case");
  ok(t.indexOf("Security incident") < t.indexOf("Hacked via") && /earliest document OSAP holds/.test(t) && /Company's own notice/.test(t), "one attack: its documents oldest first, each with its kind");
  ok(await p.evaluate(() => document.querySelectorAll("#cyb .cydocs [data-follow]").length) === 2, "every document has Follow the trail");
  ok(/Not held: breach register entry or filing, official advisory/.test(t) && /does not prove they describe one attack/.test(t), "what is not held, and what a record does not prove");
  ok(/Betabank/.test(t) && /shown by 2 of 4 attacks held/.test(t) && /Here: [\s\S]*There: /.test(t) && /not proof of a link/.test(t), "the attack that shares the flaw, how common it is, and the document on each side");
  ok(/Alphacorp is named as the supplier in/.test(t), "the customer whose data was lost there is tied to it");
  await press(p, '[data-cytrait="flaw:plantiis"]'); t = await txt(p); await shot(p, "cyber-flaw");
  ok(/CISA lists this flaw as exploited/.test(t) && /2 attacks of 4 held/.test(t) && /what we saw/.test(t), "one flaw: CISA's listing, its attacks and the documents about the flaw itself");
  await p.evaluate(() => window.TSAP.setView("timeline")); await p.evaluate(() => window.TSAP.setView("cyber")); await p.waitForSelector("#cyb .cyt");
  ok(/PlantIIS/.test(await p.evaluate(() => document.querySelector("#cyb .cyt").textContent)), "a redraw of the page keeps the reader where they were");
  await press(p, "[data-cyback]"); ok(/Alphacorp/.test(await p.evaluate(() => document.querySelector("#cyb .cyt").textContent)), "Back returns to the attack");
  await press(p, "[data-cyback]"); await press(p, '[data-cytrait="attacker:shinyhunters"]'); ok(/the document's claim, not OSAP's finding/.test(await txt(p)), "a named attacker is a claim");
  ok(!(await p.evaluate(() => window.__xss)), "text from the data is escaped"); ok(!errors.length, "no script errors " + errors.join(" | ")); await ctx.close();
}
{
  const { ctx, p } = await open({ viewport: { width: 1300, height: 900 } }, true); const down = await p.waitForSelector("#cyb [data-empty=down]", { timeout: 15000 }).then(() => true, () => false);
  ok(down && await p.evaluate(() => !!document.querySelector("#cyb [data-cyagain]")), "a file that cannot be read says so"); await ctx.close();
}
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await press(p, '[data-cycase^="alphacorp"]'); await shot(p, "cyber-phone");
  ok(await p.evaluate(() => { const e = document.querySelector("#cyb"); return e.scrollWidth <= e.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; }), "nothing scrolls sideways on a phone"); ok(!errors.length, "no script errors on a phone"); await ctx.close();
}
await browser.close(); server.close(); process.exit(fails ? 1 : 0);
