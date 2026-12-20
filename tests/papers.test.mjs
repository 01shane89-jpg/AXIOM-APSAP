// The paper behind the headline (tools/papers_lib.mjs, rules paper-v1; assets/osap-ledger.js paperRows). No network.
// Run from the repo root: node tests/papers.test.mjs
import { createRequire } from "node:module";
import { match, prepDocs, storyWords, isDocFeed, cueOf, kindOf, docCounts, RULES, MAX_PER } from "../tools/papers_lib.mjs";

let fails = 0, n = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log("FAIL " + m); } else console.log("PASS " + m); }
const T = createRequire(import.meta.url)("../assets/osap-ledger.js");
const row = (date, head) => ["Outlet", "other", "xx", date, "https://news.example/" + encodeURIComponent(head), head, 0, "r"];
const ledger = (heads, w, d0 = "2026-12-18T10:00", d = "2026-12-19T10:00") => ({ id: "ldg-1", w, d0, d, rows: heads.map((h, i) => row(i ? d : d0, h)) });
const doc = (f, t, d, u, x = "") => ({ f, t, d, u, x });
const RARE = new Set(["peacekeeper", "nepalese", "epstein", "veto"]);
const sharp = (x) => RARE.has(x);
const P = (docs) => prepDocs(docs);
const docN = (docs) => { const c = docCounts([prepDocs(docs)]); return (x) => c.get(x) || 0; };

// which feeds hold documents
ok(isDocFeed("un-news", { cat: "Events" }, false) && isDocFeed("us-congress", { cat: "Politics" }, false), "UN statements and vote records are document feeds");
ok(!isDocFeed("court-records", { cat: "Legal" }, false), "court records are left out until their captions are screened for private names");
ok(!isDocFeed("tt-conv-us", { cat: "Analysis" }, false) && !isDocFeed("headline-edits", { cat: "News" }, false) && !isDocFeed("uk-sanctions", { cat: "Sanctions" }, false) && !isDocFeed("euvsdisinfo", { cat: "Politics" }, false),
  "commentary, OSAP's own sweeps, sanctions lists that name people and outside disinformation claims are not");
ok(!isDocFeed("tt-x", { cat: "Analysis", nc: true }, true) && isDocFeed("tt-x", { cat: "Analysis", nc: true }, false), "a non-commercial feed is never used in the sold version");
ok(cueOf("court-records", "Group sues EPA over plant") && !cueOf("court-records", "Plant fire injures two") && kindOf("us-congress") === "vote record", "the headlines name a kind of document by fixed words");

// a real pattern: four peacekeepers killed, the UN's own account
const L = ledger(["Four Nepalese UN peacekeepers killed by artillery fire in south Syria", "Four dead from Israeli strike on UN facility in Syria", "Israel kills peacekeepers in strike in Syria"], ["peacekeeper", "nepalese", "syria", "kill"]);
const D = [
  doc("un-news", "Four Nepalese peacekeepers killed after Israeli military strikes UN position in the Golan", "2026-12-18T12:00", "https://news.un.org/1"),
  doc("un-news", "Newborn dies from extreme cold in Gaza", "2026-12-18T12:00", "https://news.un.org/2"),
  doc("un-news", "Four Nepalese peacekeepers killed after Israeli military strikes UN position", "2026-11-20T12:00", "https://news.un.org/old"),
  doc("un-news", "Not a link", "2026-12-18T12:00", "javascript:alert(1)"),
];
const m = match(L, P(D), sharp, docN(D));
ok(m.length === 1 && m[0].u === "https://news.un.org/1" && m[0].kind === "UN statement" && m[0].days === 0 && m[0].cue, "the UN's statement on the same event is proposed, with its kind, day and reasons (" + JSON.stringify(m.map((x) => x.u)) + ")");
ok(m.length && m[0].words.includes("peacekeeper") && m[0].sharp.includes("peacekeeper"), "the reasons name the shared and rare words");
ok(!m.some((x) => x.u.endsWith("/old")), "a document dated a month before the first report is not proposed");
ok(!m.some((x) => !/^https?:/.test(x.u)), "a document without an http(s) link is never proposed");

