// Unit test for the tab Reports tagging (tools/view_reports_lib.mjs) and the shipped tools/view_reports.json (no network).
// Usage: node tests/view_reports.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { compileViews, viewsOf } from "../tools/view_reports_lib.mjs";

const V = compileViews({ views: [
  { id: "flood", topics: ["floods"], words: ["dam$", "inundat"], exclude: ["flood of tourists"] },
  { id: "border", words: ["border$"], by_country: { tw: ["PLA$"] } },
  { id: "Bad Id", words: ["x"] },
] });
assert.deepEqual(V.map((v) => v.id), ["flood", "border"]);                        // a bad id is skipped, not crashed on
assert.deepEqual(viewsOf(V, "Dam releases water", ["th"], []), ["flood"]);         // whole word
assert.deepEqual(viewsOf(V, "Dams overflow", ["th"], []), ["flood"]);              // plural allowed
assert.deepEqual(viewsOf(V, "Storm damage assessed", ["th"], []), []);             // "dam$" is not "damage"
assert.deepEqual(viewsOf(V, "Anything", ["th"], ["floods"]), ["flood"]);           // a data set of the tab
assert.deepEqual(viewsOf(V, "A flood of tourists inundates Phuket", ["th"], ["floods"]), []);   // exclude wins
assert.deepEqual(viewsOf(V, "PLA aircraft near Taiwan", ["tw"], []), ["border"]);  // a country's own extra words
assert.deepEqual(viewsOf(V, "PLA aircraft near Taiwan", ["th"], []), []);          // only for that country
assert.deepEqual(viewsOf(V, "Border reopens", ["th"], []), ["border"]);

// the shipped config: valid unique ids, known data sets, every tab has words, no tab the page never shows
const cfg = JSON.parse(fs.readFileSync(new URL("../tools/view_reports.json", import.meta.url), "utf8"));
const topics = new Set(JSON.parse(fs.readFileSync(new URL("../tools/topics.json", import.meta.url), "utf8")).topics.map((t) => t.id));
const TABS = new Set(["flood", "border", "insurgency", "crime", "scam", "aml", "weather", "infra", "transport", "safety", "health", "hazards", "crisis", "partners", "presence", "security",
  "maritime", "cyber", "sanctions", "protest", "politics", "migration"]);
const ids = cfg.views.map((v) => v.id);
assert.equal(new Set(ids).size, ids.length, "duplicate tab id");
for (const v of cfg.views) {
  assert.ok(TABS.has(v.id), "unknown tab id " + v.id);
  assert.ok((v.words || []).length, v.id + " has no words");
  for (const t of v.topics || []) assert.ok(topics.has(t), v.id + ": unknown data set " + t);
  for (const cc of Object.keys(v.by_country || {})) assert.match(cc, /^[a-z]{2,3}$/);
}
assert.equal(compileViews(cfg).length, ids.length);
// spot checks on the shipped words
const C = compileViews(cfg);
assert.ok(viewsOf(C, "Hospitality chain opens hotel", ["vn"], []).indexOf("health") < 0);
assert.ok(viewsOf(C, "Flash floods hit Hat Yai", ["th"], []).indexOf("flood") >= 0);
assert.ok(viewsOf(C, "Police bust meth lab", ["th"], []).indexOf("crime") >= 0);
assert.ok(viewsOf(C, "Ceasefire talks resume", ["th"], []).indexOf("safety") < 0);
// the topics split out of Security signals and the new Politics and society topics (layout audit, 2026-11-14)
const has = (t, cc, id) => viewsOf(C, t, [cc], []).indexOf(id) >= 0;
assert.ok(has("Pirates board tanker in Singapore Strait", "sg", "maritime") && !has("Pirates board tanker in Singapore Strait", "sg", "security"));
assert.ok(has("Ransomware attack hits hospital network", "th", "cyber"));
assert.ok(has("Internet shutdown ordered ahead of vote", "pk", "cyber"));
assert.ok(has("OFAC sanctions scam compound owners", "kh", "sanctions"));
assert.ok(has("Thousands of protesters clash with police", "th", "protest"));
assert.ok(!has("Israeli air strike kills five", "sy", "protest"), "an air strike is not a protest");
assert.ok(!has("Stocks rally on rate cut hopes", "th", "protest"), "a market rally is not a protest");
assert.ok(has("Parliament dissolved ahead of snap election", "th", "politics"));
assert.ok(has("Rohingya refugees land in Aceh", "id", "migration"));
// words that used to match other words (nightly run, 26 Dec 2026): a word is compared without its accents and from the start of a
// word only, so Vietnamese "lũ" (flood) matched Luxury, Lula and Luo, and most of every country's Flood tab was not about floods
const only = (id, cc, yes, no) => { for (const t of yes) assert.ok(has(t, cc, id), `${id} should hold: ${t}`); for (const t of no) assert.ok(!has(t, cc, id), `${id} should not hold: ${t}`); };
only("flood", "ke", ["Từ Hà Tĩnh đến Gia Lai chủ động ứng phó với mưa lớn, lũ quét và sạt lở đất", "Lũ bùn kinh hoàng tại Peru", "Hiến đất xây nhà tránh lũ", "Dam bursts above the town"],
  ["Luhya leaders endorse candidate", "Lula receives ministers", "Luxury speedboat unveiled", "Luigi Mangione appears in court", "Jeux de dames, saison 2"]);
