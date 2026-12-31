// Who reported it, who repeated it (analyst feedback, 29 Dec 2026: show which reports are sources and which repeat them). For each report in a story, what its own headline shows about where it came from:
//   n  names another outlet as its source ("Reuters: ...", "..., Xinhua reports", "citing CNN", "told AFP"): it repeats that outlet
//   c  the same wording as another outlet's report (sameSets in tools/voices_lib.mjs: 80% of the words, the same figures): shared copy,
//      which can mean one ran the other's text or both ran an agency's. The agency's own report is named when OSAP holds it, else the
//      earliest report with that wording
//   u  credits sources or reports it does not name: nobody can be pointed to, so it is never counted as a repeat
// A headline with another outlet's name in it, but not where a source stands ("Pakistan bans Al Jazeera"), gets no mark: the outlet can
// be the subject.
// Everything else has no mark: no sign of repeating IN THE HEADLINE. That is not "original": the article can still rest on an agency,
// a press release or one official, and OSAP does not read the article here. The word "original" is therefore never put on a report.
// Stricter than "How many voices, really" (voices_lib.mjs), which counts every outlet name in a headline because it is after an upper
// bound; a mark put on one named outlet has to be right on its own, so the name must stand where a source stands.
// Fixed rules, not AI and not an analyst; a projection of the headlines, rebuilt every run; never a rating of a report or an outlet.
// Pure functions, no network.
import { AGENCIES, UNNAMED, AGGREGATORS, agencyOfOutlet, domainOf, sameSets, wordSet } from "./voices_lib.mjs";

export const LINRULES = "lineage-v1";
// a big event gives short headlines the same few words with nobody copying ("US attacks Cuba"), so a shared wording needs 7 of them; a
// machine translation evens out wording by itself (one Cuba story tied papers in nine languages to TASS at 7 words), so it needs 12
export const MIN_WORDS = 7, MIN_TRANSLATED = 12;

// where a source stands in a headline, around an outlet's name (N)
const SAYS = "(?:[Rr]eports?|[Rr]eported|[Ss]ays|[Ss]aid|[Cc]ites|[Qq]uotes|[Ll]earns|[Ff]inds|[Rr]eveals|(?:[Ii]nvestigation|[Aa]nalysis) (?:finds|shows|reveals|says)|sources? (?:say|says|said))";
const NEWS = "(?:\\s+[Nn]ews(?:\\s+(?:[Aa]gency|English))?)?";
const CUES = AGENCIES.map(([k, re]) => {
  const N = "(?:" + re.source + ")", f = re.flags;
  // the report is what the headline is about, not where it comes from: "Indonesia denies Reuters report", "Saicic on New York Times claims"
  const about = new RegExp("\\b(?:den(?:y|ies|ied|ying)|reject\\w*|dismiss\\w*|refut\\w*|disput\\w*|slam\\w*|condemn\\w*|blast\\w*|criticis\\w*|criticiz\\w*|sues?|bans?|on|over|after|following|against)\\s+(?:the\\s+|an?\\s+)?" + N, "i");
  return [k, re, about, [
    // "according to Reuters", "citing the state news agency Xinhua", "told AFP", "sources to Reuters:"
    new RegExp("(?:\\b(?:[Aa]ccording to|[Cc]iting|[Cc]ites|[Vv]ia|[Tt]old|[Tt]ells|[Qq]uoting|[Qq]uotes|[Ss]eg[uú]n|[Ss]ources to)\\s+(?:[Tt]he\\s+)?(?:[Ss]tate (?:media|news agency)\\s+|[Nn]ews agency\\s+)?)" + N, f),
    // "Reuters reports", "BBC News says"
    new RegExp(N + NEWS + "\\s+" + SAYS + "\\b", f),
    // "Reuters: ...", "Live | Axios: ..."
    new RegExp("(?:^|[|]|\\s[-\\u2013\\u2014])\\W*(?:[Tt]he\\s+)?" + N + NEWS + "\\s*[:|]", f),
    // "... - Reuters", "... (AFP)", "..., says the Washington Post", "..., Axios"
    new RegExp("(?:\\s[-\\u2013\\u2014|]|[,(\\[]|\\b(?:says|reports))\\s*(?:[Tt]he\\s+)?" + N + NEWS + "(?:\\s+analysis)?\\s*[)\\]]?\\s*$", f),
  ]];
});
/** the outlet a headline gives as its source, or "". An outlet's own name in its own headline is not a source. */
export function sourceIn(title, outlet) {
  const t = String(title || ""), o = String(outlet || "");
  for (const [k, re, about, cues] of CUES) if (re.test(t) && !re.test(o) && !about.test(t) && cues.some((c) => c.test(t))) return k;
  return "";
}
// papers, broadcasters and sites in the list: other outlets run their stories, but their wording is not a wire's to be shared
const NOT_WIRE = /^(?:Al Jazeera|BBC|CNN|New York Times|Wall Street Journal|Washington Post|Axios|Politico|Financial Times)$/;
// what may stand beside the name of an outlet that is that outlet itself; a licensee (CNN Portugal, CNN Türk) is another newsroom
const ITSELF = /^(?:the|news|agency|newswire|wire|world|english|africa|asia|europe|middle|east|urdu|persian|arabic|mundo|afrique|hausa|somali|turkish|russian|ukrainian|hindi|bangla|indonesia|vietnamese|thai|burmese|chinese|and|of|online|business|politics)$/;
/** the name in OSAP's list this outlet is, or "" */
export function listed(outlet) {
  const o = String(outlet || "").replace(/\([^)]*\)/g, " "), k = agencyOfOutlet(o); if (!k) return "";
  const re = AGENCIES.find((x) => x[0] === k)[1];
  return o.replace(re, " ").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((w) => ITSELF.test(w)) ? k : "";
}
const flat = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");
/** one outlet under two names or two addresses is not repeating itself */
function sameOutlet(a, b) { return a.name === b.name || (a.dom && a.dom === b.dom && !AGGREGATORS.test(a.dom)); }

