// Separate voices (weekly firsts, 13 Dec 2026): how many separate lines of reporting can sit behind the outlets in a claim ledger.
// "Fifteen outlets carried it" sounds like fifteen confirmations; often it is one wire story, sister sites of one owner and
// outlets that say "citing Reuters". For each ledger this counts the outlets OSAP holds (each outlet's first headline, in time
// order) and folds together those that cannot be separate:
//   credit  the headline names a news agency or another outlet as its source ("..., Reuters reports", "citing Xinhua"), or credits
//           unnamed reports ("reportedly", "media reports say") while an earlier report exists: it joins that agency's voice
//           (or, for unnamed reports, adds no voice of its own);
//   copy    the headline is the same wording as an earlier outlet's (same words, at least 80% overlap, the same figures): syndicated
//           or wire copy;
//   state   the outlet is state media of the same country as an earlier one: Xinhua, CGTN, China Daily and Global Times have
//           different owners on paper and one government behind them, so together they are one voice (28 Dec 2026). Countries whose
//           entries are separate governments (tools/outlet_owners.json apart) are not folded;
//   owner   the outlet has the same owner or parent as an earlier one (Wikidata, data/outlet-facts.js) or the same web domain.
// What is left is an UPPER BOUND: "at most N separate voices". Two outlets in their own words, with different owners, may still
// rest on one press release or one official; OSAP cannot see that from headlines, so the real number can be lower, never higher
// (other than a headline that names an agency as its subject, not its source, which the word rule cannot tell apart). It is read
// from headlines and owner records by fixed rules, not AI and not an analyst, and it is never a rating of the story: one careful
// voice can be right and twenty can repeat a mistake. State media voices are counted apart: their lines are a government's claim.
// Pure functions; the only files read are OSAP's own outlet lists (tools/state_voice.mjs); no network. Rules "voices-v2".

import { govOf, APART } from "./state_voice.mjs";
export const VRULES = "voices-v2";
/** the government behind a state outlet, or "" (not state media, country unknown, or separate governments in one country) */
export const stateOf = (kind, occ) => (kind === "state" && /^[a-z]{2}$/.test(occ || "") && !APART.has(occ) ? occ : "");
export const COPY_MIN = 0.8, COPY_WORDS = 5, MAX_GROUPS = 6, MAX_NAMES = 6;

// news agencies and wires a headline names as its source; [key shown, pattern]. Case as written for short all-capital names.
export const AGENCIES = [
  ["Reuters", /\bReuters\b/], ["AP", /\b(?:AP|Associated Press)\b/], ["AFP", /\b(?:AFP|Agence France[- ]Presse)\b/],
  ["Bloomberg", /\bBloomberg\b/], ["dpa", /\bdpa\b/], ["EFE", /\bEFE\b/], ["ANSA", /\bANSA\b/], ["Anadolu", /\bAnadolu\b/],
  ["Xinhua", /\bXinhua\b/], ["TASS", /\bTASS\b/i], ["RIA Novosti", /\bRIA(?: Novosti)?\b/], ["Interfax", /\bInterfax\b/],
  ["Yonhap", /\bYonhap\b/], ["Kyodo", /\bKyodo\b/], ["KCNA", /\bKCNA\b/], ["ANI", /\bANI\b/], ["PTI", /\bPTI\b/], ["IANS", /\bIANS\b/],
  ["Bernama", /\bBernama\b/], ["Antara", /\bAntara\b/], ["VNA", /\b(?:VNA|Vietnam News Agency)\b/], ["PNA", /\bPhilippine News Agency\b/],
  ["IRNA", /\bIRNA\b/], ["Tasnim", /\bTasnim\b/], ["Fars", /\bFars(?: news)?\b/], ["WAFA", /\bWAFA\b/], ["SPA", /\bSaudi Press Agency\b/],
  ["WAM", /\bWAM\b/], ["QNA", /\bQNA\b/], ["KUNA", /\bKUNA\b/], ["MENA", /\bMENA\b/], ["Ukrinform", /\bUkrinform\b/],
  ["BELTA", /\bBelTA\b/i], ["CNA", /\bCentral News Agency\b/], ["Al Jazeera", /\bAl Jazeera\b/], ["BBC", /\bBBC\b/], ["CNN", /\bCNN\b/],
  ["New York Times", /\b(?:New York Times|NYT)\b/], ["Wall Street Journal", /\b(?:Wall Street Journal|WSJ)\b/], ["Washington Post", /\bWashington Post\b/],
  ["Axios", /\bAxios\b/], ["Politico", /\bPolitico\b/], ["Financial Times", /\bFinancial Times\b/],
];
// a headline that credits reports it does not name
export const UNNAMED = /\b(?:reportedly|reports? (?:say|says|said|claim|suggest)|media reports?|according to (?:media|reports?|sources)|sources? (?:say|says|said)|citing (?:media|reports?|sources?|unnamed))\b/i;

