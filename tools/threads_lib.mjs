// Story threads ("go deeper"): the pure parts (no files, no network), shared by tools/news_stories.mjs and tests/threads.test.mjs.
// owner 2026-11-14: "I want the news feed to be able to go multiple layers deep on a topic ... so someone can make connections ...
// I want the average person to be able to easily see beyond the headlines."
// Story coverage (tools/stories_lib.mjs) groups only near-identical headlines, so one event (the FAA ground stop of 13 Nov) became
// eight flat stories and its one-outlet angles ("Stranded passenger in Las Vegas", "What is the SMART AI tool") were dropped.
// A thread joins every headline of one event, in layers:
//   thread -> part (What happened / Why / What officials say / Who is affected / What happens next) -> story (headlines in nearly
//   the same words) -> report (one outlet's own headline and link) -> source (who owns the outlet, where it is based)
// plus how it developed (the first report of each story, in time order) and the names it mentions (people, bodies, places,
// systems), each with the other headlines that name them, so a reader can follow a connection.
// Rules only, no AI: a thread is headlines sharing an event's distinctive words within a few days; a part is chosen by words in the
// headline; a name is a word the outlets write with a capital letter. All three are machine matches and the page says so: a
// thread can miss or wrongly join a headline, and two stories naming the same person are not shown to be linked. Officials' lines
// are their claims. Nothing is added to an outlet's headline. Rebuildable at any time from the pool.
import crypto from "node:crypto";
import { words, unent } from "./daily_lib.mjs";
import { lineage } from "./lineage_lib.mjs";

export const TSCHEMA = "osap-threads/1";
// words every casualty or politics headline carries: two threads that share only these, and agree on nothing else, are not one
// event (8 Dec 2026: Plateau State attacks "More than 70 dead" joined "Two found dead in running car in Lagos" on "dead", then
// a South African footballer and an Ethiopian athlete "found dead"; "Gunmen kill at least 72 in Plateau State" joined "INEC
// sends election materials to states" on "state"). Stems, as stem() makes them.
export const STOCK = new Set(["dead", "death", "die", "found", "kill", "least", "people", "state", "man", "woman", "one", "two", "three", "year", "old", "new", "after", "say"]);
// words of making a law, which every bill, vote and act carries: headlines that share only these are not one event (22 Dec 2026:
// "House passes bill to curb AI chip smuggling" joined "Senate passes landmark college sports bill, sending it to Trump" on
// "bill" and "send", and so did a Colorado water bill, Colombia's tax overhaul and the defense bill). The subject joins them.
export const PROC = new Set(("bill bills law laws act acts legislation legislature lawmaker lawmakers senate senator senators house congress parliament " +
  "measure measures reform reforms overhaul package amendment pass passes passed passing passage approve approves approved approval vote votes voted voting " +
  "send sends sending sent sign signs signed clear clears cleared advance advances advanced adopt adopts adopted final landmark sweeping unanimous unanimously desk").split(" ").map(stem));
// words every accident, search and disaster carries, and counts of people: a headline that shares only these (or the stock words
// above) with a story is not about it (1 Jan 2027: Sulawesi's flash floods took in "Three dead, six missing after Riau river raft
// capsizes" and "SAR team finds missing Jambi police officer dead in river", on "dead" and "missing", so the trail opened with them)
export const CASUALTY = new Set(("missing injured injures injury injuries wounded hurt victim victims casualty casualties survivor survivors rescue rescued rescues rescuers rescuer " +
  "search searches searching toll bodies body four five six seven eight nine ten dozen dozens hundred hundreds several more many").split(" ").map(stem));
/** a word that can say what one event is about: not stock, not a casualty word, not a word of making a law */
const aboutWord = (x) => !STOCK.has(x) && !CASUALTY.has(x) && !PROC.has(x);

