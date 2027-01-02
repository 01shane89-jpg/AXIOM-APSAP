// Follow it to the source (assets/osap-source-docs.js) in a real browser, with the server (netlify/functions/osap-source-docs.mjs)
// stood in for. The story is Claim Trail issue 3's: headlines about Nvidia chips and Megaspeed. Checks:
//   a claim ledger opens the step with the story's names filled in; results come by collection, and a failed one says so;
//   Read it here shows the passages with the PDF page; a document that could not be opened is never "not mentioned";
//   a passage is recorded next to a headline, shows in the ledger and goes into the saved trail; a passage changed by hand says so;
//   Go deeper opens the same step, and its readings move into the ledger; signed out and the wrong plan say what to do;
//   Source documents starts a search from the analyst's own question, searches one site, and opens the question again;
//   Escape closes only this step; on a phone nothing runs off the side; page text is shown as text. OUT=dir saves screenshots.
// Run from the repo root: node tests/source_docs_smoke.mjs  (playwright, Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "", root = process.cwd();
let fails = 0; function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const LID = "ldg-0123456789ab", TID = "9e7493c08f0c", U = (i) => "https://news.example.com/" + i;
const HEADS = ["Nvidia cuts ties with Megaspeed after chip diversion claims", "Megaspeed helped move Nvidia chips to China, US House panel hears", "Nvidia says it found no diversion by Megaspeed"];
const LEDGER = { schema: "osap-ledger/1", rules: "ledger-v1", asof: "2026-12-22 10:00Z", method: "fixture", cc: "cn", days: 30, ledgers: [{ id: LID, t: HEADS[0], u: U(0), w: ["megaspe", "nvidia"], born: "2026-12-18 00:00Z", thread: TID, d0: "2026-12-18T12:18", d: "2026-12-20T10:13",
  n: 3, r: 3, k: { state: 0, public: 0, other: 3 }, countries: 2, nd: 1, no: 1, dn: 1, days: [["2026-12-18", 3, 3, 1, 1]], rows: HEADS.map((h, i) => ["Outlet " + i, "other", "us", "2026-12-18T1" + i + ":18", U(i), h, 0, ["f", "ro", "rd"][i]]), figs: [], sensor: [], fp: "0".repeat(64) }] };
const THREADS = { schema: "osap-threads/1", asof: "2026-12-22 10:00Z", method: "fixture", cc: "cn", hours: 72, threads: [{ id: TID, t: HEADS[0], u: U(0), s: "Outlet 0", d0: "2026-12-18T12:18", d: "2026-12-20T10:13", n: 3, r: 3, k: { state: 0, public: 0, other: 3 }, o: { dom: 0, out: 3, unk: 0 }, w: ["megaspe"], fp: "0".repeat(64),
  rows: HEADS.map((h, i) => ["Outlet " + i, "other", "out", "us", "2026-12-18T1" + i + ":18", U(i), h, 0, 0]), parts: [], dev: [], names: [], links: [] }] };
const SEC = "https://www.sec.gov/Archives/edgar/data/1045810/x/nvda.htm", PDF = "https://docs.house.gov/hearing.pdf", SHUT = "https://closed.example.com/x";
const RES = { rules: "srcdoc-v1", collections: [
  { id: "edgar", name: "Company filings (U.S. SEC EDGAR)", covers: "Reports", state: "ok", total: 1, items: [{ title: "NVIDIA CORP (NVDA): 10-Q", kind: "Company filing", who: "NVIDIA CORP", date: "2026-12-09", u: SEC, read: SEC, cik: "1045810", note: "" }] },
  { id: "fedreg", name: "U.S. rules and notices (Federal Register)", covers: "Rules since 1994", state: "ok", total: 0, items: [] },
  { id: "committees", name: "Congress committees' own sites", covers: "Sites", state: "ok", total: 0, items: [], partial: "Did not answer, so not searched: Senate Banking." },
  { id: "congress", name: "U.S. Congress (GovInfo)", covers: "Record", state: "busy", why: "This collection's hourly limit is used up. Try again later.", total: 0, items: [] }] };
