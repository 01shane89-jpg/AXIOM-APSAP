// How many voices, really (tools/voices_lib.mjs, rules voices-v1; assets/osap-ledger.js voicesText). No network.
// Run from the repo root: node tests/voices.test.mjs
import { createRequire } from "node:module";
import { voices, sameCopy, domainOf, ownerOf, creditOf, VRULES } from "../tools/voices_lib.mjs";

let fails = 0, n = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log("FAIL " + m); } else console.log("PASS " + m); }
const T = createRequire(import.meta.url)("../assets/osap-ledger.js");
let t = Date.parse("2026-12-10T00:00Z");
const rep = (outlet, title, link, kind = "other") => ({ outlet, title, link, kind, ms: (t += 36e5) });
const facts = {
  "station-a.example": { own: [["Big Media Inc.", "Q1"]], par: [] },
  "station-b.example": { own: [["Big Media Inc.", "Q1"]], par: [] },
  "other.example": { own: [["Other Owner", "Q2"]], par: [] },
};

// the pieces
ok(domainOf("https://en.lb.ua/news/1") === "lb.ua" && domainOf("https://www.bbc.co.uk/x") === "bbc.co.uk" && domainOf("not a url") === "", "web domain: sub-sites fold to their domain, country second levels kept, junk gives none");
ok(sameCopy("Myanmar's leader says country will refuse to fully comply with ICJ requirements", "Myanmar leader says country will refuse to fully comply with ICJ requirements"), "the same wire headline with a small edit is the same copy");
ok(!sameCopy("Myanmar's leader says country will refuse to fully comply with ICJ requirements", "Myanmar rejects parts of world court order on Rohingya"), "a headline in other words is not the same copy");
ok(!sameCopy("Fire kills 3", "Fire kills 5"), "short headlines must match word for word");
ok(!sameCopy("Twelve dead, 12 injured as tunnel fire spreads on east China highway near city", "Twelve dead, 9 injured as tunnel fire spreads on east China highway near city"), "a different figure is a different report, never the same copy");
ok(creditOf("Ship sank, Reuters reports", "Daily Star") === "Reuters" && creditOf("Reuters: ship sank", "Reuters") === "", "a headline naming Reuters credits it, but never in Reuters' own headline");
ok(creditOf("Xinhua: talks resume", "Global Times") === "Xinhua" && creditOf("Talks resume in Geneva", "Global Times") === "", "an agency credit is found by name; no name, no credit");
ok(ownerOf(facts, "https://station-a.example/1").key === "q:Q1", "an owner comes from Wikidata facts when OSAP has them");
ok(ownerOf(null, "https://www.msn.com/en-us/news/1", "Reuters").key === "n:reuters", "an aggregator's domain is never an owner: the outlet named on the item is");