// An earthquake is known by its size. Agencies differ on one quake by a few tenths, at most about one (Java, 31 Dec 2026: 6.0 to
// 6.8), so a headline giving a size more than QUAKE_GAP from a story's is another quake. The same day magnitude 4.0 and 4.5
// quakes in Java, one of them two days older, were in the magnitude 6 story and gave it its "earliest report".
export const QUAKE_GAP = 1;
/** the magnitude an earthquake headline gives, or null. "M6.8", "magnitude 6", "6.1-magnitude", "mag. 4.0", "6.4 quake" */
export function quakeSize(title) {
  const t = String(title || "");
  if (!/quake|seism|tremor|aftershock|temblor|\bgempa\b/i.test(t)) return null;
  const m = t.match(/\bmag(?:nitude|nitudo)?\.?(?: of)? ?(\d(?:[.,]\d)?)(?![\d.,]*\d)/i) || t.match(/\bM[wLlbs]? ?(\d(?:[.,]\d)?)(?!\d)/) ||
    t.match(/(?<![\d.,])(\d(?:[.,]\d)?)[ -](?:mag(?:nitude)?\b|richter|(?:[a-z]+ )?(?:earth)?quake)/i);
  const v = m ? Number(m[1].replace(",", ".")) : NaN;
  return v >= 1 && v < 10 ? v : null;
}
/** the middle size of several headlines, or null when none gives one */
export function quakeMid(titles) { const l = titles.map(quakeSize).filter((v) => v != null).sort((a, b) => a - b); return l.length ? l[l.length >> 1] : null; }
/** two sizes too far apart to be one earthquake */
export const otherQuake = (a, b) => a != null && b != null && Math.abs(a - b) > QUAKE_GAP;

/** a word that can tie a headline to one event: neither a stock word nor a word of making a law */
export const eventWord = (x) => !STOCK.has(x) && !PROC.has(x);
/** do two threads' distinctive-word counts (Map word -> n) share a word that is more than a stock word or a word of making a law? */
export const sharesEventWord = (a, b) => [...a.keys()].some((x) => b.has(x) && eventWord(x));
// MAX_THREADS a country: 30 (was 12; owner 2026-12-21: every Today story gets Go deeper and Claim trail). Measured 21 Dec:
// news_stories 112 s locally (66 s in CI at 12) inside the 6-minute step, claim_ledger 41 s inside its 4; US file 160 -> 286 KB.
export const JOINED = 0.6;
export const MERGE = 0.3, MERGE_W = 0.4, MAX_THREADS = 30, MAX_ROWS = 100, MAX_NAMES = 10, MAX_LINKS = 5;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

/* crude stems so "flights"/"flight", "suspends"/"suspended" meet; never shorter than four letters */
export function stem(w) {
  if (/^(die[sd]|dying)$/.test(w)) return "die";
  if (w.length > 6 && /ing$/.test(w)) return w.slice(0, -3);
  if (w.length > 5 && /ied$/.test(w)) return w.slice(0, -3) + "y";
  if (w.length > 5 && /ed$/.test(w)) return w.slice(0, -2);
  if (w.length > 4 && /[^s]s$/.test(w)) return w.slice(0, -1);
  return w;
}
export const stems = (t) => new Set(words(t).map(stem));

/* The parts of a thread, in the order a reader asks. A headline goes to the first part whose words it has; one with none of
   them is part of "What happened". English headlines only (the pool's translation); one left untranslated stays in What happened. */
