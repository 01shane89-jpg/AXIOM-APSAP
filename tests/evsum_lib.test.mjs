// Unit test of the figure, name and death checks on event-summary drafts (tools/evsum_lib.mjs): a draft may only give figures its reports give.
// Run: node tests/evsum_lib.test.mjs
import { unsupportedFigures, unsupportedNames, unsupportedDeaths, normCites, figureContext, flashpointTerms, termsRegex, flashpointMentions, mentionLine, countryWord } from "../tools/evsum_lib.mjs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const input = [
  { n: 1, time: "2026-10-16T17:00", headline: "Si Sakhon, police attack on gang of Narathiwat 1 dead and 2 injured", place: "Si Sakhon district" },
  { n: 2, time: "2026-10-17T04:53", headline: "Four killed, two injured in exchange of gunfire in Narathiwat", text: "Police said 1,200 rounds were fired." },
];
const draft = (summary, points = [], differ = [], unclear = "") => ({ summary, points, differ, unclear });
ok(!unsupportedFigures(draft("Police said 1 died and 2 were injured at 17:00 [1]. Another outlet said four were killed [2]."), input).length, "figures given by the reports pass, spelled-out numbers too");
ok(!unsupportedFigures(draft("Police said 4 were killed [2]."), input).length, "a spelled-out figure written in digits passes");
ok(!unsupportedFigures(draft("About 1,200 rounds were fired, police said [2]."), input).length, "thousands separators are read alike");
const bad = unsupportedFigures(draft("Police said 5 people died [1][2].", [{ text: "In total 6 casualties [1][2]", refs: [1, 2] }]), input);
ok(bad.includes("5") && bad.includes("6"), "a total or figure no report gives is caught: " + bad.join(", "));
ok(!unsupportedFigures(draft("Reported in [1] and [2]."), input).length, "citation numbers are not figures");
const names = unsupportedNames(draft("On 16 October police in Si Sakhon said a gang fired on officers [1]. Prime Minister Ismail Sabri Yaakob was briefed, according to Lieutenant General Wang [2]."), input);
ok(names.includes("Ismail") && names.includes("Wang") && !names.includes("Si") && !names.includes("October") && !names.includes("On"), "names no report gives are caught, sentence starts and months are not: " + names.join(", "));
ok(!unsupportedNames(draft("Police said a Narathiwati gang fired [2]. Reports said Malaysian police were told [1]."), [{ headline: "Malaysia police told of Narathiwat gang" }]).length, "a demonym of a reported place passes");
ok(!unsupportedNames(draft("Talks between the two Koreas were raised [1]. Reports quoted Badr' and Badr's aides [1]."), [{ headline: "Korea talks; Badr aides speak" }]).length, "plurals and stray quote marks on a reported name pass");
ok(!unsupportedNames(draft("Police said a gang in Narathiwat fired 1,200 rounds [2]. Four were killed, police said [2]."), input).length, "names from the reports pass");
const calm = [{ n: 1, source: "The Star", headline: "Student attacks teacher with axe in Kuching", text: "The teacher was injured." }];
ok(unsupportedDeaths(draft("A student attacked a teacher in Kuching; at least one person died [1]."), calm), "a death no report mentions is caught");
ok(!unsupportedDeaths(draft("The Star reported a teacher was injured in Kuching [1]."), calm), "no death, no flag");
ok(!unsupportedDeaths(draft("Police said four were killed [2]."), input), "a death the reports give passes");
// citation forms a small model writes instead of [6][7] are not figures (8 Nov 2026: every draft of a run was rejected for them)
ok(normCites("Police said [1, 2] that", 2) === "Police said [1][2] that", "[1, 2] becomes [1][2]");
ok(normCites("as [1-2] said", 2) === "as [1][2] said", "a range [1-2] becomes [1][2]");
ok(normCites("[Report 2] and (1) said", 2) === "[2] and [1] said", "[Report 2] and (1) become citations");
ok(normCites("reports 1 and 2 said", 2) === "the reports [1][2] said", "running-text 'reports 1 and 2' becomes a citation");
ok(normCites("Report 2 said 4 were killed", 2) === "a report [2] said 4 were killed", "'Report 2 said' keeps its figure");
ok(normCites("aged (24) in (2026) per [9]", 2) === "aged (24) in (2026) per [9]", "numbers above the report count are left alone");
ok(!unsupportedFigures(draft(normCites("Police said four were killed [1, 2]. Reports 1 and 2 agree.", 2)), input).length, "a draft citing as [1, 2] passes once normalised");
ok(unsupportedFigures(draft(normCites("Police said 7 were killed [1, 2].", 2)), input).join() === "7", "an invented figure is still caught after normalising");
ok(/7 were killed/.test(figureContext(draft("Police said 7 were killed [1]."), "7")), "the log shows where a rejected figure sits");
ok(!unsupportedFigures(draft("At 4:53 on 17 October police said four were killed [2]. Outlets reported at 17:00 [1]."), [{ n: 1, time: "2026-10-09T07:00", headline: "x" }, ...input]).length, "dates and times read from a report's ISO time pass without their leading zeros");
ok(!unsupportedFigures(draft("Outlets reported on October 9 at 7:00 [1]."), [{ n: 1, time: "2026-10-09T07:00", headline: "x" }]).length, "October 9 and 7:00 from 2026-10-09T07:00 pass");
ok(unsupportedFigures(draft("Outlets reported on October 8 [1]."), [{ n: 1, time: "2026-10-09T07:00", headline: "x" }]).join() === "8", "a day no report gives is still caught");

