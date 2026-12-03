// Korean, Chinese and Japanese headlines: an amount in the wrong order of magnitude, and a Korean name romanized as another
// person's (tools/mt_guard.mjs mtSuspect). Both from the 23 Nov news index (IG daily run):
//   cjkAmountWrong(orig, en): Korean, Chinese and Japanese count large amounts in ten-thousands (만, 萬/万) and hundred-millions
//     (억, 億/亿), and the model often moves the scale: Hankyoreh's 1억 원 (100 million won, the president's reward) came out as
//     "1 million won", 3억 as "30 million", 55만원 (550,000) as "55 thousand won". An English amount of 10,000 or more must equal
//     an amount in the original (within 1%), when the original writes one with such a unit. Returns the English amount, or "".
//   koNameWrong(orig, en): a Korean name in the English ("Ju Ji-jin", "Su Kyung-jin" for the education minister 최교진, Choi
//     Kyo-jin) whose surname and given-name syllables are not those of any three Hangul syllables in the original. Only the
//     romanized Korean name form (Surname Given-name, hyphenated or as three short words) is judged, so a foreign name written
//     in Hangul (트럼프, Trump) is never compared. Returns the English name, or "".
const CJK_UNIT = /[만억조萬万億亿兆]/;
const UNIT = { "천": 1e3, "千": 1e3, "백": 1e2, "百": 1e2, "만": 1e4, "萬": 1e4, "万": 1e4, "억": 1e8, "億": 1e8, "亿": 1e8, "조": 1e12, "兆": 1e12 };
const RUN = /\d[\d,.]*\s*[천千백百]?\s*[만萬万억億亿조兆](?:\s*\d[\d,.]*\s*[천千백百]?\s*[만萬万억億亿조兆]?)*/g;
const n = (s) => +String(s).replace(/,/g, "");
// "3억1000만" -> 310,000,000; "1千万" -> 10,000,000; "55만" -> 550,000
export function cjkAmounts(text) {
  const out = [];
  for (const m of String(text || "").matchAll(RUN)) {
    let total = 0;
    for (const g of m[0].matchAll(/(\d[\d,.]*)\s*([천千백百])?\s*([만萬万억億亿조兆])?/g)) {
      const v = n(g[1]) * (g[2] ? UNIT[g[2]] : 1);
      total += g[3] ? v * UNIT[g[3]] : v;
    }
    out.push(total);
  }
  return out;
}
const SCALE = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
const EN_AMT = /(\d[\d,]*(?:\.\d+)?)\s*(thousand|million|billion|trillion)\b|\b(\d{1,3}(?:,\d{3}){1,4})\b/gi;
export function cjkAmountWrong(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!CJK_UNIT.test(orig)) return "";
  const vals = cjkAmounts(orig);
  if (!vals.length) return "";
  // plain digits in the original count as written ("10,000 people")
  for (const m of orig.matchAll(/\d[\d,]*(?:\.\d+)?/g)) vals.push(n(m[0]));
  // "1 trillion 415.2 billion" is one amount (거제시's 1조 4152억)
  const amts = [];
  for (const m of en.matchAll(EN_AMT)) {
    const v = m[2] ? n(m[1]) * SCALE[m[2].toLowerCase()] : n(m[3]), prev = amts[amts.length - 1];
    if (prev && m[2] && prev.scale > SCALE[m[2].toLowerCase()] && /^\s*(?:and\s+)?$/.test(en.slice(prev.end, m.index))) {
      prev.v += v; prev.text += en.slice(prev.end, m.index + m[0].length); prev.end = m.index + m[0].length; prev.scale = SCALE[m[2].toLowerCase()]; continue;
    }
    amts.push({ v, text: m[0], end: m.index + m[0].length, scale: m[2] ? SCALE[m[2].toLowerCase()] : 1 });
  }
  for (const { v, text } of amts) {
    if (v < 1e4) continue;
    if (!vals.some((x) => x > 0 && Math.abs(x - v) / x < 0.01)) return text;
  }
  return "";
}

