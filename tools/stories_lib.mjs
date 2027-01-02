// Story coverage: the pure parts (no files, no network), shared by tools/news_stories.mjs and tests/stories.test.mjs.
// For one country, headlines from the news pool (data/live/news-index rows) that are filed under it or name it are grouped into
// stories (the same near-identical-wording rule as the daily summary, tools/daily_lib.mjs), and each story says how many outlets
// carried it, who owns them (state, public, private or independent) and where they are based (this country or elsewhere).
// A blindspot is a story one side carried and the other did not, while that other side was publishing:
//   state-only    only state media carried it (an official line no other outlet matched);
//   state-silent  three or more other outlets carried it, and this country's state media, active in the window, did not;
//   outside-only  three or more outlets based elsewhere carried it, and this country's own outlets, active in the window, did not.
// Grouping is by headline words (then joined by the rarer words whole groups share, joinEvents), and many headlines are machine translated, so a story told in other words is missed:
// counts are a floor, and a blindspot means "no matching headline in the outlets OSAP reads", never "not reported".
// Every line is an outlet's own headline and link; nothing is judged or added. Rebuildable at any time from the pool.
import crypto from "node:crypto";
import { words, unent } from "./daily_lib.mjs";
import { buildThreads, quakeSize, quakeMid, otherQuake } from "./threads_lib.mjs";
import { voices } from "./voices_lib.mjs";
import { breaking, newLead, core, breakingFirst, burstWithin, BR_LINKS, BR_KEEP } from "./breaking_lib.mjs";

export const SCHEMA = "osap-stories/1";
export const HOURS = 72, MAX_STORIES = 40, MAX_BLIND = 15, MIN_BLIND = 3;
// a side counts as publishing when it filed at least this many headlines for the country in the window. State media count
// only from the state feeds OSAP reads itself (flag g in the pool): a search finds a state agency's stories only now and then,
// so its silence there says nothing
export const ACTIVE_STATE = 20, ACTIVE_HOME = 10;

/** outlet name as the pool writes it, without the aggregator note: "Reuters on MSN (via Bing News search)" -> "Reuters" */
export const outletName = (o) => String(o || "").replace(/\s*\(via [^)]*\)\s*$/i, "").replace(/\s+on MSN$/i, "").trim();

/** Who owns an outlet and where it is based.
 *  feeds: tools/news_feeds.json feeds; owners: tools/outlet_owners.json; seen: Map name -> Map cc -> rows (for inference). */
export function outletBook(feeds, owners, seen) {
  const home = new Map(), state = new Set(), regional = new Set();
  for (const f of feeds || []) {
    if (f.search || !f.outlet) continue;
    const k = f.outlet.toLowerCase();
    // a regional feed (covers) is filed under one of the countries it covers, which says nothing about where the outlet is based
    // (5 Dec 2026: Middle East Eye and Middle East Monitor, both in London, showed as based in Bahrain)
    if (f.covers) regional.add(k);
    if (!home.has(k)) home.set(k, new Set());
    home.get(k).add(f.cc === "oki" ? "jp" : f.cc);
    if (f.state) state.add(k);
  }
  const rx = (l) => (l || []).map(([p, cc]) => [new RegExp(p, "u"), cc]);
  const S = rx(owners && owners.state), P = rx(owners && owners.public), B = rx(owners && owners.based);
  const memo = new Map();
  function of(name) {
    const k = outletName(name).toLowerCase();
    if (memo.has(k)) return memo.get(k);
    let kind = state.has(k) ? "state" : "other", cc = null, how = "";
    const s = S.find(([r]) => r.test(k)), p = !s && P.find(([r]) => r.test(k));
    if (s) { kind = "state"; cc = s[1]; how = "list"; }
    else if (p) { kind = kind === "state" ? "state" : "public"; cc = p[1]; how = "list"; }
    // a regional outlet's known base (owners.based) comes before the country its feed is filed under
    const where = !cc && regional.has(k) && B.find(([r]) => r.test(k));
    if (where) { cc = where[1]; how = "list"; }
    if (!cc && home.has(k) && home.get(k).size === 1) { cc = [...home.get(k)][0]; how = "feed"; }
    const based = !cc && B.find(([r]) => r.test(k));
    if (based) { cc = based[1]; how = "list"; }
    // a search result's publisher OSAP does not read directly: based where nearly all of its headlines are filed
    if (!cc && seen && seen.has(k)) {
      const m = seen.get(k), tot = [...m.values()].reduce((a, b) => a + b, 0), top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
      if (tot >= 8 && top && top[1] / tot >= 0.85) { cc = top[0]; how = "inferred"; }
    }
    const v = { kind, cc, how };
    memo.set(k, v);
    return v;
  }
  return { of };
}

