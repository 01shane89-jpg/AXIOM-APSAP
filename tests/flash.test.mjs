// Flash alerts (tools/flash_lib.mjs, tools/push_watches.mjs, tools/push_lib.mjs validate).
// Run from the repo root: node tests/flash.test.mjs
import { isFlash, freshEvent, FRESH_H, serious, upgradeOf, wanted, lagMin, median, stepReason } from "../tools/flash_lib.mjs";
import { validate, missedFor, silentZero, STALE_H } from "../tools/push_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// which alerts are flash
ok(isFlash({ sev: 3, off: 1, ns: 1 }), "highest severity from an official source is flash");
ok(isFlash({ sev: 3, off: 0, ns: 2 }), "highest severity carried by two different sources is flash");
ok(!isFlash({ sev: 3, off: 0, ns: 1 }), "highest severity from one news outlet is not flash");
ok(isFlash({ sev: 1, ns: 2, t: "Two soldiers killed in Narathiwat bomb attack" }), "a deadly bombing carried by two outlets is flash");
ok(isFlash({ sev: 1, off: 1, t: "Curfew declared in three districts" }), "an official curfew is flash");
ok(!isFlash({ sev: 1, ns: 1, t: "Gunmen attack police post" }), "an attack on one outlet only waits for a second source");
ok(!isFlash({ sev: 2, off: 1, ns: 5, t: "Heavy rain expected over the weekend" }), "a routine official notice is not flash, however many carry it");
ok(!isFlash({ sev: 1, ns: 3, t: "Court sentences bomber over 2019 attack" }), "a trial about an old attack is not flash");
ok(!isFlash({ sev: 1, ns: 3, t: "Province holds tsunami evacuation drill" }), "a drill is not flash");
ok(!isFlash({ sev: 1, ns: 3, t: "Ten years ago today: the Bangkok blast" }), "an anniversary is not flash");
ok(!serious({ sev: 1, t: "Rangers hand out flags at school" }) && serious({ sev: 3, t: "219 mm of rain" }), "serious: words or the highest severity");
ok(!isFlash({ sev: 1, ns: 2, t: "2 suspects in Viernes killing arrested" }), "an arrest after a killing is not a flash");
ok(!isFlash({ sev: 1, ns: 2, t: "MP passed away at 63" }), "a death from illness or old age is not a flash");
ok(!isFlash(null), "no match is not flash");

// official weather warnings: the agency's highest severity or a fast hazard, not every "Severe" notice (25 Dec 2026)
{
  const w = (...t) => ({ sev: 3, off: 1, ns: 1, t: t[0].split(" | ")[1], wx: { only: 1, t } });
  for (const t of ["Severe | Flood Warning issued December 25 at 6:52AM CST by NWS", "Severe | Avalanche warning of Danger Level Orange over Kullu", "Severe | Heavy Freezing Spray Warning issued December 25", "Severe | Storm Warning issued December 25",
    "Severe | Dense Fog is possible to occur at many places over Basti", "Severe | Hurricane Watch issued August 2", "Extreme | Tornado Watch issued May 2"]) ok(!isFlash(w(t)), "not a flash: " + t.slice(0, 60));
  for (const t of ["Extreme | Tornado Warning issued May 2", "Severe | Flash Flood Warning issued May 2", "Severe | Tsunami Warning", "Severe | 暴風雪特別警報", "extreme | Continuous rain", "Severe | Snowstorm emergency warning: Tsugaru", "Severe | Level 4 heavy rain urgent warning: Tsugaru", "Severe | Level 4 flood urgent warning: Tsugaru; Level 3 heavy rain warning: Shimokita", "Severe | レベル４大雨危険警報"]) ok(isFlash(w(t)), "a flash: " + t);
  ok(isFlash({ ...w("Severe | Flood Warning issued"), ns: 3, t: "Floods kill 12 in Kentucky", wx: { only: 0, t: ["Severe | Flood Warning issued"] } }), "a flood warning in a news event: the news wording decides");
  ok(!isFlash({ ...w("Severe | Flood Warning issued"), ns: 3, t: "River to crest on Sunday", wx: { only: 0, t: ["Severe | Flood Warning issued"] } }), "and routine news beside a routine warning is not a flash");
  ok(!isFlash({ ...w("Severe | Flash Flood Warning issued"), t0: 1 }), "an old warning is not a flash either");
}

