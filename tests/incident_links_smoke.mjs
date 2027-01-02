// Claims and incident records in a real browser (assets/osap-incident-links.js, assets/osap-incident-match.js; decisions by
// tools/claim_link_lib.mjs). A fixture claim ledger for Iran carries claims an analyst paired by hand for Claim Trail issue 1;
// the incident registry is a saved copy up to 14 Dec 2026 (tests/fixtures/incidents_2026-12-14.json). Checks:
//   the ledger shows "Incident records it may describe" with machine proposals (labelled so), the UKMTO credit line, and no link
//   the page made by itself; "Same incident" opens a prefilled owner issue whose decision block passes the job's own check;
//   once the job has recorded a link, the ledger shows "Linked by the analyst" with a Take back button and the proposal is gone;
//   the Iran war tab lists "Shipping incident records" with the claims proposed for one. No page errors.
// Run from the repo root: node tests/incident_links_smoke.mjs  (playwright, Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import fs from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { readBody } from "../tools/decision_lib.mjs";
import { check, plan, TITLE } from "../tools/claim_link_lib.mjs";

const OUT = process.env.OUT || "";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const root = process.cwd();
// The registry's UKMTO records of 14 Nov to 14 Dec 2026 (copied 24 Dec), served in place of the live file, with the page's
// date set to the same day. The live file moves on: on 24 Dec new attacks pushed UKMTO 240 past the 25 newest records the Iran tab
// lists, and this test went red on every PR with nothing broken.
const REG = JSON.parse(fs.readFileSync(join(root, "tests/fixtures/incidents_2026-12-14.json"), "utf8")), NOW = "2026-12-14T12:00:00Z";
const REG_JS = "window.OSAP_INCIDENTS=" + JSON.stringify(REG) + ";\n";
const byRef = (ref) => REG.incidents.find((r) => r.ref === ref);
const inc208 = byRef("UKMTO 208"), inc240 = byRef("UKMTO 240");
const LID = "ldg-0123456789ab", C1 = "https://www.irna.ir/fixture/1", C2 = "https://www.aa.com.tr/fixture/2", C3 = "https://example.com/fixture/3";
const LEDGER = { schema: "osap-ledger/1", rules: "ledger-v1", asof: "2026-12-14 10:00Z", method: "fixture", cc: "ir", days: 30, ledgers: [{
  id: LID, t: "Iran says tankers hit mines in Hormuz", u: C1, w: ["tanker", "mine"], born: "2026-11-16 00:00Z", thread: "", d0: "2026-11-17T12:18", d: "2026-12-12T10:13",
  n: 3, r: 3, k: { state: 2, public: 0, other: 1 }, countries: 2, nd: 0, no: 2, dn: 3, days: [["2026-11-17", 1, 1, 0, 1], ["2026-12-01", 1, 1, 0, 0], ["2026-12-12", 1, 1, 0, 1]],
  rows: [["IRNA (English)", "state", "ir", "2026-11-17T12:18", C1, "Supertanker, LPG carrier hit naval mines in Strait of Hormuz", 0, "fo"],
    ["Fixture Daily", "other", "us", "2026-12-01T09:00", C3, "Iran's Revolutionary Guard says it shot down a US drone over Qeshm", 0, "r"],
    ["Anadolu Agency", "state", "tr", "2026-12-12T10:13", C2, "Tanker struck in Strait of Hormuz", 1, "ro"]],
  figs: [], sensor: [], fp: "0".repeat(64) }] };
const LEDGER_JS = "window.OSAP_LEDGER=" + JSON.stringify(LEDGER) + ";\n";
const EMPTY = "window.OSAP_CLAIM_LINKS=" + JSON.stringify({ schema: "osap-claim-links/1", asof: "", decisions: 0, by: {}, inc: {} }) + ";\n";
let LINKS = EMPTY;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 900 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.route(/\/data\/live\/ledger\/ir\.js(\?|$)/, (r) => r.fulfill({ contentType: "text/javascript", body: LEDGER_JS }));
await ctx.clock.setFixedTime(NOW);
await ctx.route(/\/data\/live\/incidents\/maritime\.js(\?|$)/, (r) => r.fulfill({ contentType: "text/javascript", body: REG_JS }));
await ctx.route(/\/data\/live\/incidents\/links\.js(\?|$)/, (r) => r.fulfill({ contentType: "text/javascript", body: LINKS }));
await ctx.addInitScript(() => {
  try { localStorage.setItem("osap-home", "map"); localStorage.setItem("asap-period", JSON.stringify({ p: "all" })); localStorage.removeItem("osap-cil-sent"); } catch (e) {}
  // the decision controls are the owner's alone: this page is opened as the owner
  let T; Object.defineProperty(window, "OSAP_TIER", { configurable: true, get: () => T, set: (v) => { T = v; if (v) { const was = v.owner; v.owner = () => (window.__notOwner ? was.call(v) : true); } } });
  window.__opened = []; window.open = function (u) { window.__opened.push(String(u)); return null; };
});
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#ir/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.OSAP_LEDGERQ, null, { timeout: 60000 });
await p.waitForTimeout(1000);
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); });