/** Countries a headline names through a national institution rather than the country's name (owner, 24 Nov 2026 UTC: AP's "An
 *  unclassified CIA system was breached in a cyberattack" was carried by 50+ outlets in 25 countries within two hours, and
 *  almost none said "United States", so the US Story coverage counted 4 outlets and World never showed it). Whole words, case
 *  as written: acronyms in capitals only, so "nsa" or "gru" inside other words never count. Only bodies that stand for one
 *  state ("Congress" is left out: India has one too). */
const INSTITUTIONS = [
  ["us", /\b(CIA|FBI|NSA|ODNI|DHS|CISA|Pentagon|White House|State Department|Department of (War|Homeland Security)|Justice Department|Capitol Hill)\b/],
  ["gb", /\b(MI5|MI6|GCHQ|Downing Street|Whitehall)\b/],
  ["ru", /\b(Kremlin|FSB|GRU|SVR)\b/],
  ["il", /\b(Mossad|Shin Bet|Knesset)\b/],
  ["cn", /\b(Zhongnanhai|Ministry of State Security)\b/]];
export function ccsOfInstitutions(text) {
  const t = String(text || "");
  return INSTITUTIONS.filter(([, rx]) => rx.test(t)).map(([cc]) => cc);
}

/** a pool row -> a report. [ccs, date, title_en, title_orig, outlet, link, summary, flags, topics, views] */
export function fromRow(r) {
  return { ccs: String(r[0] || "").split(",").filter(Boolean), date: String(r[1] || ""), title: unent(r[2]).trim(), orig: unent(r[3]).trim(),
    outlet: outletName(r[4]), link: String(r[5] || ""), flags: String(r[7] || "") };
}

// group reports of one happening: Jaccard >= 0.4 on headline words, or 4+ shared words covering most of the shorter headline
// (the daily summary's rule), found through a word index so a country's few thousand headlines group in well under a second.
// Two earthquakes are told in the same words, so a headline giving another size never joins (q: the size the group's first sized headline gives)
export function group(items) {
  const groups = [], idx = new Map();
  for (const it of items) {
    const w = new Set(words(it.title)), q = quakeSize(it.title);
    if (!w.size) { groups.push({ w, items: [it] }); continue; }
    const cand = new Map();
    w.forEach((x) => { const l = idx.get(x); if (l) for (const g of l) cand.set(g, (cand.get(g) || 0) + 1); });
    let best = null, bj = 0;
    for (const [g, inter] of cand) {
      if (otherQuake(q, g.q)) continue;
      const j = inter / (w.size + g.w.size - inter || 1), cover = inter / (Math.min(w.size, g.w.size) || 1);
      if ((j >= 0.4 || (inter >= 4 && cover >= 0.6)) && j > bj) { best = g; bj = j; }
    }
    const g = best || { w: new Set(), items: [] };
    if (!best) groups.push(g);
    g.items.push(it); if (g.q == null) g.q = q;
    w.forEach((x) => { if (!g.w.has(x)) { g.w.add(x); if (!idx.has(x)) idx.set(x, []); idx.get(x).push(g); } });
  }
  return groups;
}