const DOC = (u, type) => ({ rules: "srcdoc-v1", ok: true, url: u, host: "official", title: "Hearing <img src=x onerror=window.__xss=1>", type, n_pages: type === "pdf" ? 183 : null, bytes: 9, sha256: "ab".repeat(32), read_at: "2026-12-23T08:00:00.000Z", links: type === "html" ? [{ u: PDF, t: "The transcript (hearing.pdf)" }] : [], words: ["Nvidia", "Megaspeed"], counts: { Nvidia: 2, Megaspeed: 1 }, total: 1,
  passages: [{ page: 61, text: "We have terminated our business with Megaspeed <b>&amp;</b> Nvidia has received a grand jury subpoena.", words: ["Nvidia", "Megaspeed"] }] });
const SITE = { rules: "srcdoc-v1", collections: [{ id: "site", name: "One site: sherritt.com", covers: "Pages", state: "ok", total: 1, items: [{ title: "Sherritt provides update on Cuba", kind: "Page", who: "sherritt.com", date: "2026-05-07", u: SEC, read: SEC, note: "" }] }] };
let mode = "ok", asked = [];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), path = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "") || "index.html";
  const send = (o, s = 200) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
  if (path === "api/source-docs") {
    asked.push(url.searchParams); const u = url.searchParams.get("open");
    if (mode === "out") return send({ error: "Sign in to search source documents.", need: "full" }, 401);
    if (mode === "plan") return send({ error: "Following a claim to its source needs the Full plan.", need: "full" }, 402);
    if (mode === "pages") { res.writeHead(404); return res.end("no"); }
    if (url.searchParams.get("company")) return send({ rules: "srcdoc-v1", ok: true, who: "NVIDIA CORP", words: ["Nvidia", "Megaspeed"], rows: [{ form: "10-Q", date: "2026-12-09", u: SEC, ok: true, counts: { Nvidia: 90, Megaspeed: 17 } }, { form: "10-Q", date: "2026-08-27", u: SEC, ok: false, why: "The site did not answer in time." }] });
    if (url.searchParams.has("site")) return send(url.searchParams.get("site") === "shut.example.com" ? { rules: "srcdoc-v1", collections: [{ id: "site", name: "One site: shut.example.com", covers: "", state: "failed", why: "The site does not let OSAP search it.", total: 0, items: [] }] } : SITE);
    return send(!u ? RES : u === SHUT ? { rules: "srcdoc-v1", ok: false, why: "The site does not let OSAP read it.", words: ["Megaspeed"] } : DOC(u, u === PDF ? "pdf" : "html"));
  }
  try { const b = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function start(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const js = (re, name, o) => ctx.route(re, (r) => r.fulfill({ contentType: "text/javascript", body: "window." + name + "=" + JSON.stringify(o) + ";" }));
  await js(/\/data\/live\/ledger\/cn\.js/, "OSAP_LEDGER", LEDGER); await js(/\/data\/live\/threads\/cn\.js/, "OSAP_THREADS", THREADS);
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#cn/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_THREADSQ && window.OSAP_LEDGERQ && window.TSAP, null, { timeout: 60000 });
  return { ctx, p, errors };
}
const text = (p, s = "#srcv") => p.evaluate((q) => (document.querySelector(q) || {}).textContent || "", s);
const until = (p, re, s = "#srcv") => p.waitForFunction(([q, r]) => new RegExp(r).test((document.querySelector(q) || {}).textContent || ""), [s, re], { timeout: 15000 }).then(() => true, () => false);
const shot = async (p, n) => { if (OUT) await p.screenshot({ path: join(OUT, n + ".png") }); };
{
  const { ctx, p, errors } = await start({ viewport: { width: 1300, height: 900 } });
  // from Go deeper first: one reading, kept for the story
  await p.evaluate((t) => window.OSAP_THREADSQ.open("cn", t), TID);
  ok(await p.waitForSelector("#thv [data-thsource]", { timeout: 15000 }).then(() => true, () => false), "Go deeper has Follow it to the source");
  await shot(p, "godeeper"); await p.click("#thv [data-thsource]"); await p.waitForSelector("#srcv");
  await p.keyboard.press("Escape");
  ok(await p.evaluate(() => !document.getElementById("srcv") && window.OSAP_THREADSQ.isOpen()), "Escape closes only this step; Go deeper stays open");
  await p.evaluate((t) => localStorage.setItem("osap-srcread", JSON.stringify({ ["th:" + t]: [{ v: "none", u: "https://x.example.com/", t: "Older reading", c: "h", at: "2026-12-22T00:00:00Z" }] })), TID);
  await p.evaluate((i) => { window.OSAP_THREADSQ.close(); window.OSAP_LEDGERQ.open("cn", i); }, LID);
  ok(await until(p, "The source itself[\\s\\S]*Older reading", "#ldv"), "a reading made in Go deeper shows in the story's ledger");
  await p.click("#ldv .ldtop [data-srcopen]"); await p.waitForSelector("#srcv");
  const v = await p.evaluate(() => [document.getElementById("src-s").value, document.getElementById("src-from").value, document.getElementById("src-to").value]);
  ok(/Megaspeed/.test(v[0]) && /Nvidia/.test(v[0]) && v[1] === "2026-09-19" && v[2] === ["2027-01-19", new Date().toISOString().slice(0, 10)].sort()[0], "the story's names and dates are filled in " + JSON.stringify(v));
  await shot(p, "1-open"); await p.click("[data-srcfind]");
  ok(await until(p, "NVIDIA CORP"), "results show by collection"); let t = await text(p);
  ok(/Nothing found with these words and dates/.test(t) && /Not searched: This collection's hourly limit/.test(t), "an empty collection and one that could not be searched are told apart");
  ok(/Did not answer, so not searched: Senate Banking/.test(t), "a committee site that did not answer is named");
  await shot(p, "2-results"); await p.click("[data-srcread]");
  ok(await until(p, "terminated our business"), "Read it here shows the passage"); t = await text(p);
  ok(/Nvidia: 2 times/.test(t) && /<b>&amp;<\/b>/.test(t) && !(await p.evaluate(() => window.__xss)) && await p.evaluate(() => document.querySelectorAll("#srcv mark").length) === 2, "words are counted and marked, and the document's own markup is shown as text");
  await p.click("[data-srcco]"); ok(await until(p, "Not read: The site did not answer in time"), "the company's other reports: counts, and one that was not read says so"); ok(await until(p, "Each word is counted on its own"), "the counts say that words are counted one by one"); await shot(p, "3-read");
  // a document the page links to is one press away
  await p.click("[data-srclink]"); ok(await until(p, "The transcript \\(hearing.pdf\\)[\\s\\S]*PDF page 61"), "a PDF the page links to opens here");
  // a PDF by its address
  await p.fill("#src-u", PDF); await p.click("[data-srcpaste]"); ok(await until(p, "PDF page 61"), "a pasted PDF address shows the page");
  await p.click("[data-srcsave]"); ok(await until(p, "Choose what the document says"), "nothing is chosen for the analyst");
  await p.check("input[name=src-v][value=diff]"); await p.click("[data-srcsave]"); ok(await until(p, "Add the passage that shows it"), "a reading needs its passage");
  await p.selectOption("#src-c", "1"); await p.click("[data-srcuse]"); ok(await p.inputValue("#src-pg") === "61" && await p.isChecked("input[value=diff]"), "Use this passage fills the passage and page, and keeps the choice");
  await p.fill("#src-n", "Terminated, not cut after claims."); await shot(p, "4-record"); await p.click("[data-srcsave]"); ok(await until(p, "Reading saved"), "the reading is saved");
  ok(await p.inputValue("#src-q") === "" && await p.inputValue("#src-n") === "", "the form is empty again");
  // changed by hand
  await p.click("[data-srcuse]"); await p.fill("#src-q", "Something else"); await p.check("input[name=src-v][value=more]"); await p.click("[data-srcsave]");
  ok(await until(p, "typed or edited by you"), "a passage changed by hand says so");
  // could not be opened
  await p.fill("#src-u", SHUT); await p.click("[data-srcpaste]"); ok(await until(p, "does not let OSAP read it"), "a document that will not open says why"); t = await text(p, "#srcv .srcdoc");
  ok(/does not tell you what the document says/.test(t) && !/not found/.test(t) && await p.isChecked("input[value=shut]"), "it is not shown as one without the words");
  await p.check("input[name=src-v][value=none]"); await p.click("[data-srcsave]"); ok(await until(p, "choose Could not be opened"), "it cannot be recorded as not mentioning the claim");
  await p.keyboard.press("Escape"); t = await text(p, "#ldv");
  ok(/3 readings/.test(t) && /Says something different/.test(t) && /Terminated, not cut after claims/.test(t), "the ledger shows the readings"); 
  await p.evaluate(() => [...document.querySelectorAll("#ldv h3")].find((h) => /The source itself/.test(h.textContent)).scrollIntoView()); await shot(p, "5-ledger");
  await p.click("#ldv .ldsave summary"); await p.click("#ldv [data-ldsave]");
  const note = await p.evaluate(() => { const o = window.OSAP_WORK.items(); return Object.values(o).map((x) => x.note || "").join("\n"); });
  ok(/SOURCE DOCUMENTS READ \(the analyst's own reading/.test(note) && /PDF page 61/.test(note) && note.includes(PDF), "Save this trail carries the readings with page and link");
  // who may not
  await p.click("#ldv .ldtop [data-srcopen]"); mode = "out"; await p.click("[data-srcfind]"); ok(await until(p, "Sign in to search source documents"), "signed out: it asks to sign in");
  mode = "plan"; await p.click("[data-srcfind]"); ok(await until(p, "needs the Full plan[\\s\\S]*See plans"), "without the plan it says which plan opens it");
  mode = "pages"; await p.click("[data-srcfind]"); ok(await until(p, "searched on the OSAP site"), "where the server is absent it says where to do this"); mode = "ok";
  ok(!errors.length, "no page errors " + JSON.stringify(errors)); await ctx.close();
}
{
  const { ctx, p, errors } = await start({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await p.evaluate((i) => window.OSAP_LEDGERQ.open("cn", i), LID); await p.waitForSelector("#ldv .ldtop [data-srcopen]"); await shot(p, "p0-ledger"); await p.click("#ldv .ldtop [data-srcopen]");
  await shot(p, "p1-open"); await p.click("[data-srcfind]"); await until(p, "NVIDIA CORP"); await p.click("[data-srcread]"); await until(p, "terminated our business"); await p.click("[data-srcco]"); await until(p, "Not read:"); await shot(p, "p2-read");
  await p.click("[data-srcuse]"); await shot(p, "p3-record");
  const w = await p.evaluate(() => { const b = document.querySelector("#srcv .srcbody"); return [b.scrollWidth - b.clientWidth, Math.min(...[...document.querySelectorAll("#srcv .srcb")].map((x) => x.getBoundingClientRect().height)), document.documentElement.scrollWidth]; });
  ok(w[0] <= 0 && w[1] >= 36 && w[2] <= 390, "phone: nothing runs off the side and buttons are tall enough " + JSON.stringify(w));
  ok(!errors.length, "phone: no page errors " + JSON.stringify(errors)); await ctx.close();
}
// the analyst's own question, with no story: Reports > Source documents
for (const [k, opts] of [["", { viewport: { width: 1300, height: 900 } }], ["phone: ", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }]]) {
  const { ctx, p, errors } = await start(opts), Q = "Does the U.S. want Cuba's nickel?", n = k ? "p-" : ""; mode = "ok";
  await p.evaluate(() => window.OSAP_FOLLOW.library()); await p.waitForSelector("#srclib-ask"); await shot(p, n + "q1-library");
  /* newsletters on Substack: links only, so nothing is asked of Substack until the analyst presses one */
  const hits = []; p.on("request", (r) => { if (/substack|chinatalk|sinocism/.test(r.url())) hits.push(r.url()); });
  ok(await p.evaluate(() => !document.querySelector(".srcnl details").open), k + "the newsletter list starts closed");
  await p.click(".srcnl summary"); await p.locator(".srcnl").scrollIntoViewIfNeeded(); await shot(p, n + "q1b-newsletters");
  const nl = await p.evaluate(() => { const b = document.querySelector("#srclib .srcbody"); return { a: [...document.querySelectorAll(".srcnl a")].map((x) => [x.href, x.target, x.rel]), over: b.scrollWidth - b.clientWidth }; });
  ok(nl.a.length > 5 && nl.a.every((x) => /^https:/.test(x[0]) && x[1] === "_blank" && /noreferrer/.test(x[2])) && new Set(nl.a.map((x) => x[0])).size === nl.a.length && nl.over <= 0, k + "each newsletter is one safe link in a new tab, and nothing runs off the side");
  await p.fill("#srclib-q", "ukraine"); ok(await p.evaluate((all) => { const d = document.querySelector(".srcnl details"), c = d.querySelectorAll("a").length; return d.open && c > 0 && c < all; }, nl.a.length), k + "the search box narrows the newsletters");
  await p.fill("#srclib-q", ""); ok(!hits.length, k + "OSAP asks the newsletters for nothing " + JSON.stringify(hits));
  await p.fill("#srclib-ask", Q); await p.press("#srclib-ask", "Enter"); await p.waitForSelector("#srcv");
  ok(await p.evaluate(() => !document.getElementById("srclib") && document.getElementById("src-from").value === "" && document.getElementById("src-to").value === ""), k + "a question opens the search with no dates set");
  await p.fill("#src-s", "Sherritt nickel"); asked = []; await p.fill("#src-at", "sherritt.com"); await p.click("[data-srcsite]");
  ok(await until(p, "Sherritt provides update on Cuba") && asked[0].get("site") === "sherritt.com" && asked[0].get("q") === "Sherritt nickel", k + "one site is searched with the words typed above"); await shot(p, n + "q2-site");
  if (!k) { await p.fill("#src-at", "shut.example.com"); await p.press("#src-at", "Enter"); ok(await until(p, "Not searched: The site does not let OSAP search it"), "a site that refuses says so"); await p.fill("#src-at", "sherritt.com"); await p.click("[data-srcsite]"); await until(p, "Sherritt provides update on Cuba"); }
  await p.click('[data-srcread="site:0"]'); ok(await until(p, "terminated our business"), k + "a document found on the site is read here");
  let t = await text(p); ok(/The question or claim you are checking/.test(t) && /Says the same/.test(t) && !/headline/i.test(t), k + "beside a question nothing speaks of a headline");
  await p.click("[data-srcuse]"); await p.check("input[name=src-v][value=more]"); await shot(p, n + "q3-record"); await p.click("[data-srcsave]"); ok(await until(p, "Reading saved[\\s\\S]*Says more than that"), k + "the reading is saved");
  await p.keyboard.press("Escape"); await p.evaluate(() => window.OSAP_FOLLOW.library()); await until(p, "Open this question", "#srclib"); await p.click("#srclib [data-libgo]");
  ok(await until(p, "Your readings for this question[\\s\\S]*Says more than that") && (await text(p)).includes(Q), k + "the question opens again from Source documents, with its readings");
  if (k) { const w = await p.evaluate(() => { const b = document.querySelector("#srcv .srcbody"); return b.scrollWidth - b.clientWidth; }); ok(w <= 0, "phone: nothing runs off the side"); }
  ok(!errors.length, k + "no page errors " + JSON.stringify(errors)); await ctx.close();
}
await browser.close(); server.close(); console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