export const PARTS = [
  ["next", "What happens next", "Follow-ups: lifted, resumed, investigations, hearings, calls for change, what to do",
    /\b(lift(s|ed)?|resum(e|es|ed|ing)|reopen(s|ed)?|restor(e|es|ed)|ends?\b|ended|back to normal|investigat\w*|probe|inquiry|hearing|lawsuit|sue[sd]?|charged?|arrest(s|ed)?|calls? for|overhaul|reform|fund(ing)?|upgrade|plan(s|ned)?|next|aftermath|recover\w*|what to do|how to|refund|compensat\w*|will (be|have)|vows?|pledges?)\b/i],
  ["impact", "Who is affected", "Impacts: people, places, services and money",
    /\b(stranded|delay(s|ed)?|cancel\w*|disrupt\w*|chaos|passengers?|travell?ers?|residents?|families|victims?|killed|dead|deaths?|died|injur\w*|wounded|hurt|missing|evacuat\w*|displaced|homeless|damage[ds]?|destroy\w*|shortage|prices?|cost(s|ly)?|losses?|closed|closures?|shut\w*|standstill|queues?|lines?|run(ning)? out|outages? hit|without power|blackout|affected|hits?|airports? (in|across)|warns? of (possible )?delays)\b/i],
  ["why", "Why it happened", "The cause, as each source tells it",
    /\b(caused?|causes|because|due to|blame[ds]?|reason|root cause|outage|failure|failed|glitch|malfunction|fault|error|cyber\s?attack|hack(ed|ers?)?|attack|sabotage|not a|no indication|what (we know|happened|is known)|explain\w*|why|behind)\b/i],
  ["said", "What officials say", "Statements by officials, agencies and leaders: their claims, not established fact",
    /\b(says?|said|statement|spokes(man|woman|person)|minister|ministry|secretary|president|premier|governor|mayor|chief|director|officials?|authorit(y|ies)|government|agency|department|police|army|military|briefing|press conference|announc\w*|confirm\w*|den(y|ies|ied)|warns?|insists?|tells?|according to)\b/i],
];
export const HAPPENED = ["what", "What happened", "The first reports and the event itself"];
export function partOf(title) {
  for (const [k, , , rx] of PARTS) if (rx.test(title)) return k;
  return "what";
}

/* ---------- names: people, bodies, places and systems the outlets write with a capital letter ----------
   Learnt from the whole pool: a phrase counts as a name when, in headlines written in sentence case, it is capitalised
   mid-headline at least 80% of the times it appears (so "Ground Stop" in a title-case headline is not a name, "Mullin" is).
   Acronyms (FAA, DHS, SMART) count when two or more headlines carry them. */
const NOT_NAME = new Set(("Watch Live Video Videos Update Updates Breaking Special Report Opinion Analysis Explainer Exclusive Photos Photo Podcast Editorial Here What How Why When Where Who " +
  "Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December " +
  "US U.S USA UK EU AI TV CEO PM MP MPs GDP COVID OK FM AM PDF II III IV The A An In On At For From With By Of To And Or As Is It This That New Former Ex").split(" "));