// One happening is often told in different words: "FAA orders nationwide ground stop" at home, "United States suspends all
// flights" in a translated headline abroad. Grouping by near-identical wording leaves those as separate stories, and the
// country's own outlets can end up in none of the big ones. So the groups are joined once more, by the words their headlines
// share: each group's words weighted by how rare they are among the country's groups (a word in many groups, such as the
// country's name, counts for little), and two groups joined when that weighted overlap (cosine) is at least EVENT_SIM, they
// share at least EVENT_WORDS words found in no more than 2% of the groups, and their times are within EVENT_HOURS of each other.
// A joined story's words are compared again as a whole before each further join (below), so one headline about two events
// cannot run the joining on from one story to the next. Checked on
// 14 Nov 2026 against 26 large countries' top stories: the FAA ground stop went from 6 foreign outlets to 47 with 11 American.
export const EVENT_SIM = 0.25, EVENT_WORDS = 3, EVENT_HOURS = 12, EVENT_RARE = 0.02;
//
// The test sits on an edge for a big story: its own headlines make its words common, so "bill" was rare at 02:00Z on 28 Dec 2026
// and not at 02:30Z, and "Trump won't sign the chip bill" left and rejoined the story it reversed from one refresh to the next.
// opt.prev (link -> story in the replay before, steadyEvents) gives those groups back their story: a group of KEEP_REPORTS or more
// reports the last replay had in one story stays in it while its words still match the rest of that story (the words in a
// tenth of its other headlines) by at least KEEP_SIM (cosine). It is compared with the story and not with one other group, so a
// single headline about two events cannot chain them together, and its own words never vouch for it.
export const KEEP_SIM = 0.3, KEEP_REPORTS = 3;
export function joinEvents(groups, opt = {}) {
  const prev = opt.prev || null;
  // the story that held most of a group's reports in the replay before (KEEP_REPORTS or more of them), or null
  const was = (g) => {
    if (!prev) return null;
    const c = new Map(); let n = 0;
    for (const i of g.items) { const s = prev.get(i.link); if (s != null) { c.set(s, (c.get(s) || 0) + 1); n++; } }
    for (const [s, k] of c) if (k * 2 > n && k >= KEEP_REPORTS) return s;
    return null;
  };
  const sim = opt.sim || EVENT_SIM, need = opt.words || EVENT_WORDS, gap = (opt.hours || EVENT_HOURS) * 36e5;
  const G = groups.map((g) => { const t = g.items.map((i) => i.ms).filter(Number.isFinite); return { g, p: was(g), t0: Math.min(...t), t1: Math.max(...t) }; });
  const N = G.length, df = new Map();
  G.forEach(({ g }) => g.w.forEach((x) => df.set(x, (df.get(x) || 0) + 1)));
  const cut = Math.max(3, N * EVENT_RARE), idf = (x) => Math.log((N + 1) / (df.get(x) || 1));
  const norm = G.map(({ g }) => { let s = 0; g.w.forEach((x) => { s += idf(x) ** 2; }); return Math.sqrt(s) || 1; });
  const idx = new Map();
  G.forEach(({ g }, k) => g.w.forEach((x) => { if (df.get(x) <= cut) { if (!idx.has(x)) idx.set(x, []); idx.get(x).push(k); } }));
  const up = G.map((_, k) => k), root = (k) => (up[k] === k ? k : (up[k] = root(up[k])));
  // Every pair that passes is a candidate; the closest pairs join first, and two stories join only while the joined whole still
  // matches: the cosine of their words, each story's words counted over its groups and weighted by reports, must stay at least
  // EVENT_SIM. Two single groups get exactly the pair test, so nothing that joined alone changes; what changes is a chain. On
  // 28 Dec 2026 the 7-report group "Serbia to elect president in shadow of deadly factory blasts" matched the Trump-on-the-blasts
  // groups and the election groups in turn, so the election story (173 outlets, a new analyst's day 3 exercise) opened with Trump's
  // 25 Dec remarks as its first report although the two never matched each other.
  const pairs = [];
  G.forEach((a, i) => {
    const cand = new Map();
    a.g.w.forEach((x) => { const l = idx.get(x); if (l) for (const j of l) if (j > i) cand.set(j, (cand.get(j) || 0) + 1); });
    for (const [j, n] of cand) {
      const b = G[j];
      // times unknown (NaN) never pass, so undated groups are left as they are
      if (n < need || !(a.t0 <= b.t1 + gap && b.t0 <= a.t1 + gap)) continue;
      let sh = 0;
      a.g.w.forEach((x) => { if (b.g.w.has(x)) sh += idf(x) ** 2; });
      const c = sh / (norm[i] * norm[j]);
      if (c >= sim) pairs.push([c, i, j]);
    }
  });
  pairs.sort((p, q) => q[0] - p[0] || p[1] - q[1] || p[2] - q[2]);
  const vec = G.map(({ g }) => { const v = new Map(), m = g.items.length || 1; g.w.forEach((x) => v.set(x, m)); return v; });
  const len = (v) => { let s = 0; v.forEach((c, x) => { s += (c * idf(x)) ** 2; }); return Math.sqrt(s) || 1; };
  const vlen = vec.map(len), size = G.map(({ g }) => quakeMid(g.items.map((i) => i.title)));
  for (const [, i, j] of pairs) {
    const ri = root(i), rj = root(j);
    if (ri === rj || otherQuake(size[ri], size[rj])) continue;
    const A = vec[ri], B = vec[rj];
    let dot = 0; (A.size < B.size ? A : B).forEach((c, x) => { const d = (A.size < B.size ? B : A).get(x); if (d) dot += c * d * idf(x) ** 2; });
    if (dot / (vlen[ri] * vlen[rj]) < sim) continue;
    B.forEach((c, x) => A.set(x, (A.get(x) || 0) + c));
    vlen[ri] = len(A); up[rj] = ri; if (size[ri] == null) size[ri] = size[rj];
  }
  if (prev) {
    const back = new Map();
    G.forEach(({ p }, k) => { if (p != null) { if (!back.has(p)) back.set(p, []); back.get(p).push(k); } });
    // how many headlines use each word, and the words in at least `share` of n headlines
    const count = (items) => { const c = new Map(); for (const i of items) for (const x of new Set(words(i.title))) c.set(x, (c.get(x) || 0) + 1); return c; };
    const size = (w) => { let s = 0; w.forEach((x) => { s += idf(x) ** 2; }); return Math.sqrt(s) || 1; };
    for (const l of back.values()) {
      if (l.length < 2) continue;
      const all = new Map(), own = l.map((k) => count(G[k].g.items)), N1 = l.reduce((n, k) => n + G[k].g.items.length, 0);
      own.forEach((c) => c.forEach((n, x) => all.set(x, (all.get(x) || 0) + n)));
      let first = -1;
      l.forEach((k, q) => {
        // the rest of the story, without this group: its own words must not vouch for it
        const n = G[k].g.items.length, rest = new Set(), w = new Set();
        all.forEach((c, x) => { if (c - (own[q].get(x) || 0) >= Math.max(2, (N1 - n) * 0.1)) rest.add(x); });
        own[q].forEach((c, x) => { if (c >= n * 0.2) w.add(x); });
        let sh = 0; w.forEach((x) => { if (rest.has(x)) sh += idf(x) ** 2; });
        if (sh / (size(rest) * size(w)) < (opt.keep || KEEP_SIM)) return;
        if (first < 0) first = k; else up[root(k)] = root(first);
      });
    }
  }
  const by = new Map();
  G.forEach(({ g }, k) => {
    const r = root(k);
    if (!by.has(r)) by.set(r, { w: new Set(), items: [] });
    const m = by.get(r);
    g.w.forEach((x) => m.w.add(x));
    m.items.push(...g.items);
  });
  const out = [...by.values()];
  out.forEach((m) => m.items.sort((x, y) => x.ms - y.ms));
  return out;
}