// ---------- Korean names ----------
const SUR = { 김: "kim gim", 이: "lee yi rhee i ri", 리: "lee ri rhee", 박: "park bak pak", 최: "choi choe", 정: "jung jeong chung jong", 강: "kang gang",
  조: "cho jo", 윤: "yoon yun", 장: "jang chang", 임: "lim im", 한: "han", 오: "oh o", 서: "seo suh", 신: "shin sin", 권: "kwon gwon",
  황: "hwang", 안: "ahn an", 송: "song", 류: "ryu yoo yu lyu", 유: "yoo yu", 전: "jeon jun chun", 홍: "hong", 고: "ko go", 문: "moon mun",
  양: "yang", 손: "son sohn", 배: "bae", 백: "baek paek", 허: "heo huh", 노: "noh roh no", 남: "nam", 심: "shim sim", 우: "woo u",
  하: "ha", 곽: "kwak gwak", 성: "sung seong", 차: "cha", 주: "joo ju chu", 구: "koo gu ku", 민: "min", 진: "jin chin", 나: "na ra",
  엄: "um eom", 원: "won", 천: "chun cheon", 방: "bang", 공: "kong gong", 현: "hyun hyeon", 함: "ham", 변: "byun byeon", 염: "yeom yum",
  여: "yeo yuh", 추: "choo chu", 도: "do doh", 소: "so", 석: "seok suk", 선: "sun seon", 설: "seol sul", 마: "ma", 길: "gil kil",
  연: "yeon yun", 위: "wi wee", 표: "pyo", 명: "myung myeong", 기: "ki gi", 반: "ban", 왕: "wang", 금: "keum geum", 옥: "ok",
  육: "yook yuk", 인: "in", 맹: "maeng", 제: "je", 모: "mo", 탁: "tak", 국: "kook guk", 봉: "bong", 경: "kyung gyeong", 태: "tae", 지: "ji", 채: "chae" };
// a syllable as a loose key: the initial consonant's class and whether it ends in a nasal or l, which survive every
// romanization in use (kyo/gyo, jin/chin, seong/sung); the vowel is not compared
const INI = ["g", "g", "n", "d", "d", "l", "m", "b", "b", "s", "s", "", "j", "j", "j", "g", "d", "b", "h"];
const FIN = ["", "", "", "", "n", "n", "n", "", "l", "l", "l", "l", "l", "l", "l", "l", "m", "", "", "", "", "n", "", "", "", "", "", ""];
const hangulKey = (ch) => { const c = ch.charCodeAt(0) - 0xac00; if (c < 0 || c > 11171) return null; return INI[Math.floor(c / 588)] + "|" + FIN[c % 28]; };
const romanKey = (s) => {
  s = s.toLowerCase().replace(/['’]/g, "");
  const m = s.match(/^(ch|kk|tt|pp|ss|jj|sh|[gkndtrlmbpsjhcfwy])?/); let i = (m && m[1]) || "";
  i = { k: "g", kk: "g", c: "j", ch: "j", jj: "j", t: "d", tt: "d", p: "b", pp: "b", f: "b", r: "l", sh: "s", ss: "s", w: "", y: "" }[i] ?? i;
  const fin = /(ng|n|m)$/.test(s) ? (/m$/.test(s) ? "m" : "n") : /(l|r)$/.test(s) ? "l" : "";
  return i + "|" + fin;
};
const sameSyl = (ch, rom) => { const a = hangulKey(ch), b = romanKey(rom); if (!a) return false; const [ai, af] = a.split("|"), [bi, bf] = b.split("|"); return ai === bi && af === bf; };
// "Choi Kyo-jin", "Ju Ji-jin", "Kim Jong Un"
const EN_NAME = /\b([A-Z][a-z]{0,4})\s+([A-Z][a-z]{0,5})-([a-z]{1,5})\b|\b([A-Z][a-z]{0,4})\s+([A-Z][a-z]{0,4})\s+([A-Z][a-z]{0,4})\b/g;
// a romanized Korean syllable (initial, vowel, final): "Dome-size", "Ban From Exit", "Han River Bus" are English words, not names
const SYL = /^(?:ch|kk|tt|pp|ss|jj|sh|[gkndtrlmbpsjhcwy])?(?:y|w)?(?:ae|eo|eu|oe|ui|wa|wo|wi|ya|ye|yo|yu|oo|ee|ea|ou|ai|ay|oh|a|e|i|o|u)(?:ng|k|n|m|l|p|t|r|b|g|d|h)?$/i;
const PLACE = /^(?:Hong Kong|Daegu|Busan|Seoul|Incheon|Gwangju|Daejeon|Ulsan|Jeju|Sejong|Suwon|Pohang|Changwon|Gimhae|Goyang)\b|-(?:gu|dong|gun|eup|myeon)$/;
export function koNameWrong(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!/[가-힣]/.test(orig)) return "";
  const syl = [...orig].filter((c) => /[가-힣]/.test(c) || /\s/.test(c));
  for (const m of en.matchAll(EN_NAME)) {
    const [s, g1, g2] = m[1] ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]];
    const sl = s.toLowerCase();
    if (PLACE.test(m[0]) || ![s, g1, g2].every((w) => SYL.test(w))) continue;                               // "Hong Kong Stock", "Daegu Dong-gu"
    const surs = Object.keys(SUR).filter((h) => SUR[h].split(" ").includes(sl));
    // the hyphenated given name is the Korean form, so its surname is judged even when it is not one ("Su" for 최);
    // three plain words count only with a Korean surname ("Kim Jong Un", not "Lee Hsien Loong" read loosely)
    if (!surs.length && !m[1]) continue;
    const surOk = (ch) => (surs.length ? surs.includes(ch) : sameSyl(ch, s));
    let ok = false;
    for (let i = 0; i + 2 < syl.length && !ok; i++)
      ok = surOk(syl[i]) && sameSyl(syl[i + 1], g1) && sameSyl(syl[i + 2], g2);
    if (!ok) return m[0];
  }
  return "";
}

