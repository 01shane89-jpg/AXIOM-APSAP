// Daily country summary: the pure parts (no files, no network), shared by tools/refresh_daily.mjs and tests/daily.test.mjs.
// A summary is built for one country from what OSAP already holds for the 24 hours before it is made:
//   - the news pool (data/live/news-index/<day>.js rows; the analyst filter, tools/relevance.json, has already left out sport,
//     celebrity and lifestyle), plus the conflict tabs' reports filed under the country;
//   - official warnings, the U.S. travel advisory, the conflict tabs' counts, the watch list's flashpoints and the country brief.
// Rules only: headlines are grouped into events (near-identical wording), ranked (security words, how many outlets carried it,
// data-set tags, time), and the top ones become "Key events", each with every source link. Nothing is inferred: a line is a
// source's headline with its outlet, and a government or state-media line is marked as a claim.
// An AI draft (refresh_daily.mjs) may replace the top lines and add watch lines; validateAi() keeps only sentences that cite
// sources that exist, so an uncited AI sentence never reaches the page.
import crypto from "node:crypto";
import { fold, relevance } from "./topics_lib.mjs";
import { ccsInText } from "./geo_cc.mjs";
import { mtSuspect } from "./mt_guard.mjs";
import { worldStories, skipInWorld } from "./world_lib.mjs";
import { actorCountryAdded, cutOff } from "./ai_lines.mjs";
import { groundLines, groundStats, GROUND_V } from "./ground.mjs";
import { count as countSources } from "./state_voice.mjs";

export const SCHEMA = "osap-daily/1";
export const MAX_EVENTS = 6, MAX_REFS = 30;
// What to watch lines (flashpoint reports, official warnings, the travel advisory) get their own room past MAX_REFS: on a busy day
// the events fill all 30, and the advisory then lost its State Department link (27 Nov 2026, Thailand). 2 x 8 + 2 + 1 = 19.
export const MAX_WATCH_REFS = 19;
// sections of an outlet's site that are never analyst news, whatever words the headline has ("war" in a football report)
const SOFT_PATH = /\/(sports?|sport-news|football|soccer|cricket|tennis|golf|f1|motorsports?|entertainment|showbiz|celebrit(y|ies)|lifestyle|life-style|style|fashion|beauty|food|recipes?|travel|horoscopes?|astrology|music|movies?|film|tv|television|arts?|culture|books|gaming|games|auto|cars|shopping|deals|brandvoice|sponsored|promoted|advertorial|partner-content)(\/|$)/i;
const STOP = new Set("the a an and or of to in on at for from with by as is are was were be been has have had it its this that these those after over into amid says said say will would could can new more than about up out not no but who what when where how why his her their our your".split(" "));

export const words = (s) => fold(s).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
export function softSection(url) { try { return SOFT_PATH.test(new URL(url).pathname); } catch (e) { return false; } }
export function sha256(o) { return crypto.createHash("sha256").update(typeof o === "string" ? o : JSON.stringify(o)).digest("hex"); }

// a news-index row: [ccs, date, title_en, title_orig, outlet, link, summary, flags, dataSetIds]
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…" };
export const unent = (s) => String(s || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] || m);
export function fromRow(r) {
  return { ccs: String(r[0] || "").split(",").filter(Boolean), date: r[1], title: unent(r[2]), orig: unent(r[3]), outlet: r[4] || "", url: r[5], summary: r[6] || "",
    flags: r[7] || "", sets: String(r[8] || "").split(",").filter(Boolean), via: "news" };
}
// a conflict tab's report (data/live/conflicts/<id>.js items)
export function fromConflict(i, conflict) {
  const en = unent(i.title_en || i.title || "");
  return { ccs: [i.cc].filter(Boolean), date: String(i.date || "").slice(0, 16), title: en, orig: i.title_en && i.title !== i.title_en ? unent(i.title) : "", outlet: i.outlet || "",
    url: i.link, summary: String(i.summary_en || i.summary || "").slice(0, 300), flags: (i.mt && i.mt !== "untranslated" ? "m" : "") + (i.nc ? "n" : "") + (i.state || i.side === "gov" ? "g" : ""),
    sets: [], via: "conflict", conflict: conflict.short || conflict.name, kind: i.kind || "" };
}

