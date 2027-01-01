// Sudan war tab: the sources and matching rules added after the first Sudan SITREP (18 Dec 2026) found reports the tab missed.
// Checks the config (Radio Dabanga Arabic, Radio Tamazuj with its own Sudan-only terms, UN News Africa) and the matching
// (tools/conflict_lib.mjs conflictFits, itemLang) against real headlines from 17 Dec 2026: Sudan stories kept, South Sudan left out.
// Usage: node tests/conflict_sudan_feeds.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { conflictFits, storedFits, itemLang, mergeReport } from "../tools/conflict_lib.mjs";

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
// 19 Dec 2026 SITREP: reports the tab still missed
// Radio Tamazuj writes "Rosseires" and names the Nuba Mountains without a state
assert.ok(fits("Hausa, Kenana clashes leave one dead in northern Rosseires", false, T));
assert.ok(fits("Fire destroys homes in Nuba Mountains Amdalo camp after attack", false, T));
// displacement in Arabic counts as a security report, like "displaced" in English
assert.ok(fits("نزوح 225 شخصا من مدينة القضارف بشرق السودان", true));
// an outlet's own copy of a report is kept over a search copy of the same link (the sold version strips search copies)
{
  const link = "https://www.dabangasudan.org/ar/all-news/article/yarda";
  const own = { title: "القوات المسلحة تعلن صد هجوم على منطقة ياردا بالنيل الأزرق", link, feed: "dabanga-ar", via: "RSS", lang: "ar" };
  const bing = { title: own.title, link, feed: "bing-ar-2", via: "search", nc: true, lang: "ar" };
  let held = mergeReport(undefined, own, "S1");
  held = mergeReport(held, bing, "S1");
  assert.equal(held.feed, "dabanga-ar"); assert.ok(!held.nc);
  // a search copy held from an earlier run is replaced by the outlet's own copy, with no nc left on it
  const fromSearch = mergeReport(undefined, bing, "S0");
  const fixed = mergeReport(fromSearch, own, "S1");
  assert.equal(fixed.feed, "dabanga-ar"); assert.equal(fixed.via, "RSS"); assert.ok(!("nc" in fixed)); assert.equal(fixed.first_seen, "S0");
  // two copies from the outlet's own feeds merge as before
  const again = mergeReport(held, { ...own, title_en: "Army says it repelled an attack on Yarda" }, "S2");
  assert.equal(again.title_en, "Army says it repelled an attack on Yarda"); assert.equal(again.first_seen, "S1");
}
// 20 Dec 2026 SITREP: Sudan reports in other countries' news rows (news_extra), read with the stricter terms only
{
  const NX = sd.news_extra;
  assert.ok(NX && NX.countries.includes("tr") && NX.countries.includes("sa") && NX.countries.includes("eg"), "news_extra countries");
  for (const cc of sd.countries) assert.ok(!NX.countries.includes(cc), "no country twice: " + cc);
  // kept: real 19 Dec rows (Anadolu tr, Asharq Al-Awsat sa, Al Watan sa, SANA sy, Mada Masr eg)
  for (const t of ["Over 5,000 displaced people in Sudan's Blue Nile need urgent aid: Doctors group",
    "حاكم دارفور يربط الهدنة الإنسانية بانسحاب «الدعم السريع» Darfur governor links humanitarian truce to RSF withdrawal",
    "السودان يصد هجوما ويستنفر على حدود إثيوبيا",
    "شبكة أطباء السودان تحذر من تدهور أوضاع أكثر من 5600 نازح في النيل الأزرق",
    "Cabinet reshuffle turns into Juba deal reckoning; Ethiopia-side buildup gives way to RSF drone strikes on Gadarif"]) assert.ok(fits(t, false, NX.terms), "keep: " + t);
  // left out: South Sudan, Reporters Without Borders (RSF), and Sudan news with no security word
  for (const t of ["New rebel group in South Sudan challenges elections and calls for revolt",
    "DRC: RSF denounces suspension of TV5MONDE for 78 days and demands the lifting of sanction",
    "Due to the war, Sudan is asking FIFA for an exceptional qualification period for World Cup 2030."]) assert.ok(!fits(t, false, NX.terms), "leave out: " + t);
}
// 22 Dec 2026 SITREP: the Kassala gold mine collapse (an accident) entered the war tab seven times, with 30 to 43 dead
for (const t of ["35 miners killed, 9 injured in mine collapse in eastern Sudan", "Sudan: 35 miners killed in Kassala shaft collapse",
  "43 قتيلاً في انهيار منجم للذهب في السودان"]) assert.ok(!fits(t, true), "an accident, not the war: " + t);