// word traps, one ordinary death, armed takeovers (15 Dec 2026; hand check in daily-briefing/actions-2026-12-09/flash-serious-check-2026-12-15.md)
ok(!serious({ t: "UK accuses Russia of launching major cyber-attack on energy sector" }), "a cyber attack is not a flash");
ok(!serious({ t: "Saved the life of a 14-year-old boy who had three heart attacks" }), "a heart attack is not a flash");
ok(!serious({ t: "Incumbent GPS cements Sarawak dominance with landslide state election win" }), "a landslide election win is not a flash");
ok(!serious({ t: "Ministers clash over budget plan" }), "a clash over a policy is not a flash");
ok(!serious({ t: "Two firefighters praised after warehouse fire" }), "firefighters are not fighters");
ok(!serious({ t: "Man in his 30s killed in Brampton shooting" }), "one person killed in a shooting is not a flash (an age is not a count)");
ok(!serious({ t: "Kitwe man dies after attempting to jump into moving train" }), "one accidental death is not a flash");
ok(!serious({ t: "Russia deploys new Sarmat nuclear missile" }), "a missile with no strike and no count is not a flash");
ok(!serious({ t: "Israel's new cabinet approves inquiry into 7 October 2023 attack" }), "an inquiry looks back");
ok(serious({ t: "Earthquake strikes northwestern China, killing at least 61" }), "a death toll of two or more is a flash");
ok(serious({ t: "IDF: Gaza strikes killed three October 7 infiltrators" }), "killed with strikes is armed: a flash");
ok(serious({ t: "Armed Men Kill Teenager in Afghanistan's Kapisa Province" }), "armed men are an armed actor");
ok(serious({ t: "Fighters loyal to former state president take control of the Somali city of Baidoa" }), "an armed takeover with no violence word is a flash");
ok(serious({ t: "Rebels seize the town of Walikale" }) && serious({ t: "Army says it captured the city after heavy fighting" }), "seize or capture a town is a flash");
ok(!serious({ t: "Customs seize 40 kg of cocaine at port" }), "seizing drugs is not a takeover");
ok(serious({ t: "Gunmen attack police post" }) && serious({ t: "Iran attacks US camp." }), "an attack is still a flash word");

// only an event first reported within the last few hours is a flash (CEO rules 16 Dec 2026, item 12)
{
  const at = Date.parse("2026-12-24T13:00:00Z"), h = 36e5, m = { sev: 1, ns: 3, t: "Gunmen attack police post in Yala, killing four" };
  ok(FRESH_H === 6, "six hours");
  ok(isFlash({ ...m, t0: at - 10 * 6e4 }, at) && isFlash({ ...m, t0: at - 6 * h }, at), "first reported within six hours: a flash");
  ok(!isFlash({ ...m, t0: at - 6 * h - 1 }, at) && !isFlash({ ...m, t0: at - 40 * h }, at), "an older event is not a flash, however new its latest report");
  ok(!isFlash({ sev: 3, off: 1, t0: at - 40 * h }, at), "nor when an official source carries it at the highest severity");
  ok(isFlash({ ...m, t0: at + h }, at), "a report stamped slightly ahead is new");
  ok(isFlash({ ...m, t0: Date.parse("2026-12-24T12:00:00Z"), t0d: 1 }, at) && isFlash({ ...m, t0: Date.parse("2026-12-24T12:00:00Z"), t0d: 1 }, Date.parse("2026-12-24T23:59:00Z")), "dated by day only: fresh while that day lasts");
  ok(!isFlash({ ...m, t0: Date.parse("2026-12-23T12:00:00Z"), t0d: 1 }, at), "dated yesterday by day only: not a flash");
  ok(freshEvent({}, at) && freshEvent({ t0: null }, at), "no report time: age cannot be judged, the rest of the rule decides");
  ok(!wanted({ flash: true }, { ...m, t0: Date.now() - 40 * h }) && wanted({}, { ...m, t0: Date.now() - 40 * h }), "a flash-only watch holds it, an ordinary watch still sends it");
}

// one follow-up when a single-source event is carried by more sources
const B = "Gunmen attack police post in Yala";
ok(upgradeOf({ ns: 1, off: 0 }, { ns: 2, off: 0, t: B }) === "corroborated", "one source, then two: a follow-up");
ok(upgradeOf({ ns: 1, off: 0 }, { ns: 1, off: 1, t: B }) === "corroborated", "one news source, then an official one: a follow-up");
ok(upgradeOf({ ns: 1, off: 0 }, { ns: 3, off: 0, t: "Heart delivered to hospital by traffic police" }) === null, "routine news gets no follow-up");
ok(upgradeOf({ ns: 1, off: 0 }, { ns: 1, off: 0, t: B }) === null, "still one source: no follow-up");
ok(upgradeOf({ ns: 2, off: 0 }, { ns: 4, off: 0, t: B }) === null, "sent on two sources already: no follow-up for more");
ok(upgradeOf({ ns: 1, off: 1 }, { ns: 3, off: 1, t: B }) === null, "sent on an official source already: no follow-up");
ok(upgradeOf({ ns: 1, off: 0, up: 1 }, { ns: 3, off: 0, t: B }) === null, "a follow-up is sent once per event");
ok(upgradeOf(undefined, { ns: 3, t: B }) === null, "an event sent before flash alerts existed gets no follow-up");

