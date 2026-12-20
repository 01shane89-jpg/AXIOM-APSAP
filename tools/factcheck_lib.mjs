// Go deeper > Check it: the pure parts (no files, no network), shared by tools/refresh_factchecks.mjs, tools/news_stories.mjs and
// tests/factcheck.test.mjs. owner 2026-11-14: "Can we add a fact check to news reports?" Agreed plan: show what a reader needs to
// check a story for themselves, never OSAP's own true or false:
//   1. published fact-checks by fact-checking outlets whose words overlap the story (factMatch), each marked "may relate";
//   2. where reports give different figures (killed, injured, missing, displaced, arrested), the figures side by side (figures);
// (who carried it, and whether only state media did, is worked out on the page from the thread's own counts).
// Rules only, no AI. A fact-check is the fact-checker's finding about a claim, shown as theirs with its link.
import { stems } from "./threads_lib.mjs";

export const FSCHEMA = "osap-factchecks/1";
export const MAX_CHECKS = 4;

/** one feed item as [feed id, ISO date, headline, link, summary] or null (no headline, no web link, no date) */
export function checkItem(feed, i) {
  const title = String(i.title || "").replace(/\s+/g, " ").trim(), link = String(i.link || "").trim();
  const ms = Date.parse(i.date || "");
  if (!title || !/^https?:\/\/[^\s<>"]+$/i.test(link) || !isFinite(ms)) return null;
  const sum0 = String(i.summary || "").replace(/\s+/g, " ").replace(/\s*(The post .{0,200} appeared first on .*|Continue reading.*|Read more.*)$/i, "").trim();
  // a feed whose summary is its page template ("{{x.txt}}") has no summary
  const sum = /\{\{|\}\}/.test(sum0) ? "" : sum0;
  return [feed, new Date(ms).toISOString().slice(0, 16) + "Z", title.slice(0, 300), link, sum.length > 240 ? sum.slice(0, 237).replace(/\s+\S*$/, "") + "…" : sum];
}

/** the checks made ready for matching: the words and names (nameBook.find) of each check's own headline (a summary's words
 *  match far too much: "the Iran war" in a summary ties a toothpaste check to a war story) */
export function prepChecks(items, find) {
  // a check in another language is matched by its English headline (item[5], from tools/translate.mjs) and its names in either
  return items.map((c) => ({ c: [c[0], c[1], c[2], c[3], c[4], c[5] || ""], ms: Date.parse(c[1]), w: stems(c[5] || c[2]),
    nm: new Set([...find(c[2]), ...(c[5] ? find(c[5]) : [])]) }));
}

// offices, bodies and words for a people name no one event ("Prime Minister", "Senate", "Chinese")
const GENERIC = /^(the )?(global voices|banco central|european commission|commission|fiscal[ií]a|ministerio p[uú]blico|procuradur[ií]a|gobierno|governo|presidente|ministro|polic[ií]a|prime minister|president|vice president|minister|ministry|senate|house|congress|parliament|government|cabinet|attorney general|prosecutor'?s? office|supreme court|high court|court|police|army|navy|military|white house|kremlin|pentagon|state department|democrats?|republicans?|opposition|united nations|un|nato|eu|european union|europe|asia|africa|middle east|west|western|world|international|national|federal|central bank|interior|foreign|defense|defence|health|election|elections|commission|council|committee|agency|department|office|governor|mayor|king|queen|pope|church)$/i;
const DEMONYM = /^([A-Z][a-z]+(ese|ian|ish|ean|ic|i)|French|Dutch|Swiss|Greek|Thai|Welsh|Irish|British|English|Spanish|Turkish|Polish)$/;
// words in so many headlines that sharing one says nothing ("Trump", "report", "war")
const COMMON = stems("trump biden putin xi report reports says said new year years war people day days week world news live video videos update updates state states united unit country government official officials");

// words found only in sports headlines (not "league", "goal" or "coach": the Arab League, climate goals, a coach crash)
export const SPORT = /\b(?:football|soccer|futsal|FC|striker|midfielder|goalkeeper|world cup|olympic\w*|cricket|tennis|basketball|volleyball|rugby|grand prix|f[uú]tbol|futebol|golazo|champions league|premier league|la liga|serie a|bundesliga|ronaldo|messi)\b/i;

/** Fact-checks that may relate to a thread, from the words of each check's headline:
 *  one that names one of the thread's own names (not a country, a people or an office: skipName and the lists above) and has
 *  two more of the event's words besides that name (three for a one-word name, one when it shares two names), or one that has
 *  four of the event's words that
 *  are not part of a name it carries.
 *  A check must be from 45 days before the thread to 14 days after it.
 *  t: a thread after connect() (t.names are the names worth following, t.w the event's distinctive words, stemmed).
 *  opt.ctxOf(name): the words that go with that name in most of the pool's headlines ("nvidia", "ceo" for Jensen Huang); they do
 *  not count as the one more word, so a check about the same person but another claim is left out.
 *  Returns up to MAX_CHECKS [feed id, date, headline, link, summary, English headline or "", [shared names]], best first. */
export function factMatch(t, prepped, opt = {}) {
  const max = opt.max || MAX_CHECKS, skip = opt.skipName || (() => false);
  const N = new Set((t.names || []).map((x) => x[0]).filter((x) => x.length > 3 && !GENERIC.test(x) && !DEMONYM.test(x) && !skip(x))), W = new Set(t.w || []);
  const C = new Map((t.names || []).map((x) => [x[0], x[1]]));
  const lo = Date.parse(t.d0) - 45 * 864e5, hi = Date.parse(t.d) + 14 * 864e5;
  // sport is out of news scope, so a sports story gets no checks (half its reports or more about a match, a goal or a league)
  const rows = t.rows || [];
  if (rows.length && rows.filter((r) => SPORT.test(String(r[6] || ""))).length * 2 >= rows.length) return [];
  const hits = [];
  for (const p of prepped) {
    if (!(p.ms >= lo && p.ms <= hi)) continue;
    // a thread's one-word name is shared when it ends a longer name of the check ("Sánchez" in "Pedro Sánchez")
    const full = [...p.nm].filter((y) => /\s/.test(y)), ext = full.filter((y) => [...N].some((x) => !/\s/.test(x) && y.endsWith(" " + x)));
    const sn = [...new Set([...[...p.nm].filter((x) => N.has(x)), ...[...N].filter((x) => !/\s/.test(x) && ext.some((y) => y.endsWith(" " + x)))])];
    const inName = stems(sn.join(" "));
    if (opt.ctxOf) for (const x of sn) for (const w of opt.ctxOf(x) || []) inName.add(w);
    // the words of the check's other names (White House, Banco Central) are no more the event's words than the names are
    const other = stems([...p.nm].filter((y) => !N.has(y) && !ext.includes(y)).join(" "));
    const sw = [...W].filter((x) => p.w.has(x)), out = sw.filter((x) => !inName.has(x) && !other.has(x) && !COMMON.has(x) && x.length >= 4).length;
    // shared names next to each other in the check's headline are one person ("Lula" and "Silva" in "Lula da Silva")
    const hl = String(p.c[5] || p.c[2]).toLowerCase(), at = sn.map((x) => [hl.indexOf(x.toLowerCase()), x.length]).filter((a) => a[0] >= 0).sort((a, b) => a[0] - b[0]);
    const people = sn.length - at.filter((a, k) => k > 0 && a[0] - (at[k - 1][0] + at[k - 1][1]) <= 4).length;
    // a name of two words or more (Abu Dhabi, Unknown Soldier) or an acronym (FAA) and one more of the event's words; a single
    // word (Bukele, Washington, John) is often someone or somewhere else, so it needs two more
    const strong = sn.some((x) => /\s/.test(x) || /^[A-Z]{2,}$/.test(x)) || people >= 2;
    // four words without a name: none of them may belong to a name the check carries (or go with it), so "Nvidia CEO Jensen
    // Huang did not say ..." is not four words of a story about his resignation
    const own = stems([...p.nm].join(" "));
    if (opt.ctxOf) for (const x of p.nm) for (const w of opt.ctxOf(x) || []) own.add(w);
    // a check from the days of the event itself needs one word fewer
    // a check from the days of the event itself, on a name central to the story (in at least 15% of its reports), needs one word fewer
    const near = p.ms >= Date.parse(t.d0) - 2 * 864e5 && p.ms <= Date.parse(t.d) + 2 * 864e5 && sn.some((x) => (C.get(x) || 0) >= Math.max(2, (t.r || 0) * 0.15)) ? 1 : 0;
    // one shared name always needs two more of the event's words (owner 2026-11-15): a check on the same person is often about
    // another claim (a Lula video check on his Manila visit)
    if (SPORT.test(p.c[5] || p.c[2])) continue;
    if (!((sn.length && out >= Math.max(people <= 1 ? 2 : 1, (people >= 2 ? 1 : strong ? 2 : 3) - near)) || (sw.filter((x) => !inName.has(x) && !own.has(x)).length >= 4 && sw.filter((x) => !inName.has(x) && !own.has(x) && x.length >= 5).length >= 3))) continue;
    hits.push([sn.length * 2 + sw.length, p.ms, [...p.c, sn]]);
  }
  return hits.sort((a, b) => b[0] - a[0] || b[1] - a[1]).slice(0, max).map((h) => h[2]);
}

/* ---------- figures: the numbers reports give ---------- */
const NUM = { sixty: 60, seventy: 70, eighty: 80, ninety: 90, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
const TENS = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety", ONES = "one|two|three|four|five|six|seven|eight|nine";
// thousands written with a comma (1,770), or with a point or a no-break space as most of Europe writes them (1.770, 1 770)
const N_ = "(\\d{1,3}(?:,\\d{3})+|\\d{1,3}(?:[.\\u00a0\\u202f]\\d{3})+(?![.,]?\\d)|\\d+|(?:" + TENS + ")[- ](?:" + ONES + ")|" + Object.keys(NUM).join("|") + ")";
const WHO = "(?:(?:more than|over|at least|nearly|almost|about|around|some|up to)\\s+)?";
const NOUN = "(?:\\s+(?:people|persons|civilians|soldiers|troops|migrants|children|students|workers|passengers|miners|villagers|tourists|residents|fishermen|police(?:men)?|officers|militants|rebels|others))?";
const BE = "(?:\\s+(?:are|were|have been|has been|feared|reported|confirmed|now))*";
export const FIG = [
  ["killed", "killed or dead", new RegExp("(?<![\\w-])" + WHO + N_ + NOUN + BE + "\\s+(?:killed|dead|die[ds]?|deaths|perish(?:ed)?|bodies)\\b", "i"), new RegExp("\\bdeath toll\\b(?:\\s+(?:in|from|of|the|has|have|now|rises|rose|climbs|climbed|jumps|reaches|reached|hits|stands|at|to|tops|passes|exceeds|over|more than))*\\s+" + N_ + "\\b", "i")],
  ["injured", "injured", new RegExp("(?<![\\w-])" + WHO + N_ + NOUN + BE + "\\s+(?:injured|wounded|hurt|hospitali[sz]ed)\\b", "i")],
  ["missing", "missing", new RegExp("(?<![\\w-])" + WHO + N_ + NOUN + BE + "\\s+(?:missing|unaccounted for)\\b", "i")],
  ["displaced", "displaced or evacuated", new RegExp("(?<![\\w-])" + WHO + N_ + NOUN + BE + "\\s+(?:displaced|evacuated|homeless|fled|flee)\\b", "i")],
  ["arrested", "arrested or detained", new RegExp("(?<![\\w-])" + WHO + N_ + NOUN + BE + "\\s+(?:arrested|detained|held|in custody)\\b", "i")],
];
const val = (s) => { const k = String(s).toLowerCase(), c = k.split(/[- ]/); return c.length === 2 && NUM[c[0]] && NUM[c[1]] ? NUM[c[0]] + NUM[c[1]] : NUM[k] || Number(k.replace(/[,.\u00a0\u202f]/g, "")); };
/** the number of a kind a headline gives, or 0 */
export function figureIn(title, kind) {
  const f = FIG.find((x) => x[0] === kind); if (!f) return 0;
  for (const rx of f.slice(2)) {
    const m = String(title).match(rx); if (!m) continue;
    const v = val(m[1]);
    // a year ("2025 deaths") or a phone-sized number is not a count
    if (!isFinite(v) || v <= 0 || v > 5e6 || (/^(19|20)\d\d$/.test(m[1]) && !/[,.\u00a0\u202f]/.test(m[1]))) continue;
    return v;
  }
  return 0;
}
/** For thread rows ([outlet, kind, home, occ, date, link, headline, ...]): each kind of figure that reports give differently,
 *  as [kind, label, [[number, row index]...]] in time order. A kind every report gives the same number for is left out.
 *  A report wrongly joined to the thread (another crash or collapse the same day) must not set its numbers against the event's,
 *  so a headline counts only when it has two of the event's own words that are not casualty words (words: thread.w, stemmed)
 *  and, where most of the thread's reports name one place or body (names: thread.names, [name, count]), names it too. */
const CASUALTY = new Set(stems("dead deadly death deaths die died kill killed killing injured injury wounded hurt missing leave leaves left people least several one two three four five six seven eight nine ten dozen dozens hundred hundreds toll rise rises evacuated displaced arrested detained").values());
export function figures(rows, words, names, opt) {
  // opt.all (How first numbers move, tools/figmove_lib.mjs): every kind two or more reports give, the same number or not, all of them
  const all = !!(opt && opt.all);
  const out = [], W = [...new Set(words || [])].filter((x) => !CASUALTY.has(x));
  const lead = (names || []).filter(([, c]) => c >= rows.length * 0.4).map(([x]) => x);
  const own = rows.map((r) => {
    let n = 0; const st = stems(r[6]); for (const x of W) if (st.has(x)) n++;
    return W.length > 0 && n >= Math.min(2, W.length) && (!lead.length || lead.some((x) => r[6].includes(x)));
  });
  for (const [kind, label] of FIG) {
    const l = [];
    rows.forEach((r, i) => { const v = own[i] && figureIn(r[6], kind); if (v) l.push([v, i]); });
    if (all ? l.length < 2 : new Set(l.map((x) => x[0])).size < 2) continue;
    l.sort((a, b) => (rows[a[1]][4] < rows[b[1]][4] ? -1 : rows[a[1]][4] > rows[b[1]][4] ? 1 : a[1] - b[1]));
    out.push([kind, label, all ? l : l.slice(0, 12)]);
  }
  return out;
}
