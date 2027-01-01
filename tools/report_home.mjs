// Is a report in a country's own outlet about that country? (country reports, tools/brief_lib.mjs)
// A national outlet carries world news too, and its feed files all of it under its own country. The brief refresh left a story out
// only when its headline NAMED another country, so "Eisenkot says it has formed a government" (Vísir, 6 Dec 2026, about Israel)
// became Iceland's own political news. Most such stories name a person, a people or a city, or nothing at all.
// reportHome(gz, cc, { title, url }) answers from the headline and the link, in this order:
//   "home"     the headline names the country, its people or one of its towns; or the outlet filed it in a home section
//   "foreign"  it names another country, its people or a large city found only there; or the outlet filed it in a world section
//   "unknown"  nothing says where it happened
// A country report keeps only "home": a line an analyst cannot tie to the country is worse than no line.
import { ccsInText, ccFromName, COUNTRIES } from "./geo_cc.mjs";
import { namesIn, stripDatelines } from "./gazetteer.mjs";
import { countryForms } from "./ai_lines.mjs";
import { SHORT } from "./wire_elsewhere.mjs";

// the outlets' own section names for world news and for home news, as they appear in the links of the feeds OSAP reads
const WORLD_SEC = new Set(("world world-news world-a nation-world rest-of-world international international-news internationalt internacional internacionales internazionale " +
  "mundo el-mundo monde mondo esteri erlent ausland buitenland udland utrikes ulkomaat maailma valismaa kulfold svijet svet svyat sviat swiat " +
  "zahranici zahranicie mezhdunarodni category-foreign-country stiri-externe pasaulis pasaulio_politika pasaule kosmos diethni dunya dunia mancanegara luar-negeri " +
  "the-gioi the_gioi mena middle-east middleeast arab-and-world west-asia globus balkans balkan se-asia neighbours americas america-latina am\u00e9rica-latina deplaneta foreign foreign-actors lajme-bota bota").split(" "));
const HOME_SEC = new Set(("national nacional nacionales nation local local-news nationnews home-news innlent indland inland inrikes kotimaa belfold binnenland domov hrvatska " +
  "pais el-pais ciudades judicial sucesos policiales policial cronaca comunitario comunidad uudised-eesti lietuva lietuvosdiena eesti latvija slovenija bih makedonija " +
  "espana france uk-news australia-news nz-news irish-news tasmania ellada greece kipros turkiye gundem norge suomi schweiz nasional wilayah berita-nasional nacionalno kronika crna-kronika main-stories governance").split(" "));
const slug = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");


// peoples' names by country: the page's demonyms (ai_lines, wire_elsewhere)
const PEOPLE = [];
for (const { name, re } of countryForms()) { const id = ccFromName(name); if (id) PEOPLE.push([id, new RegExp("(?<![\\p{L}])(?:" + re + ")s?(?![\\p{L}])", "u")]); }
// names of people and powers that stand for one country in a headline wherever it runs
const POWERS = [["us", /\b(Trump|Rubio|Hegseth|Pentagon|FBI|NASA)\b/], ["ru", /\b(Putin|Lavrov|Kremlin|Moscow)\b/], ["ua", /\b(Zelensky+y?|Zelenskiy|Kiev|Kyiv|Crimea)\b/],
  ["il", /\b(Netanyahu|Eisenkot|IDF|Tel Aviv)\b/], ["ps", /\b(Hamas|Gazans?|West Bank)\b/], ["lb", /\bHezbollah\b/], ["ye", /\bHouthis?\b/], ["rs", /\bBelgrade\b/], ["ir", /\bIRGC\b/], ["af", /\bTaliban\b/]];
