// Lobbying trail of a bill (tools/billlobby_lib.mjs): which filings name a bill, what is kept of them, which bills are asked about.
// Filing shape as lda.gov returned it on 29 Nov 2026 (trimmed); no network.
import { namesBill, queriesFor, reduceFiling, billRecord, pickBills, filingUrl, searchUrl } from "../tools/billlobby_lib.mjs";
let bad = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };

const t = [["Advocacy related to HR 2347, Survivor Justice Tax Prevention Act.", "hr", 2347, true], ["H.R.2347", "hr", 2347, true], ["H.R. 23470", "hr", 2347, false],
  ["H.Res. 2347", "hr", 2347, false], ["H.J.Res. 2347", "hr", 2347, false], ["H.J.Res. 2347", "hjres", 2347, true], ["S. 5653 permitting", "s", 5653, true],
  ["S.Res. 5653", "s", 5653, false], ["U.S. 5653", "s", 5653, false], ["H.R. 1, the One Big Beautiful Bill Act", "hr", 1, true], ["H.R. 12", "hr", 1, false],
  ["S. J. Res. 40", "s", 40, false], ["S.J.Res. 40", "sjres", 40, true]];
ok(t.every(([s, ty, n, w]) => namesBill(s, ty, n) === w), "a filing names the bill only by its own number and kind (" + t.filter(([s, ty, n, w]) => namesBill(s, ty, n) !== w).map((x) => x[0]).join("; ") + ")");
ok(queriesFor("hr", 2347).join("|") === "H.R. 2347|HR 2347" && queriesFor("s", 5653).join("|") === "S. 5653" && !queriesFor("hres", 1).length, "the spellings asked for each kind; simple resolutions are not asked");

const filing = (o = {}) => ({ filing_uuid: "ac0cb583-0b3f-4dee-ad25-b9165c1ca095", filing_type: "Q1", filing_year: 2026, filing_period: "first_quarter", income: "40000.00", expenses: null,
  posted_by_name: "Allegra M. Han", registrant: { name: "CAPITOL COUNSEL LLC", contact_name: "TRACEY A. GRAY", contact_telephone: "+1 202-861-3200", address_1: "700 13th Street NW" },
  client: { name: "AMERICAN ASSOCIATION OF SETTLEMENT CONSULTANTS" },
  lobbying_activities: [{ general_issue_code: "TAX", description: "Advocacy related to HR 2347, Survivor Justice Tax Prevention Act.", lobbyists: [{ lobbyist: { first_name: "JOHN", last_name: "RAFFAELLI" } }] },
    { general_issue_code: "BUD", description: "Appropriations generally." }], ...o });
const r = reduceFiling(filing(), "hr", 2347, 2025);
ok(JSON.stringify(r) === JSON.stringify(["AMERICAN ASSOCIATION OF SETTLEMENT CONSULTANTS", "CAPITOL COUNSEL LLC", 2026, "Q1", 40000, "TAX", "ac0cb583-0b3f-4dee-ad25-b9165c1ca095"]), "kept: client, firm, year, quarter, amount, the issue codes of the activities naming the bill, filing id");
ok(!/RAFFAELLI|GRAY|202-861|Allegra|13th Street/.test(JSON.stringify(r)), "never kept: lobbyists' names, contact name and phone, who posted it, addresses");
ok(reduceFiling(filing({ filing_year: 2024 }), "hr", 2347, 2025) === null, "a report from before this Congress (same number, older bill) is left out");
ok(reduceFiling(filing(), "hr", 23, 2025) === null && reduceFiling(filing(), "s", 2347, 2025) === null, "a report that does not name this bill is left out");
ok(reduceFiling(filing({ income: null, expenses: "125000.40" }), "hr", 2347, 2025)[4] === 125000 && reduceFiling(filing({ income: null }), "hr", 2347, 2025)[4] === null, "expenses for in-house lobbying; no amount when none is reported");
ok(reduceFiling({ ...filing(), filing_uuid: "../x" }, "hr", 2347, 2025) === null, "a filing id that is not a uuid is refused (it builds a link)");

const rows = [reduceFiling(filing(), "hr", 2347, 2025), reduceFiling(filing(), "hr", 2347, 2025),
  reduceFiling(filing({ filing_uuid: "902a5ba6-a7dd-451a-9d65-0863e1dcb0e6", filing_period: "second_quarter", filing_type: "Q2" }), "hr", 2347, 2025),
  reduceFiling(filing({ filing_uuid: "11111111-2222-3333-4444-555555555555", client: { name: "B CLIENT" }, filing_year: 2025, filing_period: "fourth_quarter" }), "hr", 2347, 2025), null];
const R = billRecord(rows);
ok(R.nf === 3 && R.nc === 2 && R.rows[0][3] === "Q2" && R.rows[2][2] === 2025, "one row per filing (the same filing found by two spellings counts once), newest first, distinct clients");

const bills = [{ id: "hr1", type: "hr", num: 1, stage: "law" }, { id: "hr2", type: "hr", num: 2, stage: "committee" }, { id: "s3", type: "s", num: 3, stage: "passed-s" },
  { id: "hres4", type: "hres", num: 4, stage: "agreed" }, { id: "hr5", type: "hr", num: 5, stage: "reported" }, { id: "hr6", type: "hr", num: 6, stage: "passed-h" }];
const now = Date.parse("2026-11-29T00:00:00Z");
const st = { hr1: { at: "2026-11-28T00:00:00Z", stage: "law" }, s3: { at: "2026-11-01T00:00:00Z", stage: "passed-s" }, hr5: { at: "2026-11-28T00:00:00Z", stage: "committee" } };
const P = pickBills(bills, st, now, 100).map((b) => b.id);
ok(P.join() === "hr6,hr5,s3", "asked: never asked first, then changed stage, then not asked for a week; not bills still in committee, resolutions or ones asked this week (" + P + ")");
ok(pickBills(bills, st, now, 3).map((b) => b.id).join() === "hr6", "the run's question budget is kept (an H.R. takes two questions)");
ok(filingUrl("ac0cb583-0b3f-4dee-ad25-b9165c1ca095") === "https://lda.gov/filings/public/filing/ac0cb583-0b3f-4dee-ad25-b9165c1ca095/print/" && searchUrl("H.R. 1", 2025).includes("H.R.%201&filing_dt_posted_after=2025-01-01&ordering=-dt_posted"), "links to the filing and the search");

console.log(bad ? bad + " failed" : "all passed");
process.exit(bad ? 1 : 0);
