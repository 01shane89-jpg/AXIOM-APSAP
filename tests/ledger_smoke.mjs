// Claim ledger (assets/osap-ledger.js) in a real browser. The ledgers are built here from the stored threads and news index
// (tools/claim_ledger.mjs into a temporary folder), then served in place of data/live/ledger/<cc>.js:
// Story coverage on Today has a Claim ledgers button that lists the country's ledgers; Go deeper has a Claim ledger button for a
// story with one; the ledger shows the first report, day by day, who repeated it, the official line, deny or dispute, figures,
// sensor checks, how many voices (an upper bound), the claims banner and the record fingerprint; Go deeper goes back; Escape closes; on a phone nothing runs off
// the side. No page errors. OUT=dir saves screenshots.  Run from the repo root: node tests/ledger_smoke.mjs  (playwright, Chromium)
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import fs from "node:fs";
import os from "node:os";
import { extname, join, normalize } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const root = process.cwd();
if (!fs.existsSync(join(root, "data/live/news-index")) || !fs.existsSync(join(root, "data/live/threads"))) { console.log("SKIP: no stored news index or threads"); process.exit(0); }
const tmp = await mkdtemp(join(os.tmpdir(), "ledger-smoke-"));
console.log(execFileSync(process.execPath, ["tools/claim_ledger.mjs"], { env: { ...process.env, LEDGER_OUT: tmp + "/ledger" }, encoding: "utf8" }).trim());
const read = (cc) => { const w = {}; new Function("window", fs.readFileSync(`${tmp}/ledger/${cc}.js`, "utf8"))(w); return w.OSAP_LEDGER; };
// the country: CC, else the one whose live ledger has the most kept rows (a sensor pairing preferred)
const files = fs.existsSync(tmp + "/ledger") ? fs.readdirSync(tmp + "/ledger").filter((f) => /^[a-z]{2,3}\.js$/.test(f)) : [];
let CC = process.env.CC || "", best = -1;
if (!CC) for (const f of files) for (const l of read(f.slice(0, -3)).ledgers) { const s = l.thread ? l.rows.length + (l.sensor.length ? 1000 : 0) : -1; if (s > best) { best = s; CC = f.slice(0, -3); } }
if (!CC || !files.includes(CC + ".js")) { console.log("SKIP: no ledger built from the stored data"); await rm(tmp, { recursive: true, force: true }); process.exit(0); }
const FILE = read(CC), LG = FILE.ledgers.filter((l) => l.thread).sort((a, b) => (b.sensor.length > 0) - (a.sensor.length > 0) || b.rows.length - a.rows.length)[0] || FILE.ledgers[0];
const FM_FL = FILE.ledgers.find((l) => l.figs && l.figs.length), FM_KIND = FM_FL ? FM_FL.figs[0][0] : "";
const FM_S = "Since 18 Dec 2026, of 50 stories OSAP followed that gave a test figure in two or more reports, the latest was higher than the first in 13, lower in 6 and the same in 31.";
const BODY = fs.readFileSync(`${tmp}/ledger/${CC}.js`, "utf8");
const PF = { rules: "paper-v1", p: { [LG.id]: [["un-news", "UN statement", "Test document title for the smoke check", "https://news.un.org/en/story/test", String(LG.d0), 0, ["word", "other"], ["word"], 1], ["x", "k", "Bad link", "javascript:alert(1)", String(LG.d0), 0, [], [], 0]] } };
console.log("country " + CC + ", ledger " + LG.id + " (" + LG.rows.length + " rows, " + LG.dn + " days, thread " + (LG.thread || "none") + ")");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function start(opts, home) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(new RegExp("/data/live/ledger/" + CC + "\\.js(\\?|$)"), (r) => r.fulfill({ contentType: "text/javascript", body: BODY }));
  // Possible source documents (paper-v1): a fixture proposal for the ledger under test, with one bad link that must never show
  await ctx.route(new RegExp("/data/live/papers/" + CC + "\\.js(\\?|$)"), (r) => r.fulfill({ contentType: "text/javascript", body: "window.OSAP_PAPERS=window.OSAP_PAPERS||{};window.OSAP_PAPERS[" + JSON.stringify(CC) + "]=" + JSON.stringify(PF) + ";" }));
  // figmove.js from a fixture from the start: the page loads it once, on the first ledger with figures, and since 21 Dec the
  // busiest ledger (opened first) has figures, so a route added later never served and the live sentence showed instead
  await ctx.route(/\/data\/live\/figmove\.js(\?|$)/, (r) => r.fulfill({ contentType: "text/javascript", body: "window.OSAP_FIGMOVE=" + JSON.stringify({ rules: "figmove-v1", s: FM_KIND ? { [FM_KIND]: FM_S } : {} }) + ";" }));
  await ctx.addInitScript(OWN_TEXT);
  await ctx.addInitScript((h) => { try { localStorage.setItem("osap-home", h); } catch (e) {} }, home);
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#" + CC + "/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_THREADSQ && window.OSAP_LEDGERQ && window.OSAP_COVERAGEQ && window.TSAP, null, { timeout: 60000 });
  return { ctx, p, errors };
}
// words that would rule a claim; checked against OSAP's own text only
const VERDICT = /\b(is true|is false|confirmed true|debunked by OSAP|verdict)\b/i;
// OSAP's own text in the ledger: the dialog without what it quotes from reports (the story title, headline links and rows,
// outlet and date lines, figure steps named by outlet, the official line in the Gap meter)
const OWN_TEXT = () => { window.__ldOwnText = (el) => { const c = el.cloneNode(true);
  c.querySelectorAll("h2, a[href], .ldt, .lds, .ldstep, .gapl, .gaps").forEach((n) => n.remove()); return c.textContent; }; };
