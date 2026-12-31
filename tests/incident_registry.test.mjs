// Incident registry (tools/incident_registry_lib.mjs), claim-to-incident proposals (assets/osap-incident-match.js, rules imatch-v1) and
// the analyst's link decisions (tools/claim_link_lib.mjs). The fixtures are the UKMTO records and the claims an analyst paired by
// hand for Claim Trail issue 1 (Iran, Strait of Hormuz, November and December 2026), so the rules are checked against real pairs.
// Run from the repo root: node tests/incident_registry.test.mjs
import { fromAsam, merge, listedAt, incidentAt, vesselName, fingerprint, posCheck } from "../tools/incident_registry_lib.mjs";
import M from "../assets/osap-incident-match.js";
import { plan, check, linksInForce, TITLE, claimId } from "../tools/claim_link_lib.mjs";

let fails = 0, n = 0;
function ok(c, m) { n++; if (!c) { fails++; console.log("FAIL " + m); } }

// ---------- registry ----------
const U = (ref, date, time, lat, lon, victim, hostility, text, where = "Strait of Hormuz") => ({ ref, date, time, lat, lon, victim, hostility, navArea: "", subreg: "", text, where, src: "ukmto", link: "https://www.ukmto.org/recent-incidents", ccs: ["om", "ae", "ir"] });
const A = [
  U("UKMTO 208", "2026-11-16", "1900 UTC", 26.3833, 56.2667, "tanker", "Attack", "UKMTO WARNING 208-226. UKMTO has received a report of an incident 7NM north of Khasab, Oman. A third-party has reported an attack involving a tanker transiting the Strait of Hormuz, disabling the vessel and resulting in an engine room fire."),
  U("UKMTO 211", "2026-11-18", "0950 UTC", 26.45, 56.4, "tanker", "Attack", "UKMTO has received a time-late report of an incident. A tanker was struck by an unknown projectile, resulting in a fire. One crew member is missing."),
  U("UKMTO 215", "2026-11-21", "0500 UTC", 26.5, 56.45, "tanker", "Attack", "UKMTO has received a report of an incident. A tanker was struck by an unknown projectile."),
  U("UKMTO 216", "2026-11-21", "0550 UTC", 26.2, 56.6, "tanker", "Attack", "UKMTO has received a report of an incident. A tanker was struck by an unknown projectile."),
  U("UKMTO 228", "2026-11-30", "1420 UTC", 26.3183, 56.2367, "tanker", "Attack", "UKMTO WARNING 228-26 - ATTACK Incident Date: 27 Nov 26 Incident Time: 2018UTC UKMTO has received a time-late report of an incident 6NM north of Khasab, Oman. A Tanker was struck by an unknown projectile during an outbound transit of the Strait of Hormuz."),
  U("UKMTO 234", "2026-12-06", "1158 UTC", 25.4167, 56.6, "tanker", "Attack", "UKMTO has received a report of an incident 13NM east of Khor Fakkan, UAE. A Tanker was struck by an unknown projectile whilst at anchor.", "Gulf of Oman"),
  U("UKMTO 236", "2026-12-07", "0915 UTC", 26.4, 56.4, "tanker", "Attack", "An LNG tanker was struck by an unknown projectile."),
  U("UKMTO 237", "2026-12-07", "2006 UTC", 26.5, 56.5, "tanker", "Attack", "A tanker was struck by an unknown projectile, resulting in a fire."),
  U("UKMTO 240", "2026-12-14", "0900 UTC", 26.4, 56.35, "tanker", "Attack", "UKMTO WARNING 240-26 Incident Date: 11 Dec 26 Incident Time: 1535UTC UKMTO has received a time-late report. A tanker was struck by an unknown projectile."),
  U("UKMTO 199", "2026-11-10", "1200 UTC", 13.0, 43.2, "cargo", "Attack", "A bulk carrier was attacked near Mokha.", "Red Sea"),
];
ok(listedAt("2026-11-16", "1900 UTC") === "2026-11-16T19:00", "listed time from date and time");
ok(listedAt("2026-11-16", "") === "2026-11-16", "listed day only when no time");
ok(incidentAt(A[4].text) === "2026-11-27T20:18", "incident time read from the text (two-digit year)");
ok(incidentAt("Incident Date: 14 Dec 2026 Incident Time: 0005UTC") === "2026-12-14T00:05", "incident time read from the text (four-digit year)");
ok(incidentAt("no date here") === "", "no incident time when the text gives none");
ok(vesselName(A[0].text) === null, "UKMTO text names no ship: no name");
ok(vesselName("The MV OCEAN STAR was boarded") === "OCEAN STAR", "a ship named by the source is carried");
ok(vesselName("at 1200 UTC 7 NM east") === null, "times and distances are not ship names");
const r228 = fromAsam(A[4]);
ok(r228.id === "inc-ukmto-2026-228" && r228.at === "2026-11-27T20:18" && r228.at_basis === "incident" && r228.listed === "2026-11-30T14:20" && r228.late, "UKMTO 228: own incident time, filed late");
ok(r228.vessel.type === "tanker" && r228.vessel.name === null && /names no ship/.test(r228.vessel.name_basis), "ship type kept, no name invented");
ok(/Open Government Licence v3\.0/.test(r228.lic), "UKMTO credit line kept with the record");
ok(!Object.keys(r228).some((k) => /mmsi|imo|ais|track/i.test(k)), "no AIS identity or track field on a record (locked ship-track lane)");
ok(fromAsam({ ...A[0], lat: "x" }) === null, "a record without a position is left out");
const reg1 = merge(null, A, "2026-12-14T11:00:00Z");
ok(reg1.incidents.length === A.length && reg1.count.added === A.length, "first run: every record added");
ok(reg1.incidents.every((r) => /^[0-9a-f]{64}$/.test(r.fp) && r.versions.length === 1 && r.on_list), "each record has a fingerprint and one version");
const reg2 = merge(reg1, A, "2026-12-14T12:00:00Z");
ok(reg2.count.added === 0 && reg2.count.changed === 0 && reg2.incidents.every((r) => r.versions.length === 1), "same lists again: nothing added or changed (idempotent)");
const A3 = A.slice(1).map((a) => (a.ref === "UKMTO 234" ? { ...a, hostility: "Suspicious Activity" } : a));
const reg3 = merge(reg2, A3, "2026-12-14T13:00:00Z");
const r234 = reg3.incidents.find((r) => r.ref === "UKMTO 234"), r208 = reg3.incidents.find((r) => r.ref === "UKMTO 208");
ok(r234.versions.length === 2 && r234.versions[0].class === "Suspicious Activity" && r234.fp === r234.versions[0].fp && r234.versions[1].class === "Attack", "a class change adds a version, newest first, the old one kept");
ok(r208 && r208.on_list === false && r208.first_seen === "2026-12-14T11:00", "a record the source dropped is kept, marked off the list");
const nc = merge(null, [...A, { ref: "IMB 12", date: "2026-12-01", time: "", lat: 1, lon: 104, victim: "tanker", hostility: "Boarded", text: "x", src: "imb", nc: true }], "2026-12-14T11:00:00Z", true);
ok(!nc.incidents.some((r) => r.src === "imb") && !nc.sources.some((s) => s.nc), "commercial mode leaves non-commercial sources out");

