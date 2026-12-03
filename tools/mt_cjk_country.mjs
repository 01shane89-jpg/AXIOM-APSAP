// Chinese and Japanese headlines: a country the original names that the English swaps or drops, or a country the English adds
// (tools/mt_guard.mjs mtSuspect). The Korean checks are in tools/mt_ko.mjs (koCountryLost, koCountryAdded); this is the same
// rule for the shorthand Chinese and Japanese use. 2026-12-03, measured on 31 days of the stored news index (15,002 Chinese and
// Japanese lines with English):
//   zjCountryLost: 訪中 (a visit to China) as "a visit to the US President" or "a visit to Japan", 米中ロ首脳会談 (the US-China-
//     Russia summit) as "the first US-Russian summit" (11 of 11 left China out), 美中俄峰會 as "the US-China summit", 中日外交風波
//     with Japan dropped, 米朝会談 as "US-Korean talks". The original names the country by a one-character visit (訪X) or pair
//     (米中, 中俄, 日韓 before a word for ties, talks or a summit); the English must name it. Taiwan (台) is the reader's context
//     and is never required, and 台中 is Taichung, 米中間選挙 the US midterms, 中美洲 Central America, 朝中社 KCNA.
//   zjCountryAdded: the English names the US, China, Russia, Japan or either Korea and the original names it in no form. Taiwan
//     papers' 高雄 (Kaohsiung) came out as "Kaohsiung, China", 南投 and 新莊 as "South Korea", 白委 (the TPP's "white" legislators)
//     as "the White House", 烏軍 (Ukraine's army) as "the U.S. Army" and "Russian soldier", 邦人 (Japanese nationals) as "Three
//     Chinese". Japan is not checked for a Japanese headline: "Japan" for a Japanese paper's own country is the reader's context.
// Each returns "" when the English keeps to the original, else what it lost or added.
const CJK = /[぀-ヿ一-鿿]/, KANA = /[぀-ヿ]/, HANGUL = /[가-힯]/;
const EN = {
  "United States": /\bU\.\s?S\.?|\bUS\b|\bUSA\b|United States|\b[Aa]merica(?!s)|\bWashington\b|\bTrump\b|White House|Pentagon/,
  China: /\b[Cc]hin(?:a|ese)\b|\bBeijing\b|\bSino|\bPRC\b|\bXi\b|\bCCP\b|\bCPC\b|\bPLA\b/,
  Russia: /\bRussia|\bMoscow\b|\bKremlin\b|\bPutin\b/i,
  Japan: /\bJapan|\bTokyo\b|\bTakaichi\b/i,
  "North Korea": /North Korea|\bDPRK\b|Pyongyang|\bKim Jong|\bN\.\s?Korea/,
  "South Korea": /South Korea|\bROK\b|\bSeoul\b|\bS\.\s?Korea|\bLee Jae/,
};
const CH = { 美: "United States", 米: "United States", 中: "China", 華: "China", 华: "China", 俄: "Russia", 露: "Russia", ロ: "Russia",
  日: "Japan", 朝: "North Korea", 韓: "South Korea", 韩: "South Korea" };
// not country shorthand: Central/South America, KCNA, Chunichi, the US midterms and central command, Taichung, Sun Moon Lake
const NOT = /中美洲|中南美|南美|北美|美洲|朝中社|中日新聞|中日ドラゴンズ|米中間|美中間|米中央|台中|臺中|日月潭|訪日客|訪日外国人|訪日外國人/g;
const VISIT = /(?:訪|访)(美|米|中|華|华|俄|露|ロ|日|朝|韓|韩)(?!洲|國人|国人|客|外国|外國|問|问)/g;
const SIDE = "美米中俄露ロ日朝韓韩台臺";
const REL = "兩國|两国|両国|関係|關係|关系|首脳|首腦|首脑|峰會|峰会|會談|会谈|会談|會晤|会晤|首長|外相|外長|外长|防長|防长|國防|国防|軍事|军事|同盟|聯合|联合|共同|対立|對立|对立|貿易|贸易|関税|關稅|关税|摩擦|衝突|冲突|戰略|战略|戦略|協議|协议|協力|合作|交流|友好|聯盟|联盟|間|间|雙方|双方|協商|协商|対話|對話|对话|演習|演习|元首|領導人|领导人|経済|經濟|经济|外交|会議|會議|会议|互動|互动|角力|競爭|竞争|博弈|首相|大統領|總統|总统";
const PAIR = new RegExp(`(?<![${SIDE}])([${SIDE}])[・·\\-]?([${SIDE}])(?:[・·\\-]?([${SIDE}]))?(?=${REL}|[、，,・·\\s]|$)`, "g");
const sides = (o) => {
  const need = new Map();
  for (const m of o.matchAll(VISIT)) if (CH[m[1]] && !need.has(CH[m[1]])) need.set(CH[m[1]], m[0]);
  for (const m of o.matchAll(PAIR)) {
    const cs = [m[1], m[2], m[3]].filter(Boolean);
    if (new Set(cs).size < cs.length) continue;
    for (const c of cs) if (CH[c] && !need.has(CH[c])) need.set(CH[c], cs.join(""));
  }
  return need;
};
export function zjCountryLost(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!CJK.test(orig) || HANGUL.test(orig)) return "";
  for (const [country, abbr] of sides(orig.replace(NOT, " "))) {
    // 日韓 as "Japan and Korea" keeps South Korea
    if (country === "South Korea" && /(?<!North )\bKorea\b/.test(en)) continue;
    if (!EN[country].test(en)) return country + " (" + abbr + ")";
  }
  return "";
}

