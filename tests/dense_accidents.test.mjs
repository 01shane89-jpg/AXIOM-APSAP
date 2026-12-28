// Official air accident investigations (tools/dense_accidents.mjs): UK AAIB reports from the GOV.UK search API and ATSB
// investigation pages. Fixtures are real answers read from GitHub's runners on 28 Dec 2026 (trimmed).
import { aaibItems, atsbIds, atsbCase, atsbItem } from "../tools/dense_accidents.mjs";
let bad = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };

const R = [
  { title: "AAIB investigation to Exodus Deltajet 500 Stingray, G-CMYY", link: "/aaib-reports/aaib-investigation-to-exodus-deltajet-500-stingray-g-cmyy", public_timestamp: "2026-12-17T10:00:19Z",
    description: "Collision with fence on short final to Runway 11 at East Fortune Airfield, East Lothian, 8 May 2025", aircraft_category: ["sport-aviation-and-balloons"], date_of_occurrence: "2025-05-08",
    location: ["East Fortune Airfield, East Lothian"], aircraft_type: "Exodus Deltajet 500 Stingray", registration: "G-CMYY ", report_type: ["field-investigation"] },
  { title: "AAIB investigation to Self-propelled hang-glider with wheels sub-70kg (SPHG), (UAS registration n/a)", link: "/aaib-reports/aaib-investigation-to-self-propelled-hang-glider-with-wheels-sub-70kg-sphg-uas-registration-n-slash-a",
    public_timestamp: "2026-12-10T10:02:19Z", description: "Loss of control after takeoff leading to an off airfield landing, Beverley Airfield, East Riding of Yorkshire, 24 April 2026",
    aircraft_category: ["sport-aviation-and-balloons"], date_of_occurrence: "2026-04-24", location: ["Beverley Airfield, East Riding of Yorkshire"], aircraft_type: "Self-propelled hang-glider with wheels sub-70kg (SPHG)", registration: "n/a", report_type: ["correspondence-investigation"] },
  { title: "AAIB investigation to Exodus Deltajet 500 Stingray, G-CMYY", link: "/aaib-reports/aaib-investigation-to-exodus-deltajet-500-stingray-g-cmyy", report_type: ["field-investigation"] },
  { title: "AAIB Annual Safety Report 2025", link: "/aaib-reports/annual-safety-report-2025", report_type: ["annual-safety-report"] },
  { title: "Foreign report: Boeing 737, Ireland", link: "/aaib-reports/foreign-x", description: "Runway excursion at Dublin Airport, Ireland, 2 March 2026", location: ["Dublin Airport, Ireland"], report_type: ["foreign-report"], public_timestamp: "2026-11-01T10:00:00Z" },
  { title: "Off-site link", link: "https://example.com/x", report_type: ["field-investigation"] },
];
const A = aaibItems(R);
ok(A.length === 3, "occurrence reports only, no duplicate, no annual report, no off-site link (" + A.length + ")");
ok(A[0].title === "Exodus Deltajet 500 Stingray (G-CMYY): Collision with fence on short final to Runway 11 at East Fortune Airfield, East Lothian, 8 May 2025", "aircraft, registration, what happened (" + A[0].title + ")");
ok(A[0].url === "https://www.gov.uk/aaib-reports/aaib-investigation-to-exodus-deltajet-500-stingray-g-cmyy" && A[0].ccs.join() === "gb" && A[0].date === "2026-12-17T10:00:19Z", "GOV.UK link, UK, dated by publication");
ok(/Occurred 2025-05-08 at East Fortune Airfield/.test(A[0].detail) && /Open Government Licence v3\.0/.test(A[0].detail) && /findings are the AAIB's/.test(A[0].detail), "occurrence date, place, OGL attribution, findings are theirs");
ok(!/\(n\/a\)/.test(A[1].title), "registration n/a is not printed");
ok(A[2].ccs.join() === "ie" && /Foreign report/.test(A[2].detail), "a foreign report is placed in the country it names (" + A[2].ccs + ")");

// ATSB: list links and one investigation page (structure as served 28 Dec 2026, page chrome trimmed)
const list = '<a href="/investigations/ao-2026-108">x</a> <a href="/investigations/ao-2026-107">y</a> <a href="/investigations/ao-2026-108">dup</a> <a href="/investigations?page=2">next</a> <a href="https://www.atsb.gov.au/investigations/AO-2026-099">z</a> <a href="/investigations/mo-2026-004">marine</a>';
ok(atsbIds(list).join() === "ao-2026-108,ao-2026-107,ao-2026-099", "aviation investigation ids, deduplicated, marine left out (" + atsbIds(list) + ")");
const page = '<html><head><title>Flight control issue involving a Cessna 210L, VH-SMP, at Kununurra Airport, Western Australia, on 7 December 2026 | ATSB</title><script>var x="Location Nowhere";</script></head><body>'
  + '<h1>Flight control issue involving a Cessna 210L, VH-SMP, at Kununurra Airport, Western Australia, on 7 December 2026</h1><p>AO-2026-108</p><h2>Summary</h2><p>The ATSB is investigating a flight control issue. The post-occurrence engineering inspection revealed a failed elevator cable.</p>'
  + '<h2>Occurrence summary</h2><dl><dt>Investigation number</dt><dd>AO-2026-108</dd><dt>Occurrence date</dt><dd>07/12/2026</dd><dt>Occurrence time and timezone</dt><dd>1000 Australian Western Daylight Time</dd><dt>Location</dt><dd>Kununurra Airport</dd><dt>State</dt><dd>Western Australia</dd>'
  + '<dt>Report status</dt><dd>Pending</dd><dt>Anticipated completion</dt><dd>Q2 2027</dd><dt>Investigation type</dt><dd>Occurrence Investigation</dd><dt>Investigation phase</dt><dd>Evidence collection</dd><dt>Investigation status</dt><dd>Active</dd>'
  + '<dt>Mode of transport</dt><dd>Aviation</dd><dt>Aviation occurrence category</dt><dd>Flight control systems, Rejected take-off</dd><dt>Occurrence class</dt><dd>Serious Incident</dd><dt>Highest injury level</dt><dd>None</dd></dl>'
  + '<h2>Aircraft details</h2><dl><dt>Manufacturer</dt><dd>Cessna Aircraft Company</dd><dt>Model</dt><dd>210L</dd><dt>Registration</dt><dd>VH-SMP</dd><dt>Serial number</dt><dd>21061544</dd><dt>Aircraft operator</dt><dd>Shoal Air Pty. Ltd.</dd><dt>Sector</dt><dd>Piston</dd>'
  + '<dt>Departure point</dt><dd>Kununurra Airport, Western Australia</dd><dt>Destination</dt><dd>Kalumburu Aerodrome, Western Australia</dd><dt>Injuries</dt><dd>None</dd><dt>Damage</dt><dd>Nil</dd></dl><footer>Report an accident or incident</footer></body></html>';
const c = atsbCase(page);
ok(c.title === "Flight control issue involving a Cessna 210L, VH-SMP, at Kununurra Airport, Western Australia, on 7 December 2026", "page title without the site name");
ok(c.f["Occurrence date"] === "07/12/2026" && c.f.Location === "Kununurra Airport" && c.f.State === "Western Australia" && c.f["Occurrence class"] === "Serious Incident", "labelled fields, script text ignored (" + JSON.stringify([c.f.Location, c.f["Occurrence class"]]) + ")");
const it = atsbItem("ao-2026-108", c);
ok(it && it.date === "2026-12-07" && it.ccs.join() === "au" && it.url === "https://www.atsb.gov.au/investigations/ao-2026-108", "Australian date read day first, Australia, ATSB link");
ok(it && /Class: Serious Incident/.test(it.detail) && /Cessna Aircraft Company 210L \(VH-SMP\)/.test(it.detail) && /no finding of cause/.test(it.detail) && /CC BY 4\.0/.test(it.detail) && it.sev === 1, "class, aircraft, open-investigation caveat, licence, ordinary severity");
ok(!/Shoal Air/.test(it.detail), "operator name not carried into the item");
const fatal = atsbItem("ao-2026-090", { title: "Collision with terrain involving X", f: { "Occurrence date": "01/11/2026", "Highest injury level": "Fatal", "Occurrence class": "Accident" } });
ok(fatal && fatal.sev === 2, "a fatal accident is marked more serious");
ok(atsbItem("ao-1", { title: "", f: {} }) === null && atsbItem("ao-1", null) === null, "a page that did not parse gives no item");

const two = atsbItem("ao-2026-107", { title: "Taxiing proximity event involving Embraer ERJ 190, VH-UYB, and Airbus A220, VH-X4C, at Brisbane Airport, Queensland, on 12 December 2026",
  f: { "Occurrence date": "12/12/2026", Manufacturer: "Airbus", Model: "A220-300", Registration: "VH-X4C", "Occurrence class": "Serious Incident" } });
ok(two && !/aircraft:/.test(two.detail), "with two aircraft the detail does not describe only one of them");
ok(atsbItem("ao-2026-108", c).detail.includes("aircraft: Cessna"), "with one aircraft it is described");

if (bad) { console.error(bad + " failed"); process.exit(1); }
console.log("dense accidents tests passed");
