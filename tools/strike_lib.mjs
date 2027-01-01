// Reported strikes: the pure rules that say when the outlets OSAP reads report a military strike on a country's territory, so the
// risk page does not show "Minimal" security while its conflict-deaths source is still one to two months behind (Cuba, 28 Dec 2026).
// It is word matching on headlines, not a confirmation and not an analyst finding: a strike here is what outlets say. It never adds
// points to a score and never raises a level; it only withholds a level the inputs cannot support (tools/risk_lib.mjs, security).
// Rules "strike-v1". A headline counts when, in English (its own or OSAP's machine translation), it:
//   - says a strike happened: "strikes on X", "X hit by missiles", "Y bombs X", with X the country or its capital as the TARGET, and
//   - is military: it names an air, missile, drone or rocket weapon or aircraft, or another state (or its forces) as the attacker, and
//   - says so as done: a verb ("strikes X", "X hit by"), or "strike on X" beside a word for its effect or aftermath (DONE), and
//   - is not about a possible, past, denied or rehearsed one, a labor strike, or a figure of speech (NOT).
// A country has a reported strike when MIN_OUTLETS different outlets carry such headlines within WINDOW_H hours. Outlets often
// republish one agency's report, so this is a count of who carried it, not of independent sources.
import { COUNTRIES } from "./geo_cc.mjs";

export const RULES = "strike-v1", MIN_OUTLETS = 10, WINDOW_H = 48, KEEP_DAYS = 60, MAX_LINKS = 6;

