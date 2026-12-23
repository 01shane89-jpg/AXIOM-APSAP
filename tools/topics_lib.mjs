// Data-set matching shared by the refresh jobs and the tests (tools/topics.json). No network.
// A word matches at the start of a word, case- and accent-insensitively, so "flood" matches "floods" and "Flooding";
// a word is also matched inside scripts that do not separate words with spaces (Thai, Chinese, Japanese, Lao, Khmer, Burmese).
export const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NOSPACE = /[\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF\u3040-\u30FF\u3400-\u9FFF]/;
// a word ending in "$" must also end there, plural s or es allowed ("war$" matches "war" and "wars", not "warning")
export function wordRe(words) {
  const parts = (words || []).map((w) => fold(w).trim()).filter((w) => w && w !== "$").map((w) => {
    const whole = w.endsWith("$"), b = whole ? w.slice(0, -1) : w, tail = whole ? "(?:e?s)?(?![\\p{L}\\p{N}])" : "";
    return (NOSPACE.test(b) ? esc(b) : "(?<![\\p{L}\\p{N}])" + esc(b)) + tail;
  });
  return parts.length ? new RegExp(parts.join("|"), "u") : null;
}
export function compileTopics(topics) {
  return (topics || []).filter((t) => t && /^[a-z0-9-]+$/.test(t.id || "") && (t.words || []).length).map((t) => ({
    id: t.id, name: t.name || t.id, re: wordRe(t.words), ex: wordRe(t.exclude), cc: new Set(t.countries || []),
  }));
}
// ids of the data sets a headline belongs to; cc = the countries the item is filed under (an outlet's country, or named)
export function topicsOf(compiled, text, ccs) {
  const f = fold(text), out = [];
  for (const t of compiled) {
    if (t.cc.size && !(ccs || []).some((c) => t.cc.has(c))) continue;
    if (t.re.test(f) && !(t.ex && t.ex.test(f))) out.push(t.id);
  }
  return out;
}
// the countries a search result names (country names from tools/geo_cc.mjs); first mention first
export function countriesNamed(countries, text) {
  const f = fold(text), hits = [];
  for (const c of countries) {
    if (!c.name || c.id === "oki") continue;
    const m = f.search(new RegExp("(?<![\\p{L}])" + esc(fold(c.name)) + "(?![\\p{L}])", "u"));
    if (m >= 0) hits.push([m, c.id]);
  }
  return hits.sort((a, b) => a[0] - b[0]).map((h) => h[1]);
}