// waters that are news for the countries on them, whoever carries the story
const SHORES = { om: /Strait of Hormuz/i, ir: /Strait of Hormuz/i, ae: /Strait of Hormuz/i };
// offices a national outlet names without a country only when they are its own ("Finance Minister announces", "High Court blocks");
// an office followed by a person's name is not enough ("Prime Minister Magyar"), and neither is a bare "government" or "police"
const OFFICE = /\b(?:(?:the )?Minist(?:ry|er) of|[A-Z]\p{L}+ Ministry|[A-Z]\p{L}+ Minister(?![\p{L}]| \p{Lu})|National Assembly|Parliament|High Court|Supreme Court|Chief Justice|Central Bank|Coast Guard|Police Commissioner|Chamber of Deputies|Gov[\u2019']t|DPP)(?![\p{L}])/u;
// a country's people by the start of its name ("Icelandic", "Liechtensteiner"), where no other country's name starts the same
const STEM = {};
for (const c of COUNTRIES) { const s = slug(c.name).slice(0, 6); if (s.length === 6 && !s.includes("-")) (STEM[s] = STEM[s] || []).push(c.id); }
const stemOf = (cc) => { const s = Object.keys(STEM).find((k) => STEM[k].includes(cc)); return s && s !== "georgi" && STEM[s].length === 1 ? new RegExp("(?<![\\p{L}])" + s, "iu") : null; };

export function section(url, cc) {
  let segs; try { segs = decodeURIComponent(new URL(url).pathname).toLowerCase().split("/").slice(1); } catch (e) { return ""; }
  segs = segs.slice(0, -1);   // the last part is the story's own name, not a section
  const c = COUNTRIES.find((x) => x.id === cc), own = c ? slug(c.name) : "";
  if (own && segs.some((s) => slug(s) === own || slug(s) === own + "-news")) return "home";
  if (segs.some((s) => WORLD_SEC.has(s))) return "world";
  if (segs.some((s) => HOME_SEC.has(s))) return "home";
  // another country's own section ("/spain/", "/india/")
  if (segs.some((s) => { const id = s.length > 3 && ccFromName(s.replace(/-/g, " ")); return id && id !== cc; })) return "world";
  return "";
}

// Names that tie a headline to one country: capitalized words of the briefs' researched background (leaders, parties, agencies, places)
// that at most two countries' backgrounds use, and none in lower case ("Rabuka", "Casimir", "Wazalendo", "YPF"). Returns cc -> Set.
export function homeNames(briefs) {
  const by = new Map(), low = new Set(), out = {};
  for (const b of briefs) {
    const P = b.pmesii || {}, own = new Set();
    const text = [b.summary, ...Object.values(P).map((p) => p && p.text), ...((b.threat && b.threat.categories) || []).map((c) => (c.prev || c).reason)].join(" ");
    for (const [w] of text.matchAll(/\p{L}[\p{L}\u2019'-]*/gu)) { if (/^\p{Ll}/u.test(w)) low.add(w); else if (w.length >= 5 || (w.length >= 3 && w === w.toUpperCase())) own.add(w); }
    for (const w of own) by.set(w, [...(by.get(w) || []), b.cc]);
    out[b.cc] = new Set();
  }
  for (const [w, ccs] of by) if (ccs.length <= 2 && !low.has(w.toLowerCase())) for (const cc of ccs) out[cc].add(w);
  return out;
}

export function reportHome(gz, cc, r, names) {
  const text = stripDatelines(String((r && r.title) || "")), same = (x) => x === cc || (cc === "oki" && x === "jp");
  const named = ccsInText(text, true), people = [...PEOPLE, ...SHORT].filter(([, re]) => re.test(text)).map(([x]) => x);
  const st = stemOf(cc);
  if (POWERS.some(([x, re]) => same(x) && re.test(text))) return "home";
  if (named.some(same) || people.some(same) || (st && st.test(text)) || (SHORES[cc] && SHORES[cc].test(text))) return "home";
  const sec = section(r && r.url, cc);
  const others = named.filter((x) => !same(x));
  if (sec !== "world" && gz && namesIn(gz, text, cc === "oki" ? ["oki"] : [cc]).towns.some((t) => !t.amb)) return "home";
  if (sec !== "world" && !others.length && gz && namesIn(gz, text, [cc]).regs.length) return "home";
  if (others.length || sec === "world") return "foreign";
  if (POWERS.some(([x, re]) => !same(x) && re.test(text))) return "foreign";
  if (sec === "home") return "home";
  if (people.length) return "foreign";
  if (gz) {
    const ids = COUNTRIES.map((x) => x.id).filter((x) => !same(x) && gz[x]);
    if (namesIn(gz, text, ids).towns.some((t) => !t.amb && (t.cap || t.pop >= 750000))) return "foreign";
  }
  if (names && (text.match(/\p{L}[\p{L}\u2019'-]*/gu) || []).some((w) => names.has(w))) return "home";
  return OFFICE.test(text) ? "home" : "unknown";
}