const shot = async (p, name) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await p.screenshot({ path: join(OUT, name) }); } };
{
  const { ctx, p, errors } = await start({ viewport: { width: 1300, height: 900 } }, "map");
  // Go deeper: the Claim ledger button sits beside Share this trail and Play on the map
  if (LG.thread) {
    await p.evaluate((cc) => new Promise((ok) => window.OSAP_THREADSQ.load(cc, ok)), CC);
    await p.evaluate(([cc, id]) => window.OSAP_THREADSQ.open(cc, id), [CC, LG.thread]);
    await p.waitForFunction(() => document.querySelector("#thv [data-thledger]"), null, { timeout: 20000 }).catch(() => {});
    ok(await p.evaluate(() => !!document.querySelector("#thv [data-thledger]")), "Go deeper has a Claim ledger button for a story with a ledger");
    await p.click("#thv [data-thledger]");
  } else await p.evaluate(([cc, id]) => window.OSAP_LEDGERQ.open(cc, id), [CC, LG.id]);
  await p.waitForFunction((id) => window.OSAP_LEDGERQ.isOpen() && document.querySelector("#ldv h2") && (window.OSAP_LEDGERQ.state() || {}).id === id, LG.id, { timeout: 20000 });
  ok(await p.evaluate(() => !window.OSAP_THREADSQ.isOpen()), "the ledger replaces Go deeper (one dialog at a time)");
  const v = await p.evaluate(() => ({
    h3: [...document.querySelectorAll("#ldv h3")].map((h) => h.firstChild.textContent.trim()),
    warn: (document.querySelector("#ldv .ldwarn") || {}).textContent || "", days: document.querySelectorAll("#ldv .lddays tbody tr").length,
    first: (document.querySelector("#ldv li.ldf .ldt") || {}).textContent || "", foot: (document.querySelector("#ldv .ldfoot") || {}).textContent || "",
    own: window.__ldOwnText(document.querySelector("#ldv")), links: [...document.querySelectorAll("#ldv a[href]")].map((a) => a.getAttribute("href")),
  }));
  ok(["First report OSAP holds", "Day by day", "Who else carried it", "The official line", "Deny or dispute", "Figures that differ", "Sensor and satellite checks"].every((h) => v.h3.includes(h)), "the ledger's sections are all there " + JSON.stringify(v.h3));
  ok(/Claims as reported, not verified\. OSAP does not rate claims true or false/.test(v.warn) && /government figures are their claims/i.test(v.warn), "the claims banner is shown");
  ok(v.days === LG.days.length && v.days === LG.dn, "day by day has one row per day (" + v.days + ")");
  const fr = LG.rows.find((r) => /f/.test(r[7]));
  ok(fr && v.first.trim() === fr[5].replace(/\s+/g, " ").trim(), "the first report is the earliest one held");
  ok(v.foot.includes(LG.fp) && /No AI wrote any of this/.test(v.foot) && /ledger-v1/.test(v.foot), "the record fingerprint, rules and no-AI line are in the footer");
  ok(v.links.every((u) => /^https?:\/\//.test(u)), "every link is http(s)");
  { const want = ["First report OSAP holds", "How many voices, really", "The official line", "Deny or dispute"], at = want.map((h) => v.h3.indexOf(h));
    ok(at[0] === 0 && at.every((k, i) => k >= 0 && (!i || k > at[i - 1])) && at[3] <= 4 && v.h3.slice(0, at[3]).every((h) => want.includes(h) || h === "Official line beside the instruments"),
      "the four checks a new analyst writes down come first, in that order " + JSON.stringify(v.h3.slice(0, 5))); }
  // How many voices, really (tools/voices_lib.mjs, voices-v1): the line beside Who else carried it is the ledger's own count
  const vt = await p.evaluate(() => { const h = [...document.querySelectorAll("#ldv h3")].find((x) => /How many voices, really/.test(x.textContent)); const sec = h && h.closest("section");
    return sec ? { head: (sec.querySelector(".ldvh b") || {}).textContent || "", note: sec.textContent } : null; });
  ok(LG.v && /^voices-v\d$/.test(LG.v.rules) && LG.v.n >= 1 && LG.v.n <= LG.v.o, "the ledger carries a voices count no higher than its outlets (" + JSON.stringify(LG.v && [LG.v.n, LG.v.o]) + ")");
  ok(vt && (LG.v.n < LG.v.o ? vt.head === "At most " + LG.v.n + " separate voice" + (LG.v.n === 1 ? "" : "s") + " behind " + LG.v.o + " outlets." : /^No fold found/.test(vt.head)) && /upper bound/.test(vt.note) && /Not a rating/.test(vt.note),
    "How many voices, really shows the count as an upper bound, never a rating " + JSON.stringify(vt && vt.head));
  // The paper behind the headline (tools/papers_lib.mjs, paper-v1): a ledger with a proposal shows Possible source documents
  // from data/live/papers/<cc>.js (served here from a fixture), as a machine proposal with its reasons and an http(s) link only
  {
    await p.waitForFunction(() => [...document.querySelectorAll("#ldv h3")].some((h) => /Possible source documents/.test(h.textContent)), null, { timeout: 20000 }).catch(() => {});
    const ps = await p.evaluate(() => { const h = [...document.querySelectorAll("#ldv h3")].find((x) => /Possible source documents/.test(x.textContent)); const sec = h && h.closest("section");
      return sec ? { text: sec.textContent, links: [...sec.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")) } : null; });
    ok(ps && /Test document title for the smoke check/.test(ps.text) && /machine proposal/.test(ps.text) && /does not show the story rests on it/.test(ps.text) && /Shares the words word, other/.test(ps.text),
      "Possible source documents shows the proposal, its reasons and that it is a machine proposal");
    ok(ps && ps.links.length === 1 && ps.links[0] === "https://news.un.org/en/story/test", "only the http(s) document link is shown " + JSON.stringify(ps && ps.links));
  }
  // How first numbers move (tools/figmove_lib.mjs, figmove-v1): a ledger whose figures differ shows the base-rate sentence from
  // data/live/figmove.js (served here from a fixture) for each kind, as OSAP's own record, never a forecast
  {
    const FL = FILE.ledgers.find((l) => l.figs && l.figs.length);
    if (!FL) console.log("SKIP how first numbers move: no ledger with figures in " + CC);
    else {
      const S = FM_S;
      await p.evaluate(([cc, id]) => window.OSAP_LEDGERQ.open(cc, id), [CC, FL.id]);
      await p.waitForFunction(() => document.querySelector("#ldv .ldfm"), null, { timeout: 20000 }).catch(() => {});
      const fm = await p.evaluate(() => (document.querySelector("#ldv .ldfm") || {}).textContent || "");
      ok(fm.indexOf(S) >= 0 && /OSAP's own record, not a forecast/.test(fm), "How first numbers move shows the base rate beside the figures, as OSAP's own record " + JSON.stringify(fm.slice(0, 90)));
      await p.evaluate(([cc, id]) => window.OSAP_LEDGERQ.open(cc, id), [CC, LG.id]);
      await p.waitForFunction((id) => (window.OSAP_LEDGERQ.state() || {}).id === id && document.querySelector("#ldv h2"), LG.id, { timeout: 20000 });
    }
  }
  // OSAP's own wording never rules a claim true or false. Quoted report text (headlines, outlet names, the story title, the
  // official line in the Gap meter) is the outlets' words, not OSAP's: a court story's headline can say "verdict".
  const vm = v.own.replace(/does not rate claims true or false/g, "").match(VERDICT);
  ok(!vm, "no verdict wording in OSAP's own text" + (vm ? " (found " + JSON.stringify(vm[0]) + ")" : ""));
  const self = await p.evaluate(() => { const box = document.querySelector("#ldv"), q = box.querySelector(".ldt"), o = box.querySelector(".ldo");
    const qt = q && q.textContent, ot = o && o.textContent;
    const a = q ? (q.textContent = qt + " jury verdict. ", window.__ldOwnText(box)) : "", b = o ? (o.textContent = ot + " The verdict. ", window.__ldOwnText(box)) : "";
    if (q) q.textContent = qt; if (o) o.textContent = ot;
    return { q: !!q, o: !!o, a, b }; });
  ok(self.q && self.o && !VERDICT.test(self.a) && VERDICT.test(self.b), "the verdict check skips quoted headlines but still catches OSAP's own wording");
  // Save this trail with a note (Team plan, 2026-12-06): one unreviewed item in the workspace open now, the analyst's note marked
  // as theirs above the trail marked as sources' claims; a viewer in a team case is told they cannot add
  {
    const before = await p.evaluate(() => Object.keys(window.OSAP_WORK.items()).length);
    await p.click("#ldv .ldsave summary");
    ok(/Saves to My work on this device/.test(await p.evaluate(() => document.querySelector("#ldv .ldsave").textContent)), "Save this trail says where it goes (My work, no team case open)");
    await p.fill("#ld-note", "Check the second toll against the ministry's own release.");
    await p.click("#ldv [data-ldsave]");
    const it = await p.evaluate(() => { const o = window.OSAP_WORK.items(), k = Object.keys(o); return { n: k.length, last: k.map((x) => o[x]).filter((x) => /^Claim trail: /.test(x.snap.title)).pop() || null }; });
    ok(it.n === before + 1 && it.last && it.last.reviewed === false && /sources' claims, not verified/.test(it.last.snap.status), "the trail is saved once, unreviewed, marked as sources' claims");
    ok(it.last && /^ANALYST NOTE \(the analyst's own words, not a finding\)\nCheck the second toll/.test(it.last.note) && /CLAIM TRAIL \(sources' claims as reported, not verified/.test(it.last.note) && it.last.note.includes(LG.fp) && it.last.note.length <= 4000, "the item holds the analyst's note, then the trail with its fingerprint, within the item size");
    ok(/Saved to My work on this device/.test(await p.evaluate(() => document.querySelector("#ldv .ldsave").textContent)), "the page says it was saved");
    await p.evaluate(() => { window.__ac = window.OSAP_CASES; window.OSAP_CASES = { activeCase: () => ({ id: "case-x", name: "Lop Buri desk", role: "viewer" }) }; });
    await p.evaluate(([cc, id]) => window.OSAP_LEDGERQ.open(cc, id), [CC, LG.id]);
    await p.click("#ldv .ldsave summary");
    ok(await p.evaluate(() => /viewer in the team case Lop Buri desk/.test(document.querySelector("#ldv .ldsave").textContent) && !document.querySelector("#ldv [data-ldsave]")), "a viewer in a team case is told they cannot add to it");
    await p.evaluate(() => { window.OSAP_CASES = { activeCase: () => ({ id: "case-x", name: "Lop Buri desk", role: "analyst" }), syncNow: () => {} }; });
    await p.evaluate(([cc, id]) => window.OSAP_LEDGERQ.open(cc, id), [CC, LG.id]);
    await p.click("#ldv .ldsave summary");
    ok(await p.evaluate(() => /Saves to the team case Lop Buri desk: everyone in it sees/.test(document.querySelector("#ldv .ldsave").textContent)), "an analyst in a team case is told the team sees it");
    await p.evaluate(() => { window.OSAP_CASES = window.__ac; });
  }
  if (LG.sensor.length) {
    await p.waitForFunction(() => !!window.OSAP_CF_SENSORS || /No open sensor/.test(document.querySelector("#ldv").textContent), null, { timeout: 15000 }).catch(() => {});
    ok(await p.evaluate(() => document.querySelectorAll("#ldv details.ospx").length > 0), "a strike report gets Check it from space");
  }
  await shot(p, "ledger-desktop.png");
  if (LG.thread) {
    await p.click("#ldv [data-ldgo]");
    await p.waitForFunction(() => window.OSAP_THREADSQ.isOpen() && !window.OSAP_LEDGERQ.isOpen(), null, { timeout: 10000 }).catch(() => {});
    ok(await p.evaluate(() => window.OSAP_THREADSQ.isOpen() && !window.OSAP_LEDGERQ.isOpen()), "Go deeper in the ledger goes back to the story");
    await p.evaluate(() => window.OSAP_THREADSQ.close());
  }
  await p.evaluate(([cc, id]) => window.OSAP_LEDGERQ.open(cc, id), [CC, LG.id]);
  await p.keyboard.press("Escape");
  ok(await p.evaluate(() => !window.OSAP_LEDGERQ.isOpen() && !document.querySelector("#ldv")), "Escape closes the ledger");
  ok(errors.length === 0, "no page errors " + JSON.stringify(errors));
  await ctx.close();
}
{
  // Story coverage on Today: Claim ledgers lists the country's ledgers, and each opens
  const { ctx, p, errors } = await start({ viewport: { width: 1300, height: 900 } }, "today");
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelector("#td-cover [data-cvledger]"), null, { timeout: 30000 }).catch(() => {});
  const lab = await p.evaluate(() => (document.querySelector("#td-cover [data-cvledger]") || {}).textContent || "");
  ok(lab === "Claim ledgers (" + FILE.ledgers.length + ")", "Story coverage has a Claim ledgers button with the count (" + lab + ")");
  if (lab) {
    await p.click("#td-cover [data-cvledger]");
    await p.waitForFunction(() => document.querySelectorAll("#ldv [data-ldopen]").length > 0, null, { timeout: 10000 }).catch(() => {});
    ok(await p.evaluate(() => document.querySelectorAll("#ldv [data-ldopen]").length) === FILE.ledgers.length, "the list holds every ledger of the country");
    await shot(p, "ledger-list.png");
    await p.click('#ldv [data-ldopen="' + LG.id + '"]');
    ok(await p.evaluate((id) => (window.OSAP_LEDGERQ.state() || {}).id === id && !!document.querySelector("#ldv [data-ldlist]"), LG.id), "a ledger opens from the list, with a way back to all ledgers");
  }
  ok(errors.length === 0, "no page errors " + JSON.stringify(errors));
  await ctx.close();
}
{
  // on a phone: the ledger fills the screen and nothing runs off the side
  const { ctx, p, errors } = await start({ ...(await import("playwright")).devices["iPhone 13"] }, "map");
  await p.evaluate(([cc, id]) => window.OSAP_LEDGERQ.open(cc, id), [CC, LG.id]);
  await p.waitForFunction(() => document.querySelector("#ldv .lddays"), null, { timeout: 20000 });
  const over = await p.evaluate(() => { const b = document.querySelector("#ldv .ldbody"), pp = document.querySelector("#ldv .ldp"); const R = b.getBoundingClientRect().right;
    const wide = [...b.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > R + 1).slice(-3).map((e) => e.tagName + "." + e.className + " " + Math.round(e.getBoundingClientRect().right - R));
    return { body: b.scrollWidth - b.clientWidth, w: pp.getBoundingClientRect().width, vw: innerWidth, wide }; });
  ok(over.body <= 1 && Math.abs(over.w - over.vw) <= 1, "on a phone the ledger is full width with no sideways scroll " + JSON.stringify(over));
  const tgt = await p.evaluate(() => [...document.querySelectorAll("#ldv button")].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect().height).filter((h) => h < 36).length);
  ok(tgt === 0, "every button is at least 36 px tall on a phone");
  await shot(p, "ledger-phone.png");
  ok(errors.length === 0, "no page errors " + JSON.stringify(errors));
  await ctx.close();
}
await browser.close(); server.close();
await rm(tmp, { recursive: true, force: true });
console.log(fails ? fails + " failed" : "ledger smoke: all passed");
process.exit(fails ? 1 : 0);