const CONNECT = new Set(["of", "de", "del", "la", "le", "al", "bin", "van", "von", "da", "do", "dos", "das", "du", "and", "&", "for", "on"]);
const tokRx = /[\p{L}\p{N}][\p{L}\p{N}.'’&-]*/gu;
const isCap = (w) => /^\p{Lu}/u.test(w);
const isAcr = (w) => /^\p{Lu}[\p{Lu}\p{N}&.]{1,6}$/u.test(w) && /\p{Lu}.*\p{Lu}/u.test(w);
const clean = (w) => w.replace(/[.'’-]+$/u, "").replace(/['’]s$/u, "");
function toks(t) { return (String(t).match(tokRx) || []).map(clean).filter(Boolean); }
/* a headline written in sentence case: some of its longer words after the first are lower case (a title-case headline has
   next to none, however long the names in it) */
function sentenceCase(T) {
  const rest = T.slice(1).filter((w) => w.length > 3 && /\p{L}/u.test(w) && !isAcr(w));
  const low = rest.filter((w) => !isCap(w)).length;
  return rest.length >= 3 && low >= 2 && low / rest.length >= 0.3;
}
/* runs of capitalised words (joined by "of", "de" ...), never starting at the headline's first word unless an acronym */
function capRuns(T) {
  const out = [];
  let run = [];
  const flush = () => { while (run.length && CONNECT.has(run[run.length - 1].toLowerCase())) run.pop(); if (run.length) out.push(run.join(" ")); run = []; };
  T.forEach((w, i) => {
    if (isCap(w) && (i > 0 || isAcr(w)) && !(run.length === 0 && NOT_NAME.has(w))) run.push(w);
    else if (run.length && CONNECT.has(w.toLowerCase()) && i + 1 < T.length && isCap(T[i + 1])) run.push(w);
    else flush();
  });
  flush();
  return out;
}
/** learn the names from many English headlines (strings). Returns { has(name), find(title) -> names in it } */
export function nameBook(titles) {
  const cap = new Map(), low = new Map(), acr = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const raw of titles) {
    const t = unent(raw), T = toks(t);
    if (!T.length) continue;
    const allCaps = T.filter((w) => /\p{L}/u.test(w)).every((w) => !/\p{Ll}/u.test(w));
    if (!allCaps) for (const w of new Set(T.filter(isAcr))) if (!NOT_NAME.has(w)) bump(acr, w);
    if (!sentenceCase(T)) continue;
    const seen = new Set();
    for (const r of capRuns(T)) {
      // the whole run and, for long runs, each capitalised word, so "Homeland Security Secretary Mullin" also gives "Mullin"
      const parts = r.split(" ");
      const cand = [r];
      const last = parts[parts.length - 1];
      if (parts.length > 1 && parts.length <= 4 && last.length > 2 && !isAcr(last)) cand.push(last);
      for (const c of cand) if (!seen.has(c)) { seen.add(c); bump(cap, c); }
    }
    for (const w of new Set(T.slice(1).filter((x) => !isCap(x) && x.length > 1))) bump(low, w);
  }
  const names = new Set();
  for (const [n, c] of cap) {
    if (c < 2 || NOT_NAME.has(n) || n.length < 3 || /^\d/.test(n)) continue;
    const l = n.includes(" ") ? 0 : low.get(n.toLowerCase()) || 0;
    if (c / (c + l) >= 0.8) names.add(n);
  }
  // an acronym, unless it is an ordinary word some headline shouts ("THE", "WITH", "PHOTOS")
  for (const [a, c] of acr) if (c >= 2 && !NOT_NAME.has(a.replace(/\./g, "")) && (low.get(a.toLowerCase()) || 0) < c) names.add(a);
  // longest first, so "Washington Dulles International Airport" is found before "Washington"
  const list = [...names].sort((a, b) => b.length - a.length);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const byFirst = new Map();
  for (const n of list) { const k = n.split(" ")[0]; if (!byFirst.has(k)) byFirst.set(k, []); byFirst.get(k).push(n); }
  function find(title) {
    const t = unent(title), T = toks(t), out = [];
    const used = new Set();
    for (let i = 0; i < T.length; i++) {
      if (used.has(i)) continue;
      const l = byFirst.get(T[i]);
      if (!l) continue;
      for (const n of l) {
        const k = n.split(" ").length;
        if (T.slice(i, i + k).join(" ") === n) { if (!out.includes(n)) out.push(n); for (let j = i; j < i + k; j++) used.add(j); break; }
      }
    }
    return out;
  }
  return { has: (n) => names.has(n), find, size: names.size, _esc: esc };
}

/* ---------- threads ---------- */
/** Join one country's reports into threads.
 *  R: the country's reports as stories_lib.buildCountry prepares them ({title, orig, outlet, link, date, ms, kind, home, occ, how, flags}),
 *  groups: stories_lib.group(R) (stories of near-identical headlines), names: nameBook(); the country's own names are left out. */
