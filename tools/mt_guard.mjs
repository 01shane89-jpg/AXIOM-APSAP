// Machine translation guard: catches an English "translation" the open model invented instead of translating.
// MADLAD-400 sometimes answers a Thai, Korean or Chinese headline with stock text that has nothing to do with it
// ("The 1980s were a time of great success for the band." for a Thai flood or shooting story, "2016-09-30 - ..." for a
// Korean one). Such a line passes every word check on its own, and identical inventions for different stories look like
// one story carried by several outlets, so it can lead the daily summary. A translation is suspect when it:
//   - names a year or a decade the original does not have (Buddhist Era years such as 2569 or "ปี 69" count as 2026);
//   - is one of the model's stock inventions ("... were a time of great success", "(in Japanese)", a web error page);
//   - gives a clock time the original does not have ("10.35am: The rain continues ..." for a Thai headline with no time in it);
//   - repeats a word run (the model looping);
//   - is still mostly in another script (the model gave Chinese back as Chinese);
//   - gives a count of dead, injured or detained people, or a death or injury, the original does not (tools/mt_facts.mjs: "Kill 10"
//     for a German report of a drone attack that names no deaths, 2026-11-15);
//   - leaves out or replaces a Thai place the original names (tools/th_places.mjs: ไฟไหม้ป่าตอง, a fire in Patong, as "forest fire",
//     Khon Kaen as Kangar, 2026-11-16);
//   - loses an air defense identification zone (카디즈, KADIZ, as "Cádiz"; a Khmer "air defense zone" as "airspace") or turns a
//     Korean scramble (출격) into an attack (tools/mt_glossary.mjs, 2026-11-17), or loses a mine or the Strait of Hormuz
//     ("Tabrak Ranjau", hit a mine, as "Collision with a Whale"; 荷姆茲 as "Homs");
//   - turns a Chinese or Japanese intrusion (侵擾, 侵入) into an attack, or a Khmer intercept (ស្ទាក់) into a rescue (2026-11-19);
//   - in a Thai headline, adds a death, a foreign currency or a country the Thai does not name (tools/mt_thai.mjs: Amarin TV's
//     ambushed and badly hurt mayor as "shot and killed", Naewna's 10 ล้าน baht as "10 million rupees", The Standard's NSC
//     secretary-general as "Mr. Lee Myung-bak" with "the United States", ใต้, the Deep South, as "South Korea", 2026-11-20);
//   - in a Chinese headline, drops a "do not" (CNA's 籲川普勿延遲軍售, "urge Trump not to delay arms sales", as "Urge Trump to Delay
//     Arms Sales", 2026-12-17; tools/mt_zh.mjs zhNegationLost);
//   - in a Chinese headline, keeps one noun of a combined 機艦 count of aircraft and ships, or adds an aircraft carrier
//     (tools/mt_zh.mjs: CNA's 中共17機艦船 as "17 ships", FTNN's 15共機艦 as "15 aircraft", "14 aircraft carriers", 2026-11-20);
//   - gives a Korean, Chinese or Japanese amount on the wrong scale (Hankyoreh's 1억 원, 100 million won, as "1 million won"), or
//     a Korean name that is not the original's (최교진, Choi Kyo-jin, as "Ju Ji-jin"; 이 대통령 as "Kim Jong Un") (tools/mt_ko.mjs, 2026-11-23);
//   - names Iraq or Syria where the original names neither (Newtalk's 伊, Iran, as "Iraqi forces", 2026-11-17);
//   - drops the original's "possible" or "suspected", or makes its radioactive bomb a nuclear one (LSM's "warns of a possible
//     Iranian dirty bomb attack" as "Iran's Dirty Bomb Attack on Washington", Naewna's ระเบิดกัมมันตรังสี as "nuclear bomb", 2026-11-18);
//   - finds someone guilty or convicted where the original has no word for guilt, a conviction or a sentence (Thai Post's "ICJ
//     announces its verdict on Myanmar" as "has ruled Myanmar guilty", 15 days before the ruling, 2026-11-20), or calls a Thai,
//     Malay, Burmese or Chinese military attaché an ambassador or a chief ("atase pertahanan" as "defence chief");
//   - gives a number the original does not have, or an amount of money where the original has no number and no word for a sum
//     (Myanmar Now's "ICJ rules Myanmar responsible for the Rohingya genocide" as "Myanmar to Pay $10 Million", 2026-11-20) (a date moved from "05 Novembre" to "28 Novembre", "Gulf 28" turned into
//     "Gulf Games 26", "The 100 Most Powerful People in the World" for an Armenian headline with no number in it).
// looksEnglish() finds a headline that is already English under another language's label (a Gulf or West African outlet's
// English titles, a broadcaster's YouTube channel): it is shown as written and never given to the model, which on 2026-11-08
// had "translated" 2,039 such English headlines, moving dates ("28-10-2026" to "28-10-2027") and cutting them short.
// lowConfidence() reads the model's own score (tools/mt/madlad.py MT_SCORES=1): below MT_MIN_SCORE a line is treated as invented.
//   - makes an actor the original does not name say or do something, or turns a denunciation into a denial (tools/mt_actor_added.mjs:
//     Mediafax's "two tankers hit by projectiles" as "Iran says it fired missiles at two oil tankers", HCH's "Irán denuncia" as "Iran
//     Denies", 2026-12-13);
//   - names a month the original does not give ("5 พ.ย. 69", 5 November 2026, as "5th of July, 69"; "２７日", the 27th, as
//     "27 July"): the original must carry that month's name (tools/mt_months.mjs) or its number.
// Pure: no network; the only file read is the Thai place list (tools/mt/th_places.json), once at load. Used by tools/translate.mjs (new and cached translations), tools/history.mjs and
// tools/news_index.mjs (translations already stored) and tools/daily_lib.mjs (the summary's last check).