// ---------- proposals (imatch-v1) ----------
const I = reg1.incidents;
const top = (t, title) => M.propose({ t, title }, I).map((p) => p.inc.ref);
// the hand pairs from Claim Trail issue 1 (the analyst's pairing first)
ok(top("2026-11-17T12:18", "Supertanker, LPG carrier hit naval mines in Strait of Hormuz: IRNA")[0] === "UKMTO 208", "pair 1: IRNA 17 Nov -> UKMTO 208 first");
ok(top("2026-11-18T20:21", "Iranian navy: three tankers immobilized in the Strait of Hormuz").includes("UKMTO 211"), "pair 2: Iranian navy 18 Nov -> UKMTO 211 proposed");
const p3 = top("2026-11-21T12:15", "Tanker hit a mine east of the Strait of Hormuz, TASS");
ok(p3.includes("UKMTO 215") && p3.includes("UKMTO 216"), "pair 3: TASS 21 Nov -> UKMTO 215 and 216");
ok(top("2026-11-28T07:21", "Ship hit near Khasab, says IRGC")[0] === "UKMTO 228", "pair 4: Al-Quds 28 Nov, near Khasab -> UKMTO 228 (its own incident time, not the filing time)");
const p6 = top("2026-12-07T15:39", "LNG tanker hit in Strait of Hormuz");
ok(p6.includes("UKMTO 236") && p6.includes("UKMTO 237"), "pair 6: Anadolu 7 Dec -> UKMTO 236 and 237");
ok(top("2026-12-12T10:13", "Tanker struck in Strait of Hormuz")[0] === "UKMTO 240", "pair 7: Anadolu 12 Dec -> UKMTO 240 (incident 11 Dec, filed 14 Dec)");
// pair 5 (IRGC 4 Dec, UKMTO 234 29 hours after the satellite plume) was unconfirmed by hand too: the claim comes 40 h before
// the record's listed time, outside the rules, so it is not proposed; an analyst can still link it (measure says outside the rules)
ok(!top("2026-12-04T19:42", "IRGC: tanker exploded during an oil transfer off Khor Fakkan").includes("UKMTO 234"), "pair 5: claim 40 h before a record with no incident time of its own is not proposed");
// what is never proposed
ok(top("2026-11-16T20:00", "Iran's Revolutionary Guard says it shot down US drone over Qeshm Island").length === 0, "a claim that is not about shipping gets no proposal");
ok(top("2026-11-25T12:00", "Tanker hit a mine in Strait of Hormuz").includes("UKMTO 208") === false, "a claim more than 96 h after the record is not paired with it");
ok(top("2026-11-17T12:00", "Tanker attacked in the Red Sea").length === 0, "a claim naming a place far from every record gets no proposal");
ok(top("2026-11-10T15:00", "Tanker attacked near Mokha").length === 0, "ship types that differ (tanker against a bulk carrier) are never paired");
ok(top("2026-11-17T12:00", "Ship attacked, Iran says").length === 0, "an unlocated claim with no ship type gets no proposal");
const un = M.propose({ t: "2026-11-17T12:00", title: "Iran says a tanker was hit" }, I);
ok(un.length && un[0].unlocated && un[0].type === "agree", "an unlocated claim is proposed only when ship types agree, and is marked unlocated");
const h = M.propose({ t: "2026-11-17T12:18", title: "Two tankers hit naval mines in Strait of Hormuz" }, I)[0].hints.join(" | ");
ok(/claim says mine/.test(h) && /record says fire/.test(h) && /names 2 ships/.test(h), "hints: how each side says it happened, and the claim's ship count");
ok(M.propose({ t: "2026-11-17T12:18", title: "Tankers hit mines in Hormuz" }, I).length <= 3, "at most three proposals per claim");

