// Builds the entity catalogue (data/entities/catalogue.json, schema osap-entity-catalogue/1): the one record for each entity that
// a full report's "Named in this report" list, the hourly report index (tools/refresh_entities.mjs), its day bars and its map
// all point at by id. Run by hand: node tools/build_entities.mjs   (then read the diff; nothing here is automatic)
//
// Source: Wikidata (CC0), current countries, straits and seas, large cities, armed groups, armed forces, intelligence agencies,
// intergovernmental organisations, arms makers, military aircraft and missiles, and people ONLY by the public office they hold
// now (head of state or government, foreign or defence minister). No private people: tests/entity_reports.test.mjs refuses any
// other kind of person. Each record keeps its Wikidata id and the day it was read.
//
// Names are checked against OSAP's own headlines (data/live/news-index) before they are kept, because a wrong name silently
// links unrelated reports:
//   - a name two entities claim is dropped from both, unless it is the main name of exactly one of them
//   - a name that is also an ordinary word (seen in lower case in the headlines) is dropped
//   - a family name alone is kept only when at least 90% of the first names seen before it are that person's
//     (or it is hand-kept in tools/entities_extra.json, with the words beside it that mean somebody else)
//   - an ambiguous name counts only in a report filed under its own country (Jordan, Georgia, "Congress"): tools/entities_extra.json
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
const L = createRequire(import.meta.url)("../assets/osap-entity-lib.js");

