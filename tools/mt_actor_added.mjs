// Actors the English ADDS (Claim Trail issue 1, 13 Dec 2026; Shane's 11 Dec rule: a wrong actor is the worst translation error).
// tools/mt_actors.mjs catches an actor the English loses. This catches the opposite: on the Strait of Hormuz story the model
// turned unattributed passive headlines into "Iran says it ..." with the most-mentioned country as the subject:
//   Mediafax  "Două petroliere, lovite de proiectile în Strâmtoarea Ormuz" (two tankers hit by projectiles)
//             -> "Iran says it fired missiles at two oil tankers in the Strait of Hormuz"
//   Respublika "... atakuoti du tanklaiviai, praneša jūrų agentūra" (two tankers attacked, the maritime agency reports)
//             -> "Iran says two oil tankers attacked in Strait of Hormuz"
//   Portfolio "Aknára futott egy tartályhajó a lezárt övezetben" (a tanker ran onto a mine) -> "Iran says it has mined a tanker"
// and a false friend flipped what an actor said: HCH "Irán denuncia choque de tres buques con minas" (Iran reports three ships
// struck mines) -> "Iran Denies Clash of Three Ships with Mines".
//   actorAdded(orig, en): "" or the actor the English makes say or do something ("Iran says", "Iranian forces fire", "..., Iran
//     says", "according to Iran", "Iran: ...") when the original names neither that actor, its country, its capital, its leader
//     nor its best-known forces, in any language (country names from Intl.DisplayNames in 68 languages, as tools/mt_glossary.mjs).
//   stanceFlipped(orig, en): "" or the English verb when the English says an actor denies something and the original's verb is
//     denunciar / dénoncer / denunciare / denunța (to report, denounce or file a complaint) with no word for a denial.
// Only the attribution matters: "tankers hit in the Strait of Hormuz near Iran" is left alone. An original that names the actor
// anywhere passes, even if the English gives it the wrong role (that needs a parser; the nightly sample test reads those).
// Pure, no network. Called from tools/mt_guard.mjs mtSuspect; a hit is held beside the original (heldWhy "actor").
import { named, fold } from "./mt_glossary.mjs";