// ---------- flashpoint name terms (plain watch lists) ----------
// 22 Nov 2026: the Thai daily summary said the Northern drug corridor was elevated "due to mentions of 'chiang'": "Chiang", "Golden"
// and "Triangle" were matched one word at a time, so any Chiang Rai or Chiang Mai story counted for the Golden Triangle flashpoint
{
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const gt = flashpointTerms("Golden Triangle and Mekong (Chiang Saen–Chiang Khong)");
  ok(eq(gt, ["Golden Triangle", "Mekong", "Chiang Saen", "Chiang Khong"]), "Golden Triangle flashpoint: whole place names, no lone 'Chiang' (" + gt + ")");
  const re = termsRegex(gt), hit = (t) => re.test(t);
  ok(!hit("Tourist police guard the Surin Elephant Festival; Mae Sai, Chiang Rai water meeting"), "a Chiang Rai story is not a Golden Triangle report");
  ok(!hit("Golden Globe nominee visits; triangle of trade talks"), "'golden' or 'triangle' alone is not a match");
  ok(hit("Meth seized in the Golden Triangle") && hit("Clash near Chiang Saen port") && hit("Boats seized on the Mekong") && hit("golden-triangle smuggling"), "the real places still match (any case, space or hyphen)");
  ok(eq(flashpointTerms("Northern drug corridor and UWSA posts (Chiang Mai–Chiang Rai)"), ["drug", "UWSA", "Chiang Mai", "Chiang Rai"]), "drug corridor: no lone 'chiang'");
  ok(eq(flashpointTerms("Strait of Hormuz"), ["Hormuz"]), "Strait of Hormuz still matches 'Hormuz' alone");
  ok(eq(flashpointTerms("Mae Sot–Myawaddy"), ["Mae Sot", "Myawaddy"]), "a prefix binds to its name: Mae Sot");
  ok(eq(flashpointTerms("Pattani coast (Nong Chik to Sai Buri)"), ["Pattani", "Nong Chik", "Sai Buri"]), "'to' splits places; Sai Buri whole, not 'Buri' (Prachin Buri)");
  ok(eq(flashpointTerms("Government–SDF line (Aleppo to Deir ez-Zor)"), ["Aleppo", "Deir ez-Zor"]), "Deir ez-Zor whole; 'Government' is not a place");
  ok(eq(flashpointTerms("Venezuela after the US strike"), []), "'after' is not a place word (it matched any report with 'after')");
  ok(eq(flashpointTerms("Gulf of Thailand"), []), "a sea named for a country gives no term");
  ok(eq(flashpointTerms("Iranian nuclear sites (Natanz, Fordow)"), ["nuclear", "Natanz", "Fordow"]), "'Iranian' is a country word (matched every Iran story in Jordan and Oman)");
  ok(countryWord("Iranian") && countryWord("Chinese") && countryWord("Afghan") && countryWord("Thai") && !countryWord("Ta") && !countryWord("Myawaddy") && !countryWord("Hormuz"), "country words and demonyms; short and place words are not");
  ok(eq(flashpointTerms("Drone and missile incursions (Poland, Baltics, Romania)"), ["Drone", "missile", "incursions", "Baltics"]), "a topic flashpoint keeps its topic words");
  ok(termsRegex([]) === null, "no terms: no regex");
  ok(eq(flashpointTerms("Gaza Strip"), ["Gaza"]) && termsRegex(["Gaza"]).test("IDF strike in Gaza City"), "Gaza Strip still matches 'Gaza' alone ('Strip' is generic)");
  ok(termsRegex(flashpointTerms("Government–SDF line (Aleppo to Deir ez-Zor)")).test("Gas pipeline explosion in Deir Ezzor"), "a name's inner hyphen is optional: Deir Ezzor");
}
/* ---------- flashpoint mention counts (23 Dec 2026: Yala read 2 reports in 30 days, counted over the newest 30 reports only) ---------- */
{
  const fp = [{ name: "Bannang Sata and Than To (Yala)", level: "active", last_reported: "2026-09-19" }, { name: "Strait of Hormuz", level: "latent" }];
  const reports = Array.from({ length: 60 }, (_, i) => ({ title: i % 4 ? "Border fence talks" : "Rangers hurt in Yala", text: "", ts: `2026-12-${String(1 + (i % 22)).padStart(2, "0")}T0${i % 10}:00` }));
  const m = flashpointMentions(fp, reports);
  ok(m.length === 1 && m[0].hits.length === 15, "every report of the window is counted, not a sample");
  ok(m[0].hits.every((r, i, a) => !i || a[i - 1].ts >= r.ts), "newest first");
  const line = mentionLine(m[0], 30);
  ok(line === "15 reports in the past 30 days mention \u201cyala\u201d, the newest on " + m[0].hits[0].ts.slice(0, 10) + ". Curated level: active; the curated notes' latest incident is 2026-09-19.", "the line tells the newest report from the curated notes' date: " + line);
  ok(/^1 report in the past 30 days mentions \u201chormuz\u201d, on 2026-12-02\. Curated level: latent\.$/.test(mentionLine(flashpointMentions(fp, [{ title: "Hormuz traffic", ts: "2026-12-02T01:00" }])[0], 30)), "one report, no curated date");
}
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