const OUT = "data/entities/catalogue.json", DIR = "data/live/news-index";
const LANGS = ["ar", "fa", "ru", "uk", "zh", "ja", "ko", "he", "th", "hi", "my", "vi", "es", "fr", "pt", "de", "tr", "id"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CACHE = process.env.ENT_CACHE || "";   // a folder: answers already read in this session are used again
async function sparql(q) {
  const f = CACHE && CACHE + "/" + createHash("sha1").update(q).digest("hex") + ".json";
  if (f && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  const rows = await ask(q);
  if (f) { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(f, JSON.stringify(rows)); }
  return rows;
}
async function ask(q) {
  for (let i = 0; ; i++) {
    const r = await fetch("https://query.wikidata.org/sparql", { method: "POST", signal: AbortSignal.timeout(65000),
      headers: { "user-agent": "entity-catalogue-builder/1.0", accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" }, body: "query=" + encodeURIComponent(q) }).catch((e) => ({ ok: false, status: e.message }));
    if (r.ok) { const j = await r.json().catch(() => null); if (j) return j.results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value.replace("http://www.wikidata.org/entity/", "")]))); }
    if (i >= 2) throw new Error("Wikidata: " + r.status);
    await sleep(2000 * (i + 1));
  }
}
const live = "FILTER NOT EXISTS { ?i wdt:P576 ?x }";
// a class and its direct subclasses; the sitelink count (how many Wikipedias have a page) keeps to widely known entities
const cls = (qs, links, more = live) => `SELECT DISTINCT ?i ?cc WHERE { hint:Query hint:optimizer "None" . VALUES ?c { ${qs.map((q) => "wd:" + q).join(" ")} } ?k wdt:P279? ?c . ?i wdt:P31 ?k . ?i wikibase:sitelinks ?s . FILTER(?s >= ${links}) ${more} OPTIONAL { ?i wdt:P17 ?co . ?co wdt:P297 ?cc } }`;
// kind, group shown, query. The first query that returns an entity decides its kind.
const Q = [
  ["place", "Country", `SELECT DISTINCT ?i ?cc WHERE { { ?i wdt:P31 wd:Q3624078 } UNION { VALUES ?i { wd:Q865 wd:Q219060 wd:Q1246 } } ?i wdt:P297 ?cc . ${live} }`],
  ["place", "Sea, strait or gulf", cls(["Q37901", "Q165", "Q39594", "Q12284"], 25, "")],
  ["place", "Disputed area", cls(["Q15239622"], 25)],
  ["place", "City", cls(["Q515", "Q1549591"], 60, "?i wdt:P1082 ?p . FILTER(?p > 1000000)")],
  ["place", "City", `SELECT DISTINCT ?i ?cc WHERE { ?k wdt:P31 wd:Q3624078 ; wdt:P36 ?i ; wdt:P297 ?cc }`],
  ["org", "Intelligence or security agency", cls(["Q47913", "Q35535"], 14)],
  ["org", "International organization", cls(["Q245065", "Q484652"], 30)],
  ["org", "Company", `SELECT DISTINCT ?i ?cc WHERE { ?i wdt:P452 ?ind . VALUES ?ind { wd:Q392933 wd:Q3477363 wd:Q2920921 wd:Q880739 } ?i wikibase:sitelinks ?s . FILTER(?s >= 10) ${live} OPTIONAL { ?i wdt:P17/wdt:P297 ?cc } }`],
  ["aircraft", "Aircraft or weapon", cls(["Q15056993", "Q15056995", "Q15061018", "Q216916", "Q127134"], 22, "?i wdt:P176|wdt:P495 ?m .")],
  ["armed", "Armed force or group", cls(["Q17149090", "Q17127659", "Q1059324", "Q1392538"], 12)],
  ["armed", "Armed force or group", cls(["Q772547", "Q4508", "Q37726", "Q61883"], 14)],
  ["person", "Head of state", `SELECT DISTINCT ?i ?cc ?office WHERE { hint:Query hint:optimizer "None" . ?k wdt:P31 wd:Q3624078 . ?k wdt:P35 ?i . ?k wdt:P297 ?cc . BIND("Head of state" AS ?office) FILTER NOT EXISTS { ?i wdt:P570 ?d } }`],
  ["person", "Head of government", `SELECT DISTINCT ?i ?cc ?office WHERE { hint:Query hint:optimizer "None" . ?k wdt:P31 wd:Q3624078 . ?k wdt:P6 ?i . ?k wdt:P297 ?cc . BIND("Head of government" AS ?office) FILTER NOT EXISTS { ?i wdt:P570 ?d } }`],
  // in office: a start date since 2018, no end date
  ["person", "Minister", `SELECT DISTINCT ?i ?cc ?office WHERE { hint:Query hint:optimizer "None" . VALUES (?mp ?office) { (wd:Q7330070 "Foreign minister") (wd:Q1402561 "Defense minister") (wd:Q25991400 "Defense minister") } ?pos wdt:P279 ?mp . ?pos wdt:P1001 ?k . ?k wdt:P297 ?cc . ?st ps:P39 ?pos . ?st pq:P580 ?from . FILTER(?from > "2018-01-01T00:00:00Z"^^xsd:dateTime) FILTER NOT EXISTS { ?st pq:P582 ?end } ?i p:P39 ?st . FILTER NOT EXISTS { ?i wdt:P570 ?d } }`],
];
const by = new Map();
const got = [];
for (let i = 0; i < Q.length; i += 4) got.push(...await Promise.all(Q.slice(i, i + 4).map(([, g, q]) => sparql(q).catch((e) => { throw new Error(g + ": " + e.message); }))));
for (const [n0, [kind, group]] of Q.entries()) {
  const rows = got[n0]; let n = 0;
  for (const r of rows) {
    if (!/^Q\d+$/.test(r.i)) continue;
    const e = by.get(r.i) || (n++, { q: r.i, kind, group, cc: [], office: r.office || "" });
    if (r.cc && e.cc.length < 3 && !e.cc.includes(r.cc.toLowerCase())) e.cc.push(r.cc.toLowerCase());
    by.set(r.i, e);
  }
  console.log(group + ": " + rows.length + " rows, " + n + " new");
}
// entities the class lists miss, by the title of their English Wikipedia article (tools/entities_extra.json: hand-kept)
const EXTRA = JSON.parse(fs.readFileSync("tools/entities_extra.json", "utf8"));
const titles = EXTRA.add.flatMap((g) => g.titles.map((t) => [t, g]));
for (let i = 0; i < titles.length; i += 60) {
  const part = titles.slice(i, i + 60);
  for (const r of await sparql(`SELECT ?i ?t WHERE { VALUES ?t { ${part.map(([t]) => JSON.stringify(t) + "@en").join(" ")} } ?a schema:name ?t ; schema:isPartOf <https://en.wikipedia.org/> ; schema:about ?i }`)) {
    const g = part.find(([t]) => t === r.t)[1];
    by.set(r.i, { ...(by.get(r.i) || { q: r.i, cc: [], office: "" }), kind: g.kind, group: g.group, keep: true, ...(g.cc ? { cc: g.cc } : {}) });
  }
}
// names: the English Wikipedia title is the main name (a Wikidata label can be vandalised for hours: "... is dead" on 21 Dec 2026)
const ids = [...by.keys()], batches = [];
for (let i = 0; i < ids.length; i += 150) batches.push(ids.slice(i, i + 150));
const readNames = async (b) => {
  for (const r of await sparql(`SELECT ?i ?l ?t (LANG(?l) AS ?g) WHERE { VALUES ?i { ${b.map((q) => "wd:" + q).join(" ")} } { ?i rdfs:label ?l . BIND("l" AS ?t) FILTER(LANG(?l) IN ("en",${LANGS.map((g) => '"' + g + '"').join(",")})) } UNION { ?i skos:altLabel ?l . BIND("a" AS ?t) FILTER(LANG(?l)="en") } UNION { ?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?l . BIND("w" AS ?t) } }`)) {
    const e = by.get(r.i); if (!e) continue;
    if (r.t === "w") e.name = r.l.replace(/\s*\([^)]*\)$/, "").replace(/,.*$/, "").trim();
    else if (r.t === "l" && r.g !== "en") (e.lang = e.lang || new Set()).add(r.l); else if (e.kind !== "person" && e.kind !== "place") (e.alt = e.alt || new Set()).add(r.l);
  }
};
for (let i = 0; i < batches.length; i += 3) await Promise.all(batches.slice(i, i + 3).map(readNames));