import { MONTHS } from "./mt_months.mjs";
import { WEEKDAYS } from "./mt_weekdays.mjs";
import { extraCount, extraHarm, extraQuake, numberWordValues } from "./mt_facts.mjs";
import { missingThaiPlace } from "./th_places.mjs";
import { thaiDeathAdded, thaiCurrencyAdded, thaiCountryAdded, thaiVictimWrong } from "./mt_thai.mjs";
import { zhCombinedCountLost, zhCarrierAdded, zhNegationLost } from "./mt_zh.mjs";
import { cjkAmountWrong, koNameWrong, cjkMonthAdded, koCountryLost, koCountryAdded } from "./mt_ko.mjs";
import { zjCountryLost, zjCountryAdded } from "./mt_cjk_country.mjs";
import { termMissing, countryAdded, hedgeLost, verdictAdded } from "./mt_glossary.mjs";
import { actorLost } from "./mt_actors.mjs";
import { actorAdded, stanceFlipped } from "./mt_actor_added.mjs";

// any script's decimal digits as ASCII ("২০০১" -> "2001"), so a year written in Bengali or Thai digits is recognised
export function asciiDigits(s) {
  return String(s || "").replace(/\p{Nd}/gu, (d) => {
    let cp = d.codePointAt(0), n = 0;
    while (n < 60 && /\p{Nd}/u.test(String.fromCodePoint(cp - 1))) { cp--; n++; }
    return String(n % 10);
  });
}