// ---------- analyst decisions ----------
const LINK = "https://www.irna.ir/news/1", L1 = { id: "ldg-c2be6ce3cd00", rows: [["IRNA (English)", "state", "ir", "2026-11-17T12:18", LINK, "Supertanker, LPG carrier hit naval mines in Strait of Hormuz", 0, "o"]] };
const ctx = (prior = []) => ({ ledgers: new Map([["ir", new Map([[L1.id, L1]])]]), incidents: new Map(I.map((r) => [r.id, r])), prior });
const inc208 = I.find((r) => r.ref === "UKMTO 208");
const block = (o) => "Reason: " + (o.reason ?? "IRGC timing and the Khasab position fit; the cause differs") + "\n\nWhat this decides: ...\n\n```json\n" + JSON.stringify({ osap_decision: 1, action: "link_incident", cc: "ir", ledger: L1.id, claim: LINK, incident: { id: inc208.id, fp: inc208.fp }, ...o.data }) + "\n```\n";
const issue = (number, o = {}, user = { login: "01shane89-jpg", type: "User" }) => ({ number, title: TITLE + " Same incident UKMTO 208: Supertanker", body: block(o), user, created_at: "2026-12-14T12:0" + (number % 10) + ":00Z", html_url: "https://github.com/x/y/issues/" + number });
const OWNER = "01shane89-jpg";
let d = plan([issue(1)], OWNER, ctx(), {}, "2026-12-14T12:10");
ok(d.records.length === 1 && d.records[0].status === "same_incident" && d.records[0].previous === "none", "owner's link recorded, previous status none");
const R1 = d.records[0];
ok(R1.claim_id === claimId(LINK) && R1.claim_copy.title.startsWith("Supertanker") && R1.incident_copy.ref === "UKMTO 208" && !R1.incident_copy.versions, "record keeps copies of the claim and the record from the job's files");
ok(R1.measure.within_rules && R1.measure.rules === "imatch-v1" && R1.measure.place === "Strait of Hormuz", "record keeps the job's own measure of the pair");
ok(R1.actor.login === OWNER && R1.source.issue === 1 && /^[0-9a-f]{64}$/.test(R1.source.body_sha) && R1.reason.length > 10, "record is attributable: actor, issue, body hash, reason");
// duplicate delivery: the same issue read again after it was recorded
const d2 = plan([issue(1)], OWNER, ctx(d.records), d.index, "2026-12-14T12:20");
ok(d2.records.length === 0 && d2.replies[0].recorded, "an issue read twice is recorded once");
// deny cases
ok(plan([issue(2, {}, { login: "someone-else", type: "User" })], OWNER, ctx(), {}, "x").records.length === 0, "another account's issue is ignored (DENY)");
ok(plan([issue(3, {}, { login: OWNER, type: "Bot" })], OWNER, ctx(), {}, "x").records.length === 0, "a bot or app acting as the owner is ignored: AI cannot link (DENY)");
ok(plan([issue(4, {}, { login: "github-actions[bot]", type: "Bot" })], OWNER, ctx(), {}, "x").replies.length === 0, "a job's own issue is not even answered");
let r = plan([issue(5, { reason: "" })], OWNER, ctx(), {}, "x");
ok(r.records.length === 0 && /needs a reason/.test(r.replies[0].text), "a link without a reason is refused");
r = plan([issue(6, { data: { claim: "https://example.com/not-in-ledger" } })], OWNER, ctx(), {}, "x");
ok(r.records.length === 0 && /not in ledger/.test(r.replies[0].text), "a claim not in the ledger is refused");
r = plan([issue(7, { data: { incident: { id: inc208.id, fp: "0".repeat(64) } } })], OWNER, ctx(), {}, "x");
ok(r.records.length === 0 && /changed since it was shown/.test(r.replies[0].text), "a record that changed since it was shown is refused");
r = plan([issue(8, { data: { incident: { id: "inc-ukmto-2026-999", fp: inc208.fp } } })], OWNER, ctx(), {}, "x");
ok(r.records.length === 0 && /not on file/.test(r.replies[0].text), "an unknown incident record is refused");
r = plan([issue(9, { data: { action: "approve_finding" } })], OWNER, ctx(), {}, "x");
ok(r.records.length === 0 && /unknown action/.test(r.replies[0].text), "an action this job does not know is refused");
ok(check({ osap_decision: 1, action: "link_incident", cc: "IR; rm", ledger: L1.id, claim: LINK, incident: { id: inc208.id, fp: inc208.fp } }, ctx()).why, "a malformed country code is refused");
// a second decision block hidden in the text: only the first is read, and the page strips backticks from headlines
const two = { ...issue(10), body: "Reason: ok\n\n```json\n" + JSON.stringify({ osap_decision: 1, action: "reject_incident_link", cc: "ir", ledger: L1.id, claim: LINK, incident: { id: inc208.id, fp: inc208.fp } }) + "\n```\n```json\n{\"osap_decision\":1,\"action\":\"link_incident\"}\n```" };
ok(plan([two], OWNER, ctx(), {}, "x").records[0].status === "not_same", "only the first decision block is read");
// links in force: link, then reject, then take back
const rej = plan([{ ...issue(11), body: block({ data: { action: "reject_incident_link" } }), created_at: "2026-12-14T13:00:00Z" }], OWNER, ctx(d.records), d.index, "y").records[0];
ok(rej.previous === "same_incident" && rej.status === "not_same", "a rejection after a link records what it changed");
let F = linksInForce([R1]);
ok(F.by[LINK] && F.by[LINK][0].s === "same_incident" && F.inc[inc208.id][0].claim === LINK && F.inc[inc208.id][0].title.startsWith("Supertanker"), "in force: the claim's link and the incident's linked claim");
F = linksInForce([R1, rej]);
ok(F.by[LINK][0].s === "not_same" && !F.inc[inc208.id], "a later rejection replaces the link");
const un2 = plan([{ ...issue(12), body: block({ data: { action: "unlink_incident" } }), created_at: "2026-12-14T14:00:00Z" }], OWNER, ctx([R1, rej]), { ...d.index, "cldec-issue-11": 1 }, "z").records[0];
F = linksInForce([R1, rej, un2]);
ok(!F.by[LINK] && F.count === 3, "take back removes the decision; every decision still counted in the store");
ok(JSON.stringify(linksInForce([un2, rej, R1])) === JSON.stringify(linksInForce([R1, rej, un2])), "projection depends on decision times, not file order (rebuildable)");
// nothing proposed is ever in force without a decision
ok(Object.keys(linksInForce([]).by).length === 0, "no decisions, no links: proposals never become links by themselves");