export function buildThreads(R, groups, names, opt = {}) {
  const N = R.length;
  if (!N) return [];
  const S = R.map((r) => stems(r.title)), Q = R.map((r) => quakeSize(r.title));
  const mid = (ix) => quakeMid(ix.map((i) => R[i].title));
  const idOf = new Map(R.map((r, i) => [r, i]));
  const df = new Map();
  S.forEach((s) => s.forEach((x) => df.set(x, (df.get(x) || 0) + 1)));
  // words in more than 4% of the country's headlines (its own name, its leader, "war") say nothing about one event
  const cut = Math.max(4, N * 0.04);
  const rare = (x) => (df.get(x) || 0) <= cut && (df.get(x) || 0) >= 2 && !/^\d+$/.test(x);
  const sharpCut = Math.max(6, N * 0.015);
  const gOf = new Int32Array(N).fill(-1);
  groups.forEach((g, gi) => g.items.forEach((it) => { const i = idOf.get(it); if (i != null) gOf[i] = gi; }));
  const outletsIn = (ix) => new Set(ix.map((i) => R[i].outlet)).size;
  const seeds = groups.map((g, gi) => ({ gi, ix: g.items.map((it) => idOf.get(it)).filter((i) => i != null) }))
    .filter((s) => outletsIn(s.ix) >= 2).sort((a, b) => outletsIn(b.ix) - outletsIn(a.ix) || a.gi - b.gi);
  const owner = new Int32Array(N).fill(-1), threads = [];
  // the event's words: distinctive words carried by a good share of its headlines
  function core(ix, share, min, cap) {
    const c = new Map();
    ix.forEach((i) => S[i].forEach((x) => { if (rare(x)) c.set(x, (c.get(x) || 0) + 1); }));
    return [...c].filter(([, n]) => n >= Math.max(min, ix.length * share)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, cap).map(([x]) => x);
  }
  // what the seed story is about: words a good share of its headlines carry, bar the words of making a law. They may be common in
  // the country's news that day ("chip" in China's), but not among its most common (its own name, its leader)
  function subject(ix) {
    const c = new Map(); ix.forEach((i) => S[i].forEach((x) => c.set(x, (c.get(x) || 0) + 1)));
    return new Set([...c].filter(([x, n]) => n >= Math.max(1, ix.length * 0.4) && !PROC.has(x) && (df.get(x) || 0) <= Math.max(cut, N * 0.1)).map(([x]) => x));
  }
  function grow(t, words, anchor, subj) {
    const W = new Set(words), A = new Set(anchor);
    // a sharp word: rare in the country's news, or one this event already holds a good share of (a big event's own words,
    // "ground stop" on the day of the ground stop, are common only because of the event)
    const inT = new Map(); t.ix.forEach((i) => S[i].forEach((x) => inT.set(x, (inT.get(x) || 0) + 1)));
    const sharp = new Set([...A].filter((x) => (df.get(x) || 0) <= sharpCut || (inT.get(x) || 0) >= (df.get(x) || 0) * 0.3));
    if (W.size < 2) return;
    const size = mid(t.ix);
    const lo = Math.min(...t.ix.map((i) => R[i].ms)) - 12 * 36e5, hi = Math.max(...t.ix.map((i) => R[i].ms)) + 48 * 36e5;
    for (let i = 0; i < N; i++) {
      if (owner[i] !== -1 || R[i].ms < lo || R[i].ms > hi) continue;
      // the seed story's own sharp words, two of them, or one with two more of the event's words: stock words of the news
      // ("arrested", "drug", "court") join any crime or court story, and the thread must not drift from where it started
      let n = 0, sh = 0; for (const x of S[i]) if (W.has(x)) { n++; if (A.has(x) && sharp.has(x)) sh++; }
      if (otherQuake(size, Q[i])) continue;
      // and one word must say what the seed story is about, not only that a bill was passed and sent (PROC)
      if ((sh >= 2 || (n >= 3 && sh >= 1)) && [...S[i]].some((x) => subj.has(x) && aboutWord(x))) { owner[i] = t.n; t.ix.push(i); }
    }
  }
  for (const sd of seeds) {
    const free = sd.ix.filter((i) => owner[i] === -1);
    if (free.length < sd.ix.length / 2) continue; // mostly taken by a bigger thread already
    const t = { n: threads.length, ix: [] };
    free.forEach((i) => { owner[i] = t.n; t.ix.push(i); });
    const c0 = core(t.ix, 0.4, 1, 8), about = subject(t.ix);
    grow(t, c0, c0, about);
    // once more with the words the joined headlines share, still anchored on the seed's own words
    const c1 = [...new Set([...c0, ...core(t.ix, 0.2, 3, 8)])].slice(0, 12);
    grow(t, c1, c0, about);
    t.words = c1;
    threads.push(t);
  }
  // one event told in other words ("ground stop" / "flights suspended", "Darchiev" / "Dartchiev") starts more than one thread:
  // threads whose times overlap and whose distinctive words mostly agree are joined, biggest first
  // two views of the words, either one agreeing is enough: the distinctive words counted plainly, and every word but the most
  // common weighted by rarity (which keeps the event's own words even when the event fills the country's news, "russian ambassador")
  const vecR = (ix) => { const v = new Map(); ix.forEach((i) => S[i].forEach((x) => { if (rare(x)) v.set(x, (v.get(x) || 0) + 1); })); return v; };
  const vecW = (ix) => { const v = new Map(); ix.forEach((i) => S[i].forEach((x) => { const d = df.get(x) || 0; if (d >= 2 && d <= N * 0.25) v.set(x, (v.get(x) || 0) + Math.log(N / d)); })); return v; };
  const cos = (a, b) => { let d = 0, na = 0, nb = 0; for (const [x, n] of a) { na += n * n; const m = b.get(x); if (m) d += n * m; } for (const [, m] of b) nb += m * m; return d / (Math.sqrt(na * nb) || 1); };
  const span = (t) => [Math.min(...t.ix.map((i) => R[i].ms)), Math.max(...t.ix.map((i) => R[i].ms))];
  // each thread is compared as it was built, never as it grows by joining; two that are close join, and so do two that are each
  // close to a third (the ground stop's foreign "aircraft grounded" reports and its US "ground stop" reports, joined by "take-offs
  // blocked"), the biggest keeping the lead
  const VR = threads.map((t) => vecR(t.ix)), VW = threads.map((t) => vecW(t.ix)), SP = threads.map(span), SZ = threads.map((t) => mid(t.ix));
  const up = threads.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const pairs = [];
  for (let a = 0; a < threads.length; a++) for (let b = a + 1; b < threads.length; b++) {
    const [a0, a1] = SP[a], [b0, b1] = SP[b];
    if (b0 > a1 + 24 * 36e5 || a0 > b1 + 24 * 36e5 || otherQuake(SZ[a], SZ[b])) continue;
    const okW = cos(VW[a], VW[b]) >= MERGE_W;
    if (!okW && cos(VR[a], VR[b]) < MERGE) continue;
    // on the distinctive words alone, at least one shared word must be more than a stock word (STOCK above)
    if (!okW && !sharesEventWord(VR[a], VR[b])) continue;
    pairs.push([Math.max(cos(VW[a], VW[b]), cos(VR[a], VR[b])), a, b]);
  }
  // the closest pairs join first, and two threads join only while the joined whole still agrees, on either view of the words,
  // with what it joins (each side's words summed over the threads it holds): a third thread close to both can still bring two
  // together (the ground stop), but one headline about two events no longer chains them. On 28 Dec 2026 Serbia's election
  // thread (213 outlets) opened with Trump's 25 Dec remarks on the factory blasts, joined through "Serbia to elect president in
  // shadow of deadly factory blasts", so the claim ledger built on it gave a new analyst the wrong first report.
  pairs.sort((p, q) => q[0] - p[0] || p[1] - q[1] || p[2] - q[2]);
  const add = (A, B) => { for (const [x, n] of B) A.set(x, (A.get(x) || 0) + n); };
  const CR = VR.map((v) => new Map(v)), CW = VW.map((v) => new Map(v));
  for (const [, a, b] of pairs) {
    const ra = root(a), rb = root(b); if (ra === rb) continue;
    if (cos(CW[ra], CW[rb]) < MERGE_W * JOINED && cos(CR[ra], CR[rb]) < MERGE * JOINED) continue;
    const keep = Math.min(ra, rb), drop = Math.max(ra, rb);
    add(CR[keep], CR[drop]); add(CW[keep], CW[drop]); up[drop] = keep;
  }
  threads.forEach((B, b) => {
    const a = root(b); if (a === b) return;
    const A = threads[a];
    B.ix.forEach((i) => { owner[i] = A.n; A.ix.push(i); });
    A.words = [...new Set([...A.words, ...B.words])].slice(0, 12);
    B.gone = true;
  });
  const out = [], repsOf = new Map();
  for (const t of threads.filter((x) => !x.gone)) {
    const ix = t.ix.sort((a, b) => R[a].ms - R[b].ms);
    const nOut = outletsIn(ix);
    if (nOut < 2 || ix.length < 3) continue;
    const reps = ix.map((i) => R[i]);
    // stories inside the thread: the near-identical groups, each counted by outlet
    const sg = new Map();
    for (const i of ix) { const k = gOf[i]; if (!sg.has(k)) sg.set(k, []); sg.get(k).push(i); }
    const sub = [...sg.values()].map((l) => {
      const by = new Map(); for (const i of l) if (!by.has(R[i].outlet)) by.set(R[i].outlet, i);
      const first = l[0], lead = l.find((i) => !R[i].orig) ?? first;
      return { lead, first, ix: l, n: by.size, part: partOf(R[lead].title) };
    });
    const k = { state: 0, public: 0, other: 0 }, o = { dom: 0, out: 0, unk: 0 }, seenO = new Set();
    reps.forEach((r) => { if (seenO.has(r.outlet)) return; seenO.add(r.outlet); k[r.kind]++; o[r.home]++; });
    // the lead: the biggest story's English headline, preferring one that names the country
    // (an outlet's own English headline, not a machine translation, among the stories at least half as big as the biggest)
    const top = Math.max(...sub.map((x) => x.n));
    const own = (x) => !/m/.test(R[x.lead].flags) && !R[x.lead].orig;
    const big = sub.slice().sort((a, b) => (b.n * 2 >= top && own(b)) - (a.n * 2 >= top && own(a)) || b.n - a.n || a.first - b.first)[0];
    const lead = R[big.lead];
    // every report row, newest last, capped; counts always say the whole
    // past the cap the first reports and the newest are kept, so the start and the latest turn both show
    const rows = ix.length > MAX_ROWS ? [...ix.slice(0, 30), ...ix.slice(ix.length - (MAX_ROWS - 30))] : ix;
    const rowAt = new Map(rows.map((i, j) => [i, j]));
    const parts = {};
    for (const s of sub) { (parts[s.part] = parts[s.part] || []).push(s); }
    const P = [HAPPENED, ...PARTS.map(([key, label, sub]) => [key, label, sub])]
      .map(([key]) => [key, (parts[key] || []).sort((a, b) => b.n - a.n || R[a.first].ms - R[b.first].ms)
        .map((s) => [s.ix.filter((i) => rowAt.has(i)).map((i) => rowAt.get(i)), s.n]).filter((s) => s[0].length)])
      .filter(([, l]) => l.length);
    // how it developed: the first report of each story, in time order
    const dev = sub.slice().sort((a, b) => R[a.first].ms - R[b.first].ms).filter((s) => rowAt.has(s.first)).slice(0, 14).map((s) => rowAt.get(s.first));
    // names the thread mentions, most mentioned first, without the country's own names
    const nm = new Map();
    for (const r of reps) for (const x of names.find(r.title)) if (!(opt.skipName && opt.skipName(x))) nm.set(x, (nm.get(x) || 0) + 1);
    const nameList = [...nm].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MAX_NAMES);
    const links = reps.map((r) => r.link).sort();
    repsOf.set(sha(links.join("\n")).slice(0, 12), reps);
    out.push({
      id: sha(links.join("\n")).slice(0, 12), t: lead.title, u: lead.link, s: lead.outlet,
      d0: reps[0].date, d: reps[reps.length - 1].date, n: nOut, r: reps.length, k, o, w: t.words.slice(0, 6),
      fp: sha(JSON.stringify(links)),
      // [outlet, kind, home, outlet's country, date, link, headline, machine translated 1/0, country inferred 1/0, story index]
      rows: rows.map((i) => { const r = R[i]; return [r.outlet, r.kind, r.home, r.occ || "", r.date, r.link, r.title, /m/.test(r.flags) ? 1 : 0, r.how === "inferred" ? 1 : 0]; }),
      parts: P, dev, names: nameList.map(([x, c]) => [x, c]),
      // who gives another outlet as its source, and who shares another's wording (tools/lineage_lib.mjs), over every report
      lin: lineage(reps.map((r) => ({ outlet: r.outlet, link: r.link, title: r.title, ms: r.ms, mt: /m/.test(r.flags), approx: /s/.test(r.flags) })), (j) => rowAt.get(ix[j])),
    });
  }
  // opt.members: every report of each thread, for the trails (tools/trails_lib.mjs); rows alone stop at MAX_ROWS
  const list = out.sort((a, b) => b.n - a.n || b.r - a.r || (b.d > a.d ? 1 : -1)), max = opt.max || MAX_THREADS;
  if (opt.members) list.forEach((t, i) => opt.members.push({ id: t.id, n: t.n, t: t.t, u: t.u, rows: t.rows, reps: repsOf.get(t.id), listed: i < max }));
  return list.slice(0, max);
}

