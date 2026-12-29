// Unit test for tools/capital_pin.mjs: a news pin on the capital that only the summary named goes, one the headline supports stays.
// Run from the repo root: node tests/capital_pin.test.mjs
import { weakCapitalPin, dropWeakCapitalPin } from "../tools/capital_pin.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const CAPS = { ke: ["Nairobi", -1.2864, 36.8172, "Q3870"], ph: ["Manila", 14.5958, 120.9772, "Q1461"], fr: ["Paris", 48.8567, 2.3522, "Q90"] };
const pin = (n, la, lo, p = "approx") => ({ n, la, lo, p });
const nbo = pin("Nairobi", -1.28333, 36.81667), en = (title, geo, more) => ({ title, lang: "en", geo, ...more });
const weak = (cc, i) => weakCapitalPin(cc, i, CAPS);
// planted cases that must lose the pin
ok(weak("ke", en("Treasury plans new borrowing for next year", nbo)), "a national story whose headline names no city loses the pin");
ok(weak("ke", en("Ten killed in blast in Somalia", nbo)), "an incident whose headline names another country loses the pin");
ok(weak("ph", { title: "Pamahalaan naghahanda", title_en: "Government prepares for New Year", lang: "tl", geo: pin("Manila", 14.6, 120.98) }), "a translated national headline loses the pin");
// planted cases that must keep it
ok(!weak("ke", en("Nairobi residents face water rationing", nbo)), "the headline names the capital: kept");
ok(!weak("ke", en("Two arrested after armed robbery", nbo)), "an on-the-spot event with no other country: kept");
ok(!weak("fr", { title: "À Paris, une journée ordinaire", title_en: "An ordinary day in the city", lang: "fr", geo: pin("Paris", 48.85, 2.35) }), "the original headline names the capital: kept");
ok(!weak("ke", en("Farmers wait for rain", pin("Kisumu", -0.1, 34.75))), "a pin on another town: kept");
ok(!weak("ke", en("New market opens", pin("Ruiru", -1.146, 36.961))), "a suburb with its own name: kept");
ok(!weak("ke", en("Treasury plans borrowing", pin("Nairobi", -1.28, 36.82, "province"))), "a region pin is not this rule's: kept");
ok(!weak("ph", { title: "Pamahalaan naghahanda", lang: "tl", geo: pin("Manila", 14.6, 120.98) }), "a headline not yet in English: kept");
ok(!weak("zz", en("Treasury plans borrowing", nbo)), "a country with no capital on the list: kept");
ok(!weak("ke", en("Treasury plans borrowing", null)), "an item with no pin is left as it is");
// the change itself, and the real capital list
const i = dropWeakCapitalPin("ke", en("Treasury plans new borrowing for next year", { ...nbo }));
ok(i.geo === null && i.title === "Treasury plans new borrowing for next year", "only the pin goes, with the capital list the job reads; the story stays");
if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("capital pins ok");