const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘`]/g, "'").replace(/\bU\.S\.(?:A\.)?/g, "US").replace(/\bU\.K\./g, "UK");
const lit = (s) => fold(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const EXTRA = { us: ["United States", "USA", "US"], gb: ["Britain", "UK"], ae: ["UAE", "Emirates"], ps: ["Gaza", "West Bank"], tr: ["Turkey", "Turkiye"], cd: ["DR Congo", "DRC"], cz: ["Czechia"], kp: ["North Korea"], kr: ["South Korea"], bn: ["Brunei"], ci: ["Ivory Coast"], mm: ["Burma"] };
// words that name a state's forces or leader as the attacker without the state's name
const FORCES = "American|Israeli|Russian|Ukrainian|Iranian|Turkish|Pakistani|Indian|Saudi|Chinese|British|French|Emirati|Egyptian|Rwandan|Ethiopian|Eritrean|Sudanese|Afghan|Cambodian|Thai|IDF|IAF|IRGC|Pentagon|CENTCOM|SOUTHCOM|AFRICOM|Trump|Putin|Netanyahu|Washington|Moscow|Tel Aviv|Tehran";
const WEAPON = /\b(?:air ?-?(?:strikes?|raids?|attacks?)|airstrikes?|(?:ballistic |cruise )?missiles?|drones?|UAVs?|rockets?|bombers?|bombardments?|fighter jets?|warplanes?|jets?|F-?\d{2}s?|shell(?:s|ed|ing)|artillery|military strikes?)\b/i;
// a bare "bombing" can be a factory blast or a terrorist bomb, so it counts only with a state named as the attacker
const REACT = /^.*?\b(?:condemn\w*|denounc\w*|deplor\w*|criticiz\w*|criticis\w*|slams?|blames?|accuses?|protest\w*|solidarity|reacts?|suspects?|sees?|says?|believes?|concern\w*)\b/i;
const NOT = /\b(?:if|could|would|may|might|should|will|ahead of|before (?:a|any|possible)|possible|potential|planned?|plans|planning|plot|weigh(?:s|ed|ing)?|consider(?:s|ed|ing)?|mull(?:s|ed)?|threat(?:s|en|ens|ened|ening)?|warn(?:s|ed|ing)?|fears?|risk of|prepar(?:e|es|ed|ing)|ready to|vow(?:s|ed)?|averts?|averted|prevent(?:s|ed)?|foil(?:s|ed)?|thwart(?:s|ed)?|den(?:y|ies|ied)|no (?:strike|attack)s?|not (?:strike|attack|bomb)|never|without|rules? out|call(?:s|ed|off)? off|halt(?:s|ed)?|ceasefire|truce|drills?|exercises?|simulat\w*|anniversary|years? (?:ago|after|since|on)|decades?|histor(?:y|ic|ical)|world war|WWII|commemorat\w*|remember\w*|movies?|films?|video ?games?|fact.?check|fake|hoax|AI-generated|labou?r|workers?|unions?|teachers?|doctors?|nurses?|pilots?' |general strike|hunger strike|wage|pay dispute|transport strike|heart|shark|cyber\w*|hack\w*|ransomware|tariffs?|trade|goals?|cup|match|striker|league|lightning|earthquake|quake|storm|cyclone|typhoon|hurricane|flu|virus|covid|heatwave|cold|inevitable|imminent|looming|hint(?:s|ed)?|movement|initiative|stop|oppos\w*|support(?:s|ed)? (?:for|an?)|debate\w*|authori[sz]\w*|growing|pressure|brink|about to|rising|statements?|urge[sd]?|votes?|resolution|wants?|ask(?:s|ed)?|invasion|terror\w*|sabotage|floods?|rains?|disasters?)\b|\?\s*$/i;

// "attack on X" is also how outlets write about one that has not happened (Cuba, 27 Dec 2026, the day before the strike), so the noun
// form counts only beside a word for something done or its effect; "Y strikes X" and "X hit by" say it themselves
const DONE = /\b(?:kill(?:s|ed|ing)?|dead|deaths?|die[sd]?|injur\w*|wound\w*|casualt\w*|victims?|damag\w*|destroy\w*|aftermath|after|following|condemn\w*|denounc\w*|claim(?:s|ed)?|confirm(?:s|ed)?|carr(?:y|ies|ied) out|conduct(?:s|ed)?|launch(?:es|ed)?|intercept\w*|debris|hit|hits|struck)\b/i;

/** country id -> the names a headline may use for it as a target: its name, short forms and its capital(s) */
export function targets(cities = {}) {
  const out = {};
  for (const c of COUNTRIES) if (c.id !== "oki") {
    const caps = (cities[c.id] || []).filter((x) => x.cap).map((x) => x.n);
    out[c.id] = [...new Set([c.name, c.ne, ...(EXTRA[c.id] || []), ...caps].map(fold))].filter((n) => n.length > 1).sort((a, b) => b.length - a.length);
  }
  return out;
}
/** the matcher of one set of targets: headline -> [{cc, by}] */
export function matcher(names) {
  const id = {}, all = [];
  for (const [cc, l] of Object.entries(names)) for (const n of l) { const k = n.toLowerCase(); if (!id[k]) { id[k] = cc; all.push(n); } }
  all.sort((a, b) => b.length - a.length);
  const T = "(" + all.map(lit).join("|") + ")(?![\\w-])(?!'?s?\\s+(?:(?:military|army|air|naval|navy|patriot)\\s+)?(?:bases?|troops?|forces|soldiers|warships?|ships?|vessels?|embass\\w+|patriot|systems?|air ?-?strikes?|strikes?|attacks?|bombings?|missiles?|drones?)\\b)", GAP = "(?:(?:the|its?|central|eastern|western|northern|southern|east|west|north|south|outside|downtown|US|American|capital(?: of)?|city of|port of|military|targets?|sites?|bases?|in|across|on|areas? of|parts of)\\s+){0,4}";
  const rx = [
    new RegExp("\\b(?:(?:strikes?|airstrikes?|attacks?|raids?|bombings?|bombardments?|barrages?)\\s+(?:on|against|in|at|across)|(?:strikes?|airstrikes?|barrages?|missiles?|drones?|rockets?|jets?)\\s+(?:hit|hits|struck|strike|pound|pounded|slam into))\\s+" + GAP + T, "gi"),
    new RegExp("\\b(?:strikes|struck|bombs|bombed|bombards|bombarded|hits|hit|attacks|attacked|pounds|pounded|shells|shelled|launch(?:es|ed) (?:\\w+ )?(?:air ?)?(?:strikes?|attacks?) (?:on|against|in))\\s+" + GAP + T, "gi"),
    new RegExp("(?<![\\w-])" + T + "\\s+(?:is |was |has been |comes )?(?:hit|struck|bombed|attacked|shelled|pounded)\\s+(?:by|with|in)\\b", "gi")
  ];
  const state = new RegExp("(?<![\\w-])(?:" + all.map(lit).join("|") + "|" + FORCES + ")(?![\\w-])", "gi");
  return (title) => {
    const t = fold(title).replace(/\s+/g, " ");
    if (!/strike|struck|attack|bomb|raid|missile|drone|rocket|hit|shell|pound|barrage/i.test(t) || NOT.test(t)) return [];
    const out = [];
    for (const [k, r] of rx.entries()) { if (k === 0 && !DONE.test(t)) continue; r.lastIndex = 0; let m; while ((m = r.exec(t))) {
      const cc = id[m[1].toLowerCase()];
      if (m[1].toLowerCase() === "us" && m[1] !== "US") continue; // "hit us"
      const from = (REACT.exec(t.slice(0, m.index + 1)) || [""])[0].length;
      const by = [...t.slice(from).matchAll(state)].map((x) => x[0]).find((n) => (id[n.toLowerCase()] || "") !== cc && (n.toLowerCase() !== "us" || n === "US") && t.indexOf(n, from) <= m.index);
      if ((by || WEAPON.test(t)) && !out.some((o) => o.cc === cc)) out.push({ cc, by: by || "" });
    } }
    return out;
  };
}

/** rows [date, outlet, title, link] of one country's counted headlines -> {first, last, outlets, links} | null: first and last are the
    report times at which the threshold was first and last met, outlets the most seen in one window, links those that met it first */
export function reported(rows) {
  const a = rows.map((r) => [Date.parse(String(r[0]).slice(0, 16) + "Z"), String(r[1]).toLowerCase(), r]).filter((x) => isFinite(x[0])).sort((x, y) => x[0] - y[0]);
  const n = new Map(); let s = 0, out = null;
  for (let i = 0; i < a.length; i++) {
    n.set(a[i][1], (n.get(a[i][1]) || 0) + 1);
    for (; a[s][0] < a[i][0] - WINDOW_H * 36e5; s++) { const c = n.get(a[s][1]) - 1; if (c) n.set(a[s][1], c); else n.delete(a[s][1]); }
    if (n.size < MIN_OUTLETS) continue;
    const at = new Date(a[i][0]).toISOString().slice(0, 16) + "Z";
    if (!out) {
      const seen = new Set();
      out = { first: at, last: at, outlets: n.size, links: a.slice(s, i + 1).reverse().filter((x) => !seen.has(x[1]) && seen.add(x[1])).slice(0, MAX_LINKS).map((x) => ({ date: x[2][0], outlet: x[2][1], title: x[2][2], url: x[2][3] })) };
    } else { out.last = at; out.outlets = Math.max(out.outlets, n.size); }
  }
  return out;
}
/** the kept record of a country: a new finding joined to the one held, dropped KEEP_DAYS after it was last reported */
export function keep(held, now, nowMs) {
  const live = (r) => r && nowMs - Date.parse(r.last) <= KEEP_DAYS * 864e5 ? r : null, h = live(held), n = live(now);
  if (!h || !n) return n || h;
  const early = h.first <= n.first ? h : n;
  return { first: early.first, last: h.last > n.last ? h.last : n.last, outlets: Math.max(h.outlets, n.outlets), links: early.links };
}
