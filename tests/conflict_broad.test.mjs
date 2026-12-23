// A conflict whose tab must not fill with its country's other news ("broad" in tools/conflicts.json, conflictFits in
// tools/conflict_lib.mjs). 23 Dec 2026: Beirut port indictments were tagged Israel–Hezbollah; a flood in Ecuador was filed there
// because صور (Tyre) is also the Arabic for "photos". Headlines below are real ones from the tab, except the plain Beirut strikes.
// Run from the repo root: node tests/conflict_broad.test.mjs
import fs from "node:fs";
import { conflictFits } from "../tools/conflict_lib.mjs";
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } };
const LIST = JSON.parse(fs.readFileSync("tools/conflicts.json", "utf8")).conflicts;
const lb = conflictFits(LIST.find((c) => c.id === "israel-lebanon"));
for (const t of [
  // a strike reported only as "Beirut" or "Lebanon" stays
  "Strike on Beirut kills three", "Three killed as blast hits car in Beirut", "Explosion rocks Beirut suburb", "Explosions heard over Beirut", "Beirut apartment block hit, four dead",
  "قتيلان في انفجار سيارة في بيروت", "غارة على بيروت",
  // the other side, the south or the group named
  "Violent Israeli strikes target south Lebanon", "IDF: two people killed in an attack near the security zone in southern Lebanon", "One person injured and towns and farmers targeted in the occupation attacks on Lebanon",
  "UN accuses Israel of war crimes in Lebanon, Israel rejects findings", "Hezbollah fighters clash with army", "غارة إسرائيلية على بلدة في قضاء صور",
]) ok(lb(t), "kept: " + t);
for (const t of [
  "Beirut blast indictment accuses former PM, over 50 officials of murder", "Lebanon arrests ex-army chief, senior officers over 2020 Beirut port blast", "Six years after Beirut port blast, Lebanon issues long-awaited indictment",
  "US implicated in Iraq drone strike, UN picks interim leader and Lebanon arrests nine over port explosion", "Judge Mohammed Saab's reading: Was the Beirut port explosion caused by a rocket?",
  "Warning for thunderstorms and lightning strike Lebanon on Sunday... what about rain and snow?", "Lebanon extradites former Assad aide to France over chemical attacks",
  "19 قتيلا بفيضانات في الإكوادور (صور)", "غزة تحت القصف (صور وفيديو)",
]) ok(!lb(t), "left out: " + t);
// the rule is only for conflicts that ask for it
ok(LIST.filter((c) => c.broad).every((c) => c.ties && c.ties.length && c.broad_since && !c.broad.some((t) => (c.terms || []).includes(t))), "a broad word is not also a term, and has ties and a date");
const plain = conflictFits({ terms: ["Sudan"] });
ok(plain("Sudan: ten killed in raid") && !plain("Beirut raid kills two"), "a conflict without broad words works as before");
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