// The relevance check (tools/relevance.json): what an analyst or a security team in the country would want.
// 1. a strong word keeps it; 2. a drop word leaves it out; 3. a keep word keeps it; 4. anything else is left out.
// topics: the data sets (tools/topics.json); one marked "relevance": "exempt" is kept whatever the lists say, because its
// subject is not a security word (the ET tab's UFO and UAP reports), still minus its own exclude words.
export function compileRelevance(cfg, topics) {
  const flat = (o) => Object.values(o || {}).flat();
  const exempt = compileTopics((topics || []).filter((t) => t && t.relevance === "exempt").map((t) => ({ ...t, countries: [] })));
  const ss = cfg.sport_senses || {}, sw = wordRe(ss.words);
  const so = cfg.soft_sections || {}, sf = wordRe([...(ss.words || []), ...(so.figurative || [])]);
  return { strong: wordRe(flat(cfg.strong)), drop: wordRe(flat(cfg.drop)), keep: wordRe(flat(cfg.keep)), exempt, native: new Set(cfg.native_langs || []),
    sportWords: sw && new RegExp(sw.source, "gu"), sportContext: wordRe(ss.context),
    softPaths: new Set((so.paths || []).map((p) => String(p).toLowerCase())), softWords: sf && new RegExp(sf.source, "gu"), softVenue: wordRe(so.venue) };
}
// relevance.json soft_sections: a link filed under an outlet's sport, celebrity, entertainment or lifestyle section
// ("/sport/", "/outkick-sports/", "/entertainment/"). Only the folders count, not the article's own slug (the last part of the path),
// so "/news/ukrainian-sports-minister-slams-ioc" is not a sport section; a folder counts when it is a listed word, or a short
// name of up to three hyphenated parts with one of them ("outkick-sports"): a longer folder is a slug, as in De Telegraaf's
// /buitenland/<slug>/<id>.html, where "nieuwe-golf-van-aanvallen" (a new wave of attacks) is not golf.
export function softSection(R, link) {
  if (!R || !R.softPaths || !R.softPaths.size || !link) return false;
  let segs;
  try { segs = new URL(String(link)).pathname.toLowerCase().split("/"); } catch { return false; }
  segs = segs.slice(1, segs[segs.length - 1] === "" ? -1 : segs.length - 1);   // folders only
  return segs.some((s) => { const p = s.split(/[-_]/); return R.softPaths.has(s) || (p.length <= 3 && p.some((x) => R.softPaths.has(x))); });
}
// returns "strong" | "keep" (kept) or "drop" | "none" (left out)
// soft: the item sits in an outlet's sport or show-business section (softSection): only a strong word or a soft_sections.venue
// word (fan violence, a crush, police at a ground) keeps it, and neither the sport_senses words nor soft_sections.figurative
// ("attack", "war", "army", "bomb") count, so "Arsenal bids to boost attack" is left out while "footballer found murdered",
// "crush at stadium kills two" and "clash between Sevilla and Malaga fans" are still news.
export function relevance(R, text, soft) {
  const f = fold(text);
  if (R.exempt && R.exempt.length && topicsOf(R.exempt, f, []).length) return "strong";
  if (soft) return (R.strong && R.strong.test(R.softWords ? f.replace(R.softWords, " ") : f)) || (R.softVenue && R.softVenue.test(f)) ? "strong" : "drop";
  // a security word that is also a sport term ("shooting", "shot", "attack") does not count beside a sport context word
  // ("medal", "tournament"): relevance.json sport_senses
  const fx = R.sportWords && R.sportContext && R.sportContext.test(f) ? f.replace(R.sportWords, " ") : f;
  if (R.strong && R.strong.test(fx)) return "strong";
  if (R.drop && R.drop.test(f)) return "drop";
  if (R.keep && R.keep.test(f)) return "keep";
  return "none";
}
// One news item checked the way every news surface uses it (news pool and search, Local news, Top stories, history):
// its English headline, original headline and summary (or, once the summary is dropped, what it matched: sum_rel). A headline the translation step left in its own script cannot be
// checked against English words, so it is kept ("unchecked") unless a drop word matched.
export function itemRelevance(R, i) {
  if (i.exempt) return "strong";   // an outlet marked relevance "exempt" in tools/news_feeds.json
  const en = String(i.title_en || i.title || ""), orig = i.title && i.title !== en ? i.title : "", soft = softSection(R, i.link);
  const rel = relevance(R, en + " \n " + orig + " \n " + String(i.summary_en || i.summary || "").slice(0, 400), soft);
  if (soft) return rel;   // a sport or show-business section: a strong word or nothing (no summary match, no "unchecked")
  // an untranslated headline in a language without its own word lists is not left out on an English drop word: "Golf" is the
  // Persian Gulf in German ("Persischer Golf - Iranische Revolutionsgarden melden neuen Drohnenangriff", 2026-11-15, whose
  // invented English the translation guard rejected), not the sport
  if (rel === "drop" && i.mt === "untranslated" && !(R.native && R.native.has(baseLang(i.lang)))) return "unchecked";
  if (rel !== "none") return rel;
  // the outlet's summary is read by the job but not stored (tools/outlet_text.mjs): what its words matched then still counts
  if (i.sum_rel === "strong" || i.sum_rel === "keep") return i.sum_rel;
  // a language with its own word lists was already checked in its own words: nothing matched, so it is left out
  if (R.native && R.native.has(baseLang(i.lang))) return "none";
  const latin = (en.match(/[A-Za-z]/g) || []).length, other = (en.match(/\p{L}/gu) || []).length - latin;
  return i.mt === "untranslated" || other > latin ? "unchecked" : "none";
}
const baseLang = (l) => String(l || "").toLowerCase().split(/[-_]/)[0];
// Before translation (tools/refresh_news.mjs): true = keep the headline for now. An English headline, or one in a language with
// its own word lists (relevance.json native_langs), is checked now on its own words; any other language waits for translation.
export function preTranslation(R, i) {
  if (i.exempt) return true;
  const l = baseLang(i.lang);
  if (l !== "en" && !(R.native && R.native.has(l))) return true;
  if (l === "en" && /[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F]/.test(i.title || "")) return true;   // an "English" search result in another script
  const rel = relevance(R, String(i.title || "") + " \n " + String(i.summary || "").slice(0, 400), softSection(R, i.link));
  return rel === "strong" || rel === "keep";
}
export const kept = (rel) => rel === "strong" || rel === "keep" || rel === "unchecked";
let _rel = null;
// tools/relevance.json, read once (the jobs run from the repository root)
export async function loadRelevance() {
  if (!_rel) {
    const fs = await import("node:fs");
    _rel = compileRelevance(JSON.parse(fs.readFileSync("tools/relevance.json", "utf8")), JSON.parse(fs.readFileSync("tools/topics.json", "utf8")).topics);
  }
  return _rel;
}