const STOCK = [
  /\b(?:was|were) (?:a|the) (?:time|era|decade|period|year) of (?:great|economic|political|huge|rapid|prosperity)\b/i,
  /^\W*\(?in (?:japanese|chinese|korean|thai|english|mongolian|vietnamese)\)?\W*$/i,
  /\brequested URL\b.*\bnot found\b/i,
];
const DECADE = /\b(1[5-9]|20)(\d)0s\b|['’](\d)0s\b|\b(twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)\b/gi;
const DECADE_WORD = { twenties: 2, thirties: 3, forties: 4, fifties: 5, sixties: 6, seventies: 7, eighties: 8, nineties: 9 };
const CENTURY = /\b(\d{1,2})(?:st|nd|rd|th) century\b/gi;
// a clock time in the English: "10:35", "10.35am", "10.35 a.m.", "9am", "22.30 hrs"
const CLOCK = /(?<![\d.,:])([01]?\d|2[0-3])(?:[:.]([0-5]\d))?\s*(a\.?m\b\.?|p\.?m\b\.?|hrs\b|h\b|o'clock\b)?(?![\d.,:]?\d)/gi;
// a comma after the year is punctuation ("in 2015, German media report", NHK 2026-11-24); only a digit after it makes it 2,015
const YEAR = /(?<![\d,.:/])(1[5-9]\d\d|20\d\d)(?!\d|,\d)/g;

// reason the English is not a translation of orig, or "" when nothing is wrong. now: the time of the check (ms), for the
// current year, which a translation may add (Japanese era years, "this year"). lang: the original's language tag, when known,
// for the casualty checks (tools/mt_facts.mjs).
export function mtSuspect(orig, en, now = Date.now(), lang = "") {
  orig = String(orig || ""); en = String(en || "").trim();
  if (!orig.trim() || !en || orig.trim() === en) return "";
  for (const re of STOCK) if (re.test(en)) return "stock text";
  if (/\b(\w+)(?:[\s,.]+\1\b){3,}/i.test(en)) return "loop";
  // still in the original's script (Chinese given back as Chinese): not a translation
  const lat = (en.match(/[A-Za-z]/g) || []).length, oth = (en.match(/\p{L}/gu) || []).length - lat;
  if (oth > lat) return "not English";
  // the original's numbers, thousands separators dropped, with the forms a year in it may take in English
  const o = asciiDigits(orig).replace(/(\d)[,.\s](?=\d{3}(?!\d))/g, "$1");
  const nums = o.match(/\d+/g) || [];
  const ok = new Set(), y = new Date(now).getUTCFullYear();
  for (const x of nums) {
    const v = +x; ok.add(v);
    if (v >= 2400 && v <= 2700) ok.add(v - 543);                 // Buddhist Era
    if (x.length === 2) { ok.add(1900 + v); ok.add(2000 + v); ok.add(1957 + v); }   // '86, ปี 69 (BE 2569 = 2026)
    if (x.length === 3 && v >= 60 && v <= 150) ok.add(v + 1911);   // Taiwan's Minguo years (115 = 2026)
  }
  [y - 1, y, y + 1].forEach((v) => ok.add(v));
  for (const m of en.matchAll(YEAR)) { const v = +m[1]; if (v % 1000 && !ok.has(v)) return "year " + v + " not in the original"; }
  for (const m of en.matchAll(DECADE)) {
    const d = m[2] || m[3] || String(DECADE_WORD[String(m[4] || "").toLowerCase()] || "");
    const full = m[1] ? +(m[1] + d + "0") : 0;
    if (!(full && ok.has(full)) && !nums.some((x) => x === d + "0" || (x.length === 4 && x.slice(2) === d + "0"))) return "decade not in the original";
  }
  // an hour and minute (or an hour with am/pm) the original does not give; a 24-hour time may come back as am/pm
  for (const m of en.matchAll(CLOCK)) {
    const h = +m[1], mi = m[2], ap = m[3] || "";
    if (!mi && !ap) continue;                    // a bare number, not a time
    if (mi && !ap && m[0].includes(".")) continue; // "6.5" is a magnitude or a decimal unless it has am/pm
    const hours = [h, h + 12, h - 12, h === 12 ? 0 : -1].filter((v) => v >= 0);
    const hourIn = hours.some((v) => nums.some((x) => +x === v));
    if (!hourIn || (mi && mi !== "00" && !nums.some((x) => x === mi || +x === +mi))) return "clock time not in the original";
  }
  for (const m of en.matchAll(CENTURY)) if (!nums.includes(m[1])) return "century not in the original";
  // a count of dead, injured or detained people, or a death or injury, the original does not give (tools/mt_facts.mjs)
  const c = extraCount(orig, en, numberIn(orig), lang);
  if (c) return "casualty count " + c + " not in the original";
  const h = extraHarm(orig, en, lang);
  if (h) return "\"" + h + "\" not in the original";
  // an earthquake the original does not name (a landslide given as "earthquake", 2026-12-06; tools/mt_facts.mjs extraQuake)
  const qk = extraQuake(orig, en, lang);
  if (qk) return "\"" + qk + "\" not in the original";
  // Thai: a death, a foreign currency or a country the Thai does not have (tools/mt_thai.mjs)
  const td = thaiDeathAdded(orig, en);
  if (td) return "\"" + td + "\" not in the original";
  const tv = thaiVictimWrong(orig, en);
  if (tv) return "\"" + tv + "\": the Thai does not say who died";
  const tc = thaiCurrencyAdded(orig, en);
  if (tc) return "currency " + tc + " not in the original";
  const tk = thaiCountryAdded(orig, en);
  if (tk) return "country " + tk + " not in the original";
  // Chinese: an aircraft carrier the original does not name, or a 機艦 count of aircraft and ships kept as one (tools/mt_zh.mjs)
  const zc = zhCarrierAdded(orig, en);
  if (zc) return zc + " not in the original";
  const zk = zhCombinedCountLost(orig, en);
  if (zk) return "count of aircraft and ships: " + zk + " left out";
  // a Chinese "do not" (勿, 不要) the English drops, which turns the headline around (tools/mt_zh.mjs, SITREP gap 17 Dec 2026)
  const zn = zhNegationLost(orig, en);
  if (zn) return "the original's \"" + zn + "\" (do not) left out";
  // Korean, Chinese, Japanese: an amount on the wrong scale (억, 만), or a Korean name that is another person's (tools/mt_ko.mjs)
  const am = cjkAmountWrong(orig, en);
  if (am) return "amount " + am + " not in the original";
  const kn = koNameWrong(orig, en);
  if (kn) return "name " + kn + " not in the original";
  // Korean: a country the headline names by abbreviation (방중, 북러, 미·중) left out or swapped, or a country the Korean does not name
  const kl = koCountryLost(orig, en);
  if (kl) return "country " + kl + " left out";
  const ka = koCountryAdded(orig, en);
  if (ka) return "country " + ka + " not in the original";
  // Chinese and Japanese: the same for 訪中, 米中ロ, 中日 and for countries the original does not name (tools/mt_cjk_country.mjs)
  const zl = zjCountryLost(orig, en);
  if (zl) return "country " + zl + " left out";
  const za = zjCountryAdded(orig, en);
  if (za) return "country " + za + " not in the original";
  // a month for a day-only date (6日 as "June 6"): extraMonth below accepts any number in the original that equals the month
  const cm = cjkMonthAdded(orig, en);
  if (cm) return "date " + cm + " not in the original (no month given)";
  const pl = missingThaiPlace(orig, en);
  if (pl) return "place " + pl + " left out";
  const tm = termMissing(orig, en);
  if (tm) return "term " + tm + " not kept";
  const ca = countryAdded(orig, en);
  if (ca) return "country " + ca + " not in the original";
  const al = actorLost(orig, en);
  if (al) return "actor " + al + " not kept";
  // an actor the original does not name made to speak or act ("Iran says it fired missiles" for "two tankers hit by projectiles"),
  // or a denunciation turned into a denial ("Irán denuncia" as "Iran Denies") (tools/mt_actor_added.mjs, Claim Trail issue 1)
  const aa = actorAdded(orig, en);
  if (aa) return "actor " + aa + " added: the original does not name it";
  const sf = stanceFlipped(orig, en);
  if (sf) return "stance \"" + sf + "\" for a word that means to report or denounce";
  const hl = hedgeLost(orig, en);
  if (hl) return "the original's " + hl + " not kept";
  const va = verdictAdded(orig, en);
  if (va) return "\"" + va + "\" not in the original";
  const n = extraNumber(orig, en);
  if (n) return "number " + n + " not in the original";
  const mo = extraMonth(orig, en);
  if (mo) return "month " + mo + " not in the original";
  const wd = extraWeekday(orig, en);
  if (wd) return "weekday " + wd + " not in the original";
  return "";
}

// Numbers. The original's numbers are read in any digits, with Chinese, Japanese and Korean numerals and the counting units
// Asian languages write after a number (16万5000, 2억4000만, 9.4 แสน, ৫ লাখ); each may come back in English times a power of ten
// ("1499億" = "149.9 billion") or with an hour on the other clock ("19H" = "7 PM"). A number in the English that none of
// these explains is invented. Years are left to the year rule above. A small number (up to 12) may stand for a word ("cinco",
// "douze", "a dozen") only when the original has no number at all.
const CJK_D = { "〇": 0, "零": 0, "一": 1, "二": 2, "两": 2, "兩": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9 };
const CJK_U = { "十": 10, "百": 100, "千": 1000 };
const cjkNumerals = (s) => s.replace(/[〇零一二三四五六七八九十百千两兩]+/g, (m) => {
  if (m.length === 1 && !(m in CJK_D)) return m;      // a lone 十/百/千 is a word as often as a number
  let tot = 0, cur = 0;
  for (const c of m) { if (c in CJK_D) cur = cur * 10 + CJK_D[c]; else { tot += (cur || 1) * CJK_U[c]; cur = 0; } }
  return " " + (tot + cur) + " ";
});
// counting units written after a number, and their value
const UNITS = [[/^(?:万|萬|만|หมื่น)/, 1e4], [/^(?:億|亿|억)/, 1e8], [/^(?:兆|조)/, 1e12], [/^(?:千|천|พัน)/, 1e3], [/^(?:百|백|ร้อย)/, 100],
  [/^(?:แสน|লাখ|লক্ষ|लाख)/, 1e5], [/^(?:ล้าน)/, 1e6], [/^(?:কোটি|करोड़)/, 1e7]];
const SCALES = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e12];
const EN_SCALE = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12, lakh: 1e5, crore: 1e7, k: 1e3, m: 1e6, bn: 1e9 };
const same = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
function originalNumbers(orig) {
  let s = cjkNumerals(asciiDigits(orig.normalize("NFKC")));
  const tokens = new Set((s.match(/\d+/g) || []).map(Number));
  // Roman numerals ("XXX Cumbre", "León XIV", "Parte II")
  for (const m of orig.matchAll(/\b[IVXLC]{2,7}\b/g)) { const r = roman(m[0]); if (r) tokens.add(r); }
  const vals = [];
  // a number with thousands separators or a decimal point or comma, then any counting units after it
  const re = /\d+(?:[,.\s'’]\d{3}(?!\d))*(?:[.,]\d+)?/g;
  for (const m of s.matchAll(re)) {
    const raw = m[0], grouped = raw.replace(/[,.\s'’](?=\d{3}(?!\d))/g, "");
    const forms = new Set([+grouped.replace(",", "."), +raw.replace(/[,\s'’]/g, ""), +raw.replace(/[.\s'’]/g, "").replace(",", ".")]);
    // a counting unit after it ("16万", "2억"), and a second number with its own unit ("16万5000", "2억4000만")
    let rest = s.slice(m.index + raw.length).trimStart();
    const u = UNITS.find(([r]) => r.test(rest));
    if (u) {
      const v = +grouped.replace(",", ".") * u[1]; forms.add(v);
      rest = rest.replace(u[0], "").trimStart();
      const nx = rest.match(/^\d+/);
      if (nx) { const u2 = UNITS.find(([r]) => r.test(rest.slice(nx[0].length).trimStart())); forms.add(v + +nx[0] * (u2 && u2[1] < u[1] ? u2[1] : 1)); }
    }
    for (const f of forms) if (Number.isFinite(f)) vals.push(f);
  }
  return { tokens, vals };
}
function roman(r) {
  const V = { I: 1, V: 5, X: 10, L: 50, C: 100 }; let n = 0;
  for (let k = 0; k < r.length; k++) { const a = V[r[k]], b = V[r[k + 1]] || 0; n += a < b ? -a : a; }
  return n > 0 && n < 400 ? n : 0;
}
// names that carry a number of their own, which the model may add ("COVID-19", "the Nikkei 225", "the G20")
const NAMED_NUMBERS = /\b(?:COVID-19|Nikkei 225|G-?(?:7|8|20)|P-?5|Brent)\b/gi;
// whether a number appears in the original, in any form originalNumbers reads, with no allowance for number words
export function numberIn(orig) {
  const { tokens, vals } = originalNumbers(String(orig || ""));
  return (x) => tokens.has(x) || vals.some((v) => SCALES.some((k) => same(v * k, x) || same(v / k, x)));
}
// a word for a sum, a large number or a currency, in the languages of the index ("un millón", "mil milhões", ล้าน, 万, ڈالر)
const SUM_WORD = /mil|miljo|εκατομμ|δισεκ|χιλι|হাজার|টাকা|މިލިއަނ|میلیون|میلیارد|هزار|trăm|мил+и|мільй|мілья|милја|bili|billón|bilhão|bilhões|ملي|مليار|ملايين|ألف|آلاف|ล้าน|แสน|หมื่น|พัน|លាន|ពាន់|万|萬|億|亿|兆|千|만|억|천|조|triệu|tỷ|tỉ|nghìn|ngàn|juta|ribu|lakh|লাখ|লক্ষ|কোটি|अर्ब|अरब|करोड|लाख|हजार|सय|सौ|သိန်း|သန်း|ထောင်|သောင်း|dolar|dollar|доллар|долар|دولار|ডলার|ดอลลาร์|ដុល្លារ|ဒေါ်လာ|đô|euro|евро|евра|يورو|eura|pound|funt|جنيه|yuan|元|円|원|dinar|dinara|динар|rupe|ریال|ريال|тыс|тис|хиљ|хил|tisuć|tisíc|ezer|bin\b|hundred|cien|cent|сто|mia\b|mld|mln|млн|млрд/i;
export function extraNumber(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  const { tokens, vals } = originalNumbers(orig);
  const okVal = (x) => vals.some((v) => SCALES.some((k) => same(v * k, x) || same(v / k, x)));
  // a number the original writes as a word ("diez muertos y 16 heridos" -> "10 dead and 16 injured"; tools/mt_facts.mjs)
  const words = numberWordValues(orig);
  const okTok = (x) => tokens.has(x) || words.has(x) || (x <= 12 && tokens.has(x + 12)) || (x >= 12 && x <= 24 && tokens.has(x - 12)) || (x === 12 && tokens.has(0));
  // a school or budget year written short ("2026-27" for ២០២៦-២០២៧): the short year is the year rule's job
  const enS = asciiDigits(en.normalize("NFKC")).replace(NAMED_NUMBERS, " ").replace(/\b((?:19|20)\d\d)\s*[-–/]\s*\d\d\b/g, "$1");
  // an amount glued to a currency symbol ("RM2.5 million", "Rs250m", "Sh500 million", "Tk50 crore") is read like any other number: the
  // letter before it used to hide it, so "RM9 million" for a source's "RM2.5 million" passed (found 26 Nov 2026)
  const re = /(?:(?<![\w.])|(?<=(?<![\p{L}])(?:RM|Rs|Rp|Sh|Ksh|KSh|Tsh|TSh|Ush|USh|Tk)))(\d+(?:,\d{3}(?!\d))*(?:\.\d+)?)(?:\s*(thousand|million|billion|trillion|lakh|crore|k|m|bn)\b)?/giu;
  for (const m of enS.matchAll(re)) {
    const raw = m[1], v = +raw.replace(/,/g, ""), sc = m[2] ? EN_SCALE[m[2].toLowerCase()] : 1;
    const parts = raw.split(/[.,]/).map(Number);
    if (v >= 1900 && v <= 2100 && !raw.includes(".") && !m[2]) continue;        // a year: the year rule's job
    if (v <= 1 && parts.length === 1) continue;
    if (okVal(v * sc) || okVal(v) || parts.every(okTok) || (sc === 1 && words.has(v))) continue;
    // a number word in the original, but not an amount of money or a number of millions the original has no word for
    // (Myanmar Now's "ICJ rules Myanmar responsible for genocide" as "Myanmar to Pay $10 Million in Damage Compensation")
    const amount = !!m[2] || /(?:[$€£¥₹₩]|\b(?:US|USD|EUR|Rs)\.?)\s?$/i.test(enS.slice(Math.max(0, m.index - 5), m.index)) ||
      /^\s*(?:dollars|euros|pounds|yuan|yen|rupees|baht|ringgit|won)\b/i.test(enS.slice(m.index + m[0].length));
    if (!tokens.size && !vals.length && v <= 12 && parts.length === 1 && !(amount && !SUM_WORD.test(orig))) continue;
    return raw + (m[2] ? " " + m[2] : "");
  }
  return "";
}

// Months. "May" and "March" (also verbs) and the short forms ("Jan.", "Sep") count only next to a number.
const EN_MONTHS = ["jan(?:uary)?", "feb(?:ruary)?", "mar(?:ch)?", "apr(?:il)?", "may", "june?", "july?", "aug(?:ust)?", "sep(?:t(?:ember)?)?",
  "oct(?:ober)?", "nov(?:ember)?", "dec(?:ember)?"];
const EN_MONTH_RE = new RegExp("(?<!\\p{L})(" + EN_MONTHS.join("|") + ")(?!\\p{L})\\.?", "giu");
const EN_MONTH_ONE = EN_MONTHS.map((e) => new RegExp("^(?:" + e + ")$", "i"));
const MONTH_LEAD = /\b(?:in|since|until|till|by|from|of|early|late|mid|end of|last|next|this|during|through|before|after)\s+$/i;
const LGC = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u;
const MONTH_STEMS = MONTHS.map((l) => l.map((st) => st.replace(/ı/g, "i")));
const MONTH_STEMS_BARE = MONTH_STEMS.map((l) => l.map((st) => st.normalize("NFD").replace(/\p{M}/gu, "")));
export function extraMonth(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!orig.trim() || orig.trim() === en.trim()) return "";
  // lowercase, Turkish dotted and dotless i folded, a zero typed for an O ("0CTOBRE") read as the letter
  const o = orig.normalize("NFKC").toLowerCase().replace(/\u0307/g, "").replace(/ı/g, "i").replace(/(?<!\d)0(?=[a-z]{3})/g, "o");
  const oBare = o.normalize("NFD").replace(/\p{M}/gu, "");
  const { tokens } = originalNumbers(orig);
  for (const m of en.matchAll(EN_MONTH_RE)) {
    const w = m[1], k = EN_MONTH_ONE.findIndex((r) => r.test(w)) + 1;
    if (!k) continue;
    // June and July are full names, not short forms (2026-12-03: Yonhap's 여야, 북중회담 평가분분, with no date at all, came
    // out as "... a summit in June" and passed). May and March count after a word that makes them a time ("in May", "by March").
    const short = /^(?:jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)$/i.test(w), verb = /^(?:march|may)$/i.test(w);
    const timed = verb && /^[MD]/.test(w) && MONTH_LEAD.test(en.slice(Math.max(0, m.index - 12), m.index));
    if ((short || verb) && !timed && !/\d/.test(en.slice(Math.max(0, m.index - 4), m.index + m[0].length + 4))) continue;
    if (tokens.has(k)) continue;                                  // "06.11.2026", "11月", "tháng 11"
    // with and without accents: Greek writes Μάρτιο, Ιούλιο, Μάιο (stems μαρτ, ιουλ, μαι)
    const named = [o, oBare].some((t) => MONTH_STEMS[k - 1].some((st) => {
      const word = LGC.test(st[0]);
      for (let i = t.indexOf(st); i >= 0; i = t.indexOf(st, i + 1)) if (!word || !LGC.test(t[i - 1] || "")) return true;
      return false;
    }) || MONTH_STEMS_BARE[k - 1].some((st) => {
      const word = LGC.test(st[0]);
      for (let i = t.indexOf(st); i >= 0; i = t.indexOf(st, i + 1)) if (!word || !LGC.test(t[i - 1] || "")) return true;
      return false;
    }));
    if (!named) return w;
  }
  return "";
}

// A weekday the original does not give. 2026-11-08, 88,095 stored translations: about 100 named a weekday the original did
// not, nearly all dated broadcast titles ("LE JOURNAL DE 19H00 22 OCTOBRE 2026" -> "2026 October 22, Sunday", "Jedi 05 Novanm"
// -> "Sunday 05 November", "ከቅዳሜ እስከ ቅዳሜ" -> "From Sunday to Saturday"). If the original names any weekday, the English may
// name only those; if it names none, an English weekday counts as invented only when the original has a number in it (a date),
// so plain sentences in languages missing from WEEKDAYS are left alone. Text with broken characters (U+FFFD) is not judged.
const EN_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const EN_DAY_RE = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?\b/gi;
const DAY_STEMS = WEEKDAYS.map((l) => l.map((st) => st.normalize("NFKC")));
export function extraWeekday(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!orig.trim() || orig.trim() === en.trim()) return "";
  const said = [...en.matchAll(EN_DAY_RE)].map((m) => m[1]);
  if (!said.length) return "";
  const o = orig.normalize("NFKC").toLowerCase();
  if (o.includes("\ufffd")) return "";
  const given = new Set();
  DAY_STEMS.forEach((l, d) => { if (l.some((st) => o.includes(st))) given.add(d); });
  if (given.size) return said.find((w) => !given.has(EN_DAYS.indexOf(w.toLowerCase()))) || "";
  return /\d/.test(asciiDigits(o)) ? said[0] : "";
}

// A headline already in English under another language's label. Latin letters only (no accented letters, which English
// headlines rarely carry and French, Spanish, Vietnamese or Turkish always do), at least four words, and at least two different
// English function words making up 15% of them. "Le 13h au Bénin du Samedi" or "Kapuso Housemate Lans, wagi ng Tiktok" do
// not pass.
const EN_WORDS = new Set(("the of and to for with from after says said will has have are were by this that over into amid its " +
  "their than about who what how why which been being would could should").split(" "));
export function looksEnglish(s) {
  s = String(s || "");
  if (/[^\u0000-\u007F\u00A0-\u00BF\u00D7\u00F7\u2000-\u206F\u20A0-\u20CF\u2100-\u214F\uFE0F\u{1F000}-\u{1FAFF}]/u.test(s)) return false;
  const w = s.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || [];
  if (w.length < 4) return false;
  const hits = w.filter((x) => EN_WORDS.has(x));
  return new Set(hits).size >= 2 && hits.length / w.length >= 0.15;
}

// Held, not just dropped (Shane's 11 Dec 2026 brief rule: a wrong actor is the worst translation error; a line whose actor seems to
// change country is held from the map and feed and shown beside the original until the guard clears it). The reasons that mean
// "who acted" changed: an actor or name lost, a country added or lost, an armed force or agency term not kept. Anything else
// (a number, a date, a hedge) is dropped as before. An actor the English adds, or a denunciation it turns into a denial, changes
// who said or did what, so it is held as "actor" too. Returns "actor", "country" or "".
const ACTOR_TERM = /Armed Forces|armed forces|Coast Guard|\bPLA\b|Council|volunteers|not the United States/;
export function heldWhy(reason) {
  const r = String(reason || "");
  if (/^country /.test(r)) return "country";
  if (/^(?:actor|name|stance) /.test(r) || (/^term /.test(r) && ACTOR_TERM.test(r))) return "actor";
  return "";
}
// the held line as kept on an item or in the translation cache: the rejected English (cut short) and why, never used as a headline
export const heldLine = (en, reason) => { const why = heldWhy(reason); return why && en ? { en: String(en).slice(0, 300), why } : null; };

// A stored news item whose English headline or summary is suspect loses it, so the page shows the original and the item is
// checked in its own words; returns true when anything was removed. A headline lost for a changed actor or country is kept as
// i.mt_held ({ en, why }) for the original's panel only; an item with a usable English headline has none.
export function dropSuspectMt(i, now) {
  if (!i || !i.mt || /^en\b/i.test(i.lang || "")) return false;
  // already English: shown as written, not as the model's rewrite of it
  if (i.title && looksEnglish(i.title)) { i.title_en = i.title; delete i.mt; delete i.mt_held; return true; }
  let hit = false;
  const why = i.title_en && i.title ? mtSuspect(i.title, i.title_en, now, i.lang) : "";
  if (why) { const h = heldLine(i.title_en, why); if (h) i.mt_held = h; delete i.title_en; hit = true; }
  else if (i.title_en) delete i.mt_held;
  if (i.summary_en && i.summary && mtSuspect(i.summary, i.summary_en, now, i.lang)) { delete i.summary_en; hit = true; }
  if (hit && !i.title_en && !i.summary_en) i.mt = "untranslated";
  return hit;
}

// The model's own confidence (CTranslate2's length-normalized log-probability of its least sure chunk, tools/mt/madlad.py).
// Set from tools/mt/probe_confidence.mjs on 2026-11-08 (602 stored headlines): faithful French, Spanish, German, Portuguese,
// Russian, Arabic, Italian and Dutch lines all scored above -0.9 (median -0.42), October's invented lines had a median of -1.6, and
// of the Korean, Armenian, Azerbaijani, Georgian, Thai, Chinese and other lines the other checks let through, 15 of 319 fell below
// -1.5, nearly all of them unrelated to the original ("The bridge is now undergoing a major renovation." for an Armenian court
// story). Between -1.5 and -1.0 good and bad lines mix, so they are kept.
export const MT_MIN_SCORE = -1.5;
export const lowConfidence = (score) => typeof score === "number" && Number.isFinite(score) && score < MT_MIN_SCORE;