// The country's stories at `end`, steady from one refresh to the next: the grouping is replayed from the pool at the last
// STEADY_STEPS even hours (UTC, so refreshes minutes apart replay the same moments), each replay keeping together what the one
// before it joined. Nothing is saved between builds: the same pool and the same end always give the same stories.
// rows: reports with ms, oldest first, reaching STEADY_STEPS * STEADY_HOURS further back than the window; groups: group() of the
// window itself. Replayed on 28 Dec 2026, 00:00Z to 04:00Z: the chip bill's reversal stayed in its story at every half hour (88 to
// 95 outlets), where one pass moved it between stories of 15 and 78. It does not stop every change of shape: stories of 20+ outlets
// that changed between two half hours went from 5.4% to 4.5% on 28 Dec, 8.8% to 8.7% on 26 Dec and 9.6% to 10.3% on 23 Dec. A KEEP_SIM
// of 0.25 changed less but kept the Pope's Christmas message in the Ukraine truce story.
export const STEADY_STEPS = 6, STEADY_HOURS = 2;
export function steadyEvents(rows, groups, end, hours = HOURS, opt = {}) {
  const step = STEADY_HOURS * 36e5, last = Math.floor((end - 1) / step) * step;
  let prev = null;
  for (let i = STEADY_STEPS - 1; i >= 0; i--) {
    const t = last - i * step;
    const J = joinEvents(group(rows.filter((r) => r.ms >= t - hours * 36e5 && r.ms <= t)), { ...opt, prev });
    prev = new Map();
    J.forEach((g, n) => g.items.forEach((r) => prev.set(r.link, n)));
  }
  return joinEvents(groups, { ...opt, prev });
}

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const same = (a, b) => a === b || (a === "jp" && b === "oki") || (a === "oki" && b === "jp");

/** does any of these reports carry a headline close to the story's? A looser test than grouping, so a blindspot is claimed only
 *  when nothing on the silent side comes near it: two shared words, leaving out the words common on that side (the country's own
 *  name, its leaders, "war"), which every one of its headlines shares */