// folds
{
  t = Date.parse("2026-12-10T00:00Z");
  const v = voices([
    rep("Associated Press", "Myanmar's leader says country will refuse to fully comply with ICJ requirements", "https://apnews.com/1"),
    rep("Seattle Times", "Myanmar's leader says country will refuse to fully comply with ICJ requirements", "https://seattletimes.com/1"),
    rep("Newsday", "Myanmar leader says country will refuse to fully comply with ICJ requirements", "https://newsday.com/1"),
    rep("Station A", "Myanmar to defy court order, Reuters reports", "https://station-a.example/1"),
    rep("Reuters", "Myanmar says it will not fully comply with ICJ order", "https://reuters.com/1"),
    rep("Station B", "Myanmar junta pushes back on world court", "https://station-b.example/1"),
    rep("Other", "Myanmar rejects parts of world court order on Rohingya", "https://other.example/1"),
    rep("Seattle Times", "a second headline from an outlet already counted", "https://seattletimes.com/2"),
  ], facts);
  ok(v.rules === VRULES && v.o === 7, "each outlet counts once, by its first headline (7 outlets)");
  ok(v.cp === 2, "two outlets ran AP's wording");
  ok(v.cr === 1, "one headline credits Reuters");
  ok(v.sh === 1, "Station B shares Station A's owner");
  // voices: AP, Reuters (credited by A, then Reuters itself joins it), Other = 3
  ok(v.n === 3, "seven outlets come down to at most three voices: AP's wording, Reuters, and one outlet in its own words (got " + v.n + ")");
  ok(v.g.some((g) => g[0] === "copy" && g[1] === "Associated Press" && g[2].includes("Seattle Times")), "the fold list names AP's wording and the outlets that ran it");
}
// never higher than the outlets, never below one, and no fold without a reason
{
  t = Date.parse("2026-12-10T00:00Z");
  const v = voices([rep("A", "Port strike enters third day as talks stall", "https://a.example/1"), rep("B", "Dockworkers vow to continue walkout", "https://b.example/1"), rep("C", "Shipping delays mount at main port", "https://c.example/1")], null);
  ok(v.n === 3 && v.o === 3 && !v.g.length, "three outlets in their own words with different domains stay three voices, nothing folded");
  ok(voices([], null).n === 0 && voices(null, null).o === 0, "no reports: no voices, no error");
  t = Date.parse("2026-12-10T00:00Z");
  const u = voices([rep("A", "Ministry reportedly orders evacuation", "https://a.example/1")], null);
  ok(u.n === 1 && u.un === 0, "the first report crediting unnamed reports still counts as a voice (there is nothing earlier to fold into)");
  t = Date.parse("2026-12-10T00:00Z");
  const s = voices([rep("State TV", "Officials say the blast was an accident", "https://statetv.example/1", "state"), rep("B", "Blast cause disputed by witnesses", "https://b.example/1")], null);
  ok(s.st === 1 && s.n === 2, "state media voices are counted apart");
}
// the same input gives the same answer in any order
{
  t = Date.parse("2026-12-10T00:00Z");
  const R = [rep("A", "Port strike enters third day as talks stall", "https://a.example/1"), rep("B", "Port strike enters third day as talks stall", "https://b.example/1"), rep("C", "Dockworkers vow to continue walkout, AFP reports", "https://c.example/1")];
  ok(JSON.stringify(voices(R, null)) === JSON.stringify(voices(R.slice().reverse(), null)), "order of the input does not change the count");
}

// the ledger's words
{
  const x = T.voicesText({ rules: "voices-v1", n: 9, o: 31, st: 1, cr: 2, cp: 20, sh: 1, un: 0, g: [["copy", "Associated Press News", ["The Seattle Times", "Newsday"], 10]] });
  ok(/^At most 9 separate voices behind 31 outlets\.$/.test(x.head), "the head line says at most, never a count of confirmations");
  ok(/20 outlets ran the same wording/.test(x.why) && /2 headlines credit/.test(x.why) && /1 outlet shares/.test(x.why), "the reasons are spelled out");
  ok(/state media: a government's claim/.test(x.state), "state media voices are named as a government's claim");
  ok(/and 8 more/.test(x.groups[0]), "a long fold list says how many more");
  ok(/upper bound/.test(x.note) && /Not a rating/.test(x.note) && !/(true|false|verified|confirmed)\b/i.test(x.head + x.why + x.note), "the note calls it an upper bound and never rates the story");
  ok(T.voicesText(null) === null && T.voicesText({ o: 0 }) === null, "a ledger built before voices-v1 shows nothing");
  ok(/^No fold found/.test(T.voicesText({ n: 4, o: 4, g: [] }).head), "nothing folded is said plainly, not as four confirmations");
  const tt = T.trailText({ t: "Story", rows: [["A", "other", "", "2026-12-10T01:00", "https://a.example/1", "Headline", 0, "f"], ["B", "other", "", "2026-12-10T02:00", "https://b.example/1", "Headline two", 0, "r"]], v: { rules: "voices-v1", n: 1, o: 2, cp: 1, g: [] } }, "", 4000);
  ok(/How many voices \(At most 1 separate voice behind 2 outlets\./.test(tt) && /not a rating/.test(tt), "Share this trail and saved notes carry the voices line");
}

console.log(`\n${n - fails}/${n} passed`);
if (fails) process.exit(1);
