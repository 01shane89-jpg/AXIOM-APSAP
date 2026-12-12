// Unit test for tools/wire_elsewhere.mjs: a national outlet's world wire copy is left out of its country, its own news stays.
// 12 Dec 2026: Antigua's "Reporting level" ran about 2x because Antigua.news files the Fed, Kyiv and Indonesia under Antigua.
// Real headlines from data/live/news/ag.js, 4-11 Dec 2026. Runs without the gazetteer (names, demonyms and short forms only),
// which is the floor: on the runners the gazetteer also reads towns (Milwaukee, Pattaya).
// Usage: node tests/wire_elsewhere.test.mjs
import assert from "node:assert/strict";
import { wireElsewhere } from "../tools/wire_elsewhere.mjs";

const away = [
  ["us", "US consumer prices fall as markets put January Fed rate rise odds at 76%"],
  ["ua", "Ukrainian general Serhii Sirchenko killed in Kyiv car explosion"],
  ["id", "Andi Amran Sulaiman sworn in as Indonesia’s vice president"],
  ["gb", "Zelensky in Britain for talks with Burnham as London hosts Crimea summit"],
  ["bs", "Bahamas PM rejects independent inquiry into $1.56m pre-election voucher scheme"],
  ["au", "Albanese to meet AI chiefs after cyberattacks hit Australian businesses"],
  ["ph", "Philippine court ruling leaves 14 votes enough to convict Sara Duterte"],
  ["sa", "Saudi Aramco offers Asia its biggest crude discount since at least 2003"],
  ["us", "St Croix judge warns child sexual abuse case could be dismissed over evidence delays"],
  ["cn", "China's trade surplus hits US$1.16 trillion"],
];
for (const [cc, t] of away) assert.equal(wireElsewhere(null, "ag", t), cc, "left out of Antigua as " + cc + ": " + t);

const home = [
  "EC$1 million in hams and turkeys donated for Christmas",                 // turkeys are food here
  "US$80 Million Education Expansion to Transform Five Islands",            // "US$" is money, not the United States
  "US SUPREME COURT WEIGHS TCN ARRANGEMENT AS A&B CONTINUES TALKS WITH WASHINGTON",   // the country's short form wins
  "Browne Predicts Less Crime in 2027 as Grays Farm Shooting Renews Gun Violence Concerns",
  "UPDATE: Police Investigate Grays Farm Homicide",                          // names no country: stays
  "DJ Who case fuels debate on consent, victim-shaming",
];
for (const t of home) assert.equal(wireElsewhere(null, "ag", t), null, "kept under Antigua: " + t);

// another country's own outlet is not touched by Antigua's markers, and its own name keeps it home
assert.equal(wireElsewhere(null, "tt", "Trinidad and Tobago signs energy deal"), null);
assert.equal(wireElsewhere(null, "ag", ""), null);
console.log("wire_elsewhere: " + away.length + " wire items left out, " + home.length + " home items kept");