// cjkMonthAdded(orig, en): a Korean, Chinese or Japanese headline that gives only a day (28일, 6日) or no date at all, written
// in English with a month. On the 24 Nov news index 70 of 70 such lines had an invented month: 6日 as "June 6", 28일 as
// "28th of July", 8旬翁 (a man in his eighties) as "8th of June", and 九合一選舉 (Taiwan's nine-in-one local elections, 26 Nov
// 2026, 蕃新聞) as "the elections of September 1". Only judged when the original names no month (月, 월, 6·25, 11/26).
// Returns the English date, or "".
const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec";
const EN_DATE = new RegExp(`\\b(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?!\\s*(?:people|persons|dead|killed|injured|%|percent|per cent))|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTHS})\\b`);
const CJK_TEXT = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/;
const ORIG_MONTH = /[月월]|[0-9０-９]{1,2}\s*[/.\-·・･／．]\s*[0-9０-９]{1,2}|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;
export function cjkMonthAdded(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!CJK_TEXT.test(orig) || ORIG_MONTH.test(orig)) return "";
  const m = en.match(EN_DATE);
  return m ? m[0] : "";
}

// 2026-12-03, Kim Jong Un's state visit to China (Yonhap's North Korea desk, found while counting Home vs abroad): Korean
// headlines name countries by one syllable. 방중 (a visit to China), 방러 (to Russia), 방미 (to the US), 북중 (North Korea and
// China), 북러, 북미, 한미, 미·중·러 (the US, China and Russia). MADLAD-400 reads them as other countries or as the two Koreas:
// 김정은, 첫 국빈방중 마무리 came out as "Kim Jong Un completes first visit to the United States", 대표단 방러 as "Visits the
// United States", 북러 균열 (a North Korea-Russia rift) as "close ties between North and South", 북중회담 as "North-South talks"
// (11 of 64 stored 북중 lines), 미·러·우 (the US, Russia and Ukraine) as "North Korea and South Korea". It also adds countries
// to plain Korean words: 청와대 (the presidential office) as "the Chinese government", 청해부대 (Korea's Cheonghae anti-piracy
// unit) as "China's Navy", 동해 (the East Sea) as "the East China Sea", 국내 (in Korea) as "in Japan", 러트닉 (Lutnick) as
// "Russian". Each changes who acts or where.
//   expandKoCountries(text): what the model is given: each abbreviation written out (방중 -> 중국 방문, 북러 -> 북한·러시아).
//   koCountryLost(orig, en): the original names the US, China, Russia or Japan by such an abbreviation and the English does
//     not name that country ("North-South" for 북중). Returns what was lost, or "".
//   koCountryAdded(orig, en): the English names the US, China, Russia or Japan and the Korean names it in no form (full name,
//     hanja 美中露日, one-syllable abbreviation, capital, leader, or a place or company of that country). Returns the country, or "".
// Korea itself is not checked: "South Korea" or "North Korea" for a Korean paper's own context is the reader's, not an invention.
const H = "\\uac00-\\ud7af";
const KO_COUNTRY = { 미: "United States", 중: "China", 러: "Russia", 일: "Japan" };
// how the English may name each one; "North America" does not count for 북미 when it is about talks (북미회담 is North
// Korea-US, not "North American talks")
const EN_COUNTRY = {
  "United States": /\bU\.\s?S\.?|\bUS\b|\bUSA\b|United States|\b[Aa]merica|\bWashington\b|\bTrump\b|White House|Pentagon/,
  China: /\bChin(?:a|ese)\b|\bBeijing\b|\bSino|\bPRC\b|\bXi\b|Xi Jinping/i,
  Russia: /\bRussia|\bMoscow\b|\bKremlin\b|\bPutin\b/i,
  Japan: /\bJapan|\bTokyo\b|\bTakaichi\b/i,
};
// what makes two syllables a pair of countries rather than a word: what follows them
const REL = "회담|정상|관계|밀월|밀착|협력|교역|무역|군사|동맹|연합|훈련|공조|국경|우호|외교|국방|대화|협상|접촉|균열|갈등|조약|합의|경제|간|사이|친선|결속|협의|합동|전략|공동|연대|대결|경쟁|패권|신냉전|정찰|해상|공급망|관세|무역|분쟁|진영";
const PART = "은|는|이|가|을|를|과|와|에|의|도|로|서";
// 방X: a visit (not 지방중소 "local small businesses": nothing in Hangul before it, or 국빈 "state")
const VISIT = new RegExp(`(?<=^|[^${H}]|국빈)방(중|러|미|일)(?=[^${H}]|$|길|설|했|한|하|해|때|을|를|은|는|이|가|에|과|와|의|도|중|후|전|단|기간|계획|일정|결과|성과|직전|직후|이후|앞|당시|동행|수행)`, "g");
// two or more countries joined by · or - (미·중·러, 북-러), or one of the usual pairs written together (북중, 한미)
const DOTTED = new RegExp(`(?<![${H}])[미중러일북한우](?:\\s?[·ㆍ\\-]\\s?[미중러일북한우])+(?![${H}·ㆍ]|${PART}|엔)|(?<![${H}])[미중러일북한우](?:\\s?[·ㆍ\\-]\\s?[미중러일북한우])+(?=${PART}|엔|${REL})`, "g");
const PAIRS = "북중|북러|북미|북일|미중|중러|미러|미일|중일|러일|한미|한중|한일|한러|러우|미북|중북|러북|일북|미한|중한";
const PAIR = new RegExp(`(?<![${H}])(${PAIRS})(?=[^${H}]|$|${REL}|${PART}|정상회담)`, "g");
// 북미 is also North America (북미 시장, 북미 투어): a North Korea-US pair only next to a word for talks or ties, or in a
// headline about North Korea
const NK = /北|북한|북측|김정은|김여정|평양|조선|노동당/;
const NA_REL = new RegExp(`^\\s?(?:${REL}|정상회담)`);
const nkUs = (orig, m) => NA_REL.test(orig.slice(m.index + m[0].length)) || NK.test(orig);
// 한미 is also Hanmi (한미약품, 한미반도체), a company
const HANMI = /한미(?:약품|반도체|사이언스|그룹|정밀|글로벌|헬스케어|에프앤씨|IT|미술관|홀딩스)/;
function abbrCountries(orig) {
  const out = new Map();   // country -> the abbreviation that names it
  const add = (abbr, sy) => { if (KO_COUNTRY[sy] && !out.has(KO_COUNTRY[sy])) out.set(KO_COUNTRY[sy], abbr); };
  const o = orig.replace(HANMI, " ");
  for (const m of o.matchAll(VISIT)) add(m[0], m[1]);
  for (const m of o.matchAll(DOTTED)) for (const sy of m[0].replace(/[\s·ㆍ\-]/g, "")) add(m[0].trim(), sy);
  for (const m of o.matchAll(PAIR)) if (m[1] !== "북미" || nkUs(o, m)) for (const sy of m[1]) add(m[1], sy);
  return out;
}
export function koCountryLost(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!/[가-힯]/.test(orig)) return "";
  for (const [country, abbr] of abbrCountries(orig)) {
    let e = en;
    if (country === "United States" && /북미/.test(abbr)) e = e.replace(/North[- ]America(?:n|s)?/gi, " ");
    if (!EN_COUNTRY[country].test(e)) return country + " (" + abbr + ")";
  }
  return "";
}

