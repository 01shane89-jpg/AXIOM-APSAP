// Bills in Congress (assets/osap-bills.js): the search core on the real bill index (data/live/congress/<congress>/index.js).
// Numbers in every common spelling, public laws, names in any word order, initials; ranking; what makes Search fetch the index;
// the road each kind of bill travels. Run from the repo root: node tests/bills.test.mjs
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
const { core } = createRequire(import.meta.url)("../assets/osap-bills.js");
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
const cong = readdirSync("data/live/congress").filter((d) => /^\d+$/.test(d)).sort().pop();
const X = (() => { const w = {}; new Function("window", readFileSync(`data/live/congress/${cong}/index.js`, "utf8"))(w); return w.OSAP_BILLS_IX; })();
const ix = core.prep(X);
ok(ix.length > 1000, "the index has the Congress's bills", ix.length);
const first = (q) => (core.find(ix, q, 5)[0] || {}).id;

// numbers, however they are typed
for (const q of ["hr1", "H.R. 1", "h.r.1", "HR 1", "house bill 1"]) ok(first(q) === "hr1", `"${q}" finds H.R. 1`, first(q));
for (const q of ["s 5", "S.5", "senate bill 5"]) ok(first(q) === "s5", `"${q}" finds S. 5`, first(q));
const anyType = (t) => ix.find((e) => e.id.startsWith(t) && /^\D+\d+$/.test(e.id) && e.id.replace(/\d+$/, "") === t);
for (const [t, typed] of [["hjres", "H.J.Res. "], ["sjres", "s j res "], ["hconres", "H. Con. Res. "], ["sconres", "S.Con.Res."], ["hres", "H.Res. "], ["sres", "S. Res. "]]) {
  const e = anyType(t); if (!e) continue;
  const q = typed + e.id.replace(/^\D+/, "");
  ok(first(q) === e.id, `"${q}" finds ${e.n}`, first(q));
}
ok(core.find(ix, "hr 999999").length === 0, "a number with no bill finds nothing");
// a public law, by its number
const law = ix.find((e) => e.pl);
if (law) { const [c, n] = law.pl.slice(3).split("-"); for (const q of [`PL ${c}-${n}`, `public law ${c} ${n}`, `P.L. ${c}-${n}`]) ok(first(q) === law.id, `"${q}" finds ${law.n}`, first(q)); }
// names: the popular name, words in any order, initials
const obb = ix.find((e) => e.id === "hr1");
if (obb && obb.p) {
  ok(first(obb.p) === "hr1", "the popular name finds the bill", obb.p);
  ok(first(obb.p.split(" ").slice(0, 3).reverse().join(" ")) === "hr1", "its words in another order find it too");
}
const ndaa = ix.find((e) => /National Defense Authorization Act/i.test(e.p + " " + e.t));
if (ndaa) { const r = core.find(ix, "ndaa", 10); ok(r.some((b) => /National Defense Authorization Act/i.test(b.name)), '"ndaa" finds a National Defense Authorization Act', r.slice(0, 3).map((b) => b.n)); }
ok(core.initials("National Defense Authorization Act for Fiscal Year 2026") === "ndaa", "initials skip small words and the fiscal year");
ok(core.initials("CHIPS") === "", "one word has no initials");
// ranking: among bills whose name starts the same, the one that became law comes first
const r = core.find(ix, "appropriations act", 50);
ok(r.length > 1, '"appropriations act" finds several bills', r.length);
const firstLaw = r.findIndex((b) => b.stage === "law"), firstIntro = r.findIndex((b) => b.stage === "intro" || b.stage === "committee");
if (firstLaw >= 0 && firstIntro >= 0) ok(r[firstLaw].score < r[firstIntro].score || firstLaw < firstIntro, "a law ranks above a bill still in committee with the same match");
ok(core.find(ix, "ab").length === 0, "two letters find nothing but a number");
// what makes Search fetch the index
for (const q of ["hr 1653", "S. 12", "PL 119-21", "farm bill", "ndaa", "laken riley act", "congress"]) ok(core.want(q), `"${q}" fetches the bill index`);
for (const q of ["bangkok", "hospital", "dark map", "47P PS 12345 67890"]) ok(!core.want(q), `"${q}" does not`);
// the road
const road = (t, s) => core.road(t, s).map((x) => x[0] + (x[1] ? "+" : "-")).join(" ");
ok(road("hr", "passed-h") === "Introduced+ Committee+ Passed the House+ Passed the Senate- To the President- Law-", "H.R. passed the House", road("hr", "passed-h"));
ok(road("s", "passed-h") === "Introduced+ Committee+ Passed the Senate- Passed the House+ To the President- Law-", "S. passed only the House: the Senate step stays open", road("s", "passed-h"));
ok(road("hr", "law") === "Introduced+ Committee+ Passed the House+ Passed the Senate+ To the President+ Law+", "a law has every step", road("hr", "law"));
ok(road("hr", "vetoed").endsWith("To the President+ Law-"), "a vetoed bill reached the President, not law");
ok(road("sres", "agreed") === "Introduced+ Committee+ Agreed to in the Senate+", "a Senate resolution agreed to", road("sres", "agreed"));
ok(road("hconres", "agreed") === "Introduced+ Committee+ Passed the House+ Passed the Senate+", "a concurrent resolution agreed to by both", road("hconres", "agreed"));
// the records the card reads: every index row is in its chunk file
const sample = ix.filter((_, i) => i % 997 === 0);
let miss = [];
for (const e of sample) { const m = /^([a-z]+)(\d+)$/.exec(e.id); const j = JSON.parse(readFileSync(`data/live/congress/${cong}/${m[1]}-${Math.floor(+m[2] / 100)}.json`, "utf8")); if (!j[e.id] || !j[e.id].u) miss.push(e.id); }
ok(miss.length === 0, `every sampled bill's record is in its file (${sample.length} checked)`, miss);
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