// score one report: security words first, then data-set tags; soft sections are dropped by the caller. A national outlet's story
// about another country (its headline names another country and not this one) ranks lower: it is still news, but not this country's.
export function score(R, it, cc) {
  const rel = R ? relevance(R, it.title + " \n " + it.orig + " \n " + it.summary) : "keep";
  let s = rel === "strong" ? 4 : rel === "keep" ? 1 : rel === "drop" ? -6 : 0;
  if (it.sets.some((x) => /attacks|unrest|earthquakes|storms|floods|wildfires|outbreaks|air-crashes|cyber|shipping|south-china-sea/.test(x))) s += 1.5;
  if (it.via === "conflict") s += 1.5;
  if (cc) { const named = ccsInText(it.title); if (named.length && !named.includes(cc) && !(cc === "oki" && named.includes("jp"))) s -= 2.5; else if (named.includes(cc)) s += 0.5; }
  return s;
}

// group reports of one happening: same outlet-free wording (Jaccard >= 0.4, or 4+ shared words covering most of the shorter title)
export function cluster(items) {
  const groups = [];
  for (const it of items) {
    const w = new Set(words(it.title)); it._w = w;
    let best = null, bj = 0;
    for (const g of groups) {
      let inter = 0; w.forEach((x) => { if (g.w.has(x)) inter++; });
      const j = inter / (w.size + g.w.size - inter || 1), cover = inter / (Math.min(w.size, g.w.size) || 1);
      if ((j >= 0.4 || (inter >= 4 && cover >= 0.6)) && j > bj) { best = g; bj = j; }
    }
    if (best) { best.items.push(it); it._w.forEach((x) => best.w.add(x)); } else groups.push({ w: new Set(w), items: [it] });
  }
  return groups;
}

export const BRIEF_MAX_DAYS = 30;
// true when a brief dated asof (YYYY-MM-DD...) is no more than BRIEF_MAX_DAYS before end (ms); undated or unreadable = not fresh
export function briefFresh(asof, end) {
  const t = Date.parse(String(asof || "").slice(0, 10) + "T00:00:00Z");
  return Number.isFinite(t) && end - t <= BRIEF_MAX_DAYS * 864e5 && t - end <= 864e5;
}