// how the Korean may name each country (full name, hanja, abbreviation next to another country or a particle, its people,
// places, leaders and companies the news names); generous on purpose, since a miss here rejects a faithful line
const SOLO = (sy) => `(?<![${H}])${sy}(?=[\\s·ㆍ\\-,'"”’…)\\]]|$|${PART}|${REL}|측|군|정부|당국|대사|외교|국방|외무|총리|대통령|국무|매체|관영|해경|해군|공군|육군|본토|의회|증시|기업|산|제|행|과의|과|와|에선|발|계|인)`;
const KO_NAMES = {
  "United States": new RegExp(`미국|美|${SOLO("미")}|북미|한미|대미|방미|미중|미일|미러|미북|미한|주한미군|주일미군|트럼프|백악관|워싱턴|바이든|오바마|루비오|밴스|헤그세스|펜타곤|국무부|연준|뉴욕|월가|나스닥|다우|캘리포니아|텍사스|하와이|괌|알래스카|플로리다|시카고|애틀랜타|애틀란타|머스크|엔비디아|애플|테슬라|구글|아마존|보잉|록히드|마이크로소프트|오픈AI|달러|아메리카|미주|재미|미군|CIA|FBI|NASA|USFK|미국산|미 `),
  China: new RegExp(`중국|中|${SOLO("중")}|방중|북중|한중|미중|중러|중일|중북|중한|대중국|시진핑|習|베이징|상하이|선전|홍콩|대만|타이완|臺|台|왕이|리창|화웨이|알리바바|BYD|샤오미|텐센트|틱톡|센카쿠|댜오위다오|동중국해|남중국해|서해 구조물|티베트|신장|위구르|광저우|단둥|훈춘|창춘|선양|칭다오|톈진|충칭|우한|다롄|하얼빈|푸젠|산둥|랴오닝|지린|헤이룽장|인민|위안화|차이나|중화|한족|조선족|친중|반중|중공|공산당`),
  Russia: new RegExp(`러시아|露|${SOLO("러")}|방러|북러|한러|중러|미러|대러|러북|러우|러시안|푸틴|크렘린|모스크바|라브로프|쇼이구|블라디보스토크|쿠르스크|시베리아|루블|돈바스|크림|우크라|친러|반러|소련`),
  Japan: new RegExp(`일본|日|${SOLO("일")}|한일|북일|미일|중일|러일|방일|대일|일한|주일|다카이치|이시바|기시다|아베|도쿄|오사카|후쿠시마|오키나와|홋카이도|규슈|교토|나고야|요코스카|사세보|미야자키|센카쿠|독도|다케시마|자위대|엔화|엔저|닛케이|소니|도요타|혼다|닛산|파나소닉|일왕|천황|NHK|교도|요미우리|아사히|마이니치|니혼|재일|조총련|저팬|재팬|일제|항일|친일|반일|왜|日本|동해`),
};
export function koCountryAdded(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!/[가-힯]/.test(orig)) return "";
  const abbr = abbrCountries(orig);
  for (const country of Object.keys(EN_COUNTRY)) {
    if (abbr.has(country)) continue;
    let e = en;
    // "Sea of Japan" for 동해 is the sea's other name, and "the East Sea" is never China's
    if (country === "Japan") e = e.replace(/Sea of Japan/gi, " ");
    // the Americas are not the US (중남미, Latin America)
    if (country === "United States") e = e.replace(/\b(?:Latin|Central|South|North|Central and South|South and Central)\s+America(?:n|s)?\b|\bthe Americas\b/gi, " ");
    if (!EN_COUNTRY[country].test(e) || KO_NAMES[country].test(orig) || EN_COUNTRY[country].test(orig)) continue;
    return country;
  }
  return "";
}

