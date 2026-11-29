// Money trail of a bill (tools/billmoney_lib.mjs): committee money to members of Congress from the FEC bulk files.
// Synthetic lines in the FEC layouts (pas2 and cm data dictionaries); no network.
import { readCommittees, addGifts, readMembers, memberRecords, kindOf, cycleOf, committeeUrl, GIFT_TYPES, TOP_N } from "../tools/billmoney_lib.mjs";
let bad = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };

// cm: id|name|treasurer|street1|street2|city|state|zip|designation|type|party|freq|org type|connected org|candidate
const cm = [
  "C00000001|ACME WIDGETS INC PAC|JANE PRIVATE|1 MAIN ST||SPRINGFIELD|IL|62701|B|Q||Q|C|ACME WIDGETS INC|",
  "C00000002|NATIONAL PARTY CMTE|JOHN PRIVATE|2 ELM||DC|DC|20001|U|Y|DEM|M||NONE|",
  "C00000003|MEMBER LEADERSHIP FUND|A TREASURER|3 OAK||DC|DC|20001|D|Q|REP|Q|||",
  "C00000004|WORKERS UNION PAC|B TREASURER|4 PINE||DC|DC|20001|B|Q||Q|L|WORKERS UNION|",
  "bad line",
].join("\n");
const C = readCommittees(cm);
ok(Object.keys(C).length === 4 && C.C00000001.nm === "ACME WIDGETS INC PAC" && C.C00000001.org === "ACME WIDGETS INC" && C.C00000001.kind === "PAC", "committee name and connected organization exactly as filed, kind from type");
ok(C.C00000002.kind === "Party committee" && C.C00000002.org === "" && C.C00000003.kind === "Leadership PAC", "party committee, NONE as no organization, leadership PAC from its designation");
ok(!JSON.stringify(C).includes("PRIVATE") && !JSON.stringify(C).includes("MAIN ST") && !JSON.stringify(C).includes("TREASURER"), "treasurer names and addresses are never kept");
ok(kindOf("O", "U") === "Super PAC or hybrid PAC" && kindOf("H", "P") === "Candidate committee" && kindOf("?", "") === "Other committee", "other kinds");

// pas2: cmte|amndt|rpt|pgi|image|type|entity|name|city|state|zip|employer|occupation|date|amount|other|cand|tran|file|memo|memo text|sub
const L = (cmte, tp, amt, cand, date = "03152025", memo = "") => [cmte, "N", "Q1", "P2026", "1", tp, "PAC", "SMITH FOR CONGRESS", "X", "IL", "1", "", "", date, amt, "C99999999", cand, "T1", "1", memo, "", "1"].join("|");
const pas2 = [
  L("C00000001", "24K", "5000", "H6IL00001"),
  L("C00000001", "24K", "2500", "H6IL00001", "06302025"),
  L("C00000001", "24K", "-1000", "H6IL00001", "07012025"),          // refund nets out
  L("C00000001", "24E", "90000", "H6IL00001"),                      // independent expenditure: spending about, not money to
  L("C00000004", "24K", "4000", "H6IL00001", "01012026", "X"),      // memo entry: already counted elsewhere
  L("C00000004", "24Z", "1500", "H6IL00001"),                       // in-kind gift counts
  L("C00000002", "24K", "5000", "S6OH00002"),
  L("C00000003", "24K", "1000", "H6ZZ99999"),                       // not a current member
].join("\n");
const G = {}, n = addGifts(G, pas2, new Set(["H6IL00001", "S6OH00002", "H4IL00001"]));
ok(n.read === 8 && n.kept === 5, "direct gifts only (24K, 24Z), memo lines and unwanted candidates skipped (" + n.kept + " of " + n.read + ")");
ok(G.H6IL00001.C00000001.amt === 6500 && G.H6IL00001.C00000001.n === 3 && G.H6IL00001.C00000001.last === "2025-07-01", "refund netted, count and latest date");
ok(!G.H6ZZ99999 && G.H6IL00001.C00000004.amt === 1500, "in-kind counted, memo entry not");
ok(GIFT_TYPES.has("24K") && !GIFT_TYPES.has("24E") && !GIFT_TYPES.has("24A"), "independent expenditures for or against are not gifts");

// members: congress-legislators shape; a member with two FEC ids (an old House id and a Senate id) gets both summed
const members = readMembers([
  { id: { bioguide: "A000001", fec: ["H6IL00001", "H4IL00001"] }, name: { official_full: "Alex Member" }, terms: [{ type: "rep", party: "Democrat", state: "IL" }] },
  { id: { bioguide: "B000002", fec: ["S6OH00002"] }, name: { first: "Blair", last: "Senator" }, terms: [{ type: "rep", party: "Republican", state: "OH" }, { type: "sen", party: "Republican", state: "OH" }] },
  { id: { bioguide: "C000003" }, name: { official_full: "Casey New" }, terms: [{ type: "rep", party: "Independent", state: "VT" }] },
  { id: { bioguide: "D000004", fec: ["H6TX00004"] }, name: { official_full: "Drew Quiet" }, terms: [{ type: "rep", party: "Republican", state: "TX" }] },
  { id: { bioguide: "bad" } },
]);
ok(Object.keys(members).length === 4 && members.B000002.ch === "Senate" && members.B000002.nm === "Blair Senator" && members.A000001.fec.length === 2, "members keyed by Bioguide id, latest term's chamber, party and state");
const R = memberRecords(members, G, C);
ok(R.A000001.total === 8000 && R.A000001.nc === 2 && R.A000001.top[0][0] === "ACME WIDGETS INC PAC" && R.A000001.top[0][3] === 6500 && R.A000001.top[1][1] === "PAC", "total, committee count, biggest first with kind");
ok(R.A000001.top[0][2] === "ACME WIDGETS INC" && R.A000001.top[0][6] === "C00000001", "row carries the connected organization and the committee id for its FEC page");
ok(R.C000003.gap === "no FEC candidate id on record" && R.D000004.gap === "no committee money reported this cycle" && !R.A000001.gap, "gaps are kept and said, not hidden");
// same rule for every member: the cut and the order do not depend on party
const many = {}; for (let i = 0; i < 30; i++) many["C" + String(10000000 + i)] = { amt: 100 + i, n: 1, last: "2025-01-01" };
const R2 = memberRecords({ X000001: { nm: "X", party: "Democrat", st: "CA", ch: "House", fec: ["H1"] }, Y000001: { nm: "Y", party: "Republican", st: "TX", ch: "House", fec: ["H2"] } }, { H1: many, H2: many }, {});
ok(R2.X000001.top.length === TOP_N && JSON.stringify(R2.X000001.top) === JSON.stringify(R2.Y000001.top) && R2.X000001.total === R2.Y000001.total, "both parties get the same top-" + TOP_N + " cut and order for the same money");
ok(cycleOf(new Date("2025-11-29")) === 2026 && cycleOf(new Date("2026-01-02")) === 2026 && cycleOf(new Date("2027-03-01")) === 2028, "two-year cycle");
ok(committeeUrl("C00000001", 2026) === "https://www.fec.gov/data/committee/C00000001/?cycle=2026", "FEC committee page link");

console.log(bad ? bad + " failed" : "all passed");
process.exit(bad ? 1 : 0);
