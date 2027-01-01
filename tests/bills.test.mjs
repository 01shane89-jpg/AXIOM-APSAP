// Bills in Congress (assets/osap-bills.js): the search core on the real bill index (data/live/congress/<congress>/index.js).
// Numbers in every common spelling, public laws, names in any word order, initials; ranking; what makes Search fetch the index;
// the road each kind of bill travels. Run from the repo root: node tests/bills.test.mjs
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
const { core } = createRequire(import.meta.url)("../assets/osap-bills.js");
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
// the newest Congress with a full bill list: a new one (3 January of an odd year) has none at first, then only a few bills
const full = (d) => { try { return readFileSync(`data/live/congress/${d}/index.js`, "utf8").split("\n").length > 1000; } catch { return false; } };
const cong = readdirSync("data/live/congress").filter((d) => /^\d+$/.test(d) && full(d)).sort((a, b) => a - b).pop();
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
// the money trail on a card (lobbyView, moneyView): real files when present, then the edge cases
const { lobbyView, moneyView, usd } = core;
const readJ = (f) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return null; } };
const LB = readJ(`data/live/congress/${cong}/lobby.json`), MN = readJ("data/live/congress/money.json");
const recOf = (id) => { const m = /^([a-z]+)(\d+)$/.exec(id); const j = readJ(`data/live/congress/${cong}/${m[1]}-${Math.floor(+m[2] / 100)}.json`); return j && j[id]; };
if (LB && MN) {
  const id = Object.keys(LB.bills).find((k) => LB.bills[k].nf > 0), b = recOf(id), L = lobbyView(b, LB.bills[id], 10);
  ok(L.state === "done" && L.rows.length > 0 && L.rows.every((r) => /^https:\/\/lda\.gov\/filings\/public\/filing\/[0-9a-f-]{36}\/print\/$/.test(r.url)), `a checked bill shows its reports, each linked to lda.gov (${id})`, L.rows[0]);
  // records carry sponsor and cosponsor ids from record layout 2 on (tools/congress_lib.mjs REC_V); until the first reload there are none
  let withCos = null;
  for (const f of readdirSync(`data/live/congress/${cong}`).filter((f) => /^hr-\d+\.json$/.test(f))) { const j = readJ(`data/live/congress/${cong}/${f}`) || {}; withCos = Object.values(j).find((r) => r.spb && MN.members[r.spb] && (r.csb || []).length > 2); if (withCos) break; }
  if (withCos) {
    const V = moneyView(withCos, MN, 5);
    ok(V.sponsor && V.sponsor.total >= 0 && V.sponsor.top.length <= 5 && V.cos.length + V.miss === withCos.csb.length, "the sponsor with at most five givers, and every current cosponsor counted once", withCos.id);
    ok([V.sponsor, ...V.cos].every((m) => /^[A-Z?]-[A-Z?]{1,2}$/.test(m.tag)), "every member is tagged the same way (party initial and state)", V.sponsor.tag);
  } else console.log("SKIP real sponsor money: the bill records do not carry member ids yet (layout 2 loads on the next bill status run)");
  const flat = JSON.stringify(MN).slice(0, 2e6);
  ok(!/"(contributor|employer|occupation|treasurer|street)/i.test(flat), "the money file keeps no individual donors, employers, treasurers or addresses");
}
const fakeB = { id: "hr9", type: "hr", stage: "reported", spb: "X000001", csb: ["X000002", "Z999999"] };
ok(lobbyView({ ...fakeB, type: "hres" }, null).state === "never" && lobbyView({ ...fakeB, stage: "committee" }, null).state === "never", "simple resolutions and bills still in committee are never asked, and the card says so");
ok(lobbyView(fakeB, undefined).state === "wait", "a bill that is asked but not yet checked says it is in the queue");
const R = lobbyView(fakeB, { at: "2026-11-29T04:00:00Z", nf: 2, nc: 1, rows: [["C", "C", 2026, "Q3", 5000, "TAX", "ac0cb583-0b3f-4dee-ad25-b9165c1ca095"], ["C", "F", 2026, "Q2", null, "", "../../x"]] });
ok(R.rows.length === 1 && R.rows[0].when === "2026 Q3" && R.at === "2026-11-29", "a report whose id is not a uuid is not linked or shown", R);
const MV = moneyView(fakeB, { cycle: 2026, members: { X000001: { nm: "A B", party: "Democrat", st: "WA", total: 100, nc: 1, fec: ["H0WA00000"], top: [["P", "PAC", "O", 100]] }, X000002: { nm: "C D", party: "Republican", st: "TX", total: 50, nc: 1, fec: ["bad"], top: [] } } }, 5);
ok(MV.sponsor.tag === "D-WA" && MV.cos[0].tag === "R-TX" && MV.miss === 1 && MV.sponsor.url === "https://www.fec.gov/data/candidate/H0WA00000/" && MV.cos[0].url === "", "members of either party are shown alike; a cosponsor with no record is counted; an odd FEC id is not linked", MV);
ok(moneyView({ id: "hr1", spb: "Q000000" }, { members: {} }).noSponsor === true && moneyView({ id: "hr1" }, null).sponsor === null, "no money record: nothing is guessed");
ok(usd(1234567.4) === "$1,234,567", "dollars in whole numbers", usd(1234567.4));
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