// What the model is given for Korean: each country abbreviation written out (the original stays the cache key and what is shown)
const FULL = { 미: "미국", 중: "중국", 러: "러시아", 일: "일본", 북: "북한", 한: "한국", 우: "우크라이나", 남: "남한" };
export function expandKoCountries(text) {
  let s = String(text || "");
  if (!/[가-힯]/.test(s) || HANMI.test(s)) return text;
  const before = s;
  s = s.replace(/국빈\s?방(중|러|미|일)(?![\uac00-\ud7af])/g, (m, a) => FULL[a] + " 국빈 방문");
  s = s.replace(VISIT, (m, a, at, all) => FULL[a] + " 방문" + (/^[^했한하해]/.test(all[at + m.length] || "") && /[\uac00-\ud7af]/.test(all[at + m.length] || "") ? " " : ""));
  s = s.replace(DOTTED, (m) => m.replace(/\s/g, "").split(/[·ㆍ\-]/).map((sy) => FULL[sy] || sy).join("·"));
  s = s.replace(PAIR, (m, p, at, all) => p === "북미" && !nkUs(all, { index: at, 0: m }) ? m : [...p].map((sy) => FULL[sy]).join("·") + (/[\uac00-\ud7af]/.test(all[at + m.length] || "") ? " " : ""));
  return s === before ? text : s;
}