// how the original may name each country: its names, one-character forms, capital, leaders, places, firms and money the news
// uses; generous on purpose, since a miss here rejects a faithful line
const ZJ = {
  "United States": /美|米|アメリカ|トランプ|川普|特朗普|華府|华府|華盛頓|华盛顿|ワシントン|白宮|白宫|ホワイトハウス|五角大[廈厦]|国務|國務|ニューヨーク|紐約|纽约|加州|カリフォルニア|德州|テキサス|夏威夷|ハワイ|關島|グアム|AIT|ドル|聯準|联储|FRB|ルビオ|盧比歐|ヘグセス|赫格塞斯|拜登|バイデン|萬斯|輝達|エヌビディア|NVIDIA|Nvidia|蘋果|アップル|特斯拉|テスラ|微軟|マイクロソフト|Google|谷歌|亞馬遜|波音|ボーイング|黃仁勳|黄仁勋|馬斯克|マスク|OpenAI|聯邦|联邦|連邦|中間選挙|期中選舉|期中选举|ダウ|道瓊|納斯達克|ナスダック|喬治亞|紐澤西|德克薩斯/,
  China: /中|華|华|習|习|陸(?=[外官軍军媒方委企資资客生配男女籍])|山西|陝西|陕西|河北|河南|湖北|湖南|江蘇|江苏|浙江|安徽|江西|四川|貴州|贵州|雲南|云南|甘肅|甘肃|青海|內蒙|内蒙|廣西|广西|寧夏|宁夏|海南|吉林|黑龍江|黑龙江|太原|鄭州|郑州|長沙|长沙|昆明|蘭州|兰州|合肥|濟南|济南|青島|青岛|蘇州|苏州|寧波|宁波|溫州|温州|東莞|东莞|珠海|澳門|澳门|国家|國家|我国|我國|祖国|祖國|全国人大|国务院|北京|上海|深[圳セ]|シンセン|香港|習近平|习近平|習氏|王毅|李強|李强|解放軍|解放军|人民|共軍|共军|共機|共艦|海警|陸方|陆方|大陸|大陆|陸男|陸女|陸客|陸生|陸配|兩岸|两岸|台海|臺海|華為|华为|ファーウェイ|アリババ|阿里|比亞迪|BYD|尖閣|釣魚|钓鱼|南シナ海|東シナ海|南海|東海|东海|新疆|西藏|チベット|ウイグル|維吾爾|廣州|广州|福建|遼寧|辽宁|山東|山东|薛劍|薛剑|國台辦|国台办|元安|漢|汉|厦門|厦门|金門|金门|馬祖|马祖|天津|大連|大连|武漢|武汉|重慶|重庆|成都|西安|杭州|南京|統戰|统战|一帶一路|一带一路|戰狼|戦狼|共產|共产|赤化/,
  Russia: /ロシア|露|俄|ロ|プーチン|普[丁京]|クレムリン|克里姆林|モスクワ|莫斯科|ラブロフ|拉夫羅夫|ルーブル|盧布|卢布|シベリア|西伯利亞|蘇聯|苏联|ソ連|ドンバス|頓巴斯|顿巴斯|クリミア|克里米亞/,
  Japan: /日|東京|东京|大阪|沖縄|沖繩|冲绳|北海道|九州|福岡|福冈|京都|名古屋|横浜|橫濱|神戸|高市|石破|岸田|安倍|自衛隊|自卫队|防衛省|防卫省|円|圓|与那国|與那國|尖閣|釣魚|钓鱼|琉球|宮古|宫古|天皇|皇室|ソニー|トヨタ|豐田|丰田|ホンダ|本田|任天堂|那覇|那霸|靖国|靖國|岡山|冈山|青森|宮城|宫城|大谷|佐世保|横須賀|嘉手納|普天間|辺野古|邦人|和/,
  "North Korea": /朝|北|正恩|金与正|金與正|平壌|平壤|キム・?ジョンウン|キム・?ヨジョン/,
  "South Korea": /韓|韩|ソウル|首爾|首尔|漢城|李在明|尹錫悦|尹锡悦|釜山|仁川|サムスン|三星|現代|现代|LG|SK|K-?POP|半島|半岛|江南|高麗|高丽/,
};
export function zjCountryAdded(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!CJK.test(orig) || HANGUL.test(orig)) return "";
  const named = sides(orig.replace(NOT, " "));
  for (const country of Object.keys(EN)) {
    if (named.has(country) || (country === "Japan" && KANA.test(orig))) continue;
    let e = en;
    // the Americas and Americans of other origins are not the US; Kim Jong Un names North Korea only where the original does
    // "Republic of China" is Taiwan's own name
    if (country === "China") e = e.replace(/\bRepublic of China\b/g, " ");
    if (country === "United States") e = e.replace(/\b(?:Latin|Central|South|North)\s+America(?:n|s)?\b|\b[\w]+-Americans?\b/gi, " ");
    if (!EN[country].test(e) || ZJ[country].test(orig) || EN[country].test(orig)) continue;
    return country;
  }
  return "";
}