// common words alone never match: two shared words, none rare, no named kind
{
  const L2 = ledger(["Prime minister announces plan for Britain", "Prime minister plan unveiled"], ["prime", "minister", "plan", "britain"]);
  const D2 = [doc("uk-statements", "UK written statement: Public spending plans (Treasury)", "2026-12-18T09:00", "https://questions-statements.parliament.uk/1", "The Prime Minister of Britain ...")];
  ok(match(L2, P(D2), sharp, () => 50).length === 0, "common words (prime, minister, plan) without a rare one do not make a proposal");
}
// a vote record for a bill everyone writes about: three shared words that are rare among documents, and a named kind
{
  const L3 = ledger(["Congress overrides Trump's Epstein veto", "Senate votes to override veto of Epstein files bill"], ["overrid", "epstein", "veto", "file"]);
  const D3 = [doc("us-congress", "Senate overrode the veto of H.R. 185, Epstein Files Transparency Act II, 98-1", "2026-12-18T20:00", "https://www.congress.gov/bill/119th-congress/house-bill/185")];
  const m3 = match(L3, P(D3), () => false, docN(D3));
  ok(m3.length === 1 && m3[0].kind === "vote record", "a vote record matches a widely covered story by words rare among documents and the named kind");
  ok(match(L3, P(D3), () => false, () => 50).length === 0, "the same words carried by many documents do not");
}
// boilerplate of one feed does not count
{
  const many = Array.from({ length: 30 }, (_, i) => doc("uk-statements", "UK written statement " + i + " Lords Commons", "2026-12-18T09:00", "https://p.example/" + i));
  const L4 = ledger(["House of Lords to be abolished", "Lords abolition plan"], ["lord", "abolish", "hous"]);
  ok(match(L4, P(many), (x) => x === "lord", () => 1).length === 0, "a word in a quarter or more of one feed's documents (Lords in every statement) does not count");
}
// at most MAX_PER, one per link, best first
{
  const D5 = Array.from({ length: 6 }, (_, i) => doc("un-news", "Four Nepalese peacekeepers killed in Syria strike " + i, "2026-12-18T1" + i + ":00", "https://news.un.org/k" + i));
  D5.push(doc("un-news", "Four Nepalese peacekeepers killed in Syria strike 0", "2026-12-18T10:00", "https://news.un.org/k0"));
  const m5 = match(L, P(D5), sharp, docN(D5));
  ok(m5.length === MAX_PER && new Set(m5.map((x) => x.u)).size === m5.length, "at most " + MAX_PER + " proposals, one per link");
}
ok(storyWords(L).includes("syria") && storyWords({}).length === 0, "story words: seed words and words in a fifth of the headlines");
ok(RULES === "paper-v1", "rules name");

// the ledger page: text only, http(s) only, why in plain words
{
  const Pf = { p: { "ldg-1": [["un-news", "UN statement", "Four <b>peacekeepers</b>", "https://news.un.org/1", "2026-12-18T12:00", -2, ["peacekeep", "syria"], ["peacekeep"], 1], ["x", "k", "bad", "javascript:alert(1)", "2026-12-18T12:00", 0, [], [], 0]] } };
  const r = T.paperRows("sy", { id: "ldg-1" }, Pf);
  ok(r.length === 1 && r[0].u === "https://news.un.org/1", "only http(s) links reach the page");
  ok(r[0].title === "Four peacekeepers", "markup in a title is stripped to text");
  ok(/dated 2 days before the first report OSAP holds/.test(r[0].why) && /headlines name this kind/.test(r[0].why), "the reason says the words, the days and the named kind: " + r[0].why);
  ok(T.paperRows("sy", { id: "other" }, Pf).length === 0 && T.paperRows("sy", { id: "ldg-1" }, null).length === 0, "no proposal or no file: nothing");
}
console.log(`${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