const words = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9À-￿]+/g, " ").trim().split(" ").filter((w) => w.length > 1 || /\d/.test(w));
/** two headlines are the same copy when their word sets overlap by COPY_MIN or more (each at least COPY_WORDS words) */
export const wordSet = (s) => new Set(words(s));
export const sameCopy = (a, b) => sameSets(wordSet(a), wordSet(b));
/** the same test on word sets already made (tools/lineage_lib.mjs compares each headline with many) */
export function sameSets(A, B) {
  // a different figure is a different report (a toll that moved), never the same copy
  const nums = (S) => [...S].filter((w) => /\d/.test(w)).sort().join(" ");
  if (nums(A) !== nums(B)) return false;
  if (A.size < COPY_WORDS || B.size < COPY_WORDS) return A.size > 0 && A.size === B.size && [...A].every((w) => B.has(w));
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / (A.size + B.size - n) >= COPY_MIN;
}
const SLD = /^(?:co|com|org|net|gov|ac|edu|or|ne|go|gob|gouv|mil|news|info)$/;
/** a link -> its web domain as an owner would hold it: en.lb.ua -> lb.ua, www.bbc.co.uk -> bbc.co.uk */
export function domainOf(u) {
  let h = ""; try { h = new URL(String(u)).hostname.toLowerCase(); } catch (e) { return ""; }
  const p = h.replace(/^www\d?\./, "").split(".");
  if (p.length <= 2) return p.join(".");
  return (p[p.length - 1].length === 2 && SLD.test(p[p.length - 2]) ? p.slice(-3) : p.slice(-2)).join(".");
}
/** the outlet facts record for a link (data/outlet-facts.js hosts), by full host then domain */
function factsOf(facts, u) {
  if (!facts) return null;
  let h = ""; try { h = new URL(String(u)).hostname.toLowerCase().replace(/^www\d?\./, ""); } catch (e) { return null; }
  return facts[h] || facts[domainOf(u)] || null;
}
// sites that carry other outlets' stories under the outlet's own name (MSN, Yahoo News ...): their domain says nothing about owner
export const AGGREGATORS = /^(?:msn\.com|yahoo\.com|google\.com|news\.google\.com|flipboard\.com|newsbreak\.com|ground\.news|smartnews\.com|inkl\.com|pressreader\.com|headtopics\.com|newsnow\.co\.uk|apple\.news|bing\.com)$/;
/** owner key and label: the first owner or parent Wikidata names, else the web domain (never an aggregator's: there the outlet
 *  named on the item is the owner, so the item is its own voice and folds only by credit or wording) */
export function ownerOf(facts, u, outlet) {
  const d = domainOf(u);
  if (AGGREGATORS.test(d)) return outlet ? { key: "n:" + String(outlet).toLowerCase(), label: String(outlet) } : null;
  const f = factsOf(facts, u), o = f && ((Array.isArray(f.par) && f.par[0]) || (Array.isArray(f.own) && f.own[0]));
  if (o && o[1]) return { key: "q:" + o[1], label: String(o[0] || o[1]) };
  return d ? { key: "d:" + d, label: d } : null;
}
/** the agency a headline credits, never the outlet itself ("Reuters" in a Reuters headline is not a credit) */
export function creditOf(title, outlet) {
  const t = String(title || ""), o = String(outlet || "");
  for (const [k, re] of AGENCIES) if (re.test(t) && !re.test(o)) return k;
  return "";
}
export const agencyOfOutlet = (outlet) => { for (const [k, re] of AGENCIES) if (re.test(String(outlet || ""))) return k; return ""; };

