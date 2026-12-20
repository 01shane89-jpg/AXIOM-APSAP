// The paper behind the headline (rules paper-v1), the pure parts (no files, no network), shared by tools/papers.mjs and
// tests/papers.test.mjs. Weekly firsts 21 Dec 2026, idea 3.
// A claim ledger's reports often rest on a document: a vote record, a court filing, a UN statement, a written ministerial
// statement, a regulator's notice, an agency advisory, a research report. OSAP already reads many of these as official and
// research feeds (tools/refresh_dense.mjs, data/live/x/). This proposes, beside a ledger, the documents OSAP holds that may be
// the one its reports describe, each with the reasons it was matched. A machine proposal by fixed word rules, never a finding:
// a match may relate, it does not show the story rests on it, and a story can rest on a document OSAP does not read.
// Rule (paper-v1), a document is proposed for a ledger when all hold:
//   - it comes from a document feed (DOC_CATS, not SKIP_FEEDS, not commentary, not a sanctions list that names people);
//   - it is dated from WINDOW_BEFORE days before the ledger's first report OSAP holds to WINDOW_AFTER days after its latest;
//   - it shares the story's words: the ledger's seed words plus words in at least a fifth of its headlines (storyWords). A word
//     found in more than a quarter of one feed's documents is that feed's boilerplate ("Lords" in every written statement) and
//     does not count; and either three words are shared and one is rare in all the news OSAP reads (sharp), or two are shared,
//     one is sharp and few documents carry it (at most DOC_FEW of all OSAP holds) and the headlines name the kind of document
//     (CUES: "lawsuit" for a court record, "Senate" for a vote), or three are shared, the headlines name the kind and two shared
//     words are rare among all the documents OSAP holds (at most DOC_RARE of them: "Epstein" and "veto" in a vote record,
//     where both are everywhere in the news).
// At most MAX_PER proposals per ledger, best first.
import { stems } from "./threads_lib.mjs";

export const PSCHEMA = "osap-papers/1";
export const RULES = "paper-v1";
export const DOC_RARE = 3, DOC_FEW = 10, WINDOW_BEFORE = 10, WINDOW_AFTER = 1, MAX_PER = 3, FEED_COMMON = 0.25, FEED_MIN = 20, SHARE_ROWS = 0.2;
// document feeds by category (data/live/x/feeds.js "cat")
export const DOC_CATS = new Set(["Analysis", "Politics", "Legal", "Cyber", "Defense", "Events", "Security"]);
// feeds in those categories that are not documents a report rests on: OSAP's own sweeps, network measurements, commentary
// sites, and outside claims of disinformation
export const SKIP_FEEDS = new Set(["headline-edits", "wiki-edit-surge", "wiki-events", "ripe-routing", "ioda-all", "ooni", "c2",
  "attack-groups", "elections", "hdx", "euvsdisinfo", "tt-globalvoices", "usgs-blast", "sat-pass",
  // a civil case's caption can name a private person (doctrine: no private names unless sanctioned or charged), so court
  // records wait until captions are screened
  "court-records"]);
export const isDocFeed = (id, meta, commercial) => !!meta && DOC_CATS.has(meta.cat) && !SKIP_FEEDS.has(id) && !/^tt-conv-/.test(id) &&
  !/sanction/.test(id) && !(commercial && meta.nc);
// the kind of document a feed holds, and the headline words that name that kind
export const CUES = [
  [/^tt-|^ncsc$/, "research or analysis", /\b(report|study|research|analysis|finds|found|survey|paper)\b/i],
  [/^court-records$/, "court record", /\b(lawsuits?|sues?|sued|suing|court|judge|filing|indict\w*|charged|ruling)\b/i],
  [/^us-congress$/, "vote record", /\b(bill|senate|house|congress|vote[sd]?|act|veto\w*|override\w*|passe[sd])\b/i],
  [/^fedreg|^fara|^lda/, "U.S. Government notice", /\b(rule|notice|regulation|registration|registered|lobby\w*|export)\b/i],
  [/^uk-statements$/, "written ministerial statement", /\b(statement|parliament|minister|mps?|commons|lords)\b/i],
  [/^sec-|^cisa|^kev$|^ncsc/, "filing or advisory", /\b(hack\w*|breach\w*|cyber\w*|vulnerab\w*|ransomware|exploit\w*)\b/i],
  [/^un-news$|^un-pko$/, "UN statement", /\b(UN|U\.N\.|United Nations|Security Council|peacekeep\w*|Guterres|UNIFIL|OCHA|UNICEF|UNHCR|WHO)\b/],
  [/^iaea$/, "IAEA statement", /\b(IAEA|nuclear|uranium|atomic)\b/i],
];
export const kindOf = (id) => { const c = CUES.find(([a]) => a.test(id)); return c ? c[1] : "official record"; };
export const cueOf = (id, heads) => CUES.some(([a, , b]) => a.test(id) && b.test(heads));
const ms = (d) => Date.parse(String(d || "").slice(0, 16) + "Z");