// WHAT TO WATCH LINES AND THEIR SOURCES (23 Dec 2026, ready-to-sell check 3): country brief and conflict tab lines named no source,
// though the brief holds the reports each watch point cites and the tab holds its reports. They ride on the line itself (w.src), not
// in the day's numbered refs: refs are what the AI drafts, Ask and the source check read as "today's sources", and a brief's
// source can be weeks old. Rows have the shape of a ref without a number, so the page draws them the same way.
export const WATCH_SRC_MAX = 4, TAB_SRC_MAX = 3;
const STATE_PUB = /\bstate[- ](news|media|broadcaster|agency|television|tv|radio|owned|run)\b|\bgovernment\b|\bministry\b/i;
/** the sources brief watch point i cites (threat.watch_src holds positions in brief.sources) */
export function briefSrc(b, i) {
  const ids = ((b && b.threat && b.threat.watch_src) || [])[i], seen = new Set();
  return (Array.isArray(ids) ? ids : []).map((k) => ((b && b.sources) || [])[k])
    .filter((s) => s && /^https?:\/\//i.test(String(s.url || "")) && !seen.has(s.url) && seen.add(s.url)).slice(0, WATCH_SRC_MAX)
    .map((s) => ({ title: String(s.title || s.url), outlet: String(s.publisher || ""), url: s.url, date: String(s.date || ""), flags: STATE_PUB.test(s.publisher || "") ? "g" : undefined }));
}
/** recent reports behind a conflict tab's line: of the 7 days it counts, the newest from each of up to three outlets. Telegram posts are
 *  left out: the tab holds no text for them ("Telegram post by ..."), so the row would say nothing, and one busy channel filled all three. */
export function tabSrc(cf, end) {
  const iso = (ms) => new Date(ms).toISOString().slice(0, 16), from = iso(end - 7 * 864e5), to = iso(end), seen = new Set();
  return ((cf && cf.items) || []).filter((i) => i && /^https?:\/\//i.test(String(i.link || ""))).map((i) => trustMt({ ...fromConflict(i, cf), cc: i.cc }))
    .filter((i) => i.title && i.date >= from && i.date <= to && !/\(Telegram\)$/i.test(i.outlet)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .filter((i) => !seen.has(i.outlet) && seen.add(i.outlet)).slice(0, TAB_SRC_MAX)
    .map((i) => ({ title: i.title, orig: i.orig || undefined, outlet: i.outlet, url: i.url, date: i.date, flags: i.flags || undefined, cc: i.cc }));
}
const withSrc = (line, src) => (src && src.length ? { ...line, src } : line);

// build the rules summary for one country. input: { cc, name, end (ms), items (reports), warnings, advisory, conflicts, flashpoints, brief }
export function buildRules(inp, R) {
  const end = inp.end, from = end - 24 * 36e5;
  const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
  // some outlets stamp local time without a zone, so a report can look up to 14 hours "in the future"; it still counts
  const to = iso(end + 14 * 36e5);
  let win = 24, items = pick(inp.items, iso(from), to, R, inp.cc);
  if (items.length < 3) { const w = pick(inp.items, iso(end - 72 * 36e5), to, R, inp.cc); if (w.length > items.length) { items = w; win = 72; } }
  const groups = cluster(items.sort((a, b) => (a.date < b.date ? 1 : -1))).map((g) => {
    const outlets = [...new Set(g.items.map((i) => i.outlet || "unknown outlet"))];
    const top = Math.max(...g.items.map((i) => i._s)), newest = g.items[0].date;
    return { ...g, outlets, rank: top * 2 + Math.min(outlets.length, 5) * 1.5 + (g.items.some((i) => i.via === "conflict") ? 1 : 0), newest };
  }).sort((a, b) => b.rank - a.rank || (a.newest < b.newest ? 1 : -1));
  const refs = [], refOf = new Map();
  const ref = (i, cap = MAX_REFS) => {
    if (refOf.has(i.url)) return refOf.get(i.url);
    if (refs.length >= cap) return 0;
    const n = refs.length + 1;
    refs.push({ n, title: i.title, orig: i.orig || undefined, outlet: i.outlet, url: i.url, date: i.date, via: i.via, conflict: i.conflict, flags: i.flags || undefined });
    refOf.set(i.url, n); return n;
  };
  const events = groups.slice(0, MAX_EVENTS).map((g) => {
    const lead = g.items.find((i) => !/m/.test(i.flags)) || g.items[0];
    const rs = [...new Set(g.items.slice(0, 8).map((i) => ref(i)).filter(Boolean))].slice(0, 6);
    const state = g.items.every((i) => /g/.test(i.flags)), someState = !state && g.items.some((i) => /g/.test(i.flags));
    return { text: lead.title, outlets: g.outlets.slice(0, 6), n: g.outlets.length, refs: rs, when: g.newest, claim: state || undefined, some_state: someState || undefined,
      mt: g.items.every((i) => /m/.test(i.flags)) || undefined, conflict: g.items.find((i) => i.conflict)?.conflict };
  });
  // top lines (rules): the two or three most reported, security-first events, as the outlets put them
  // top lines (rules, no AI): one overview sentence on the most reported event and how much of the day was security news, and the
  // top security event when it is a different one. Words are the outlets' own; nothing is judged.
  const sec = groups.filter((g) => Math.max(...g.items.map((i) => i._s)) >= 3.5).length, bluf = [];
  const say = (e) => "“" + e.text.replace(/[.\s]+$/, "") + "”" + (e.claim ? " (state media or official, a claim)" : "") + " (" + (e.n > 1 ? e.n + " outlets" : e.outlets[0]) + ")";
  if (events.length) {
    bluf.push({ text: `${items.length} relevant report${items.length === 1 ? "" : "s"} from ${new Set(items.map((i) => i.outlet)).size} outlet${new Set(items.map((i) => i.outlet)).size === 1 ? "" : "s"} in ${win} hours, ` +
      `${sec} of ${groups.length} event${groups.length === 1 ? "" : "s"} on security, conflict, crime or disasters. ${events[0].n > 1 ? "Most reported" : "Top item"}: ${say(events[0])}.`, refs: events[0].refs.slice(0, 4) });
    const k = events.findIndex((e, j) => j > 0 && groups[j] && Math.max(...groups[j].items.map((i) => i._s)) >= 3.5);
    if (k > 0) bluf.push({ text: `Also reported: ${say(events[k])}.`, refs: events[k].refs.slice(0, 4) });
  }
  const watch = [], wref = (i) => ref(i, MAX_REFS + MAX_WATCH_REFS);
  (inp.conflicts || []).forEach((c) => {
    const s = c.stats && c.stats.reports; if (!s) return;
    watch.push(withSrc({ from: "conflict", text: `${c.name}: ${s.d1 || 0} report${s.d1 === 1 ? "" : "s"} in the last day, ${s.d7 || 0} in 7 days on the conflict tab.`, refs: [], tab: c.id }, c.src));
  });
  // a flashpoint carries the reports that mention it (resolved from the watch list by refresh_daily.mjs), newest first, so the
  // line opens onto them and Print lists them as sources
  (inp.flashpoints || []).slice(0, 2).forEach((f) => watch.push({ from: "flashpoint", text: `${f.title}${f.where ? ", " + f.where : ""}. ${f.why || ""}`.trim(),
    refs: [...new Set((f._reports || []).slice().sort((x, y) => String(y.ts || "").localeCompare(String(x.ts || ""))).slice(0, 8)
      .map((r) => r && /^https?:\/\//i.test(String(r.url || "")) ? wref({ title: r.title, outlet: String(r.source || "").replace(/\s*\(.*\)\s*$/, ""), url: r.url, date: String(r.ts || "").slice(0, 16), via: "flashpoint" }) : 0).filter(Boolean))], fp: f.title }));
  const W = (inp.warnings || []).filter((w) => w.date >= iso(from) && !/lifted|cancel|解除|ended|expired|no longer/i.test((w.title_en || w.title) + " " + (w.summary_en || w.summary || "")));
  if (W.length) {
    const seen = new Set(), top = W.filter((w) => { const k = fold(w.summary_en || w.title_en || w.title).slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 2);
    const agencies = [...new Set(W.map((w) => w.agency).filter(Boolean))].slice(0, 3);
    watch.push({ from: "warning", text: `${W.length} official warning${W.length === 1 ? "" : "s"} issued in the window${agencies.length ? " by " + agencies.join(", ") : ""}` +
      (top.length ? ": " + top.map((w) => String(w.summary_en || w.title_en || w.title).replace(/\s+/g, " ").slice(0, 160)).join("; ") : "") + ". Official statements.",
      refs: top.map((w) => wref({ title: w.title_en || w.title, orig: w.title_en ? w.title : "", outlet: w.agency, url: w.link, date: w.date, via: "warning", flags: "g" + (w.mt ? "m" : "") })).filter(Boolean) });
  }
  const a = inp.advisory;
  if (a && a.level) watch.push({ from: "advisory", text: `U.S. State Department travel advisory: Level ${a.level}${a.level_text ? ", " + a.level_text : ""}${a.date ? " (issued " + a.date + ")" : ""}. A government statement.`,
    refs: [wref({ title: a.title || "Travel advisory", outlet: "U.S. State Department", url: a.link || "https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories.html", date: a.date || "", via: "advisory", flags: "g" })].filter(Boolean) });
  const b = inp.brief;
  // A country brief's watch points are an AI draft written on its as_of day: carried only while that is within BRIEF_MAX_DAYS of the
  // window's end, so a stale draft (all 160 briefs were dated 26 Sep 2026 on 19 Nov) is never shown as today's "What to watch".
  // A refreshed brief (tools/refresh_briefs.mjs) dates its watch points apart (watch_asof); its as_of can move for other updates.
  const wDate = b && b.threat && (b.threat.watch_asof || b.researched || b.as_of);
  if (b && b.threat && Array.isArray(b.threat.watch_points) && briefFresh(wDate, end)) b.threat.watch_points.slice(0, 2).forEach((t, i) => watch.push(withSrc({ from: "brief", text: String(t), refs: [], asof: wDate }, briefSrc(b, i))));
  const out = { schema: SCHEMA, cc: inp.cc, name: inp.name, date: new Date(end).toISOString().slice(0, 10), window: { from: iso(end - win * 36e5) + "Z", to: iso(end) + "Z", hours: win },
    method: "rules", bluf, events, watch, refs,
    basis: { reports: items.length, outlets: new Set(items.map((i) => i.outlet)).size, events: groups.length, conflict: items.filter((i) => i.via === "conflict").length, left_out: inp._soft || 0 },
    gaps: [] };
  if (!items.length) out.gaps.push(`No analyst-relevant reports on ${inp.name} in the ${win} hours to ${iso(end)}Z in the outlets OSAP reads.`);
  else if (out.basis.outlets < 2) out.gaps.push("Only one outlet reported in the window, so nothing here is corroborated.");
  else if (countSources([...new Set(items.map((i) => i.outlet))]) < 2) out.gaps.push("Only state media of one government reported in the window, so nothing here is corroborated.");
  if (win > 24) out.gaps.push("Fewer than 3 reports in the last 24 hours, so the window was widened to 72 hours.");
  return out;
}
// A headline whose machine translation the model invented (tools/mt_guard.mjs: "The 1980s were a time of great success for the
// band." for a Thai flood story) is used in its original words: the invented line would pass the analyst filter, and identical
// inventions for different stories would be grouped as one story carried by several outlets.
export function trustMt(i, now) {
  if (!/m/.test(i.flags || "") || !i.orig || !mtSuspect(i.orig, i.title, now)) return i;
  return { ...i, title: i.orig, orig: "", flags: String(i.flags).replace(/m/g, ""), mt_rejected: true };
}
// A summary already written (the last KEEP days are kept as they were) is checked again with today's guard: a source headline whose
// machine translation now fails it is shown in its original words, the rules-made lines that quote it quote the original, and an
// AI-written line that cites it is dropped, since it may repeat what the translation invented (2026-11-16: "10 injured in
// explosion at Christmas market in Belgium" led the Netherlands summary; the outlets said "Vijf gewonden", five injured). An AI
// summary left with no top line falls back to its rules top lines. Returns the number of source headlines changed.
export function scrubDay(d, now) {
  if (!d || !Array.isArray(d.refs)) return 0;
  const bad = [];
  // a watch line's own sources (w.src) are headlines too; they have no number, so no AI line can cite one
  for (const r of [...d.refs, ...(d.watch || []).flatMap((w) => (w && w.src) || [])]) {
    if (!/m/.test(r.flags || "") || !r.orig) continue;
    const t = trustMt(r, now);
    if (t.mt_rejected) { bad.push({ n: r.n, en: r.title, orig: r.orig }); r.title = r.orig; delete r.orig; r.flags = t.flags; r.mt_rejected = true; }
  }
  if (!bad.length) return 0;
  const nums = new Set(bad.map((b) => b.n).filter(Boolean));
  const swap = (p) => { if (p && p.text) for (const b of bad) for (const en of [b.en, b.en.replace(/[.\s]+$/, "")]) if (en) p.text = p.text.split(en).join(b.orig); };
  for (const sec of ["events", "rules_bluf", "watch"]) (d[sec] || []).forEach(swap);
  if (d.method === "ai") {
    const keep = (p) => !(p.refs || []).some((n) => nums.has(n));
    const before = (d.bluf || []).length + (d.ai_watch || []).length;
    d.bluf = (d.bluf || []).filter(keep); d.ai_watch = (d.ai_watch || []).filter(keep);
    d.ai_dropped = (d.ai_dropped || 0) + before - d.bluf.length - d.ai_watch.length;
    if (!d.bluf.length) { d.bluf = d.rules_bluf || []; d.method = "rules"; }
  } else (d.bluf || []).forEach(swap);
  d.mt_rechecked = (d.mt_rechecked || 0) + bad.length;
  return bad.length;
}
function pick(items, from, to, R, cc) {
  return (items || []).map((i) => trustMt(i)).filter((i) => i.url && /^https?:\/\//.test(i.url) && i.title && i.date >= from && i.date <= to && !softSection(i.url))
    .map((i) => ({ ...i, _s: score(R, i, cc) })).filter((i) => i._s > -3);
}

// Models sometimes repeat their citations inside the sentence: "(1,2,3)" or "(The Nation Thailand, 2026-11-16T11:28; ...)".
// The page already shows each cited source as a numbered link after the sentence, so these parentheses only add noise (and raw
// ISO times). Only a parenthesis made wholly of source numbers (1 to 3 digits, so a year stays), or wholly of "outlet, ISO time"
// pairs, and only where it closes a clause (before . , ; : or the end), is removed; any other bracketed words stay. assets/osap-daily.js applies the same rule to summaries built before this change.
const CITE_NUMS = /\s*\(\s*\d{1,3}(?:\s*[,;]\s*\d{1,3})*\s*\)(?=\s*[.;,:]|\s*$)/g;
const CITE_SRC = /\s*\((?:[^();]{1,80}?,\s*\d{4}-\d\d-\d\dT\d\d:\d\dZ?\s*;?\s*)+\)(?=\s*[.;,:]|\s*$)/g;
export function stripInlineCites(t) {
  return String(t || "").replace(CITE_NUMS, "").replace(CITE_SRC, "").replace(/\s+([.,;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
}
// An AI line may not call a report confirmed or verified on its own authority (18 Nov 2026: the World BLUF said Iran planned a dirty
// bomb attack "with multiple intelligence reports and news outlets confirming this threat"; the outlets only repeated one
// unverified report). Many outlets repeating a claim is not confirmation, and OSAP never rules a claim true. A line using that
// language is kept only when one of the headlines it cites uses it too (then it is the source's word, e.g. "China confirms summit").
// assets/osap-daily.js applies the same rule to summaries built before this check.
export const CONFIRM_RE = /\b(?:confirm(?:s|ed|ing|ation)?|verif(?:y|ies|ied|ying|ication)|proven|proves|undoubtedly|definitively|beyond doubt)\b/i;
export function overclaims(text, heads) {
  return CONFIRM_RE.test(String(text || "")) && !(heads || []).some((h) => CONFIRM_RE.test(String(h || "")));
}
const headsOf = (refs, ns) => (ns || []).flatMap((n) => { const r = (refs || []).find((x) => x && x.n === n); return r ? [r.title, r.orig] : []; });
// A kept AI summary is checked again with this rule; an AI summary left with no top line falls back to its rules top lines.
// Returns the number of AI lines dropped or cut back.
// The same re-check drops a line that gives an institution the wrong country (tools/ai_lines.mjs actorCountryAdded: "Iran's Senate"
// for the US Senate, World, 20 Nov) and cuts a line that stops mid-sentence back to its last whole sentence (cutOff).
export function dropOverclaims(d) {
  if (!d || d.method !== "ai") return 0;
  let actor = 0, cut = 0;
  const keep = (p) => {
    if (!p || overclaims(p.text, headsOf(d.refs, p.refs))) return false;
    if (actorCountryAdded(p.text, headsOf(d.refs, p.refs))) { actor++; return false; }
    const t = cutOff(p.text);
    if (!t) { cut++; return false; }
    if (t !== p.text) { p.text = t; d.ai_cut = (d.ai_cut || 0) + 1; }
    return true;
  };
  const before = (d.bluf || []).length + (d.ai_watch || []).length;
  const trimmed = d.ai_cut || 0;
  d.bluf = (d.bluf || []).filter(keep); d.ai_watch = (d.ai_watch || []).filter(keep);
  const n = before - d.bluf.length - d.ai_watch.length;
  if (actor) d.ai_actor = (d.ai_actor || 0) + actor;
  if (!n) return (d.ai_cut || 0) - trimmed;
  if (n - actor - cut) d.ai_overclaim = (d.ai_overclaim || 0) + n - actor - cut;
  if (!d.bluf.length) { d.bluf = d.rules_bluf || []; d.method = "rules"; }
  return n + (d.ai_cut || 0) - trimmed;
}
// keep only AI sentences that cite existing sources (a line cut at 400 characters goes back to its last whole sentence; Taiwan,
// 20 Nov, ended "... Matsue-lu due to"), that give no institution the wrong country (tools/ai_lines.mjs) and, given the numbered
// sources, that do not call a report confirmed when no
// cited headline says so); returns null when nothing usable is left
// ctx (the country's name, the OSAP facts the model was given and the window): when given, every kept line is then checked claim
// by claim against the sources it cites (tools/ground.mjs): a line with a number, casualty, harm or date none of them gives is
// dropped, a line naming someone or some place none of them names is kept with that name flagged, and every line carries its
// trace. The result's ground holds the counts.
export function validateAi(o, nRefs, refs, ctx) {
  const v = validateAiFull(o, nRefs, refs, ctx);
  if (!v.bluf.length) return null;
  const { dropped, ...rest } = v;
  return v.ground ? rest : { bluf: rest.bluf, watch: rest.watch };
}
// validateAi without the null: also when no top line is left, and with the lines the source check dropped ({ text, refs, gaps,
// section }), which tools/ground_retry.mjs may try once more. The dropped lines never reach the page.
export function validateAiFull(o, nRefs, refs, ctx) {
  const clean = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
  const ok = (a) => [...new Set((Array.isArray(a) ? a : []).map((x) => +String(x).replace(/\D/g, "")).filter((x) => x >= 1 && x <= nRefs))].slice(0, 6);
  const list = (a, max) => (Array.isArray(a) ? a : []).map((p) => ({ text: cutOff(stripInlineCites(clean(p && p.text, 400).replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, ""))), refs: ok(p && p.refs) }))
    .filter((p) => p.text.length > 15 && p.refs.length && !overclaims(p.text, headsOf(refs, p.refs)) && !actorCountryAdded(p.text, headsOf(refs, p.refs))).slice(0, max);
  let bluf = list(o && o.bluf, 3), watch = list(o && o.watch, 3), ground, dropped = [];
  if (ctx && refs) {
    const b = groundLines(bluf, refs, ctx), w = groundLines(watch, refs, ctx);
    bluf = b.kept; watch = w.kept; ground = groundStats([...b.kept, ...w.kept], [...b.dropped, ...w.dropped]);
    dropped = [...b.dropped.map((x) => ({ ...x, section: "bluf" })), ...w.dropped.map((x) => ({ ...x, section: "watch" }))];
  }
  return ground ? { bluf, watch, ground, dropped } : { bluf, watch, dropped };
}
export const groundCtx = (d) => ({ place: d.name, facts: (d.watch || []).filter((w) => w && w.from !== "brief").map((w) => w.text), window: d.window });
// A kept AI summary (one made before this check, or under an older version of it) is checked again the same way; an AI summary
// left with no top line falls back to its rules top lines. Lines already checked under this version are not checked again.
// Returns the number of lines dropped; sink (an array), when given, receives them ({ text, refs, gaps, section }) for a retry.
export function groundDay(d, sink) {
  if (!d || d.method !== "ai" || !Array.isArray(d.refs)) return 0;
  const fresh = (p) => p && p.g && p.g.v === GROUND_V;
  const lines = [...(d.bluf || []), ...(d.ai_watch || [])];
  if (lines.every(fresh)) return 0;
  const ctx = groundCtx(d), strip = (a) => (a || []).map((p) => (fresh(p) ? p : { text: p.text, refs: p.refs }));
  const b = groundLines(strip(d.bluf), d.refs, ctx), w = groundLines(strip(d.ai_watch), d.refs, ctx);
  d.bluf = b.kept; d.ai_watch = w.kept;
  if (sink) sink.push(...b.dropped.map((x) => ({ ...x, section: "bluf" })), ...w.dropped.map((x) => ({ ...x, section: "watch" })));
  d.ground = groundStats([...b.kept, ...w.kept], [...b.dropped, ...w.dropped]);
  if (!d.bluf.length) { d.bluf = d.rules_bluf || []; d.method = "rules"; d.ground.fell_back = true; }
  return b.dropped.length + w.dropped.length;
}
// ---------- World ("ww") ----------
// The World daily summary (owner 2026-11-16: "a daily summary for world just like the ones for countries"). Same schema, same
// page and same Export PDF as a country's, so nothing on the page is new. Its key events are not grouped again from the whole pool
// (24,000 headlines a day split one story into many); they are the stories every country's Story coverage already groups
// (data/live/stories/<cc>.js, tools/stories_lib.mjs), counted on the outlets that carried each one in the 24 hours, ranked by
// tools/world_lib.mjs worldStories (outlets, +3 for strong analyst news; sport and show business out; at most 2 a country so one
// busy country does not fill the day). Every line is an outlet's own headline and link; nothing is judged.
export const WW = "ww", WORLD_EVENTS = 8, WORLD_PER = 2;
/** stories: Map or [[cc, storiesFile]] of every country's Story coverage; names: cc -> name; conflicts: [{ id, name, stats, cc }] */
export function buildWorld(inp, R) {
  const end = inp.end, from = end - 24 * 36e5, iso = (ms) => new Date(ms).toISOString().slice(0, 16);
  const ms = (d) => Date.parse(String(d || "").slice(0, 16) + "Z"), names = inp.names || {}, nm = (cc) => names[cc] || String(cc).toUpperCase();
  // each story cut to the outlets that carried it in the window (a story of three days still reported today counts its new outlets)
  const cut = new Map(), seen = new Set(); let reports = 0; const outlets = new Set(), countries = new Set();
  for (const [cc, f] of inp.stories instanceof Map ? inp.stories : new Map(inp.stories || [])) {
    if (!f || cc === WW) continue;
    const list = [];
    for (const s of f.stories || []) {
      if (!s || skipInWorld(s)) continue;
      const src = (s.src || []).filter((r) => { const t = ms(r[4]); return isFinite(t) && t >= from && t <= end + 14 * 36e5; });
      if (src.length < 2) continue;
      src.forEach((r) => { if (!seen.has(r[5])) { seen.add(r[5]); reports++; } outlets.add(r[0]); });
      countries.add(cc);
      const lead = src.find((r) => r[5] === s.u) || src.find((r) => !r[7]) || src[0], k = { state: 0, public: 0, other: 0 };
      src.forEach((r) => { k[r[1]] = (k[r[1]] || 0) + 1; });
      list.push({ ...s, t: lead[6] || s.t, u: lead[5], s: lead[0], src, n: src.length, k, d0: src[0][4], d: src[src.length - 1][4] });
    }
    cut.set(cc, { stories: list });
  }
  const top = worldStories(cut, { R, end, hours: 24, max: WORLD_EVENTS, per: WORLD_PER }).stories;
  const refs = [], refOf = new Map();
  const ref = (i) => {
    if (refOf.has(i.url)) return refOf.get(i.url);
    if (refs.length >= MAX_REFS) return 0;
    const n = refs.length + 1;
    refs.push({ n, title: i.title, outlet: i.outlet, url: i.url, date: i.date, via: i.via, flags: i.flags || undefined, where: i.where });
    refOf.set(i.url, n); return n;
  };
  const events = top.map((s) => {
    const lead = s.src.find((r) => r[5] === s.u) || s.src[0], rest = s.src.filter((r) => r !== lead);
    const rs = [lead, ...rest].slice(0, 4).map((r) => ref({ title: r[6] || s.t, outlet: r[0], url: r[5], date: String(r[4] || "").slice(0, 16), via: "news",
      flags: (r[1] === "state" ? "g" : "") + (r[7] ? "m" : ""), where: nm(s.cc) })).filter(Boolean);
    const outs = [...new Set(s.src.map((r) => r[0]))], st = s.k.state || 0;
    return { text: s.t, outlets: outs.slice(0, 6), n: s.n, refs: rs, when: String(s.d || "").slice(0, 16), claim: st === s.n || undefined,
      some_state: (st && st < s.n) || undefined, mt: !!lead[7] || undefined, where: nm(s.cc), cc: s.cc, rel: R ? relevance(R, s.t) : "keep" };
  });
  const bluf = [];
  const say = (e) => "\u201c" + e.text.replace(/[.\s]+$/, "") + "\u201d" + (e.claim ? " (state media or official, a claim)" : "") + " (" + e.n + " outlets, filed under " + e.where + ")";
  if (events.length) {
    bluf.push({ text: `${reports} reports by ${outlets.size} outlets on ${countries.size} countr${countries.size === 1 ? "y" : "ies"} in 24 hours. Most reported worldwide: ${say(events[0])}.`,
      refs: events[0].refs.slice(0, 4) });
    const k = events.findIndex((e, j) => j > 0 && e.rel === "strong");
    if (k > 0) bluf.push({ text: `Also reported: ${say(events[k])}.`, refs: events[k].refs.slice(0, 4) });
  }
  events.forEach((e) => { delete e.rel; });
  // the conflict tabs with the most reports in the last day; each line opens its tab (in its first country)
  const watch = (inp.conflicts || []).filter((c) => c.stats && c.stats.reports && c.stats.reports.d1)
    .sort((a, b) => b.stats.reports.d1 - a.stats.reports.d1).slice(0, 4).map((c) => { const s = c.stats.reports;
      return withSrc({ from: "conflict", text: `${c.name}: ${s.d1} report${s.d1 === 1 ? "" : "s"} in the last day, ${s.d7 || 0} in 7 days on the conflict tab.`, refs: [], tab: c.id, cc: c.cc }, c.src); });
  const out = { schema: SCHEMA, cc: WW, name: inp.name || "World", date: new Date(end).toISOString().slice(0, 10), window: { from: iso(from) + "Z", to: iso(end) + "Z", hours: 24 },
    method: "rules", bluf, events, watch, refs,
    basis: { reports, outlets: outlets.size, events: events.length, countries: countries.size, conflict: 0, left_out: 0 }, gaps: [] };
  if (!events.length) out.gaps.push(`No story was carried by two or more outlets in the 24 hours to ${iso(end)}Z in the outlets OSAP reads.`);
  out.gaps.push("Stories are grouped by their headline words, so a story told in other words is missed and outlet counts are a floor.");
  return out;
}

export function fingerprint(d) { const { fp, made, ...rest } = d; return sha256(rest); }

// Which countries get an AI draft of their top lines, in order (owner 2026-11-18 "close the gap": every country, not only the
// priority ones). World and the originally researched areas, and the countries with an active conflict tab, come first as
// before; then every other country with sources, most reported first. A retry later the same day (skipDone) leaves out the
// countries already drafted today, so each retry reaches further down the list instead of redrafting the same ones.
// ccs: candidate countries (two or more sources and at least one event); priority: list; conflict(cc), reports(cc): numbers;
// doneToday(cc): true when today's kept summary is already an AI draft.
export function aiQueue(ccs, { priority = [], conflict = () => 0, reports = () => 0, doneToday = () => false, skipDone = false } = {}) {
  const rank = (c) => (priority.includes(c) ? 1 : 0) + (conflict(c) ? 1 : 0);
  return ccs.filter((c) => !(skipDone && doneToday(c)))
    .sort((a, b) => rank(b) - rank(a) || reports(b) - reports(a) || (a < b ? -1 : a > b ? 1 : 0));
}

// One shard's part of today's AI queue (.github/workflows/refresh-daily-ai.yml). The 3-hourly rounds in refresh-ai.yml draft
// from the front of the queue (priority and busiest first), so the shards take it from the back, dealt out in turn: the two
// meet in the middle instead of drafting the same countries. shard is "k/n" with k counted from 0; anything else is no shard.
export function shardQueue(queue, shard) {
  const m = /^(\d+)\/(\d+)$/.exec(String(shard || "")); if (!m) return queue;
  const k = +m[1], n = +m[2]; if (!(n > 0) || k >= n) return [];
  return [...queue].reverse().filter((_, i) => i % n === k);
}
// Whether a shard's file for one country should replace the one on main: only a draft made today by the AI, and only where
// main has no AI draft of today yet (a round in refresh-ai.yml may have drafted it meanwhile; that draft stays).
export function takeShardDay(shardDoc, mainDoc, today) {
  const s = shardDoc && shardDoc.days && shardDoc.days[0], m = mainDoc && mainDoc.days && mainDoc.days[0];
  if (!s || s.date !== today || s.method !== "ai") return false;
  return !(m && m.date === today && m.method === "ai");
}