// text vs listed position (SITREP gap 16 Dec 2026, UKMTO 245): flagged, never corrected
{
  const t245 = "UKMTO has received a report of an incident 11NM west of Khasab, Oman within the Strait of Hormuz. The Company Security Officer of an outbound LNG Tanker has reported being struck.";
  const pc = posCheck(t245, 26.25, 56.55);
  ok(pc && pc.agrees === false && pc.off_nm >= 20, "UKMTO 245: '11NM west of Khasab' vs listed 26.25N 56.55E is flagged");
  ok(pc && Math.abs(pc.text_lon - 56.05) < 0.02, "the text's point lies west of Khasab");
  ok(posCheck("UKMTO has received a time-late report 17NM northeast of Khasab, Oman. An outbound bulk carrier", 26.4167, 56.4833).agrees === true, "UKMTO 247 agrees with its listed position");
  ok(posCheck("an incident 40NM east of Aden.", 12.79, 45.71).agrees === true, "Aden reference read");
  ok(posCheck("an incident near an unnamed island", 12, 45) === null, "no distance-and-place phrase: no check");
  ok(posCheck("an incident 10NM west of Atlantis.", 12, 45) === null, "unknown place: no check");
  const r = fromAsam(U("UKMTO 245", "2026-12-15", "0834 UTC", 26.25, 56.55, "tanker", "Attack", t245));
  ok(r && r.lat === 26.25 && r.lon === 56.55, "the source's own position stays the record's position");
  ok(r && r.pos_check && r.pos_check.agrees === false, "the record carries the flag");
  const r247 = fromAsam(U("UKMTO 247", "2026-12-15", "1216 UTC", 26.4167, 56.4833, "bulk carrier", "Attack", "UKMTO has received a time-late report 17NM northeast of Khasab, Oman."));
  ok(r247 && !("pos_check" in r247), "no flag when text and position agree");
  ok(!("pos_check" in fromAsam(A[0])), "UKMTO 208 (7NM north of Khasab) agrees");
}
// SITREP gap 17 Dec 2026: UKMTO 248 listed at 28.25N 5.0389E (Algeria) for "96NM east of Ras Al Khafji"; first listed as "28082035"
{
  const t248 = "UKMTO has received a report of an incident 96NM east of Ras Al Khafji, Saudi Arabia. The Company Security Officer for a Tanker has reported being struck by an unknown projectile on the port quarter which has started a fire in the engine room.";
  const r = fromAsam(U("UKMTO 248", "2026-12-16", "0555 UTC", 28.25, 5.0389, "tanker", "Attack", t248, "Northern Arabian Gulf"));
  ok(r && r.lon === 5.0389, "UKMTO 248: the source's position is kept as given");
  ok(r && r.pos_check && r.pos_check.agrees === false && r.pos_check.off_nm > 2000, "UKMTO 248: a position in Algeria is flagged against the text");
  ok(posCheck(t248, 28.25, 50.3).agrees === true, "Ras Al Khafji read: a Gulf position 96 NM east agrees");
  ok(posCheck("an attack on a tanker 33NM northeast off the coast of Djibouti.", 11.8, 43.6667).agrees === true, "\"off the coast of\" read (UKMTO 250)");
  ok(posCheck("an attack on a tanker 33NM northeast off the coast of Djibouti.", 15.0, 43.6667).agrees === false, "\"off the coast of\" flags a far position");
  const old = U("UKMTO 28082035", "2026-12-16", "0555 UTC", 28.25, 5.0389, "tanker", "Attack", t248, "Northern Arabian Gulf");
  const neu = U("UKMTO 248", "2026-12-16", "0555 UTC", 28.25, 5.0389, "tanker", "Attack", t248, "Northern Arabian Gulf");
  const g1 = merge(null, [old], "2026-12-15T09:48:00Z"), g2 = merge(g1, [neu], "2026-12-16T14:22:00Z");
  const dup = g2.incidents.find((x) => x.id === "inc-ukmto-2026-28082035"), cur = g2.incidents.find((x) => x.id === "inc-ukmto-2026-248");
  ok(dup && dup.on_list === false && dup.superseded_by === "inc-ukmto-2026-248", "the off-list copy is marked superseded by the listed record, not deleted");
  ok(cur && !cur.superseded_by, "the listed record is not marked");
  const g3 = merge(g2, [], "2026-12-16T15:00:00Z");
  ok(g3.incidents.every((x) => !x.superseded_by), "a feed outage (nothing listed) marks nothing superseded");
}
// SITREP gap 31 Dec 2026: the draft "28082036" was dropped for UKMTO 281, with "Fujairah, Oman" corrected to "Fujairah, UAE"
{
  const txt = (c) => "UKMTO has received a report of an incident 5NM east of Fujairah, " + c + ". A vehicle carrier has reported being struck by an unknown projectile.";
  const draft = U("UKMTO 28082036", "2026-12-30", "0600 UTC", 25.1833, 56.45, "vehicle carrier", "Attack", txt("Oman"), "Gulf of Oman");
  const final = U("UKMTO 281", "2026-12-30", "0600 UTC", 25.1833, 56.45, "vehicle carrier", "Attack", txt("UAE"), "Gulf of Oman");
  const other = U("UKMTO 282", "2026-12-30", "0600 UTC", 25.1833, 56.45, "vehicle carrier", "Attack", txt("UAE") + " A second ship.", "Gulf of Oman");
  const h1 = merge(null, [draft], "2026-12-30T09:48:00Z"), find = (g, id) => g.incidents.find((x) => x.id === "inc-ukmto-2026-" + id);
  ok(find(merge(h1, [final], "2026-12-30T12:00:00Z"), "28082036").superseded_by === "inc-ukmto-2026-281", "a dropped draft with corrected text is marked superseded");
  ok(!find(merge(h1, [draft, final], "2026-12-30T12:00:00Z"), "28082036").superseded_by, "a draft still listed is not marked");
  ok(!find(merge(h1, [final, other], "2026-12-30T12:00:00Z"), "28082036").superseded_by, "two records at that time and place: not guessed");
  const h2 = merge(null, [other], "2026-12-30T09:48:00Z");
  ok(!find(merge(h2, [final], "2026-12-30T12:00:00Z"), "282").superseded_by, "a numbered record with other text is not a draft");
}
// SITREP gap 24 Dec 2026: UKMTO 259 listed at 21.15N 48.9333E (the Saudi desert) for "32NM southeast of Al Faw"
{
  const t259 = "UKMTO has received a time-late report of an incident 32NM southeast of Al Faw, Iraq. The Master of a Tanker has reported being struck on the starboard side by two unknown projectiles.";
  const r = fromAsam(U("UKMTO 259", "2026-12-21", "0945 UTC", 21.15, 48.9333, "tanker", "Attack", t259, "Northern Arabian Gulf"));
  ok(r && r.lat === 21.15, "UKMTO 259: the source's position is kept as given");
  ok(r && r.pos_check && r.pos_check.agrees === false && r.pos_check.off_nm > 400, "UKMTO 259: a position in the Saudi desert is flagged against the text");
  ok(posCheck(t259, 29.6, 48.9).agrees === true, "Al Faw read: a northern Gulf position 32 NM southeast agrees");
  ok(posCheck("an incident 30NM southeast of Al-Faw, Iraq.", 29.4367, 48.8894).agrees === true, "\"Al-Faw\" with a hyphen is the same place");
  ok(posCheck("an incident 35NM northwest of Jizan, Saudi Arabia.", 17.3, 42.1333).agrees === true, "Jizan reference read (UKMTO 260 agrees)");
}
console.log(`${n - fails} of ${n} incident checks passed`);
if (fails) process.exit(1);