/** A ledger's words: its seed words, and every word (3+ letters) in at least SHARE_ROWS of its headlines (at least two). */
export function storyWords(l) {
  const cnt = new Map(), rows = (l && l.rows) || [];
  for (const r of rows) for (const x of stems(String(r[5] || ""))) cnt.set(x, (cnt.get(x) || 0) + 1);
  const need = Math.max(2, Math.ceil(rows.length * SHARE_ROWS));
  return [...new Set([...((l && l.w) || []), ...[...cnt].filter(([x, n]) => n >= need && x.length > 2).map(([x]) => x)])];
}

/** The documents for one country, prepared once: [{ d: { f, t, x, d, u }, st: Set of stems, t: ms }], and per-feed counts. */
export function prepDocs(docs) {
  const out = [], fdf = new Map(), fn = new Map();
  for (const d of docs || []) {
    const t = ms(d.d); if (!d || !d.t || !/^https?:\/\//.test(String(d.u || "")) || !isFinite(t)) continue;
    const st = stems(String(d.t) + " " + String(d.x || "").slice(0, 300));
    out.push({ d, st, t });
    fn.set(d.f, (fn.get(d.f) || 0) + 1);
    for (const x of st) { const k = d.f + "\n" + x; fdf.set(k, (fdf.get(k) || 0) + 1); }
  }
  return { docs: out, fdf, fn };
}

/** Proposals for one ledger. P: prepDocs(); sharp(word) -> true when the word is rare in all the news OSAP reads;
 *  docN(word) -> how many of all the documents OSAP holds carry it (docCounts).
 *  Returns [{ f, t, u, d, kind, words, sharp, cue, days }] best first, at most MAX_PER. days: the document's date against the
 *  first report OSAP holds, in whole days (negative: before). */
export function match(l, P, sharp, docN) {
  const dN = (x) => (docN ? docN(x) : Infinity);
  if (!l || !P) return [];
  const a = ms(l.d0), b = ms(l.d); if (!isFinite(a) || !isFinite(b)) return [];
  const W = storyWords(l), heads = ((l.rows) || []).map((r) => String(r[5] || "")).join(" \n ");
  const out = [];
  for (const { d, st, t } of P.docs) {
    if (t < a - WINDOW_BEFORE * 864e5 || t > b + WINDOW_AFTER * 864e5) continue;
    const n = P.fn.get(d.f) || 0;
    const sh = W.filter((x) => st.has(x) && !(n >= FEED_MIN && (P.fdf.get(d.f + "\n" + x) || 0) > n * FEED_COMMON));
    if (sh.length < 2) continue;
    const sp = sh.filter((x) => sharp(x)), cue = cueOf(d.f, heads);
    if (!((sh.length >= 3 && sp.length >= 1) || (sh.length >= 2 && cue && sp.some((x) => dN(x) <= DOC_FEW)) || (sh.length >= 3 && cue && sh.filter((x) => dN(x) <= DOC_RARE).length >= 2))) continue;
    out.push({ f: d.f, t: String(d.t), u: String(d.u), d: String(d.d).slice(0, 16), kind: kindOf(d.f), words: sh, sharp: sp, cue, days: Math.round((t - a) / 864e5), score: sh.length + sp.length + (cue ? 1 : 0) });
  }
  // one proposal per link, best first: most shared and rare words, a named kind, then the closest in time
  const seen = new Set();
  return out.sort((x, y) => y.score - x.score || Math.abs(x.days) - Math.abs(y.days) || (x.u < y.u ? -1 : 1))
    .filter((p) => (seen.has(p.u) ? false : (seen.add(p.u), true))).slice(0, MAX_PER).map(({ score, ...p }) => p);
}

/** How many documents carry each word, over every country's prepared documents (a document listed for several countries, as
 *  the think tank lists are, counts once per link). preps: iterable of prepDocs() results. */
export function docCounts(preps) {
  const seen = new Set(), n = new Map();
  for (const P of preps) for (const { d, st } of P.docs) { if (seen.has(d.u)) continue; seen.add(d.u); for (const x of st) n.set(x, (n.get(x) || 0) + 1); }
  return n;
}