export function silentSide(reports) {
  const df = new Map(), W = reports.map((r) => new Set(words(r.title)));
  W.forEach((w) => w.forEach((x) => df.set(x, (df.get(x) || 0) + 1)));
  const cut = Math.max(3, reports.length * 0.08), common = new Set([...df].filter(([, n]) => n > cut).map(([x]) => x));
  return { W, common };
}
function near(lead, side) {
  const W = new Set(words(lead).filter((x) => !side.common.has(x)));
  if (W.size < 2) return true;
  return side.W.some((w) => { let n = 0; for (const x of w) if (W.has(x) && ++n >= 2) return true; return false; });
}

/** Build one country's stories. reps: reports filed under or naming cc; book: outletBook(); named(text) -> country ids in text. */
function vOf(src, facts) {
  const v = voices(src.map((r) => ({ outlet: r.outlet, kind: r.kind, occ: r.occ, ms: r.ms, link: r.link, title: r.title })), facts || null);
  return { v: v.n, vs: v.st };
}
export function buildCountry(cc, reps, book, named, opt = {}) {
  const end = opt.end || Date.now(), from = end - (opt.hours || HOURS) * 36e5;
  const ms = (d) => Date.parse(String(d).slice(0, 16) + "Z");
  const seenLink = new Set(), seenCopy = new Set(), R = [];
  // one article an outlet files under two sections has two links but the same headline at the same minute: it is one report
  // (5 Dec 2026: Anadolu's Gaza tents story at /en/middle-east/ and /en/world/ was listed twice under All reports)
  const copyKey = (r) => outletName(r.outlet).toLowerCase() + "\n" + String(r.title).toLowerCase().replace(/\s+/g, " ").trim() + "\n" + String(r.date).slice(0, 16);
  const copies = []; // for the trails: a second link of an article already kept
  for (const r of reps) {
    if (opt.trails && r.link && r.title && !seenLink.has(r.link) && seenCopy.has(copyKey(r))) copies.push([r.link, copyKey(r)]);
    if (!r.link || seenLink.has(r.link) || !r.title || seenCopy.has(copyKey(r))) continue;
    const t = ms(r.date);
    // some outlets stamp local time without a zone, so a report can look up to 14 hours ahead; it still counts
    if (!isFinite(t) || t < from || t > end + 14 * 36e5) continue;
    seenLink.add(r.link); seenCopy.add(copyKey(r));
    const o = book.of(r.outlet), kind = /g/.test(r.flags) ? "state" : o.kind;
    const home = !o.cc ? "unk" : same(o.cc, cc) ? "dom" : "out";
    R.push({ ...r, ms: t, kind, occ: o.cc, how: o.how, home, about: !!named && named(r.title).some((c) => same(c, cc)) });
  }
  R.sort((a, b) => a.ms - b.ms);
  const stateRows = R.filter((r) => r.kind === "state" && r.home !== "out"), homeRows = R.filter((r) => r.home === "dom");
  const outletsOf = (l) => new Set(l.map((r) => r.outlet)).size;
  const stateRead = stateRows.filter((r) => /g/.test(r.flags));
  const active = { state: stateRead.length >= ACTIVE_STATE, home: homeRows.length >= ACTIVE_HOME };
  const stateSide = silentSide(stateRows), homeSide = silentSide(homeRows);
  // the window's reports and those just before it, for the replays (steadyEvents)
  const early = from - STEADY_STEPS * STEADY_HOURS * 36e5, seenOld = new Set(), old = [];
  for (const r of reps) {
    const t = ms(r.date);
    if (!(t >= early && t < from) || !r.link || !r.title || seenLink.has(r.link) || seenOld.has(r.link)) continue;
    seenOld.add(r.link); old.push({ link: r.link, title: r.title, ms: t });
  }
  old.sort((a, b) => a.ms - b.ms);
  const out = [], groups = group(R), events = steadyEvents(old.concat(R), groups, end, opt.hours || HOURS);
  for (const g of events) {
    const by = new Map();
    for (const r of g.items) if (!by.has(r.outlet)) by.set(r.outlet, r);
    const src = [...by.values()];
    if (src.length < 2) continue;
    const k = { state: 0, public: 0, other: 0 }, o = { dom: 0, out: 0, unk: 0 };
    src.forEach((r) => { k[r.kind]++; o[r.home]++; });
    // the lead: the country's own outlet in its own words if one carried it (its national news should read as such), else a
    // headline that names the country, in English if there is one, earliest first
    let lead = src.find((r) => r.home === "dom" && !r.orig) || src.find((r) => r.about && !r.orig) || src.find((r) => !r.orig) || src[0];
    const ownState = src.filter((r) => r.kind === "state" && r.home !== "out").length;
    // one blindspot a story: no outlet at home at all says more than no state outlet, so it is tested first
    let b;
    if (k.state === src.length) b = "state-only";
    else if (o.out >= MIN_BLIND && !o.dom && !o.unk && active.home && src.some((r) => r.about) && !near(lead.title, homeSide)) b = "outside-only";
    else if (src.length - k.state >= MIN_BLIND && !ownState && active.state && !near(lead.title, stateSide)) b = "state-silent";
    // breaking now (tools/breaking_lib.mjs): led by a headline of the new reports, not one from before the event. That a side has
    // not carried it says nothing yet, so it is no blindspot until it has stopped breaking
    const br = b === "state-only" ? null : breaking(g.items, end);
    if (br) { b = undefined; if (!br.items.includes(lead)) lead = newLead(br.items); }
    // no outlet at home, yet it burst in the last day under headlines that name the country: a real story here, so World keeps it
    const wk = b === "outside-only" && burstWithin(g.items, end, BR_KEEP);
    const links = src.map((r) => r.link).sort();
    out.push({ id: sha(links.join("\n")).slice(0, 12), t: lead.title, u: lead.link, s: lead.outlet, d0: g.items[0].date, d: g.items[g.items.length - 1].date,
      n: src.length, k, o, b, ...(wk ? { wk: 1 } : {}), fp: sha(JSON.stringify(links)),
      // n: outlets that reported it in the last 3 hours, d0: the earliest of those reports, at: when this was worked out, w: the
      // words most of them share, l: their links
      ...(br ? { br: { n: br.n, d0: br.d0, at: new Date(end).toISOString().slice(0, 16), w: core(br.items), l: br.items.map((r) => r.link).slice(-BR_LINKS) } } : {}),
      // how many separate voices can sit behind those outlets (tools/voices_lib.mjs, an upper bound): v = at most this many,
      // vs of them state media. Today's coverage bar shows it beside the outlet count (owner 2026-12-21, Today step two).
      ...vOf(src, opt.facts),
      // [outlet, kind, home, outlet's country, date, link, its headline, machine translated 1/0, country inferred 1/0]
      src: src.sort((a, b2) => (a.ms - b2.ms)).map((r) => [r.outlet, r.kind, r.home, r.occ || "", r.date, r.link, r.title, /m/.test(r.flags) ? 1 : 0, r.how === "inferred" ? 1 : 0]) });
  }
  const last = (s) => s.d;
  const rank = (a, b) => b.n - a.n || (last(b) > last(a) ? 1 : last(b) < last(a) ? -1 : 0);
  const top = out.filter((s) => !s.b || s.n >= MIN_BLIND || s.b === "state-only").sort(rank);
  const stories = breakingFirst(top.filter((s) => !s.b), (s) => s.br).list.slice(0, MAX_STORIES);
  const blind = ["state-only", "state-silent", "outside-only"].flatMap((t) => top.filter((s) => s.b === t).slice(0, MAX_BLIND));
  const all = breakingFirst([...stories, ...blind].sort(rank), (s) => s.br).list.map((s) => { if (!s.b) delete s.b; return s; });
  const members = opt.trails ? [] : null;
  const threads = opt.names ? buildThreads(R, groups, opt.names, { skipName: opt.skipName, members }) : null;
  // what the trails of every report are made from (tools/trails_lib.mjs): the threads listed here, and every other group
  const kept = new Map(copies.length ? R.map((r) => [copyKey(r), r]) : []);
  if (members) opt.trails({ R, copies: copies.map(([u, k]) => [u, kept.get(k)]).filter((c) => c[1]), threads: members.filter((t) => t.listed).map((t) => ({ id: t.id, n: t.n, t: t.t, u: t.u, rows: t.rows, reps: t.reps })),
    rest: [...members.filter((t) => !t.listed).map((t) => t.reps), ...events.map((g) => g.items)] });
  return { cc, hours: opt.hours || HOURS, reports: R.length, outlets: outletsOf(R),
    sides: { state: outletsOf(stateRows), stateReports: stateRows.length, stateRead: [...new Set(stateRead.map((r) => r.outlet))].sort(), home: outletsOf(homeRows),
      homeReports: homeRows.length, active },
    stories: all,
    // story threads (tools/threads_lib.mjs): every headline of one event in layers, when the caller gives the name book
    ...(threads ? { threads } : {}) };
}