async function openLedger() {
  await p.evaluate((id) => { if (window.OSAP_LEDGERQ.isOpen()) window.OSAP_LEDGERQ.close(); window.OSAP_LEDGERQ.open("ir", id); }, LID);
  await p.waitForFunction(() => [...document.querySelectorAll("#ldv h3")].some((h) => /Incident records it may describe/.test(h.textContent)), null, { timeout: 30000 });
  return p.evaluate(() => { const s = [...document.querySelectorAll("#ldv h3")].find((h) => /Incident records/.test(h.textContent)).parentNode; return { html: s.innerHTML, text: s.textContent }; });
}
let s = await openLedger();
ok(/Machine proposal/.test(s.text) && /UKMTO 208/.test(s.text), "the IRNA claim carries a machine proposal for UKMTO 208");
ok(/UKMTO 240/.test(s.text), "the Anadolu claim carries a proposal for UKMTO 240 (incident 11 Dec, filed late)");
ok(!/Qeshm/.test(s.text), "the drone claim (not about shipping) gets no proposal");
ok(/claim says mine/.test(s.text) && /record says/.test(s.text), "the proposal shows how each side says it happened");
ok(/Open Government Licence v3\.0/.test(s.text), "UKMTO credit line shown");
ok(/It does not make the claim true/.test(s.text), "the section says a link does not make the claim true");
ok(!/Linked by the analyst/.test(s.text) && /0 linked/.test(s.text), "nothing is linked by the page itself");
ok(/The source names no ship/.test(s.html), "no ship name is invented");

await p.click('#ldv [data-cil="link_incident"][data-inc="' + inc208.id + '"]');
const url = await p.evaluate(() => window.__opened.pop() || "");
const q = new URL(url || "https://x/"), title = q.searchParams.get("title") || "", body = q.searchParams.get("body") || "", b = readBody(body);
ok(/github\.com\/01shane89-jpg\/AXIOM-APSAP\/issues\/new/.test(url) && title.startsWith(TITLE + " Same incident UKMTO 208"), "Same incident opens a prefilled decision issue");
ok(b.data && b.data.action === "link_incident" && b.data.claim === C1 && b.data.incident.fp === inc208.fp, "the issue carries the claim and the record's fingerprint");
const jctx = { ledgers: new Map([["ir", new Map([[LID, LEDGER.ledgers[0]]])]]), incidents: new Map(REG.incidents.map((r) => [r.id, r])), prior: [] };
ok(b.data && check(b.data, jctx).action === "link_incident", "the page's decision block passes the job's own check");
s = await p.evaluate(() => [...document.querySelectorAll("#ldv h3")].find((h) => /Incident records/.test(h.textContent)).parentNode.textContent);
ok(/Decision sent/.test(s), "the sent proposal shows Decision sent instead of its buttons");

// the job records the owner's issue (with a reason) and the page reads the new links file
const rec = plan([{ number: 77, title, body: body.replace(/^Reason: $/m, "Reason: timing and Khasab position fit"), user: { login: "01shane89-jpg", type: "User" }, created_at: "2026-12-14T12:00:00Z", html_url: "https://github.com/x/y/issues/77" }],
  "01shane89-jpg", jctx, {}, "2026-12-14T12:01").records;
ok(rec.length === 1, "the job records the decision");
const { linksInForce } = await import("../tools/claim_link_lib.mjs");
const F = linksInForce(rec);
LINKS = "window.OSAP_CLAIM_LINKS=" + JSON.stringify({ schema: "osap-claim-links/1", asof: "2026-12-14 12:01Z", decisions: 1, by: F.by, inc: F.inc }) + ";\n";
await p.evaluate(() => { localStorage.removeItem("osap-cil-sent"); });
await p.evaluate(() => new Promise((ok) => { const s = document.createElement("script"); s.src = "data/live/incidents/links.js?m=" + Date.now(); s.onload = s.onerror = ok; document.head.appendChild(s); }));
s = await openLedger();
ok(/Linked by the analyst/.test(s.text) && /timing and Khasab position fit/.test(s.text) && /data-cil="unlink_incident"/.test(s.html), "the recorded link shows with its reason and a Take back button");
ok(!new RegExp('data-cil="link_incident"[^>]*data-inc="' + inc208.id + '"').test(s.html), "the linked record is no longer offered as a proposal for that claim");
ok(/1 linked/.test(s.text), "the count says 1 linked");
if (OUT) await p.evaluate(() => [...document.querySelectorAll("#ldv h3")].find((h) => /Incident records/.test(h.textContent)).scrollIntoView()).then(() => p.screenshot({ path: OUT + "/incident-links-ledger.png" }));
await p.evaluate(() => window.OSAP_LEDGERQ.close());

// the Iran war tab
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); window.OSAP_CONFLICT_TABS.open("iran-war", "ir"); });
const got = await p.waitForFunction(() => { const e = document.getElementById("cfi-inc"); return e && /UKMTO/.test(e.textContent) ? e.innerHTML : null; }, null, { timeout: 60000 }).then((h) => h.jsonValue(), () => "");
ok(/UKMTO/.test(got), "the Iran tab lists shipping incident records");
ok(/claim proposed|claims proposed/.test(got) && /data-cilopen="ir:ldg-0123456789ab"/.test(got), "an incident shows the claims proposed for it, with a way into the claim ledger");
ok(/each source/.test(await p.evaluate(() => document.querySelector("#cfi-inc").previousElementSibling.textContent)), "the heading says these are each source's own account");
if (OUT) { await p.evaluate(() => document.getElementById("cfi-inc").previousElementSibling.scrollIntoView()); await p.screenshot({ path: OUT + "/incident-links-iran.png" }); }
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
