// Cyber attack trail: the pure parts (no files, no network), shared by tools/refresh_cyber.mjs and tests/cyber.test.mjs.
// A DOCUMENT is one published item about an attack: the company's own notice, a public breach register or filing, an official
// advisory, a security researcher's post or a press headline. An ATTACK RECORD puts the documents that name the same victim close
// together in time in one place. A TRAIT (flaw, method, named attacker, supplier, kind of victim) is a fixed word rule on one
// document and always carries that document, so a reader can open it and check.
// Limits, by design: nothing here is a finding. A record is a grouping by name, not proof that the documents describe one attack.
// An attacker's name is what a document says, never OSAP's statement of who did it. A shared trait is not proof of a link.
// Rules only, no AI. A feed's own summary may be read to find a trait, but its text is never kept (tools/outlet_text.mjs).
import { fold, countriesNamed } from "./topics_lib.mjs";

export const SCHEMA = "osap-cyber/1", RULES = "cyber-v1";
export const KEEP_DAYS = 180, GAP_DAYS = 45;
export const KINDS = { company: "The company's own notice", register: "Public register or filing", official: "Official advisory", research: "Security researchers", press: "Press report" };
export const TRAITS = { flaw: "Flaw used", supplier: "Through a supplier", attacker: "Attacker named", method: "Method", sector: "Kind of victim" };
const DAY = 864e5;

/* ---------- is this about an attack at all ---------- */
export const ATTACK = /\b(cyber[\s-]?(?:attack|incident|breach)\w*|cyberattack\w*|ransomware|data breach\w*|breach(?:ed|es)?|hack(?:ed|ers?|s|ing)?|data theft|stolen data|extortion|malware|zero[\s-]days?|exploit(?:ed|ing|s|ation)?|phishing|wiper|compromised?|infostealer\w*)\b/i;
/* a company status page is mostly ordinary outages: only an entry that speaks of a security matter in plain words is kept */
export const SECURITY = /\b(security (?:incident|breach|event|issue|notice|advisory|vulnerability|disclosure)|unauthori[sz]ed (?:access|activity|party|third party|actor)|threat actors?|data breach|compromised?|malicious (?:actor|activity|code|package)|cyber[\s-]?attack|(?:revok|rotat)\w+ (?:all |any |your |the |our |customer )*(?:\w+ ){0,4}(?:secrets?|credentials?|tokens?|api keys?)|elevated security standard|security investigation)\b/i;

const TITLED = /\b(security incident|unauthori[sz]ed access|breach|cyber[\s-]?attack|compromised)\b/i;
/** plain words in the entry's title, or two different ones in its text. One alone is often an outage saying what it was not. */
export function isSecurity(title, text) {
  const plain = (s) => String(s || "").replace(/\bnot (?:\w+ ){0,4}(?:cyber[\s-]?attack|security (?:incident|breach|event|issue)|malicious activity)/gi, " ");
  if (TITLED.test(plain(title))) return true;
  if (/\b(?:have |has |we )?revoked (?:all|every)\b/i.test(text)) return true;
  return new Set([...plain(text).matchAll(new RegExp(SECURITY.source, "gi"))].map((m) => m[0].toLowerCase().replace(/^(revok|rotat|compromis)\w*.*$/, "$1"))).size > 1;
}