assert.ok(fits("Drone strike causes gold mine collapse in South Darfur, 12 killed", true), "a strike on a mine is the war");
assert.ok(fits("Airstrikes kill 15 civilians in South Darfur localities, gold mines", true));
// 29 Dec 2026 SITREP: South Sudan news entered through the South Sudan news rows ("Sudan" inside "South Sudan"), and an Algerian story
// through طويلة ("long", as in "long experience"), which is also the North Darfur town Tawila
for (const t of ["EDITORIAL: South Sudan needs unified forces to end road ambushes, attacks", "Two UN peacekeepers killed in South Sudan road crash",
  "Soudan du Sud: rester dans des camps, le dilemme des déplacés de Malakal South Sudan: displaced people from Malakal",
  "مقتل ثلاثة في هجوم مسلح في جنوب السودان"]) assert.ok(!fits(t, false), "South Sudan, not this war: " + t);
for (const t of ["Sudan accuses South Sudan fighters of joining RSF attack", "South Sudan mercenaries killed in Kordofan drone strike", "الجيش السوداني يتصدى لهجوم",
  "Drone strike hits Sudanese border post", "Fighting at Gallabat crossing"]) assert.ok(fits(t, false), "keep: " + t);
assert.ok(!fits("تحرير الرعايا الصينيين من قبل الجزائر.. نجاح يعكس خبرة طويلة في مكافحة الإرهاب", false, sd.news_extra.terms), "طويلة here means long");
assert.ok(fits("هجوم بمسيرة على مخيم طويلة", false, sd.news_extra.terms));
assert.ok(fits("قصف على معبر القلابات", false, sd.news_extra.terms));
// 31 Dec 2026 SITREP: the reports stored before those terms were narrowed are read again by headline. Real stored rows.
{
  const still = storedFits(sd), old = "2026-12-22 09:27Z", at = (feed, title, title_en, first_seen = old) => still({ feed, title, title_en, first_seen });
  assert.ok(sd.terms_since, "sudan has terms_since");
  for (const t of ["EDITORIAL: South Sudan needs unified forces to end road ambushes", "Two UN peacekeepers killed in South Sudan road crash",
    "Nine killed, six wounded in fresh attacks in South Sudan’s Ruweng", "Tonj East commissioner calls for forceful disarmament after clashes kill 26"]) assert.ok(!at("news:ss", t), "stored, now left out: " + t);
  assert.ok(!at("news:sd", "UN’s Lacroix stresses ceasefire, inclusive political dialogue in South Sudan"));
  assert.ok(!at("news:dz", "تحرير الرعايا الصينيين من قبل الجزائر.. نجاح يعكس خبرة طويلة في مكافحة الإرهاب"), "طويلة here means long");
  assert.ok(!at("news:tr", "35 miners killed, 9 injured in mine collapse in eastern Sudan"), "the exclude rule holds for stored reports");
  // kept: the summary gave the security word, or the feed is all about the war, or the outlet's own terms name the place
  assert.ok(at("tamazuj", "Suffering Damazin IDPs appeal for urgent humanitarian assistance"));
  assert.ok(at("tamazuj", "France’s Macron urges end to Sudan war after talks with Ethiopia’s Abiy"));
  assert.ok(at("dabanga", "South Darfur camp residents warn of worsening hunger") && at("sudanwarmonitor", "Worrying deterioration of the security situation"));
  assert.ok(at("news:sa", "مقتل 13 مدنياً بينهم 4 أطفال في قصف بمسيّرة لملعب كرة قدم في نيالا"), "Nyala is in the regional outlets' terms");
  assert.ok(at("news:ss", "Sudan accuses South Sudan fighters of joining RSF attack"));
  assert.ok(at("news:ss", "Two UN peacekeepers killed in South Sudan road crash", undefined, "2026-12-30 08:00Z"), "a later report was read by the current rule, with its summary");
  // a conflict with neither date keeps everything; the older "broad" rule still works
  assert.ok(storedFits({ terms: ["Sudan"] })({ title: "Beirut raid kills two", first_seen: old }));
  const lb = JSON.parse(fs.readFileSync("tools/conflicts.json", "utf8")).conflicts.find((c) => c.id === "israel-lebanon"), lbs = storedFits(lb);
  assert.ok(!lbs({ title: "Six years after Beirut port blast, Lebanon issues long-awaited indictment", first_seen: "2026-12-23 10:00Z" }));
  assert.ok(lbs({ title: "Strike on Beirut kills three", first_seen: "2026-12-23 10:00Z" }));
}
console.log("conflict Sudan feeds ok");