only("safety", "vn", ["Vụ cháy ở Cần Thơ: 5 người chết", "Cháy lớn tại cây xăng", "Xe điện BYD bốc cháy"], ["Funds secured for Chaya Someswara temple"]);
only("health", "nl", ["Dịch bệnh lan rộng", "Phát hiện ổ dịch mới"], ["Supermarkt tijdelijk dicht", "Los dichos del alcalde"]);
only("weather", "cl", ["Rain and gales are coming", "Gale-force winds close the port", "Storms may bring hail, flooding", "All departments under warning of storms and hail"],
  ["El vestido de Diana de Gales se vende", "Galeries reopen", "Premier hails new stadium deal"]);
only("insurgency", "th", ["Rangers find weapons cache in Pattani", "Soldiers seize meth pills after firefight"], ["Firefighters rescue trapped man"]);
only("insurgency", "gb", [], ["Rangers win Scottish League Cup"]);
only("aml", "mx", ["Five held in hawala-hundi crackdown"], ["Vinicius: no van a conseguir hundirme", "Sheinbaum triples AMLO's initiatives"]);
only("aml", "th", ["AMLO freezes scam assets"], []);
only("border", "in", ["Grenades seized near LoC"], []);
only("border", "ro", [], ["O ceartă pentru un loc de parcare"]);
// nightly run, 1 Jan 2027: the Cyber tab listed machete killings ("hacked to death"), and the Power grid and infrastructure tab listed
// every cyber story, more than half of its reports over five days. A cyber story is there only when the headline names infrastructure.
only("cyber", "ph", ["Hackers stole source code of two AI models", "Parliament website hacked", "Hackers bring hospital to a standstill, patient dead"],
  ["Man hacked to death in Klang, two arrested", "Dad hacked dead over drug rehab plea", "2 dead in stabbing-hacking incident", "Cop stabbed thrice while responding to hacking incident"]);
assert.ok(!viewsOf(C, "Dad hacked dead over drug rehab plea", ["ph"], ["cyber"]).includes("cyber"), "also when the data set already took it");
const google = viewsOf(C, "Hacker stole code of two Gemini AI models", ["us"], ["cyber"]);
assert.ok(google.includes("cyber") && !google.includes("infra"));
const grid = viewsOf(C, "Cyber attack cuts power grid in two regions", ["ua"], ["cyber"]);
assert.ok(grid.includes("cyber") && grid.includes("infra"));
only("infra", "de", ["Iranian cyber attacks on energy networks feared", "Internet shutdown ordered ahead of vote"], ["University system hacked"]);
// nightly run, 2 Jan 2027: about a quarter of the Sanctions tab was ordinary penalties (drivers, judges, players), laws being signed
// ("sanciona") and Spanish "sin embargo" (however). "Sanction" and "embargo" count only beside a word that makes them international.
only("sanctions", "fr", ["Fico criticizes EU sanctions against Russia", "US Treasury sanctions 319 Iranian targets", "China urges US to lift Cuba embargo", "L’UE bannit le GNL russe, un embargo aux enjeux multiples",
    "L’Union européenne sanctionne Alice Uwase, directrice générale de l’Office rwandais des mines", "Yemen urges China to enforce arms embargo", "Sanctions risks: over 40 more companies liquidated in Kyrgyzstan", "Trump says he won't sign chip export control bill",
    "Britain sanctions FSB cyber unit over attacks on energy sector", "Gen. Cirillo ‘surprised’ by UK sanctions, seeks diplomatic remedy", "Au G20, Poutine affirme que les sanctions ont fragilisé l'industrie européenne"],
  ["4 policiers sanctionnés pour rançonnement", "77 drivers arrested over the weekend, 1,749 sanctioned", "Seven judges sanctioned for professional misconduct", "Lula sanciona lei que prevê aviso imediato em celulares",
    "Pequeños milagros: el fuego es chico; sin embargo, quema", "35% of education loans sanctioned under scheme", "Angry batsman injures spectator, Markram sanctioned"]);
only("aml", "bj", ["US sanctions Cuban state company", "Two held for laundering"], ["4 policiers sanctionnés pour rançonnement"]);
for (const v of cfg.views) for (const b of v.beside || []) assert.ok((b.words || []).length && (cfg.companions[b.with] || []).length, v.id + ": a beside entry names words and a companion list");
console.log("view_reports: ok");