// ---------- the names, checked against OSAP's own headlines ----------
const rows = [];
for (const f of fs.readdirSync(DIR).sort()) { const t = fs.readFileSync(DIR + "/" + f, "utf8"); for (const r of JSON.parse(t.slice(t.indexOf("]=") + 2).trim().replace(/;$/, ""))) rows.push(r); }
const lower = new Map(), upper = new Map(), before = new Map();
for (const r of rows) {
  const W = L.words(r[2]).map((x) => x.w);
  W.forEach((w, i) => {
    if (/^\p{Ll}/u.test(w)) lower.set(w, (lower.get(w) || 0) + 1); else upper.set(w, (upper.get(w) || 0) + 1);
    if (i && /^\p{Lu}\p{Ll}/u.test(w) && /^\p{Lu}\p{Ll}/u.test(W[i - 1])) { const m = before.get(w) || before.set(w, new Map()).get(w); m.set(W[i - 1], (m.get(W[i - 1]) || 0) + 1); }
  });
}
// an ordinary word: written in lower case at least a tenth as often as with a capital
const common = (w) => { const l = lower.get(w.toLowerCase()) || 0; return l > 2 && l * 10 >= (upper.get(w) || 0); };
const latin = (n) => !L.SOLID.test(n) && /^[\p{Script=Latin}\p{N}\p{M}\s.'’&/\-–()]+$/u.test(n);
const GENERIC = /^(the |an? |history of|list of)|^(army|navy|air force|police|national (police|guard|army)|armed forces|ministry of [a-z]+( [a-z]+)?|intelligence service|secret service|coast guard|special forces|national (security|intelligence) (service|agency)|state security.*|military|marines|royal (navy|air force|marines))$/i;
function keepName(e, n, main) {
  if (!n || n.length > 70 || /[,;:"()]/.test(n) || EXTRA.drop.includes(n)) return false;
  // code names of aircraft are first names and ordinary words (George, Jill, Gnat): a type needs its number, or a hand-kept name
  if (e.kind === "aircraft" && (!/\d/.test(n) || /^(Type|Model|Mark|Mk|Project) \S+$|^\p{L}{1,2}\d{2,3}$|^\p{L}{1,3}[- ]\d$/iu.test(n))) return false;
  // a phrase that opens on a small word is a piece of a sentence ("en Corée du Sud")
  if (/^(en|de|du|des|la|le|les|el|los|the|of|in|von|die|der|das|di|da|do|na|no|em|au|aux|в|на|у) /.test(n)) return false;
  // a cased script writes a name with a capital; a one-word translation of a longer place name is usually another place or person
  if (/^[\p{Script=Cyrillic}\s\-'’]+$/u.test(n) && !/^\p{Lu}/u.test(n)) return false;
  if (!main && e.kind === "place" && /[\s-]/.test(e.name) && !/[\s-]/.test(n) && !L.SOLID.test(n) && e.group !== "Country") return false;
  if (!latin(n)) return L.SOLID.test(n) ? n.length >= (/[\u0e00-\u0e7f\u1000-\u109f]/.test(n) ? 4 : 2) : n.length >= 4;
  if (GENERIC.test(n) && !EXTRA.keep.includes(n)) return false;
  if (EXTRA.keep.includes(n)) return true;
  const ws = L.words(n).map((x) => x.w); if (!ws.length || !/\p{Lu}/u.test(n)) return false;
  if (!main && /^[A-Z]{2,4}$/.test(n)) return false;   // short initials belong to many bodies (CSIS, BSEC): only the hand-kept ones
  if (n.replace(/[^\p{L}\p{N}]/gu, "").length < 4) return main && !common(n) && n.length > 2;   // initials of 2 or 3 letters are never unique enough on their own
  if (ws.length === 1 && common(ws[0])) return false;
  // "Porto" is not the Gulf of Porto, "Europa" is not Europa Island
  if (!main && ws.length === 1 && e.kind === "place" && L.words(e.name).length > 1 && L.words(e.name).some((x) => x.w === ws[0])) return false;
  return ws.some((w) => /^\p{Lu}|\d/u.test(w) && !common(w)) || ws.length >= 3 || (main && ws.length > 1);
}
const oneWord = (n) => (L.SOLID.test(n) ? n.length < 5 : L.words(n).length === 1);
// "Putin" alone: only when the first names seen before it in the headlines are his
function family(e) {
  const ws = L.words(e.name).map((x) => x.w), f = ws[ws.length - 1]; if (ws.length < 2 || f.length < 4 || common(f)) return "";
  let own = 0, other = 0;
  for (const [w, n] of before.get(f) || []) { if (ws.slice(0, -1).includes(w)) own += n; else if (!common(w) && !places.has(w) && !TITLES.test(w)) other += n; }
  return own >= 10 && own >= 0.9 * (own + other) ? f : "";
}
const TITLES = /^(President|Premier|Chancellor|Minister|Secretary|King|Queen|Prince|General|Gen|Mr|Mrs|Ms|Dr|Sheikh|Sultan|Emir|Senator|Sen|Rubio|Pres|PM|FM)$/;
const places = new Set([...by.values()].filter((e) => e.kind === "place" && e.name).flatMap((e) => L.words(e.name).map((x) => x.w)));
let list = [...by.values()].filter((e) => e.name && !EXTRA.skip.includes(e.name)).map((e) => {
  const al = new Set([...(e.alt || []), ...(e.lang || []), ...(EXTRA.aliases[e.name] || [])].filter((n) => n !== e.name && ((EXTRA.aliases[e.name] || []).includes(n) || keepName(e, n, false))));
  if (e.kind === "person") { const f = family(e); if (f) al.add(f); if (EXTRA.surname[e.name]) al.add(EXTRA.surname[e.name][0]); }
  // a body's name cut to one word is a family name, a football club or somebody else's army ("Barrett", "Sturm", "Bundesheer"):
  // kept only when a person listed it, or, for a body with one home country, in that country's own reports
  const own = [];
  if ((e.kind === "org" || e.kind === "armed") && L.words(e.name).length > 1) for (const n of [...al]) if (!(EXTRA.aliases[e.name] || []).includes(n) && oneWord(n)) { al.delete(n); if (e.kind === "armed" && e.cc.length === 1) own.push(n); }
  return { e, al, own, mainOk: e.keep || e.group === "Country" || EXTRA.keep.includes(e.name) || keepName(e, e.name, true) };
}).filter((x) => x.mainOk);
// a name two entities claim belongs to neither, unless it is exactly one's main name or a hand-kept other name
const owner = new Map();
for (const x of list) for (const n of [x.e.name, ...x.al]) { const k = n.toLowerCase(); (owner.get(k) || owner.set(k, []).get(k)).push(x); }
for (const [k, xs] of owner) {
  if (xs.length < 2) continue;
  const hand = xs.filter((x) => [...(EXTRA.aliases[x.e.name] || []), ...(EXTRA.surname[x.e.name] || []).slice(0, 1)].some((n) => n.toLowerCase() === k)), main = xs.filter((x) => x.e.name.toLowerCase() === k);
  const win = hand.length === 1 ? hand[0] : main.length === 1 ? main[0] : main.find((x) => x.e.group === "Country" || EXTRA.first[x.e.name] === x.e.q) || null;
  // two bodies with the same proper name (Russia's and Azerbaijan's Foreign Intelligence Service): each is read only in its own country's reports
  if (!win && main.length > 1) for (const x of main) { if (x.e.cc.length) x.own.push(x.e.name); else x.gone = true; }
  for (const x of xs) if (x !== win) { for (const n of [...x.al]) if (n.toLowerCase() === k) x.al.delete(n); if (x.e.name.toLowerCase() === k && win) x.gone = true; }
}
list = list.filter((x) => !x.gone);
// names that count only in a report filed under the entity's own country (Jordan, Georgia; "Congress" in the United States)
for (const { e } of list) if (EXTRA.kind[e.name]) [e.kind, e.group] = EXTRA.kind[e.name];
const localOf = (e, own) => { const l = [...own, ...(EXTRA.ambiguous.includes(e.name) ? [e.name] : []), ...(EXTRA.local[e.name] || []), ...(e.kind === "person" && EXTRA.surname_home[e.name] ? [EXTRA.surname_home[e.name]] : [])]; return l.length && e.cc.length ? { local: l } : {}; };
const read = new Date().toISOString().slice(0, 10);
let entities = list.map(({ e, al, own }) => ({ id: "ent:wd:" + e.q, name: e.name, kind: e.kind, group: e.group, cc: e.cc, ...(e.office ? { office: e.office } : {}), ...localOf(e, own), ...(EXTRA.not[e.name] ? { not: EXTRA.not[e.name] } : {}), ...(EXTRA.surname[e.name]?.length > 1 ? { but: { [EXTRA.surname[e.name][0]]: EXTRA.surname[e.name].slice(1) } } : {}),
  aliases: [...al].sort(), src: "https://www.wikidata.org/wiki/" + e.q, read }));
// OSAP's own Deep South reference list keeps its ids; an entity Wikidata has too is not listed twice
const ds = JSON.parse(fs.readFileSync("source/thailand/deepsouth-entities.json", "utf8")).entities, have = new Set(entities.flatMap((e) => [e.name, ...e.aliases].map((n) => n.toLowerCase())));
for (const d of ds) {
  const names = [d.name.replace(/\s*\([^)]*\)$/, ""), ...(d.aliases || [])].filter((n, i, a) => a.indexOf(n) === i && n.length > 2);
  if (names.some((n) => have.has(n.toLowerCase()))) continue;
  entities.push({ id: d.id, name: names[0], kind: d.entity_type === "official" ? "person" : /armed|unit/i.test(d.group + d.entity_type) ? "armed" : "org", group: d.group, cc: [/Malaysia/.test(d.group + d.name) ? "my" : "th"], ...(d.office ? { office: d.office } : {}), aliases: names.slice(1), src: d.src, read });
}
// types, firms, waters and cities nobody has named in 30 days only add chances to be wrong: left out until they are named
const M = L.compile({ entities }), seen = new Map();
for (const r of rows) for (const h of M.find(r[2] + " \n " + r[3], r[0].split(","))) seen.set(h.id, (seen.get(h.id) || 0) + 1);
entities = entities.filter((e) => seen.has(e.id) || e.kind === "person" || e.kind === "armed" || e.kind === "org" && e.group !== "Company" || e.group === "Country").sort((a, b) => (a.id < b.id ? -1 : 1));
fs.mkdirSync("data/entities", { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ schema: "osap-entity-catalogue/1", rules: L.RULES, read, licence: "Wikidata, CC0", entities }).replace(/\{"id"/g, '\n{"id"') + "\n");
if (process.env.ENT_CACHE) fs.writeFileSync(CACHE + "/seen.txt", [...seen].sort((a, b) => b[1] - a[1]).map(([id, n]) => n + "\t" + M.byId.get(id).kind + "\t" + M.byId.get(id).name + "\t" + M.byId.get(id).aliases.filter(latin).join("|")).join("\n"));
for (const n of [...Object.keys(EXTRA.surname), ...Object.keys(EXTRA.surname_home)]) if (!entities.some((e) => e.kind === "person" && e.name === n)) console.log("surname: nobody on the list is called " + n);
console.log(rows.length + " headlines read; " + entities.length + " entities kept: " + JSON.stringify(entities.reduce((o, e) => ({ ...o, [e.kind]: (o[e.kind] || 0) + 1 }), {})));
