// Unit test for the conflict tabs' casualty figures (tools/conflict_lib.mjs figure, KILLED, INJURED): a number counts only when it
// belongs to the casualty word. Cases are real headline shapes from the war tabs.
// Usage: node tests/conflict_figures.test.mjs
import assert from "node:assert/strict";
import { figure, KILLED, INJURED } from "../tools/conflict_lib.mjs";

for (const [t, k, i] of [
  ["Two Traffic Accidents in Baghlan Leave Two Dead and Nine Injured", 2, 9],         // "two dead and nine injured": nine is the injured
  ["1 killed and 10 wounded in Israeli shelling of civilian vehicle in central Gaza Strip", 1, 10],
  ["Pakistan airstrikes in Afghanistan; 9 killed,11 injured, says Kabul", 9, 11],
  ["Mexico prison riot kills 10 and leaves 16 injured as inmates clash", 10, 16],
  ["Two martyrs and one wounded in occupation shelling of a vehicle in Gaza City", null, 1],
  ["12 Palestinians killed and injured in Israeli shelling", 12, null],                  // one number for both: the injured are unknown
  ["Haiti: At least 5,700 killed or injured in gang violence since January, UN says", null, null],   // not 700
  ["Sinaloa Cartel War Leaves 3,800 Dead", null, null],
  ["Drones kill 1,100 civilians in Sudan's civil war this year", null, null],
  ["Newlywed loses husband 20 years after father died in air crash", null, null],
  ["No one killed or injured as drone hits apartment block", null, null],
  ["Russians dropped six drones on Zaporizhia: one killed and several wounded", 1, null],
  ["15 shots fired, one man killed", 1, null],
  ["Strike kills at least 7 in Kharkiv", 7, null],
  ["Attack wounds 12 soldiers near border", null, 12],
  ["2.5 tonnes of explosives seized; 3 dead", 3, null],
  // an age is not a toll (Russia–Ukraine tab, 18 Dec 2026: read as 86 killed and 77 injured)
  ["Russian Strike Kills 86-Year-Old Man in Kharkiv Region", null, null],
  ["Russian forces drop aerial bomb on central Sloviansk in morning attack, injuring 77-year-old woman – photo", null, null],
  ["Russian attack on Zaporizhzhia kills 1, injures 3, including 5-year-old child", 1, 3],
  ["Drone kills 2, a 12 year old among them", 2, null],
  // totals over a period, returned bodies and later deaths are not one event's toll (Russia–Ukraine tab, 26 Dec 2026)
  ["Attacks kill at least 117 civilians in six months, up from 21 in same period of 2025", null, null],
  ["95 people killed in a year from attacks of Ukrainian Armed Forces on buses, Miroshniuk said", null, null],
  ["59 civilians killed in a week of Ukrainian Armed Forces strikes, Miroshniuk said", null, null],
  ["Ukrainian attacks kill three, wound seven Alyoshki district residents this week — envoy", null, null],
  ["Ukraine returned bodies of 251 dead, they will be identified", null, null],
  ["Over 400 former Russian POWs dead shortly after returning to front, Ukraine's military intelligence says", null, null],
  ["Drone kills 3 in the first strike on the city in a week", 3, null],
  ["Deadliest attack in two years kills 14 in Kharkiv", 14, null],
  ["Two killed in Kherson after a strike in the morning", 2, null],
  ["Strike kills 4 in Kharkiv, rescuers found bodies in the rubble", 4, null],
]) assert.deepEqual([figure(t, KILLED), figure(t, INJURED)], [k, i], t);
console.log("conflict casualty figures ok");
