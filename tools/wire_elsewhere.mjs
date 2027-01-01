// A national outlet that also runs world wire copy (Antigua.news: the Fed, Kyiv, Indonesia's vice president beside its own budget
// news, all filed under Antigua by its feed; 12 Dec 2026 brief: Antigua's "Reporting level" ran about 2x from these). A feed marked
// "wire" in tools/news_feeds.json keeps an item under its own country unless the item is about somewhere else: it names another
// country (its name, a demonym or US/UK) or a town in one, and names neither its own country nor a place in it. An item that
// names no place at all stays, so local news that says only "Government" or "Police" is not lost.
import { ccsInText, COUNTRIES } from "./geo_cc.mjs";
import { namesIn, stripDatelines } from "./gazetteer.mjs";

// short forms and demonyms ccsInText does not read (case as written: "US" and "UK" in capitals only)
export const SHORT = [["us", /\b(US|U\.S\.|USA|Washington|White House|Wall Street|Fed)\b(?!\$)/], ["gb", /\b(UK|U\.K\.|British|Britain|London)\b/],
  ["ua", /\bUkrain(e|ian|ians)\b/], ["ru", /\bRussian?s?\b/], ["cn", /\bChinese\b/], ["il", /\bIsraeli?s?\b/], ["ir", /\bIranian?s?\b/],
  ["jp", /\bJapanese\b/], ["fr", /\b(French|Guadeloupe|Martinique|Paris)\b/], ["de", /\bGerman(s|y)?\b/], ["ch", /\bSwiss\b/], ["au", /\b(Australian?s?|Albanese)\b/], ["sa", /\bSaudi\b/],
  ["ph", /\bPhilippines?|Filipinos?\b/], ["es", /\bSpanish\b/], ["za", /\bCape Town\b/],
  // neighbours by short name, island or people, which Caribbean outlets use more than the full country name
  ["tt", /\b(Trinidad|Tobago|Trinidadians?)\b/], ["vc", /\b(St\.? Vincent|Vincentians?|Bequia)\b/], ["kn", /\b(St\.? Kitts|Nevis|Kittitians?|Nevisians?)\b/],
  ["lc", /\b(St\.? Lucia|Saint Lucia|St\.? Lucians?)\b/], ["jm", /\bJamaicans?\b/], ["gy", /\bGuyanese\b/], ["bb", /\bBajans?|Barbadians?\b/],
  ["ht", /\bHaitians?\b/], ["cu", /\b(Cubans?|Havana)\b/], ["us", /\b(Puerto Ric(o|ans?)|St\.? Croix|St\.? Thomas|USVI|Miami|New York|Florida|Brooklyn|California|Texas)\b/],
  ["gb", /\b(England|English|Scotland|Wales|Cayman|Anguilla|Montserrat|Turks and Caicos|British Virgin)\b/], ["nl", /\b(Dutch|Aruba|Cura[cç]ao|Sint Maarten|Bonaire)\b/]];
// the country's own markers beyond its name: its towns too small for the gazetteer, its short form, its prime minister and
// governor-general by name (checked 12 Dec 2026), so "A&B continues talks with Washington" or "Browne confirms Christmas ham and
// turkey" stay home
const OWN = { ag: /(\b(Antigua|Antiguans?|Barbudans?|Barbuda|St\.? John['’]?s|V\.?\s?C\.? Bird|Jolly Harbour|English Harbour|Codrington|Five Islands|Gaston Browne|Browne|Sir Rodney)\b|\bA&B\b)/i };

/** the country an item from a wire-carrying national feed is really about, or null to keep it under its own country cc.
 *  gz: loadGazetteer() result (optional: without it only names count). text: headline and summary, English where translated. */
export function wireElsewhere(gz, cc, text) {
  text = stripDatelines(String(text || ""));
  if (!text) return null;
  const c = COUNTRIES.find((x) => x.id === cc), own = OWN[cc] || (c ? new RegExp("\\b" + c.name.replace(/\s*\(.*\)$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null);
  if (own && own.test(text)) return null;
  if (ccsInText(text, true).includes(cc)) return null;
  if (gz && namesIn(gz, text, [cc]).towns.length) return null;
  const other = ccsInText(text, true).filter((x) => x !== cc);
  if (other.length) return other[0];
  for (const [x, re] of SHORT) if (x !== cc && re.test(text)) return x;
  if (gz) {
    const ids = COUNTRIES.map((x) => x.id).filter((x) => x !== cc && gz[x]);
    // a town of 15,000 people or more whose name is found in one country only ("Milwaukee", "Kyiv")
    const t = namesIn(gz, text, ids).towns.filter((p) => !p.amb).sort((a, b) => a.at - b.at)[0];
    if (t) return t.cc;
  }
  return null;
}