// [actor, English subject (case-sensitive: a proper noun), ISO country or null, extra original forms (folded, space-separated,
// matched anywhere in the folded original), extra original pattern (on the folded original) or null]
const LIST = [
  ["Iran", /\b(?:Iran(?:ian)?s?|Tehran|Islamic Republic|IRGC|Revolutionary Guards?|Pasdaran)\b/, "IR",
    "iran আইআরজিসি އީރާނ revolutionsgard τεχεραν φρουρ teera teher ксир թեհրան თეირან তেহরান तेहरान เตหะราน ইরান ईरान อิหร่าน ირან իրան איראן perzs pers 伊朗 tehran teheran tahran тегеран طهران تهران 德黑兰 德黑蘭 テヘラン 테헤란 irgc pasdaran sepah سپاه пасдаран 革命卫队 革命衛隊 " +
    "革命防衛隊 혁명수비대 khamenei chamenei jamenei hamenei хаменеи خامنه pezeshkian пезешкиан پزشکیان araghchi araqchi arakchi аракчи " +
    "عراقچی عراقجي larijani ларидж irna tasnim тасним basij басидж ирани 伊 이란 イラン",
    /revolu\S*\s+(?:\S+\s+)?(?:gard|guard|garde|guardia|stra[zž]|gard)|(?:gard|guard|stra[zž]|garda|gardiens?|guardiani|guardia)\S*\s+(?:\S+\s+){0,3}revolu|корпус\S*\s+страж|стражей\s+(?:исламской\s+)?революц|الحرس الثوري/],
  ["Israel", /\b(?:Israel(?:i|is)?|IDF|Tel Aviv|Netanyahu)\b/, "IL",
    "israel σραηλ νετανιαχ नेतान्याहु เนทันยาฮู ណេតាន់ អ៊ីស្រាអែល ισραηλ ιντ נתניהו νετανιαχου נתניהו natanjahu netanyahu нетанјаху нетаняху ইসরায়েল इजरायल इस्राएल อิสราเอล ისრაელ իսրայել izrael tzahal izrael idf tsahal zahal цахал ישראל צה netanyahu netanjahu netaniahu нетаньяху نتنياهو نتانیاهو 内塔尼亚胡 內塔尼亞胡 ネタニヤフ " +
    "네타냐후 mossad моссад موساد احتلال 以色列 以 イスラエル 이스라엘 tel aviv тель-авив تل أبيب jerusalem иерусалим", null],
  ["Russia", /\b(?:Russia(?:n|ns)?|Moscow|Kremlin|Putin)\b/, "RU",
    "moscow পুতিন kremelj kremlj кремљ poutine poetin putyin moszkv moscovo moskova rysk venal оху пуцін расей русн руси пуцин პუტინ კრემლ ពូទីន ក្រឹមឡាំង រុស្ស៊ី կրեմլ մոսկվ պուտին 크렘린 ރަޝިއާ lavrov lavrovs лавров zaharova zakharova захаров peskov песков μοσχ κρεμλ πουτιν putyin putin крем кремъл путін москв maskv maskav krievi kriev rusi rusl rusk rusų ruse rusu ruská rusov russe russi russo موسكو الكرملين الروس روسي روسيا روسیه кремль ռդ ռուս რუსეთ რუს রুশ রাশিয়া रूस รัสเซีย ปูติน 露 moskau moscou moscu mosca moskwa moskva москв kremlin kreml кремл putin путин بوتين پوتین 普京 普丁 プーチン 푸틴 русск росси " +
    "руск рф 俄 ロシア 러시아 russ rusk rusia rusya ruso rusa rosyj orosz venaj ρωσ روس", /러(?:시아|·|-|,|\s|군|측|중|미|우|북)|(?<![ァ-ヺー])ロ(?![ァ-ヺー])|(?<![\p{L}])(?:RF|RU)(?![\p{L}])/u],
  ["Ukraine", /\b(?:Ukrain(?:e|ian|ians)|Kyiv|Kiev|Zelensk(?:y|iy|yy|i))\b/, "UA",
    "kyiv ហ្សេលេនស្គី 澤連斯基 基辅 基輔 kiyev ޔުކްރެއިން zapor κιεβ ζελενσκ ουκραν selensk zelenszk zelenski зеленськ зеленск kyjiw kijev kijiv kiew kyiv кијев кијев кієв ukran ucran ukrán كييف أوكرانيا اوكرانيا زيلينسكي კიევ უკრაინ ზელენსკ кијев ইউক্রেন কিয়েভ कीव यूक्रेन ยูเครน เซเลนสกี kiev kijev kijow kyjev київ киев зеленск zelensk zelensk zełensk زيلينسك 泽连斯基 澤倫斯基 ゼレンスキー 젤렌스키 всу зсу сбу ukrain " +
    "украин україн ucrain oekra ukrajin ουκραν 乌 烏 우크라 ウクライナ أوكران اوکراین", null],
  ["China", /\b(?:China|Chinese|Beijing|PLA|Xi Jinping)\b/, "CN",
    "beijing κινα πεκινο τζινπινγκ пекин си дзинпин си цзиньпин kínai kiina chinez çin pekín pequín 习 習 الصيني الصينية بكين چین চীন बीजिंग चीन จีน ჩინეთ չին pekin peking pequim pechino пекин 北京 베이징 xi jinping 习近平 習近平 цзиньпин 시진핑 中 华 華 chin kina kin κιν 중국 китай " +
    "кита пекін китаj پکن بكين الصين چین 解放 kiina cin cina hiina 中共", /중(?:\s|·|-|,|국|측|관영|정부)/u],
  ["United States", /\b(?:U\.S\.A?|US|USA|United States|America|Americans?|Washington|White House|Pentagon|Trump|CENTCOM)(?![\w.])/, "US",
    "usa เพนตากอน lau nam goc အမေရိကန ត្រាំ អាមេរិក vita huset casa blanca weißes haus weisses haus beli his bela hisa bijela kuca bela kuca ag ev ホワイトハウス 白宫 白宮 백악관 bialy dom bily dum feher haz valkoinen talo witte huis maison blanche casa bianca casa branca baltieji rumai baltais nams valge maja beyaz saray ουασινγκτ γουιτκοφ κουσνερ witkoff kushner уиткоф виткоф кушнер ηπα αμερικ τραμπ ουασιγκτ λευκος οικος χεγκσεθ πενταγων στειτ ντιπαρτμεντ ee. uu e.u. estados unidos vs amerykan waszyngton tramp trampa тръмп белия дом белият дом бял дом белый дом білий дім америк вашингтон ترمب ترامب ترامپ أميرك اميرك الأمريكي الأميركي الامريكي البيت الأبيض واشنطن بنتاغون سنتكوم สหรัฐ ทรัมป์ ทำเนียบขาว อเมริกา mỹ hoa kỳ যুক্তরাষ্ট্র মার্কিন ট্রাম্প ওয়াশিংটন अमेरिका अमेरिकी ट्रम्प ट्रंप वाशिंगटन թրամփ ամն ամերիկ აშშ ტრამპ ამერიკ טראמפ ארה abş birleşen ştat amerika tramps trumpo trumpa trampo 美國 美国 合衆国 eua sua ee.uu eeuu ameri америк americ amerik 美 アメリカ 米 미국 امريك أمريك آمریکا امریکا washington вашингтон واشنطن 华盛顿 華盛頓 " +
    "ワシントン 워싱턴 trump трамп ترامب ترامپ 特朗普 川普 トランプ 트럼프 pentagon пентагон بنتاغون 五角大楼 五角大廈 centcom сентком سنتكوم " +
    "hegseth rubio vance сша сащ зша", /(?:^|[^a-z])u\.?s\.?a?(?:$|[^a-z])|미(?:국|군|측|·|-|,|\s|중|러|일|한|정부)|(?<![\p{L}])(?:AS|EU|VS|EE\.\s?UU|ABŞ|SAD|САД|AQŞ|ZDA|JAV|ASV|ABD|USA|SUA|EUA|HΠΑ|ΗΠΑ|ΑΜΕΡΙΚ)(?![\p{L}])/u],
  ["North Korea", /\b(?:North Korea(?:n|ns)?|Pyongyang|Kim Jong[- ]?Un|DPRK)\b/, "KP",
    "pyongyang norcorean nord corea korut किम ព្យុងយ៉ាង pionyang βορεια κορε κιμ γιονγκ kim dzong kim čong kim jong кім чен кндр пхенян بيونغ يانغ كيم جونغ উত্তর কোরিয়া কিম জং उत्तर कोरिया เกาหลีเหนือ คิม จอง កូរ៉េខាងជើង pjongjang pjongjang пхеньян 平壤 평양 kim jong кндр dprk 北朝鮮 북한 北韩 北韓 朝鲜 朝鮮 김정은 金正恩 ким чен", /北|(?:^|[^가-힣])북(?:한|,|\s|·|측|이|은|도|미|중|러|\s?[“"'])/u],
  ["South Korea", /\b(?:South Korea(?:n|ns)?|Seoul)\b/, "KR",
    "seoul σεουλ កូរ៉េខាងត្បូង коре seul сеул 首尔 首爾 ソウル 서울 한국 韓国 韩国 韓國 이재명 李在明 kore корея корей كوريا 韩 韓", null],
  ["the Houthis", /\b(?:Houthis?|Huthis?|Ansar ?Allah|Yemen(?:i|is)?)\b/, "YE",
    "houthi ހޫޘީ huth ហ៊ូធី հութի عدن aden yemen jemen χουθ хути хут husi husil húszi husí hutí houth যেমেন হুথি হুতি हुथी हौथी ฮูตี huthi huti хусит حوث أنصار الله انصارالله 胡塞 フーシ 후티 sanaa صنعاء ansar", null],
  ["Hamas", /\bHamas\b/, null, "hamas χαμας ჰამას হামাস хамас حماس 哈马斯 哈瑪斯 ハマス 하마스 חמאס qassam قسام", null],
  ["Hezbollah", /\b(?:Hezbollah|Hizbollah|Hizbullah)\b/, null, "hezbol χεζμπολ হিজবুল্লাহ hizbol hizbul hisbol хезболл حزب الله 真主党 真主黨 ヒズボラ 헤즈볼라 hezbola", null],
  ["Pakistan", /\b(?:Pakistan(?:i|is)?|Islamabad)\b/, "PK",
    "islamabad исламабад إسلام آباد اسلام آباد 伊斯兰堡 イスラマバード 이슬라마바드 pakist пакист باكستان پاکستان 巴基斯坦 巴 パキスタン 파키스탄", null],
  ["India", /\b(?:India|Indian|New Delhi|Modi)\b/, "IN",
    "delhi انڈیا дели دلهي 新德里 デリー 델리 modi моди مودي 莫迪 モディ 모디 indi инди हिंद भारत 印度 印 インド 인도 الهند هند", null],
  ["Thailand", /\b(?:Thailand|Thai|Bangkok)\b/, "TH",
    "bangkok กทม थाइल्यान्ड бангкок 曼谷 バンコク 방콕 ไทย กรุงเทพ thai tailand таиланд тайланд تايلاند 泰 タイ 태국 tajland tayland", null],
  ["Cambodia", /\b(?:Cambodia(?:n|ns)?|Phnom Penh|Hun Manet|Hun Sen)\b/, "KH",
    "phnom ហ៊ុន ម៉ាណែត เขมร ฮุน มาเนต penh пномпень 金边 金邊 プノンペン 프놈펜 កម្ពុជា ខ្មែរ khmer hun sen hun manet кхмер камбодж 柬 カンボジア 캄보디아 kambod cambod", null],
  ["Venezuela", /\b(?:Venezuela(?:n|ns)?|Caracas|Maduro)\b/, "VE",
    "caracas каракас 加拉加斯 maduro мадуро مادورو 马杜罗 venez венес فنزويل ونزوئلا 委内瑞拉 委內瑞拉 ベネズエラ 베네수엘라", null],
  ["Turkey", /\b(?:Turkey|Türkiye|Turkish|Ankara|Erdo[gğ]an)\b/, "TR",
    "ankara ердоган erdoan التركي άγκυρ αγκυρ τουρκ анкар أنقرة 安卡拉 erdogan эрдоган أردوغان اردوغان 埃尔多安 turk турц турец تركيا ترکیه 土耳其 トルコ 튀르키예 터키 turq turc tyrk", null],
  ["Saudi Arabia", /\b(?:Saudis?|Saudi Arabia|Riyadh)\b/, "SA",
    "riyadh saoudien سعودي xe ut σαουδ ριαντ ριαν рияд ријад эр-рияд rijád rijad rijāda sauda szaúd সৌদি রিয়াদ साउदी ซาอุ riad riyad рияд الرياض ریاض 利雅得 saudi saud саудов السعودية سعودی 沙特 サウジ 사우디", null],
  ["Japan", /\b(?:Japan(?:ese)?|Tokyo)\b/, "JP",
    "tokio 陸自 海自 空自 自衛隊 nhat τοκιο ιαπων tokyo токио 東京 도쿄 日本 日 japon japan япон اليابان ژاپن 일본 giappon japao", /일(?:\s|·|-|,|본|측|정부)/u],
  ["Taiwan", /\b(?:Taiwan(?:ese)?|Taipei)\b/, "TW",
    "taipei 台北 台 臺 타이베이 тайван تايوان 대만 tajvan tayvan", null],
].map(([name, en, cc, extra, re]) => ({ name, en: new RegExp(en.source, "g"), forms: cc ? named(cc, extra) : extra.split(" ").map(fold).filter(Boolean), re }));

// what an actor says or does in a headline: the verb right after the subject (with "has", "will", "reportedly" and the like)
const VERB = "(?:say|says|said|saying|claim(?:s|ed)?|admit(?:s|ted)?|confirm(?:s|ed)?|announce(?:s|d)?|report(?:s|ed)?|den(?:y|ies|ied)|" +
  "accuse(?:s|d)?|blame(?:s|d)?|warn(?:s|ed)?|threaten(?:s|ed)?|vow(?:s|ed)?|fire(?:s|d)?|launch(?:es|ed)?|attack(?:s|ed)?|strike(?:s)?|struck|" +
  "hit(?:s)?|bomb(?:s|ed)?|shell(?:s|ed)?|shoot(?:s)?|shot|down(?:s|ed)?|seize(?:s|d)?|mine(?:s|d)?|sink(?:s)?|sank|sunk|destroy(?:s|ed)?|" +
  "target(?:s|ed)?|kill(?:s|ed)?|invade(?:s|d)?|intercept(?:s|ed)?|capture(?:s|d)?|raid(?:s|ed)?|torpedo(?:es|ed)?|insist(?:s|ed)?|" +
  "reject(?:s|ed)?|condemn(?:s|ed)?|take(?:s)? responsibility|took responsibility)";
// words that may stand between the subject and its verb ("Iran's Revolutionary Guard Force says", "Iranian state media report")
const NOUN = "(?:forces?|navy|naval|army|military|government|officials?|state|media|tv|television|news|agency|foreign|defen[cs]e|ministry|" +
  "minister|president|leader|supreme|guards?|revolutionary|corps|troops|regime|authorities|spokes(?:man|woman|person)|embassy|mission|air|" +
  "coast|drones?|missiles?|warships?|boats?|islamic|republic|top|senior|commanders?|general|parliament|police|security|intelligence|" +
  "diplomats?|envoy|ambassador|prime|cabinet|central|command|ground|fm|pm)";
const AFTER = new RegExp("^(?:['’]s)?(?:\\s+" + NOUN + "){0,3}\\s+(?:(?:has|have|had|will|would|is|was|were|now|again|also|reportedly|allegedly|" +
  "officially|finally|not|n't|been)\\s+){0,3}" + VERB + "\\b(?!\\s+by\\b)", "i");
// the subject starts a clause: the line's start, or after a colon, dash, bullet, comma, semicolon, quote or "as/after/while/when/and"
const BEFORE = /(?:^|[:;,|•—–(«"“‘]\s*|\s-\s|\b(?:as|after|while|when|and|but|because|since|then)\s+)(?:the\s+)?$/i;
const SAYS_X = /\b(?:says|said|claims|claimed|according to|reports|reported|per)\s+(?:the\s+)?$/i;

const namesIt = (o, orig, a) => a.forms.some((f) => o.includes(f)) || (a.re && (a.re.test(o) || a.re.test(orig)));

// "" when the English makes no actor speak or act that the original leaves unnamed, else that actor
export function actorAdded(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!orig.trim() || !en.trim()) return "";
  // a broken character (U+FFFD) can hide the name: "Ir\uFFFD ataca navios" is Folha's Irã
  if (orig.includes("\uFFFD")) return "";
  const o = fold(orig).replace(/[\u200B-\u200D]/g, "");
  for (const a of LIST) {
    a.en.lastIndex = 0;
    for (const m of en.matchAll(a.en)) {
      const pre = en.slice(0, m.index), post = en.slice(m.index + m[0].length);
      // ("Iran: ..." at the start is left alone: as often a place label as an attribution)
      const acts = (BEFORE.test(pre) && AFTER.test(post)) || SAYS_X.test(pre);
      if (!acts) continue;
      if (!namesIt(o, orig, a)) return a.name;
      break;
    }
  }
  return "";
}

// denunciar (es, pt, gl, ca), dénoncer (fr), denunciare (it), a denunța (ro): to report, denounce or file a complaint, never to deny
const DENOUNCE = /\bdenunci|\bdénonc|\bdenonc|\bdenunț|\bdenunt|\bdenúnci/i;
const DENIAL = /\bnieg|\bneg(?:a|o|ou|ó|aron|an|ano|ava|ato|ă|at)\b|\bnegó|desmient|desment|\bsmenti|\bdément|\bdement|\bnie\b|\bnient|\bniant|\bneag|\bdezmi|rechaz|recha[cç]|\brespinge|\bresping/i;
// "" or the English denial verb that stands for a word meaning to report or denounce
export function stanceFlipped(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  const m = en.match(/\bden(?:y|ies|ied|ying|ial)\b/i);
  if (!m || !DENOUNCE.test(orig) || DENIAL.test(orig)) return "";
  return m[0];
}

export const ACTOR_ADDED_NAMES = LIST.map((a) => a.name);