/* ---------- names ---------- */
const NATION = "US|U\\.S\\.|UK|U\\.K\\.|EU|American|British|Scottish|Canadian|Australian|French|German|Italian|Spanish|Dutch|Polish|Czech|Swiss|Swedish|Danish|Norwegian|Finnish|Irish|Belgian|Austrian|Greek|Turkish|Russian|Ukrainian|Israeli|Iranian|Saudi|Indian|Chinese|Japanese|South Korean|Korean|Taiwanese|Thai|Indonesian|Singaporean|Vietnamese|Philippine|Brazilian|Mexican|Argentine|South African|Nigerian|Kenyan|Ghanaian|Libyan|Moroccan|Egyptian|European|International|Global|New Zealand|Danish|Hungarian|Romanian|Portuguese";
const NATIONAL = new RegExp("^(?:" + NATION + ")\\b\\s*", "");
const ROLE = "giants?|operator|maker|manufacturer|provider|company|platform|marketplace|firm|airline|retailer|chain|watchmaker|carmaker|automaker|insurer|lender|developer|vendor|subsidiary|startup|supplier|host|agency|party|bank|service|hospital operator|broker|publisher|brand|utility|store";
const ROLES = new RegExp("^.*?\\b(?:" + ROLE + ")\\s+(?=[A-Z0-9][^\\s]*|[a-z0-9-]+\\.[a-z]{2,4}\\b)", "");
const ROLES_CAP = /^.*?\b(?:Giant|Operator|Maker|Manufacturer|Company|Retailer|Carmaker|Insurer|Provider|Platform)\s+(?=[A-Z0-9])/;
const SUFFIX = /(?:,?\s+(?:Inc|LLC|L\.L\.C|Ltd|Limited|PLC|plc|LLP|L\.P|LP|Corp|Corporation|Co|Company|Holdings?|Group|GmbH|AG|S\.?A|SE|NV|N\.V|B\.V|PC|P\.C|N\.A|SpA|S\.p\.A)\.?)+$/i;
const ONLYSUFFIX = /^(?:Inc|LLC|Ltd|Limited|PLC|LLP|Corp|Corporation|Company|Holdings?|Group)\b\.?$/i;
/* words that can stand where a victim would and never are one */
const NOTVICTIM = /^(?:\d+ .*|hackers?|attackers?|researchers?|cyber\w*|ai|ai agents?|agents?|police|authorities|cisa|fbi|nsa|ncsc|eset|interpol|europol|government|governments|states?|new|critical|exposed|suspected|official|fake|emerging|ransomware|malware|akira|chaos|microsoft 365|windows|linux|macos|android|ios|github issues?|telegram|wordpress(?: websites?)?|youtube.*|in other news.*|hacker conversations.*|the|a|an|customers?|users?|employees?|more|over|nearly|at least|security|zero-day|supply chain|vendor|third[\s-]party|data|christmas|black friday|dozens|hundreds|thousands|millions?|consumer|network|server|account|website|cloud|it|city|bank|company|department|ministry|university|port|post|power|two|three|four|five|six|seven|eight|nine|ten|lawmakers|scammers|criminals|insiders?|your board|biden|trump|experts?|\d+|blood|what|why|how|who|when|where|this|here|major|global|.*\b(?:cyber\s?attacks?|data breach(?:es)?|hackers|crashes)\b.*|used|several|both|more than.*|british leader|.* and (?:european|american)|u\.?s\.?|our .*|shelves empty|unemployment systems|ports operator|.*\bbanks|.* leader|.* officials?|engine manufacturer|supply chains?|january|february|march|april|may|june|july|august|september|october|november|december)$/i;
const PLACES = new Set();
/** the page's country names: a place alone ("Greece", "Australia") is not a victim's name */
export function setPlaces(names) { for (const n of names) PLACES.add(fold(n)); }
const keyWords = (s) => fold(s).replace(/['’]s?\b/g, "").replace(/&/g, " and ").replace(/[^a-z0-9.]+/g, " ").replace(/\.(?=\s|$)/g, "").trim();
/** one name as written -> { name, key } or null when it cannot be a victim's name */
export function cleanName(raw, attackers, given) {
  let s = String(raw || "").replace(/[“”"]/g, "").replace(/\s+/g, " ").trim();
  s = s.replace(/^(?:exclusive|update|breaking|report|watch):\s*/i, "").replace(/^(?:at|on|by|the|a|an)\s+/i, "");
  const whose = /^(.*?)['’]s\s+(?=\S)/.exec(s);                        // "Australia's Woolworths" -> Woolworths; "St. Luke's Health" stays
  if (whose && (PLACES.has(fold(whose[1])) || new RegExp("^(?:" + NATION + ")$").test(whose[1]))) s = s.slice(whose[0].length);
  for (const re of [ROLES, ROLES_CAP]) { const m = re.exec(s); if (m && !ONLYSUFFIX.test(s.slice(m[0].length))) s = s.slice(m[0].length); }
  for (const a of attackers || []) if (s.length > a.length && fold(s).startsWith(fold(a) + " ")) s = s.slice(a.length).trim();
  s = s.replace(/\s*\((?:19|20)\d\d\)$/, "").replace(/\s+\((?:[A-Z]{2,8}|[\w.-]+\.\w{2,4})\)$/, "").replace(/['’]s?$/, "").replace(/[\s,;:–-]+$/, "").replace(/(?:\s+(?:CEO|CISO|chief|founder|boss)|[\'’]s\s+[A-Z][a-z]+)$/, "");
  // "Moscow film school", "NYC pension fund": a description, and its first word alone would be the wrong name
  if (/^[A-Z][\w.]*(?: [A-Z]\w*)? (?:[a-z-]+ )*(?:school|operator|fund|chain|conference|airline|agency|clinic|hospital|company|firm|party|board|platform|bank|broker|court|region|companies|firms|agencies)$/.test(s)) return null;
  s = s.replace(/^(?:Several|Some|Many)\s+/i, "").replace(/^(?:[a-z][a-z-]*\s+)+(?=[A-Z])/, "").replace(/^.*\s(?:at|of customers of)\s+(?=[A-Z])/, "").replace(/(?:\s+[a-z][a-z-]*)+$/, (m) => (/\.[a-z]/.test(m) ? m : ""));
  if (!given && (/, /.test(s.replace(SUFFIX, "")) || /\b(?:Sector|Companies|Firms|PM|Users|States|Brands|Practitioners|Industr(?:y|ies)|Infrastructure|Ecosystem|Airlines|Insurers|Institutions)$/.test(s.replace(/ (?:Group )?Companies$/, " Group").replace(/^(?:United|American|Southwest|Delta|Alaska|Hawaiian|Singapore|Turkish|Qatar|Japan|Vietnam|Malaysia|Philippine|Ethiopian) Airlines$/, "x")))) return null;
  s = s.replace(/ (?:Group )?Companies$/, " Group");
  let bare = s.replace(SUFFIX, "").trim() || s;
  const afterNation = bare.replace(NATIONAL, "");
  if (!afterNation) return null;
  if (/^[a-z]/.test(afterNation) && !/^[a-z0-9-]+\.[a-z]{2,4}\b/.test(afterNation)) return null;
  const words = bare.split(" ");
  if (!bare || bare.length < 2 || words.length > 7) return null;
  if (!/[A-Z0-9]/.test(bare) && !/^[a-z0-9-]+\.[a-z]{2,4}$/.test(bare)) return null;
  // more plain words than names means a clause slipped in, not a name
  const plain = words.filter((w) => /^[a-z]/.test(w) && !/^(?:of|and|the|de|du|la|le|for|in|van|von|der|di|da|del|\w+\.\w{2,4})$/.test(w)).length;
  if (plain && plain >= words.length - plain) return null;
  if (!given && NOTVICTIM.test(bare) || PLACES.has(fold(bare)) || /^\d[\d,.]*(?:\s|$)/.test(bare) && words.length > 1 && /^[a-z]/.test(words[1])) return null;
  if ((attackers || []).some((a) => fold(a) === fold(bare))) return null;
  const key = keyWords(bare).replace(/^(?:the|us|uk) (?=\w)/, "");
  return key.length < 2 ? null : { name: bare, key };
}

const EVENT = "(?:cyber[\\s-]?attacks?|cyber[\\s-]?incidents?|ransomware(?: attacks?)?|(?:data |security |cyber |cloud |github |payroll |customer |vendor |third-party |privacy )*breach(?:es)?|hack(?:ing)?s?|data theft|server hack|incidents?|extortion|customer data|zero-day attacks?|stolen|hacked|hackers|accessed)";
const either = (words) => words.replace(/(^|\||\(\?:)([a-z])/g, (m, a, b) => a + "[" + b.toUpperCase() + b + "]");
const SAYS = either("(?:confirms?|confirmed|discloses?|disclosed|reports?|reported|says|warns|investigat(?:es|ing)|suffers?|notifies|reveals?|admits?|responds?|restricts?|halts?|resumes?|resets?|revokes?|restarts?|battles?|blames?|links?|declares|races|goes offline|shuts down|takes|urges|sends?|suspends?|becomes)");
const STOP = "(?=\\s+(?:exposes?|exposed|disrupts?|disrupted|disrupting|impacts?|affects?|hits?|leaves?|halts?|delays?|bars?|forces?|after|amid|in|as|with|via|to|that|was|were|is|has|have|puts?|led|leads|by|but|since|over|sparks?|claimed|claims?|steal\\w*|causes?|dating|a|rapidly|and halts?|and hundreds|and surrounding)\\b|[,;:]|$)";
/** the organizations a headline names as hit -> [{ name, key, supplier? }], first the one the headline is about */
export function victimsOf(title, attackers) {
  const t = String(title || "").replace(/\s+/g, " ").trim(), out = [];
  const add = (raw, extra) => { const c = cleanName(raw, attackers); if (c && !out.some((o) => o.key === c.key)) out.push({ ...c, ...(extra || {}) }); };
  if (/^(?:in other news|hacker conversations|webinar|podcast)/i.test(t)) return out;
  if (/\b(?:den(?:y|ies|ied)|dismiss(?:es|ed)?|rules? out|was not a|not a cyber\w*|no (?:cyber|data) ?(?:attack|breach\w*))\b/i.test(t)) return out;
  // "X warns of a data breach" is X's own; "X warns of cyberattacks" is advice
  if (/\bwarns?\b/i.test(t) && !/\bwarns? (?:\w+ ){0,2}?(?:of|about|after) (?:an? |its |new |third-party |major )*(?:data |security |customer |vendor |supplier )*(?:breach|cyber[\s-]?attack|incident|hack)\b/i.test(t) && !/\bbreach(?:es)? (?:exposes?|impacts?)\b/i.test(t)) return out;
  let m;
  // "Casio says Yotpo breach exposed 1.35 million customer records": Casio's data, lost at Yotpo
  if ((m = new RegExp("^(.+?) (?:says|confirms|discloses|reports|warns)(?: that| of)? ([A-Z][\\w.&-]*(?: [A-Z][\\w.&-]*){0,3}) (?:data |security )?breach\\b").exec(t)) && !/^(?:Data|Security|Vendor|Third|Second|New|Customer)\b/.test(m[2])) {
    add(m[1]); const s = cleanName(m[2], attackers); if (out.length && s && s.key !== out[0].key) out[0].supplier = s; if (out.length) return out;
  }
  if ((m = new RegExp("\\bled to (.+?) (?:data |security )?breach\\b", "i").exec(t))) add(m[1]);
  if (!out.length && (m = new RegExp("^(.+?),? (?:now |also |just )?" + SAYS + "\\b(.*)$", "").exec(t)) && new RegExp("\\b" + EVENT + "\\b", "i").test(m[2])) add(m[1]);
  if (!out.length && (m = new RegExp("^(.+?) (?:was |were |reportedly |also )*(?:hacked|breached|hit)(?: hard)?\\b(?= (?:via|by|through|in|with|after)\\b|$|,| and)", "i").exec(t))) add(m[1]);
  if (!out.length && (m = new RegExp("^(.+?) (?:data |security |cyber |cloud |payroll |vendor )*(?:breach|hack|cyberattack|ransomware attack)(?:es)? (?:reportedly |may |could |also )*(?:exposes?|exposed|impacts?|impacting|affects?|affecting|hits?|puts?|led|leads|disrupts?|leaves?|forces?|halts?)\\b", "i").exec(t))) add(m[1]);
  if (!out.length && (m = new RegExp("\\b(?:cyber[\\s-]?attack|ransomware attack|cyber incident|data breach|breach|hack|attack)s? (?:on|at|against|of) (.+?)" + STOP, "i").exec(t))) add(m[1]);
  if (!out.length && (m = new RegExp("^(?:suspected |major |new )?(?:cyber[\\s-]?attacks?|ransomware attack|hackers|hacker group) (?:disrupts|hits|targets?|breach(?:es)?|breached|hit|reportedly breach|stole data from|steal data from|leaves) (.+?)" + STOP, "i").exec(t))) add(m[1]);
  if (!out.length && (m = new RegExp("\\b(?:in|by) ([A-Z].+?) (?:data |security |payroll )*breach$", "i").exec(t)) && !/ (?:in|by) /.test(m[1])) add(m[1]);
  if (!out.length && (m = /^hackers accessed data of [\d.,]+ (?:million |thousand )?(.+?) (?:users|customers)\b/i.exec(t))) add(m[1]);
  return out;
}

/* ---------- traits ---------- */
const METHODS = [
  ["ransomware", "Ransomware", /\bransomware\b/i],
  ["supplier", "Through a supplier or software provider", /\b(third[\s-]party|vendor (?:breach|incident|data breach)|supplier|supply[\s-]chain|software provider|payment provider|service provider)\b/i],
  ["phish", "Phishing or a fake approach to staff", /\b(phish\w*|social engineering|fake job (?:interview|offer)|vishing|help[\s-]desk (?:scam|impersonat\w+)|impersonat(?:ed|ing) (?:staff|employees|IT))\b/i],
  ["keys", "Keys, tokens or passwords stolen or reset", /\b((?:stolen|exposed|leaked|compromised|stole)\s+(?:\w+\s+){0,3}(?:credentials?|passwords?|api keys?|keys|tokens?|secrets?)|(?:api keys?|keys|tokens?|secrets?|credentials?)\s+(?:were |was |used to |have been )?(?:stolen|exposed|leaked|compromised|revoked)|(?:revok|rotat)\w+ (?:\w+ ){0,4}(?:secrets?|credentials?|tokens?|api keys?|keys)|credential stuffing|infostealers?|resets? (?:all )?(?:account )?(?:credentials|passwords))\b/i],
  ["flaw", "A software flaw was used", /\b(exploit(?:s|ed|ing|ation)?|zero[\s-]days?|via \S+ (?:flaw|vulnerability)|through (?:a )?\S+ vulnerability|CVE-\d{4}-\d+)\b/i],
  ["update", "A poisoned download or update", /\b(hijack\w* .{0,40}updates?|installer compromised|compromised (?:installer|update|package)|poison\w* .{0,30}(?:feed|package|update|download)|trojani[sz]ed|malicious (?:package|update|npm)|hacked to distribute malware)\b/i],
  ["wiper", "Destructive (wiping or damage)", /\b(wipers?|destructive cyber|wiped)\b/i],
  ["card", "Payment cards skimmed or taken", /\b(credit cards?|payment card|card skimm\w*|web skimm\w*|magecart)\b/i],
  ["ddos", "Flooded with traffic (DDoS)", /\b(ddos|denial[\s-]of[\s-]service)\b/i],
  ["extort", "Data taken for extortion", /\b(extort\w*|ransom demand|claims? (?:the )?(?:data )?theft|claimed by|claim responsibility)\b/i],
  ["ai", "Described as AI-assisted", /\b(AI[\s-](?:powered|assisted|driven|enabled|led)|(?:blames?|caused by|leveraged by) (?:an )?AI\b|AI agents?|agentic (?:attack|hacking))/i],
];
const SECTORS = [
  ["health", "Health", /\b(hospitals?|health(?:care)?|clinic|medical|patients?|IVF|pharma\w*|abbott)\b/i],
  ["gov", "Government", /\b(ministry|government|department of|justice department|state department|labor department|city of|county|municipal|province|tax agency|tax portal|federal|council|unemployment (?:systems?|sites?)|social security administration|state agenc\w+|refugee agency|environmental agency|FBI|postal service|post office)\b/i],
  ["finance", "Finance and insurance", /\b(banks?|bancshares|insur(?:er|ance)\w*|investment|financial|pension|payment gateway|wealth|crypto exchange|coinbase|credit union|mutual)\b/i],
  ["travel", "Travel and transport", /\b(airlines?|airport|railway|rail operator|port operator|ports?(?= (?:of|authority|operator))|booking|hotels?|hostel\w*|passengers)\b/i],
  ["energy", "Energy and water", /\b(energy|power giant|oil and gas|water utilit\w+|utility|gas station|grid|nuclear)\b/i],
  ["retail", "Shops and consumer brands", /\b(grocery|supermarket|retail\w*|shoppers|online shopping|stores?|luxury|watchmaker|barnes & noble|guitar center|doordash|gift card)\b/i],
  ["telecom", "Telecoms", /\b(telecom\w*|mobile operator|internet and TV)\b/i],
  ["school", "Schools and research", /\b(universit\w+|college|schools?|students?|academic|scientific journals)\b/i],
  ["industry", "Factories and industry", /\b(manufactur\w+|factor(?:y|ies)|battery (?:maker|giant)|farm equipment|industrial|engine)\b/i],
  ["software", "Software and cloud services", /\b(cloud (?:breach|services?)|saas|github repos|developer|software (?:firm|company)|web host|bare metal host|hosting|status\.|api keys?|database)\b/i],
];
const FLAWNAME = /\b([A-Z][A-Za-z0-9]*(?:[A-Z0-9][A-Za-z0-9]*)?(?:[ /][A-Z][A-Za-z0-9]*){0,3}) (?:auth(?:entication)? bypass |cloud |firewall |database |driver |plugin |web server |hypervisor )?(?:[Ff]laws?|[Vv]ulnerabilit(?:y|ies)|[Bb]ugs?|[Zz]ero-[Dd]ays?)\b(?! reports?)/g;
const FLAWDROP = /^(?:Critical|New|Recently Patched|Patched|Unpatched|Recent|Microsoft|Windows|Via|Security|Max|Severity|Known|Exploited|Multiple|High|Zero|Software|The|A|An|Two|Three|CISA|Hackers|Year|Old|Glucose Monitor|Known Exploited|Critical Known|Actively Exploited|This|These|Other|Such|Some|All|AI|Remote|Same|WordPress Plugin|Plugin|Firewall|Adds|One|Four|Five|Six|Seven|Eight|Nine|Ten)$/i;
/** the traits one text shows -> [[type, key, label]]. known: { products: Set(fold product word, from CISA's catalog: "FortiWeb" is what has the flaw, not the flaw's name), flaws: Map(fold name -> label), attackers: [{ key, name, re, url }] } */
export function traitsOf(text, known = {}) {
  const s = String(text || ""), out = [], add = (t, k, l) => { if (!out.some((x) => x[0] === t && x[1] === k)) out.push([t, k, l]); };
  for (const m of s.matchAll(/\bCVE-(\d{4})-(\d{4,7})\b/gi)) add("flaw", ("cve-" + m[1] + "-" + m[2]), "CVE-" + m[1] + "-" + m[2]);
  // a CVE whose coined name is known is that flaw, under one key: NemesIIS and CVE-2026-142748 are not two traits
  for (const x of out) { const a = known.alias && known.alias.get(x[1]); if (a) { x[1] = a[0]; x[2] = a[1]; } }
  for (const m of s.matchAll(FLAWNAME)) {
    const w = m[1].split(" "); while (w.length && FLAWDROP.test(w[0])) w.shift();
    if (w.length > 1 && PLACES.has(fold(w[0]))) w.shift();
    const n = w.join(" "); if (n.length >= 4 && !FLAWDROP.test(n) && !PLACES.has(fold(n))) {
      const p = w.find((y) => known.products && known.products.has(fold(y))); if (/ing$/.test(w[0]) && !p) continue;
      const last = w[w.length - 1], own = coined(last) && !(known.products && known.products.has(fold(last)));
      add("flaw", own ? fold(last) : "in:" + fold(p || w[0]), own ? last : "A flaw in " + (p || n));
    }
  }
  for (const [k, l] of known.flaws || []) if (new RegExp("(?<![\\w-])" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\w-])", "i").test(fold(s))) add("flaw", k, (known.label && known.label.get(k)) || l);
  if (known.label) for (const x of out) if (x[0] === "flaw" && known.label.has(x[1])) x[2] = known.label.get(x[1]);
  for (const a of known.attackers || []) if (a.re.test(s)) add("attacker", a.key, a.name);
  for (const [k, l, re] of METHODS) if (re.test(s)) add("method", k, l);
  for (const [k, l, re] of SECTORS) if (re.test(s)) add("sector", k, l);
  return out;
}
/** a coined one-word flaw name (NemesIIS, IIS2Bleed): distinctive enough to be looked for in every other document */
export const coined = (label) => /^[A-Z][a-z]*[A-Z0-9]\w*$/.test(label) && label.length >= 6 && /[a-z]/.test(label);

/** headlines that give a coined name and its CVE number side by side, "NemesIIS (CVE-2026-142748)" -> { alias: Map(cve -> [key, label]), label: Map(key -> label) } */
export function flawNames(titles, products) {
  const alias = new Map(), label = new Map();
  for (const t of titles) for (const m of String(t).matchAll(/([A-Z]\w+) \((CVE-\d{4}-\d{4,7})\)/g)) if (coined(m[1]) && !(products && products.has(fold(m[1]))) && !label.has(fold(m[1]))) {
    const l = m[1] + " (" + m[2] + ")"; alias.set(m[2].toLowerCase(), [fold(m[1]), l]); label.set(fold(m[1]), l); }
  return { alias, label };
}

/* ---------- documents ---------- */
/** { kind, src, title, link, date, text?, victim?, traits? } -> a document row, or null. text is read and dropped. */
export function docOf(d, known, attackers) {
  const title = String(d.title || "").replace(/\s+/g, " ").trim().slice(0, 240), t = Date.parse(d.date);
  if (!title || !/^https:\/\//.test(d.link || "") || !isFinite(t)) return null;
  const v = d.victim ? [cleanName(d.victim, [], true) || null].filter(Boolean) : victimsOf(title, attackers);
  const head = traitsOf(title, known), have = new Set(head.map((x) => x[0] + x[1]));
  // from the feed's own summary: only what is specific enough not to come from a passing mention
  const body = d.text ? traitsOf(d.text, known).filter((x) => !have.has(x[0] + x[1]) && (x[0] === "attacker" || x[0] === "flaw" && (/^cve/.test(x[1]) || coined(x[2].split(" ")[0])) || d.kind === "company" && x[1] === "keys")) : [];
  return { k: d.kind, s: d.src, t: title, u: d.link, d: new Date(t).toISOString().slice(0, 10), v: v.map((x) => (x.supplier ? [x.key, x.name, x.supplier.key, x.supplier.name] : [x.key, x.name])),
    x: head.map((a) => [...a, "h"]).concat(body.map((a) => [...a, "b"]), (d.traits || []).filter((a) => !have.has(a[0] + a[1])).map((a) => [...a, "f"])), ...(d.from ? { from: d.from } : {}), ...(d.note ? { n: d.note } : {}) };
}
/* two keys name the same organization: equal, or one is the other's opening words ("principal", "principal financial") */
export function sameName(a, b) {
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 4 && l.startsWith(s + " ") && !PLACES.has(s) && !/^(?:university|bank|city|state|port|ministry|department|national|first|united|american|general|central|north|south|east|west|health|public|new|social|saint)$/.test(s);
}

/* ---------- records ---------- */
const AGAIN = /\b(second|third|another|new|again|latest) (?:data |security |cyber )*(?:breach|cyberattack|attack|incident|hack)\b/i;
export function buildCases(docs, countries, now = Date.now()) {
  const list = docs.map((d, i) => ({ d, i, t: Date.parse(d.d) })).sort((a, b) => a.t - b.t || a.i - b.i), cases = [], seen = new Map();
  for (const { d, i, t } of list) for (const v of d.v || []) {
    let c = null;
    for (let k = cases.length - 1; k >= 0 && !c; k--) if (sameName(cases[k].key, v[0]) && t - cases[k].end <= GAP_DAYS * DAY) c = cases[k];
    if (!c) { c = { key: v[0], names: {}, docs: [], end: t, tr: new Map(), again: false }; cases.push(c); }
    if (c.docs.includes(i)) continue;
    if (v[0].length < c.key.length) c.key = v[0];
    c.docs.push(i); c.end = Math.max(c.end, t); c.names[v[1]] = (c.names[v[1]] || 0) + (d.k === "press" ? 1 : 2);
    if (AGAIN.test(d.t)) c.again = true;
    const put = (x) => { const id = x[0] + ":" + x[1], e = c.tr.get(id) || c.tr.set(id, [x[0], x[1], x[2], []]).get(id); if (!e[3].some((y) => y[0] === i)) e[3].push([i, x[3] || "h"]); };
    d.x.forEach(put);
    if (v[2]) { put(["supplier", v[2], v[3], "h"]); put(["method", "supplier", "Through a supplier or software provider", "h"]); }
  }
  const out = cases.map((c) => {
    const D = c.docs.map((i) => docs[i]), name = Object.entries(c.names).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
    const first = D.map((d) => d.d).sort()[0], froms = [...new Set(D.map((d) => d.from).filter(Boolean))].sort();
    // two notices whose own attack dates are far apart, or a headline that says "second breach": this record may hold two attacks
    const apart = froms.length > 1 && Date.parse(froms[froms.length - 1]) - Date.parse(froms[0]) > 30 * DAY;
    let id = c.key.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) + "-" + first; if (seen.has(id)) id += "b"; seen.set(id, 1);
    const cc = [...new Set(D.flatMap((d) => (countries ? countriesNamed(countries, d.t) : [])))];
    return { id, key: c.key, name, first, last: D.map((d) => d.d).sort().pop(), docs: c.docs, tr: [...c.tr.values()], ...(froms.length ? { from: froms[0] } : {}), ...(c.again || apart ? { more: 1 } : {}), ...(cc.length ? { cc } : {}) };
  });
  return out.filter((c) => now - Date.parse(c.last) <= KEEP_DAYS * DAY).sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : a.id < b.id ? -1 : 1));
}
/** documents that name no victim but do name a flaw or an attacker: kept beside the records, because they explain a pattern */
export const looseDocs = (docs) => docs.map((d, i) => i).filter((i) => !(docs[i].v || []).length && docs[i].x.some((x) => x[0] === "flaw" || x[0] === "attacker"));

/* ---------- single sources ---------- */
/* a breach register lists some sole practitioners by their own name: a private person is not published as a victim */
const PERSONAL = /\b(M\.?D|D\.?D\.?S|D\.?M\.?D|C\.?P\.?A|Esq|Ph\.?D|D\.?O|O\.?D|DVM|Law Offices? of|attorney at law|sole propriet\w+)\b\.?/i;
const GIVEN = /^(?:james|john|robert|michael|william|david|richard|joseph|thomas|charles|christopher|daniel|matthew|anthony|mark|steven|paul|andrew|kenneth|kevin|brian|george|timothy|ronald|jason|edward|jeffrey|ryan|jacob|gary|eric|stephen|jonathan|larry|scott|frank|gregory|raymond|patrick|jack|dennis|jerry|mary|patricia|jennifer|linda|elizabeth|barbara|susan|jessica|sarah|karen|lisa|nancy|sandra|ashley|emily|donna|michelle|carol|amanda|melissa|deborah|stephanie|rebecca|laura|cynthia|amy|angela|anna|brenda|pamela|nicole|katherine|christine|rachel|carolyn|janet|maria|heather|diane|julie|joyce|victoria|kelly)\s+(?:[A-Z]\.?\s+)?[A-Z][a-z]+$/i;
export const personal = (n) => PERSONAL.test(n) || GIVEN.test(String(n).trim());
/** the company an SEC cyber item names: "...reported to the SEC: AGCO CORP (AGCO)" */
export const secName = (t) => String(t).replace(/^.*?(?:SEC\)?): /, "").replace(/\s*\([A-Z0-9., -]+\)\s*$/, "").replace(/\b[A-Z]{5,}\b/g, (w) => w[0] + w.slice(1).toLowerCase());
const us = (s) => { const m = /(\d\d)\/(\d\d)\/(\d{4})/.exec(s || ""); return m ? m[3] + "-" + m[1] + "-" + m[2] : ""; };
/** California Attorney General's breach list (the public table) */
export function caRows(html) {
  const out = [];
  for (const r of String(html).split(/<tr\b/).slice(1)) {
    const a = /<a href="(https:\/\/oag\.ca\.gov\/ecrime\/databreach\/reports\/[\w-]+)">([^<]+)<\/a>/.exec(r); if (!a) continue;
    const cells = r.split(/<td\b/).slice(1), name = decode(a[2]).trim();
    const from = us(cells[1]), date = us(cells[2]); if (!date || personal(name)) continue;
    out.push({ kind: "register", src: "California Attorney General breach list", title: name + ": breach notice filed", victim: name, link: a[1], date, ...(from ? { from } : {}) });
  }
  return out;
}
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ");
/** Washington Attorney General's breach dataset (data.wa.gov) */
export function waRows(rows) {
  return (rows || []).filter((r) => r && r.name && r.datesubmitted && !personal(r.name)).map((r) => {
    const n = String(r.name).trim(), kind = String(r.cyberattacktype || ""), tr = [], ind = String(r.industrytype || "");
    if (/ransom/i.test(kind)) tr.push(["method", "ransomware", "Ransomware"]);
    if (/phish/i.test(kind)) tr.push(["method", "phish", "Phishing or a fake approach to staff"]);
    if (/skimmer/i.test(kind)) tr.push(["method", "card", "Payment cards skimmed or taken"]);
    const sec = { Health: ["health", "Health"], Finance: ["finance", "Finance and insurance"], Government: ["gov", "Government"], Education: ["school", "Schools and research"] }[ind]; if (sec) tr.push(["sector", ...sec]);
    return { kind: "register", src: "Washington Attorney General breach data", title: n + ": breach notice filed (" + (r.databreachcause || "cause not given") + (kind ? ", " + kind.toLowerCase() : "") + ")", victim: n,
      link: "https://data.wa.gov/resource/sb4j-ca4h.json?id=" + encodeURIComponent(r.id), date: r.datesubmitted.slice(0, 10), ...(r.datestart ? { from: r.datestart.slice(0, 10) } : {}), traits: tr,
      note: r.washingtoniansaffected ? Number(r.washingtoniansaffected).toLocaleString("en-US") + " Washington residents" : "" };
  });
}
/** Have I Been Pwned's breach list (CC BY 4.0). Sensitive sites, spam lists and stealer logs are left out: they are not a victim's notice. */
export function hibpRows(list) {
  return (list || []).filter((b) => b && b.Title && b.AddedDate && !b.IsSensitive && !b.IsSpamList && !b.IsStealerLog && !b.IsFabricated && !b.IsMalware && b.Domain && !personal(b.Title)).map((b) => {
    const cls = b.DataClasses || [];
    return { kind: "register", src: "Have I Been Pwned", title: b.Title + ": breach listed" + (b.IsVerified ? "" : " (unverified)"), victim: b.Title, link: "https://haveibeenpwned.com/Breach/" + encodeURIComponent(b.Name), date: b.AddedDate.slice(0, 10),
      from: b.BreachDate, note: Number(b.PwnCount || 0).toLocaleString("en-US") + " accounts" + (cls.length ? "; " + cls.slice(0, 4).join(", ").toLowerCase() : "") };
  });
}
/** a company status page's history feed: only entries about a security matter. The entry's own oldest update gives its date. */
export function statusRows(items, name) {
  const out = [];
  for (const i of items || []) {
    const raw = String(i.title || "") + " " + String(i.body || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    if (!isSecurity(i.title, raw)) continue;
    const end = Date.parse(i.date); if (!isFinite(end)) continue;
    // "Dec 3 , 21:37 UTC", oldest last; the year is the feed date's, or the one before for a December entry updated in January
    let first = end;
    for (const m of raw.matchAll(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\s*,\s*(\d\d:\d\d)\s+UTC/g)) {
      let t = Date.parse(m[2] + " " + m[1] + " " + new Date(end).getUTCFullYear() + " " + m[3] + " UTC"); if (t > end + DAY) t = Date.parse(m[2] + " " + m[1] + " " + (new Date(end).getUTCFullYear() - 1) + " " + m[3] + " UTC");
      if (t < first && end - t < 120 * DAY) first = t;
    }
    out.push({ kind: "company", src: name + " status page", title: name + ": " + i.title, victim: name, link: i.link, date: new Date(first).toISOString(), text: raw, note: end - first > DAY ? "last updated " + new Date(end).toISOString().slice(0, 10) : "" });
  }
  return out;
}

/* ---------- helpers for the job ---------- */
/** every name a country goes by in tools/news_feeds.json, plus the parts of the U.S. and UK headlines write alone */
export function placeNames(countries) {
  const out = ["United States", "United Kingdom", "US", "U.S.", "UK", "U.K.", "EU", "Britain", "Europe", "America", "England", "Scotland", "Wales", "Africa", "Asia", "Czechia", "Czech Republic", "South Korea", "North Korea", "Taiwan", "Hong Kong"];
  for (const s of "Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,New York,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Rhode Island,South Carolina,South Dakota,Tennessee,Texas,Utah,Vermont,Virginia,Washington,West Virginia,Wisconsin,Wyoming".split(",")) out.push(s);
  for (const c of Array.isArray(countries) ? countries : Object.values(countries || {})) for (const n of [c.name, ...(c.names || []), ...(c.aliases || [])]) if (n) out.push(n);
  return out;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NEAR = "(?:[Rr]ansomware|[Gg]ang|[Gg]roup|[Ee]xtortion|[Hh]ackers?|[Hh]acking)";
/** the attackers a document may name: MITRE ATT&CK's groups (with its page) and the crime groups in tools/cyber_sources.json */
export function attackersFrom(cfg, groups) {
  const out = [], have = new Set();
  const put = (name, names, word, extra) => { const key = fold(name).replace(/[^a-z0-9]+/g, " ").trim(); if (have.has(key) || !names.length) return; have.add(key);
    const alt = names.map((n) => "(?<![\\w-])" + esc(n) + "(?![\\w-])").join("|");
    out.push({ key, name, re: word ? new RegExp("(?:" + alt + ")['’]?s? " + NEAR + "\\b|\\b" + NEAR + " (?:called |named |known as )?(?:" + alt + ")") : new RegExp(alt), ...(extra || {}) }); };
  for (const n of (cfg && cfg.plain) || []) put(n, [n], false);
  for (const n of (cfg && cfg.word) || []) put(n, [n], true);
  // a MITRE name that is a code or ends in an industry naming word stands alone; any other (Sidewinder, Play) needs "group" or the like beside it
  const own = (n) => /\d/.test(n) || /\b(Typhoon|Bear|Panda|Kitten|Chollima|Spider|Blizzard|Sleet|Tempest|Sandstorm|Jackal)$/.test(n);
  for (const g of groups || []) { const n = g.names.filter(own); put(g.name, n.length ? n : g.names, !n.length, { url: g.url, desc: g.desc }); }
  return out;
}
/** words that name a product in CISA's catalog, folded: "FortiWeb" there means "FortiWeb flaw" is a flaw in FortiWeb, not a flaw's name */
export function productWords(kev) {
  const out = new Set("fortiweb fortigate fortimanager fortinet netweaver teamcity jetbrains vmware wordpress github gitlab sharepoint outlook iphone macos youtube openssl postgresql mysql nginx sonicwall solarwinds servicenow".split(" "));
  for (const v of kev || []) for (const w of fold(v.vendorProject + " " + v.product).split(/[^a-z0-9.-]+/)) if (w.length >= 4) out.add(w);
  return out;
}
/** plainly about an attack, for headlines from OSAP's general news pool ("hack" and "breach" alone mean other things there) */
export const PLAIN_ATTACK = /\b(cyber[\s-]?(?:attack|incident|breach|security incident)\w*|cyberattack\w*|ransomware|data (?:breach|leak|theft)\w*|hack(?:ed|ers)|hacking (?:group|attack)|security breach)\b/i;
/** general news headlines that name a victim on record while its record is open -> documents. At most CAP a record, one an outlet. */
export function corroborate(docs, cases, pool, known, attackers, cap = 8) {
  const out = [], have = new Set(docs.map((d) => d.u)), text = pool.map((r) => fold(r[2]));
  for (const c of cases) {
    if (c.key.length < 4) continue;
    const word = new RegExp("(?<![\\w-])" + esc(c.key) + "(?![\\w-])"), from = Date.parse(c.first) - 3 * DAY, to = Date.parse(c.last) + 14 * DAY, outs = new Set(c.docs.map((i) => docs[i].s)); let n = c.docs.filter((i) => docs[i].by).length;
    for (let i = 0; i < pool.length && n < cap; i++) {
      const r = pool[i], t = Date.parse(r[1]); if (t < from || t > to || have.has(r[5]) || !word.test(text[i])) continue;
      // the headline must be about an attack on it, by the same rules that made the record: a mention is not enough
      if (!victimsOf(r[2], attackers).some((v) => sameName(v.key, c.key))) continue;
      const src = String(r[4]).replace(/ \(via .*\)$/, ""); if (outs.has(src)) continue;
      const d = docOf({ kind: "press", src, title: r[2], link: r[5], date: /Z$/.test(r[1]) ? r[1] : r[1] + "Z", victim: c.name }, known, attackers); if (!d) continue;
      d.by = 1; out.push(d); have.add(r[5]); outs.add(src); n++;
    }
  }
  return out;
}
/** what stays in the file: documents in a record, and for 60 days a document whose flaw or attacker another document also shows */
export function keepDocs(docs, now = Date.now()) {
  const n = new Map(); for (const d of docs) for (const x of d.x) if (x[0] === "flaw" || x[0] === "attacker") { const k = x[0] + ":" + x[1]; if (!n.has(k)) n.set(k, new Set()); n.get(k).add(d.u); }
  return docs.filter((d) => d.v.length || now - Date.parse(d.d) <= 60 * DAY && d.x.some((x) => (n.get(x[0] + ":" + x[1]) || { size: 0 }).size > 1));
}