/** Connections: for each name a thread mentions, the other headlines in the pool (any country) that name it.
 *  all: [{cc, title, outlet, link, date, ms, thread: "cc:id" | ""}], index: Map name -> indices into all. Mutates threads.
 *  Each line says whether it shares the event's own words (the same event told elsewhere, 1) or not (another story, 0); other
 *  stories come first, as they are the connections a reader would not find in the thread itself. */
export function connect(threadsByCc, all, index, maxHits) {
  for (const [cc, threads] of threadsByCc) for (const t of threads) {
    const mine = new Set(t.rows.map((r) => r[5])), ev = new Set(t.w);
    // a name in more than maxHits headlines (Trump, Russia, Europe) connects everything and so nothing; one the thread names only
    // once and the pool names often (America, CNN) says little about this event
    t.names = t.names.filter(([x, c]) => { const h = (index.get(x) || []).length; return h <= maxHits && (c >= 2 || h <= 20); }).map(([x, c]) => {
      const hits = (index.get(x) || []).map((i) => all[i]).filter((a) => !mine.has(a.link));
      const seenT = new Set(), list = [];
      const rel = (a) => { let n = 0; for (const w of stems(a.title)) if (ev.has(w) && ++n >= 2) return 1; return 0; };
      const H = hits.map((a) => [a, rel(a)]).sort((p, q) => p[1] - q[1] || (q[0].cc === cc) - (p[0].cc === cc) || q[0].ms - p[0].ms);
      for (const [a, r] of H) {
        // one line per other thread: the first headline found stands for it
        if (a.thread) { if (seenT.has(a.thread) || a.thread === cc + ":" + t.id) continue; seenT.add(a.thread); }
        list.push([a.cc, a.date, a.outlet, a.link, a.title, a.thread || "", r]);
        if (list.length >= MAX_LINKS) break;
      }
      return [x, c, hits.length, list];
    });
  }
}