/** reps: [{ outlet, kind, occ, ms, link, title }] (any order; a ledger's joined reports). facts: data/outlet-facts.js hosts or null.
 *  -> { rules, n: separate voices at most, o: outlets, st: voices that are state media, cr, cp, sh: outlets folded by credit,
 *  copy and owner, ss: by the same state, un: outlets crediting unnamed reports, g: [[kind, label, [outlet names]]] the folds, largest first } */
export function voices(reps, facts) {
  const firsts = [], seen = new Set();
  for (const r of (reps || []).filter((r) => r && r.outlet && isFinite(r.ms)).slice().sort((a, b) => a.ms - b.ms || (String(a.link) < String(b.link) ? -1 : 1))) {
    if (seen.has(r.outlet)) continue; seen.add(r.outlet); firsts.push(r);
  }
  const vOf = new Map(), voiceKind = new Map(), groups = new Map(), byOwner = new Map(), byAgency = new Map(), byState = new Map(), done = [];
  let next = 0, cr = 0, cp = 0, sh = 0, un = 0, ss = 0;
  const fold = (kind, label, name) => { const k = kind + "\n" + label; if (!groups.has(k)) groups.set(k, [kind, label, []]); groups.get(k)[2].push(name); };
  for (const r of firsts) {
    const own = ownerOf(facts, r.link, r.outlet), ag = creditOf(r.title, r.outlet), self = agencyOfOutlet(r.outlet), gov = stateOf(r.kind, r.occ);
    let v = -1;
    if (ag) { 
      // "Xinhua reports" in anyone's headline is that government's voice, the same one its other outlets speak with
      const g = govOf(ag);
      v = byAgency.has(ag) ? byAgency.get(ag) : g && byState.has(g) ? byState.get(g) : next++;
      byAgency.set(ag, v); cr++; fold("credit", ag, r.outlet);
      if (!voiceKind.has(v)) voiceKind.set(v, g ? "state" : "other");
      if (g && !byState.has(g)) byState.set(g, v);
    }
    else if (done.length && UNNAMED.test(String(r.title || ""))) { v = -2; un++; }
    else {
      const c = done.find((d) => sameCopy(d.title, r.title));
      if (c) { v = vOf.get(c.outlet); cp++; fold("copy", c.outlet, r.outlet); }
      else if (gov && byState.has(gov)) { v = byState.get(gov); ss++; fold("state", gov, r.outlet); }
      else if (own && byOwner.has(own.key)) { v = byOwner.get(own.key); sh++; fold("owner", own.label, r.outlet); }
      else if (self && byAgency.has(self)) v = byAgency.get(self);
      else { v = next++; voiceKind.set(v, r.kind === "state" ? "state" : "other"); }
    }
    if (self && v >= 0 && !byAgency.has(self)) byAgency.set(self, v);
    if (own && v >= 0 && !byOwner.has(own.key)) byOwner.set(own.key, v);
    if (gov && v >= 0 && voiceKind.get(v) === "state" && !byState.has(gov)) byState.set(gov, v);
    vOf.set(r.outlet, v); done.push(r);
  }
  const ids = new Set([...vOf.values()].filter((v) => v >= 0));
  const n = Math.max(firsts.length ? 1 : 0, ids.size);
  const st = [...ids].filter((v) => voiceKind.get(v) === "state").length;
  // a copy group that holds a wire agency's own item is that agency's wording, whoever OSAP happened to read first
  const g = [...groups.values()].map(([k, l, names]) => {
    if (k === "copy" && !agencyOfOutlet(l)) { const w = names.find((x) => agencyOfOutlet(x)); if (w) { names = [l, ...names.filter((x) => x !== w)]; l = w; } }
    return [k, l, names.slice(0, MAX_NAMES), names.length];
  })
    .sort((a, b) => b[3] - a[3] || (a[1] < b[1] ? -1 : 1)).slice(0, MAX_GROUPS);
  return { rules: VRULES, n, o: firsts.length, st, cr, cp, sh, ss, un, g };
}