/** reps: a story's reports in time order [{ outlet, link, title, ms, mt, approx }]; rowOf: index in reps -> kept row, or undefined.
 *  -> { rules, o: outlets, k: [outlets whose first headline names its source, outlets whose first headline shares wording],
 *       a: [[row, "n"|"c"|"u", name of the other outlet or "", its kept row or -1, its link when that row is not kept, flags]] }
 *  flags: "q" OSAP cannot tell which of the two came first, "t" the wording compared is a machine translation, "g" the other report is a
 *  news agency's own. Rows with no mark are left out of a. */
export function lineage(reps, rowOf = (i) => i) {
  const R = (reps || []).map((r) => ({ ...r, name: flat(r.outlet), dom: domainOf(r.link), set: wordSet(r.title), self: listed(r.outlet) })).map((r) => ({ ...r, ag: r.self && !NOT_WIRE.test(r.self) }));
  const own = new Map(); // name -> its own first report here
  R.forEach((r, i) => { if (r.self && !own.has(r.self)) own.set(r.self, i); });
  // the same figures are part of being the same copy, so only headlines with equal figures are compared
  const bucket = new Map();
  R.forEach((r, i) => { if (r.set.size < MIN_WORDS) return; const k = [...r.set].filter((w) => /\d/.test(w)).sort().join(" "); if (!bucket.has(k)) bucket.set(k, []); bucket.get(k).push(i); });
  const twin = R.map(() => -1);
  for (const l of bucket.values()) for (const i of l) {
    if (R[i].ag) continue; // an agency's own report is where the wording leads, not a repeat of the outlets that ran it
    let first = -1, ag = -1;
    for (const j of l) {
      if (j === i || (j > i && !R[j].ag) || (R[j].ag ? ag >= 0 : first >= 0)) continue;
      if ((R[i].mt || R[j].mt) && Math.min(R[i].set.size, R[j].set.size) < MIN_TRANSLATED) continue;
      if (sameOutlet(R[i], R[j]) || !sameSets(R[i].set, R[j].set)) continue;
      if (R[j].ag) ag = j; else first = j;
    }
    twin[i] = ag >= 0 ? ag : first;
  }
  const mark = R.map((r, i) => {
    const s = sourceIn(r.title, r.outlet), at = (j) => { const k = rowOf(j) ?? -1; return [k, k < 0 ? R[j].link || "" : ""]; };
    if (s) return own.has(s) ? ["n", s, ...at(own.get(s)), ""] : ["n", s, -1, "", ""];
    if (twin[i] >= 0) {
      const o = R[twin[i]], q = twin[i] > i || r.ms === o.ms || r.approx || o.approx;
      return ["c", o.outlet, ...at(twin[i]), (q ? "q" : "") + (r.mt || o.mt ? "t" : "") + (o.ag ? "g" : "")];
    }
    return UNNAMED.test(String(r.title || "")) ? ["u", "", -1, "", ""] : null;
  });
  const seen = new Set(), k = [0, 0];
  R.forEach((r, i) => { if (seen.has(r.name)) return; seen.add(r.name); if (mark[i] && mark[i][0] === "n") k[0]++; else if (mark[i] && mark[i][0] === "c") k[1]++; });
  const a = [];
  mark.forEach((m, i) => { const row = rowOf(i); if (m && row != null && row >= 0) a.push([row, ...m]); });
  return { rules: LINRULES, o: seen.size, k, a: a.sort((x, y) => x[0] - y[0]) };
}
