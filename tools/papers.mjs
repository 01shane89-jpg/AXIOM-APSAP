// The paper behind the headline (tools/papers_lib.mjs has the rules, paper-v1): beside each claim ledger, the official records,
// statements and research OSAP reads that may be the document its reports describe. Machine proposals, never findings.
// Run after tools/claim_ledger.mjs, by .github/workflows/refresh-flood.yml or by hand with Node 20+ from the repo root. No network.
// Reads: data/live/ledger/<cc>.js (the ledgers), data/live/x/feeds.js and data/live/x/<cc>.js (the documents: the dense open-data
// run, already without non-commercial feeds in the sold version), data/live/news-index/<day>.js (how rare each word is).
// Writes: data/live/papers/<cc>.js, window.OSAP_PAPERS={ schema, rules, asof, method, cc, p: { ledger id: [[feed, kind, title,
// link, date, days from the first report, [shared words], [rare words], headlines name the kind 1/0]] } }, only for countries
// with a proposal; stale files are removed. Logs carry counts only.
//   PAPERS_LEDGER (data/live/ledger), PAPERS_X (data/live/x), PAPERS_IX (data/live/news-index), PAPERS_OUT (data/live/papers)
import fs from "node:fs";
import { PSCHEMA, RULES, isDocFeed, prepDocs, storyWords, match, docCounts } from "./papers_lib.mjs";
import { stems } from "./threads_lib.mjs";
import { SHARP, SHARP_MIN } from "./ledger_lib.mjs";
import { COMMERCIAL } from "./nc_strip.mjs";
import { readPaid, unreadable } from "./tier_read.mjs";

const LG = process.env.PAPERS_LEDGER || "data/live/ledger", XD = process.env.PAPERS_X || "data/live/x";
const IX = process.env.PAPERS_IX || "data/live/news-index", OUT = process.env.PAPERS_OUT || "data/live/papers";
const t0 = Date.now(), stamp = new Date().toISOString().slice(0, 16).replace("T", " ") + "Z";
const HEAD = /^(?:window\.\w+=window\.\w+\|\|\{\};)?window\.\w+(?:\["[^"]+"\])?=/;
const readJs = (f) => { const t = readPaid(f); return JSON.parse(t.slice(t.match(HEAD)[0].length).trim().replace(/;$/, "")); };
const METHOD = "Official records, statements and research that OSAP reads (vote records, court records, UN and IAEA statements, written ministerial statements, regulators' notices, cyber advisories and filings, research institutes) proposed beside a claim ledger when they are dated close to its reports and share its distinctive words. " +
  "A machine proposal by fixed word rules, not AI and not an analyst: a document may relate to the story; that does not show the story rests on it, and a story can rest on a document OSAP does not read. Open the document.";

// sealed ledgers this step cannot open would read as none, and their proposals would be removed
const shut = unreadable(LG);
if (shut.length) { console.error(`papers: ${shut.length} ledger files are sealed and this step cannot open them (is OSAP_TIER_KEY set?); nothing changed`); process.exit(1); }

let meta = {}, globals = {};
try { const x = readJs(XD + "/feeds.js"); meta = x.feeds || {}; globals = x.globals || {}; } catch (e) { console.error("papers: no feed list:", e.message); }
const doc = (id) => isDocFeed(id, meta[id], COMMERCIAL);
// documents not tied to one country (think tank lists): every ledger may match them
const gdocs = [];
for (const [id, l] of Object.entries(globals)) if (doc(id)) for (const i of l || []) gdocs.push({ f: id, t: i.title, x: "", d: String(i.date || ""), u: i.url });
const ledgers = [];
for (const f of fs.existsSync(LG) ? fs.readdirSync(LG).filter((f) => /^[a-z]{2,3}\.js$/.test(f)).sort() : []) {
  try { ledgers.push([f.slice(0, -3), readJs(LG + "/" + f).ledgers || []]); } catch (e) { console.error("papers: unreadable ledger", f); }
}
// each country's documents, and the words worth counting in the news (story words that some document carries)
const preps = new Map(), want = new Set();
for (const [cc, L] of ledgers) {
  let items = [];
  if (fs.existsSync(XD + "/" + cc + ".js")) { try { const t = fs.readFileSync(XD + "/" + cc + ".js", "utf8"); const w = { OSAP_XC: {} }; new Function("window", t)(w); items = (w.OSAP_XC[cc] || {}).items || []; } catch (e) { console.error("papers: unreadable documents", cc); } }
  const P = prepDocs(items.filter((i) => i && doc(i.f)).concat(gdocs));
  preps.set(cc, P);
  if (!P.docs.length) continue;
  const inDocs = new Set(); for (const { st } of P.docs) for (const x of st) inDocs.add(x);
  for (const l of L) for (const x of storyWords(l)) if (inDocs.has(x)) want.add(x);
}
// how rare each wanted word is across the news index (the ledger's own rule: SHARP of all headlines, at least SHARP_MIN)
const df = new Map(); let nRows = 0;
for (const f of fs.existsSync(IX) ? fs.readdirSync(IX).filter((f) => /^\d{4}-\d{2}-\d{2}\.js$/.test(f)).sort() : []) {
  let day; try { day = readJs(IX + "/" + f); } catch (e) { continue; }
  for (const r of Array.isArray(day) ? day : []) { if (!Array.isArray(r) || !r[2]) continue; nRows++; for (const x of stems(String(r[2]))) if (want.has(x)) df.set(x, (df.get(x) || 0) + 1); }
}
const cut = Math.max(SHARP_MIN, nRows * SHARP), sharp = (x) => (df.get(x) || 0) <= cut;
const dn = docCounts(preps.values()), docN = (x) => dn.get(x) || 0;
fs.mkdirSync(OUT, { recursive: true });
const written = new Set(); let nP = 0, nL = 0;
for (const [cc, L] of ledgers) {
  const P = preps.get(cc), p = {};
  if (P && P.docs.length) for (const l of L) {
    const m = match(l, P, sharp, docN); if (!m.length) continue;
    p[l.id] = m.map((x) => [x.f, x.kind, x.t.slice(0, 300), x.u, x.d, x.days, x.words.slice(0, 8), x.sharp.slice(0, 8), x.cue ? 1 : 0]); nP += m.length; nL++;
  }
  if (!Object.keys(p).length) continue;
  fs.writeFileSync(OUT + "/" + cc + ".js", "window.OSAP_PAPERS=window.OSAP_PAPERS||{};window.OSAP_PAPERS[\"" + cc + "\"]=" + JSON.stringify({ schema: PSCHEMA, rules: RULES, asof: stamp, method: METHOD, cc, p }).replace(/<\//g, "<\\/") + ";\n");
  written.add(cc + ".js");
}
for (const f of fs.readdirSync(OUT)) if (/\.js$/.test(f) && !written.has(f)) fs.rmSync(OUT + "/" + f);
console.log(`papers: ${nP} proposals for ${nL} of ${ledgers.reduce((n, [, L]) => n + L.length, 0)} ledgers in ${written.size} countries; ${want.size} words counted over ${nRows} headlines; ${Date.now() - t0} ms`);