// flash-only watches
ok(wanted({}, { sev: 1, ns: 1 }), "an ordinary watch sends every match");
ok(wanted({ flash: true }, { sev: 3, ns: 2 }), "a flash-only watch sends a flash match");
ok(!wanted({ flash: true }, { sev: 3, ns: 1 }), "a flash-only watch holds a single-source match");
ok(!wanted({ flash: true }, { sev: 2, off: 1 }), "a flash-only watch holds a medium-severity official match");

// timing, minutes from the first report
const now = Date.parse("2026-10-24T09:00:00Z");
ok(lagMin({ t0: now - 7 * 6e4 }, now) === 7, "first report 7 minutes ago");
ok(lagMin({ t0: null }, now) === null && lagMin({}, now) === null, "no report time, no lag");
ok(lagMin({ t0: now + 5 * 36e5 }, now) === null, "a report dated hours ahead is not counted");
ok(median([5, null, 1, 9]) === 5 && median([1, 2, 3, 10]) === 3 && median([]) === null, "median of the lags");

// the pushed watch keeps the flag, and only a real true
const base = { id: "wtest01", topic: "osap-abcdefghijklmnop1234", cc: "th", name: "Test" };
ok(validate({ ...base, flash: true }).watch.flash === true, "validate keeps flash: true");
ok(!("flash" in validate({ ...base }).watch), "no flash field when it is not set");
ok(!("flash" in validate({ ...base, flash: "yes" }).watch), "a flash value the app does not make is dropped");

// stepReason: a failed child step names how long it ran, why it stopped and its last error line (9 Dec 2026, GDACS fast lane)
ok(stepReason({ signal: "SIGTERM", stderr: "GDACS API failed for TC HTTP 503\n" }, 75012, 75000) === "after 75 s, stopped at the 75 s limit: GDACS API failed for TC HTTP 503", "a step killed at its limit says so, with its last error line");
ok(stepReason({ status: 1, stderr: "GDACS API failed for every type, using RSS\nGDACS failed: HTTP 403 Request Rejected\n" }, 4200, 75000) === "after 4.2 s, exit 1: GDACS failed: HTTP 403 Request Rejected", "a step that exits 1 gives its exit code and the last line");
ok(/no error text$/.test(stepReason({ status: 1, stderr: "" }, 10, 75000)), "no stderr: says so instead of a blank");
ok(stepReason(null, 0, 1000).startsWith("after 0 s, exit ?"), "no error object does not throw");

// SILENT ZERO for alerts (10 Dec 2026): a push check that checks nothing must not pass as a quiet day
{
  const H = 36e5, now = Date.parse("2026-12-10T16:00:00Z");
  const L = [{ id: "wa" }, { id: "wb" }, { id: "wc" }];
  const miss = missedFor(L, { wa: [], wb: [{ k: 1 }] }, { wc: now - 7 * H, wd: now - 9 * H }, now);
  ok(!("wa" in miss) && !("wb" in miss), "a watch whose page was checked is not missed, even with zero matches (a quiet area)");
  ok(miss.wc === now - 7 * H, "a watch that keeps going unchecked keeps its first miss time");
  ok(!("wd" in miss), "a watch no longer on the list is forgotten");
  ok(missedFor([{ id: "wn" }], {}, undefined, now).wn === now, "a first miss starts now (no earlier state)");
  ok(silentZero(L, { pages: 3, failed: 0, empty: 0 }, {}, now).length === 0, "every page checked, nothing missed: not a silent zero, even with no alerts");
  ok(silentZero([], { pages: 0, failed: 0, empty: 0 }, {}, now).length === 0, "no watches at all is quiet by design, not a fault");
  ok(/no page could be checked \(2 failed, 1 held no reports\)/.test(silentZero(L, { pages: 0, failed: 2, empty: 1 }, {}, now).join()), "every page failed or held nothing: red");
  ok(silentZero(L, { pages: 2, failed: 1, empty: 0 }, { wa: now - 1 * H }, now).length === 0, "one page failing once is not red yet");
  const late = silentZero(L, { pages: 2, failed: 1, empty: 0 }, { wa: now - STALE_H * H }, now);
  ok(late.length === 1 && /1 watch\(es\) unchecked for 6\+ h: wa/.test(late[0]), "a watch unchecked for STALE_H hours turns the run red, named by id only");
}

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
