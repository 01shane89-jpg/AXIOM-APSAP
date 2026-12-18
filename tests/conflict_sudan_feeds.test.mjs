// Sudan war tab: the sources and matching rules added after the first Sudan SITREP (18 Dec 2026) found reports the tab missed.
// Checks the config (Radio Dabanga Arabic, Radio Tamazuj with its own Sudan-only terms, UN News Africa) and the matching
// (tools/conflict_lib.mjs conflictFits, itemLang) against real headlines from 17 Dec 2026: Sudan stories kept, South Sudan left out.
// Usage: node tests/conflict_sudan_feeds.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { conflictFits, itemLang } from "../tools/conflict_lib.mjs";

const cfg = JSON.parse(fs.readFileSync(new URL("../tools/conflicts.json", import.meta.url), "utf8"));
const sd = cfg.conflicts.find((c) => c.id === "sudan");
const feed = (id) => sd.feeds.find((f) => f.id === id);
for (const id of ["dabanga", "sudanwarmonitor", "dabanga-ar", "tamazuj", "un-africa"]) assert.ok(feed(id), "Sudan feed " + id);
assert.equal(feed("dabanga-ar").all, true);
assert.equal(feed("dabanga-ar").lang, "ar");
assert.ok(!feed("tamazuj").all, "Radio Tamazuj also covers South Sudan: never 'all'");
assert.ok(feed("tamazuj").terms && feed("tamazuj").terms.length, "Radio Tamazuj carries its own terms");

const fits = conflictFits(sd);
const T = feed("tamazuj").terms;
// Radio Tamazuj, 17 Dec 2026: Sudan items kept
for (const t of ["9 civilians killed, 5 injured in drone strike in West Kordofan's Ghubeish",
  "Death toll from Blue Nile landmine explosion rises to 16",
  "Nine killed in drone strikes in West Darfur"]) assert.ok(fits(t, false, T), "keep: " + t);
// Radio Tamazuj, South Sudan items left out (they name no Sudan place, or only "South Sudan")
for (const t of ["2 UN peacekeepers die in Juba road accident",
  "South Sudan rebel leader demands justice for 2013 Juba massacre victims",
  "Gunmen kill three in South Sudan's Jonglei"]) assert.ok(!fits(t, false, T), "leave out: " + t);
// Radio Dabanga Arabic ('all'): security reports kept, economy items left out by the security-word rule
assert.ok(fits("مقتل سبعة أشخاص في قصف بمسيرة على محلية ود بندا بغرب كردفان", true));
assert.ok(fits("هجوم بطائرة مسيّرة يستهدف معبر أديكونق بغرب دارفور", true));
assert.ok(!fits("استمرار انخفاض قيمة الجنيه السوداني.. ما الأسباب؟", true));
// the conflict's own terms now name the states where the 17 Dec reports happened
assert.ok(fits("Clashes in Roseires leave several dead", false));
assert.ok(fits("Displacement after attack near Gedaref", false));
// UN News Africa: Sudan kept, South Sudan left out
const U = feed("un-africa").terms;
assert.ok(fits("Sudan: UN chief alarmed as drone attacks kill civilians in Kordofan", false, U));
assert.ok(!fits("South Sudan: clashes in Upper Nile displace thousands", false, U));

// a feed declared English that posts an Arabic headline (Sudan War Monitor) is marked Arabic, so it is translated
assert.equal(itemLang("en", "سقوط قتلى واصابات في اشتباكات قبلية بين الهوسا ومكونات محلية في مدينة الروصيرص"), "ar");
assert.equal(itemLang("en", "SAF drone strikes kill 16 civilians in West Kordofan"), "en");
assert.equal(itemLang("en", "RSF: الدعم السريع يعلن السيطرة"), "ar");
assert.equal(itemLang("fr", "سقوط قتلى"), "fr");
assert.equal(itemLang("en", ""), "en");
console.log("conflict Sudan feeds ok");
