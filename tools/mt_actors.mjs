// Names that matter (owner 2026-12-11, "wrong actor = the worst machine translation error"): the armed forces, ministries,
// security services, police, armed groups, parties and blocs that news headlines in OSAP's top security languages name by a
// short form or acronym, with the English a translation must keep. Called from tools/mt_guard.mjs mtSuspect after the glossary
// (tools/mt_glossary.mjs, which already holds ВСУ, ЗСУ, ВС РФ, 國軍, 海巡, 陸委會, อส. and the rest).
// Measured on the stored index before each entry was added (32 days, 10 Dec 2026): an entry stays only when nearly every
// line it rejects is wrong. Entry: [language, source pattern, what the English must have, the actor].
//   actorLost(orig, en): "" when the English keeps every listed actor the original names, else the first one it lost.
//   ACTORS: the list, for the nightly sample test.
const B = "(?<![\\p{L}\\p{N}])", E = "(?![\\p{L}\\p{N}])";   // a whole Cyrillic or Arabic word (\b is ASCII-only)
const w = (src, flags = "u") => new RegExp(B + "(?:" + src + ")" + E, flags);
// Arabic: a word with its article and the prefixes و ف ب ل (والحوثيين, للحوثيين, بالحرس), the core written without ال
const A0 = "(?<![\\u0600-\\u06FF])", A1 = "(?![\\u0600-\\u06FF])";
// Thai: no spaces, so an abbreviation is matched only where no Thai letter comes before it
const t = (src) => new RegExp("(?<![\\u0E00-\\u0E7F])(?:" + src + ")", "u");
const a = (core) => new RegExp(A0 + "(?:[وف]?[بل]?(?:ال)?|[وف]?لل)(?:" + core + ")" + A1, "u");
// the United States in an English line
const US = /\bU\.?S\.?(?:A\b|\b)|\bUSA?\b|United States|America|Washington|White House|Pentagon|Trump/;
export const ACTORS = [
  // МИД is not listed: "МИД Китая подтвердил" written as "China confirms" keeps who acted.
  // Russian, Ukrainian, Belarusian, Bulgarian, Macedonian, Serbian Cyrillic. ВСУ, ЗСУ and ВС РФ are in tools/mt_glossary.mjs.
  ["ru", w("ФСБ"), /\bFSB\b|Federal Security Service|security service/i, "FSB (ФСБ)"],
  ["ru", w("ГРУ"), /\bGRU\b|military intelligence|intelligence/i, "GRU (ГРУ)"],
  ["ru", w("МВД"), /\bMVD\b|Interior|Internal Affairs|police/i, "Interior Ministry (МВД)"],
  ["ru", w("СКР?|Следственн\\p{L}*\\s+комитет\\p{L}*"), /Investigative Committee|investigat/i, "Investigative Committee (СК)"],
  ["ru", w("Минобороны|МО\\s?РФ|Министерств\\p{L}*\\s+обороны"), /Defen[cs]e Minist(?:ry|ers?)|Ministry of Defen[cs]e|\bMoD\b|Defen[cs]e Department|Pentagon|Department of (?:Defen[cs]e|War)|War Department|military/i, "Defense Ministry (Минобороны)"],
  ["ru", w("Генштаб\\p{L}*"), /General Staff/i, "General Staff (Генштаб)"],
  ["ru", w("Росгварди\\p{L}*"), /Rosgvard|National Guard/i, "Rosgvardia (Росгвардия)"],
  ["ru", w("МЧС"), /Emergenc|EMERCOM|\bMChS\b|rescue/i, "Emergencies Ministry (МЧС)"],
  ["ru", w("ВДВ"), /Airborne|\bVDV\b|paratroop/i, "Airborne Forces (ВДВ)"],
  ["ru", w("Черноморск\\p{L}*\\s+флот\\p{L}*|ЧФ"), /Black Sea Fleet|fleet/i, "Black Sea Fleet (ЧФ)"],
  ["ru", w("СВО"), /special (?:military )?operation|\bSMO\b|\bSVO\b|military operation|\bwar\b/i, "special military operation (СВО)"],
  ["ru", w("ДНР"), /\bDPR\b|\bDNR\b|Donetsk/i, "DPR (ДНР)"],
  ["ru", w("ЛНР"), /\bLPR\b|\bLNR\b|Lu[hg]ansk/i, "LPR (ЛНР)"],
  ["ru", w("НАТО"), /\bNATO\b|North Atlantic|Alliance/i, "NATO (НАТО)"],
  ["ru", w("ООН"), /\bUN\b|United Nations|\bU\.N\./i, "UN (ООН)"],
  ["ru", w("ОБСЕ"), /\bOSCE\b/i, "OSCE (ОБСЕ)"],
  ["ru", w("МАГАТЭ"), /\bIAEA\b|Atomic Energy/i, "IAEA (МАГАТЭ)"],
  ["ru", w("ХАМАС"), /Hamas/i, "Hamas (ХАМАС)"],
  ["ru", w("ЦАХАЛ"), /\bIDF\b|Israel/i, "IDF (ЦАХАЛ)"],
  ["ru", w("КСИР"), /\bIRGC\b|Revolutionary Guard|Islamic Revolution/i, "IRGC (КСИР)"],
  ["ru", w("ИГИЛ|ИГ"), /\bISIS\b|\bISIL\b|Islamic State|\bIS\b|Daesh/i, "Islamic State (ИГ)"],
  ["ru", w("Хезболл\\p{L}*"), /Hezbollah|Hizbollah|Hizbullah/i, "Hezbollah (Хезболла)"],
  ["ru", w("хусит\\p{L}*", "iu"), /Houthi|Ansar Allah|Ansarullah/i, "Houthis (хуситы)"],
  ["ru", w("талиб\\p{L}*|Талибан\\p{L}*", "iu"), /Taliban/i, "Taliban (талибы)"],
  ["ru", w("СБУ"), /\bSBU\b|Security Service of Ukraine|Ukrain\p{L}* (?:security|special) service/iu, "SBU (СБУ)"],
  ["ru", w("ГУР(?:\\s+МО)?|ГУР\\p{L}*"), /^(?![\s\S]*\bGRU\b)[\s\S]*(?:\bHUR\b|\bGUR\b|Ukrain\S* (?:military |defen[cs]e )?intelligence|intelligence of Ukraine|Main (?:Intelligence )?Directorate)/i, "Ukraine's military intelligence (ГУР)"],
  ["ru", w("ТЦК"), /\bTCC\b|\bTCR\b|recruit|enlist|conscript|draft|commissariat|mobili[sz]/i, "Ukraine's recruitment centers (ТЦК)"],
  ["ru", w("Кремл\\p{L}*"), /Kremlin|Moscow|Putin/i, "Kremlin (Кремль)"],
  ["ru", w("Госдум\\p{L}*"), /\bDuma\b|parliament|lawmaker/i, "State Duma (Госдума)"],
  ["ru", w("Совфед\\p{L}*|Совет\\p{L}*\\s+Федерации"), /Federation Council|senat/i, "Federation Council (Совфед)"],
  ["ru", w("Белы\\p{L}*\\s+дом\\p{L}*", "iu"), /White House|Washington/i, "White House (Белый дом)"],
  ["ru", w("Пентагон\\p{L}*"), /Pentagon|Department of (?:Defen[cs]e|War)|Defen[cs]e Department|War Department/i, "Pentagon (Пентагон)"],
  ["ru", w("ЦРУ"), /\bCIA\b|Central Intelligence/i, "CIA (ЦРУ)"],
  ["ru", w("ФБР"), /\bFBI\b|Federal Bureau/i, "FBI (ФБР)"],
  ["ru", w("Вагнер\\p{L}*|ЧВК"), /Wagner|\bPMC\b|private military/i, "Wagner (ЧВК)"],
  ["ru", w("Росатом\\p{L}*"), /Rosatom/i, "Rosatom (Росатом)"],
  ["ru", w("Роскомнадзор\\p{L}*|РКН"), /Roskomnadzor|\bRKN\b|regulator|watchdog/i, "Roskomnadzor (Роскомнадзор)"],
  ["ru", w("Минюст\\p{L}*"), /Justice|\bMoJ\b/i, "Justice Ministry (Минюст)"],
  ["ru", w("Генпрокуратур\\p{L}*|Генпрокурор\\p{L}*"), /Prosecutor|prosecution|Attorney General/i, "Prosecutor General (Генпрокуратура)"],
  ["ru", w("Нацгварди\\p{L}*"), /National Guard/i, "National Guard (Нацгвардия)"],
  ["ru", w("ЕС"), /\bEU\b|European Union|\bE\.U\.|Europe|Brussels/i, "EU (ЕС)"],
  ["ru", w("Евросоюз\\p{L}*"), /\bEU\b|European Union|Europe/i, "EU (Евросоюз)"],
  ["ru", w("ПВО"), /air defen[cs]e|\bAD\b|anti-?aircraft/i, "air defense (ПВО)"],
  ["ru", w("БПЛА|беспилотник\\p{L}*", "iu"), /\bUAVs?\b|drones?|unmanned/i, "drone (БПЛА)"],
  ["ru", w("ВМС|ВМФ"), /Navy|naval|fleet|\bVMF\b/i, "Navy (ВМФ)"],
  ["ru", w("ОДКБ"), /\bCSTO\b|Collective Security Treaty/i, "CSTO (ОДКБ)"],
  // Arabic
  ["ar", a("حوثي(?:ين|ون|ة)?"), /Houthi|Huthi|Ansar ?Allah|Ansarullah/i, "Houthis (الحوثي)"],
  ["ar", a("أنصار الله"), /Houthi|Ansar ?Allah|Ansarullah/i, "Ansar Allah (أنصار الله)"],
  ["ar", a("احتلال"), /occup|Israel/i, "the occupation (الاحتلال, Israel)"],
  ["ar", a("حزب الله"), /Hezbollah|Hizbollah|Hizbullah|Hizballah/i, "Hezbollah (حزب الله)"],
  ["ar", a("حماس"), /Hamas/i, "Hamas (حماس)"],
  ["ar", a("قسام"), /Qa?ss?am|Hamas/i, "Qassam Brigades (القسام)"],
  ["ar", a("سرايا القدس|الجهاد الإسلامي"), /Quds Brigades|Saraya al-Quds|Islamic Jihad|\bPIJ\b/i, "Islamic Jihad (سرايا القدس)"],
  ["ar", a("حرس الثوري"), /\bIRGC\b|Revolutionary Guard/i, "IRGC (الحرس الثوري)"],
  ["ar", a("دعم السريع"), /\bRSF\b|Rapid Support/i, "RSF (الدعم السريع)"],
  // Sudan's former prime minister: "حمدوك يعلن المجاعة" came out as "Hamad declares famine" (Radio Dabanga, 19 Dec 2026 SITREP)
  ["ar", a("حمدوك"), /Hamdo+k|Hamdouk/i, "Hamdok (حمدوك)"],
  // The Hausa, a people in Sudan's Blue Nile: "بين الهوسا ومكونات محلية" came out as "between Houthis and local components" (22 Dec 2026)
  ["ar", a("هوسا"), /Hausa/i, "the Hausa (الهوسا)"],
  ["ar", a("حشد الشعبي"), /\bPMF\b|\bPMU\b|Popular Mobili[sz]ation|Hashd/i, "PMF (الحشد الشعبي)"],
  // the short form, only in quotation marks (الحشد is also "the crowd"): Asharq Al-Awsat's «الحشد» came out as "Al-Qaeda" (24 Dec 2026)
  ["ar", /[«"“]الحشد[»"”]/u, /\bPMF\b|\bPMU\b|Popular Mobili[sz]ation|Hashd/i, "PMF («الحشد»)"],
  ["ar", a("قسد"), /\bSDF\b|Syrian Democratic Forces/i, "SDF (قسد)"],
  ["ar", a("انتقالي"), /Transitional|\bSTC\b/i, "Southern Transitional Council (الانتقالي)"],
  ["ar", a("مجلس القيادة الرئاسي|المجلس الرئاسي"), /Presidential (?:Leadership |Command )?Council|\bPLC\b/i, "Presidential Leadership Council (المجلس الرئاسي)"],
  ["ar", a("داعش|تنظيم الدولة"), /\bISIS\b|\bISIL\b|Islamic State|Daesh|\bIS\b/i, "Islamic State (داعش)"],
  ["ar", a("تنظيم القاعدة"), /Qaeda|Qaida|al-Qa|\bAQAP\b/i, "al-Qaeda (القاعدة)"],
  ["ar", a("طالبان"), /Taliban/i, "Taliban (طالبان)"],
  ["ar", a("شباب المجاهدين|حركة الشباب"), /Shabaab|Shabab/i, "al-Shabaab (الشباب)"],
  ["ar", /(?<![\u0600-\u06FF])(?:[وف]?[بل]?ال|[وف]?لل)[إا]خوان(?![\u0600-\u06FF])/u, /Brotherhood|Ikhwan/i, "Muslim Brotherhood (الإخوان)"],
  ["ar", a("موساد"), /Mossad/i, "Mossad (الموساد)"],
  ["ar", a("شاباك"), /Shin Bet|Shabak|\bISA\b|Israel Security Agency/i, "Shin Bet (الشاباك)"],
  ["ar", a("كنيست"), /Knesset/i, "Knesset (الكنيست)"],
  ["ar", a("بنتاغون|بنتاجون"), /Pentagon|Department of (?:Defen[cs]e|War)|War Department/i, "Pentagon (البنتاغون)"],
  ["ar", a("بيت الأبيض"), /White House|Washington/i, "White House (البيت الأبيض)"],
  ["ar", a("كونغرس|كونجرس"), /Congress|Senate|House/i, "Congress (الكونغرس)"],
  ["ar", a("سنتكوم|القيادة المركزية الأمريكية|القيادة المركزية الأميركية"), /CENTCOM|SENTCOM|Central Command/i, "CENTCOM (سنتكوم)"],
  ["ar", a("ناتو|حلف شمال الأطلسي|حلف الأطلسي"), /\bNATO\b|North Atlantic|Alliance/i, "NATO (الناتو)"],
  ["ar", a("مجلس الأمن"), /Security Council|\bUNSC\b/i, "UN Security Council (مجلس الأمن)"],
  ["ar", a("أمم المتحدة"), /\bUN[A-Z]{0,6}\b|United Nations|\bU\.N\./, "UN (الأمم المتحدة)"],
  ["ar", a("اتحاد الأوروبي"), /\bEU\b|European Union|Europe/i, "EU (الاتحاد الأوروبي)"],
  ["ar", a("أونروا|الأونروا"), /UNRWA/i, "UNRWA (الأونروا)"],
  ["ar", a("وكالة الدولية للطاقة الذرية"), /\bIAEA\b|Atomic Energy/i, "IAEA (الوكالة الدولية للطاقة الذرية)"],
  ["ar", a("مجلس التعاون(?: الخليجي| لدول الخليج)?"), /\bGCC\b|Cooperation Council|Gulf/i, "GCC (مجلس التعاون)"],
  ["ar", a("جامعة الدول العربية|الجامعة العربية"), /Arab League|League of Arab States/i, "Arab League (الجامعة العربية)"],
  ["ar", a("سلطة الفلسطينية"), /Palestinian Authority|\bPA\b/i, "Palestinian Authority (السلطة الفلسطينية)"],
  ["ar", a("منظمة التحرير"), /\bPLO\b|Liberation Organi[sz]ation/i, "PLO (منظمة التحرير)"],
  ["ar", a("حركة فتح"), /Fatah/i, "Fatah (فتح)"],
  ["ar", a("تحالف"), /coalition|alliance|OPEC/i, "the coalition (التحالف)"],
  ["ar", a("مقاومة"), /resist/i, "the resistance (المقاومة)"],
  ["ar", /(?:وزارة|وزير|وزيرة|ل?وزارة) الداخلية|^[«"]?الداخلية/u, /Interior|Internal|Home (?:Ministry|Office|Affairs)|police|security/i, "Interior Ministry (الداخلية)"],
  ["ar", a("وزارة الدفاع|وزير الدفاع"), /Defen[cs]e|Pentagon|\bMoD\b|War/i, "Defense Ministry (الدفاع)"],
  ["ar", a("مخابرات|استخبارات"), /intelligence|\bspy|espionage|\bGID\b|Mukhabarat|\bCIA\b|\bNSA\b|security agenc/i, "intelligence service (المخابرات)"],
  ["ar", a("شرطة"), /police|officer|cop/i, "police (الشرطة)"],
  ["ar", a("جيش الإسرائيلي|جيش الاحتلال"), /Israel|\bIDF\b|occup/i, "the Israeli army (الجيش الإسرائيلي)"],
  ["ar", a("مستوطن(?:ين|ون)?"), /settler|settlement/i, "settlers (المستوطنين)"],
  // Chinese (traditional and simplified). 國軍, 海巡, 陸委會, 共機 and 共艦 are in tools/mt_glossary.mjs; country short forms
  // (訪中, 米中ロ) in tools/mt_cjk_country.mjs.
  ["zh", /民進黨|民进党/u, /Democratic Progressive|\bDPP\b/i, "DPP (民進黨)"],
  ["zh", /國民黨|国民党/u, /Kuomintang|\bKMT\b|Nationalist/i, "KMT (國民黨)"],
  ["zh", /民眾黨|民众党/u, /Taiwan People'?s Party|\bTPP\b|People'?s Party/i, "TPP (民眾黨)"],
  ["zh", /中共(?!機|机|艦|舰)/u, /\bCCP\b|\bCPC\b|Communist|Beijing|China|Chinese/i, "CCP (中共)"],
  ["zh", /解放軍|解放军/u, /\bPLA\b|People'?s Liberation Army|Chinese (?:military|army|forces|troops)|China'?s (?:military|army)/i, "PLA (解放軍)"],
  // 共軍, Taiwan's everyday word for the PLA (not 中共軍演, the CCP's exercises): 30 index lines 14 Nov-14 Dec 2026, 17 lost it, all
  // wrong ("Joint Forces laboratory", "100 Korean Navy ships", "the Communist Party continues to fight corruption", "used by
  // the Communist Party of Taiwan"); the 13 kept read PLA, Chinese army, Communist Army or CCP
  ["zh", /(?<!中)(?:共軍|共军)/u, /\bPLA\b|People'?s Liberation Army|Chinese (?:military|army|forces|troops)|China'?s (?:military|army)|Communist (?:Party(?:'s)? )?(?:army|military|forces|troops)|\bCCP\b|Chinese Communist/i, "PLA (共軍)"],
  ["zh", /東部戰區|东部战区/u, /Eastern Theat(?:er|re)|\bPLA\b/i, "PLA Eastern Theater Command (東部戰區)"],
  ["zh", /中國海警|中国海警/u, /China Coast Guard|Chinese Coast ?Guard|\bCCG\b|China'?s coast ?guard|Chin\w* (?:marine|maritime|sea) police/i, "China Coast Guard (中國海警)"],
  ["zh", /國台辦|国台办/u, /Taiwan Affairs Office|\bTAO\b/i, "Taiwan Affairs Office (國台辦)"],
  ["zh", /統戰部|统战部/u, /United Front/i, "United Front Work Department (統戰部)"],
  ["zh", /(?<![美俄韓韩日英])(?:國安局|国安局)/u, /National Security Bureau|\bNSB\b|security bureau|intelligence/i, "National Security Bureau (國安局)"],
  ["zh", /(?<![美俄韓韩日英])(?:國安會|国安会)/u, /National Security Council|\bNSC\b/i, "National Security Council (國安會)"],
  ["zh", /調查局|调查局/u, /Investigation Bureau|\bMJIB\b|\bIB\b|investigat/i, "Investigation Bureau (調查局)"],
  ["zh", /行政院|政院/u, /Executive (?:Yuan|Council)|Cabinet|premier|government/i, "Executive Yuan (行政院)"],
  ["zh", /立法院|立院/u, /Legislative Yuan|legislat|parliament|lawmaker|\bHouse\b/i, "Legislative Yuan (立法院)"],
  ["zh", /中選會|中选会/u, /Central Election Commission|\bCEC\b|election commission/i, "Central Election Commission (中選會)"],
  ["zh", /總統府|总统府/u, /Presidential Office|presiden/i, "Presidential Office (總統府)"],
  ["zh", /海基會|海基会/u, /Straits Exchange|\bSEF\b/i, "Straits Exchange Foundation (海基會)"],
  ["zh", /海協會|海协会/u, /Association for Relations Across|\bARATS\b/i, "ARATS (海協會)"],
  ["zh", /國防部|国防部/u, /Defen[cs]e|\bMND\b|\bMoD\b|Pentagon|military/i, "Defense Ministry (國防部)"],
  ["zh", /外交部/u, /Foreign (?:Ministry|Minister|Affairs)|\bMOFA\b|\bMFA\b|diplomat/i, "Foreign Ministry (外交部)"],
  ["zh", /內政部|内政部/u, /Interior|Home Affairs/i, "Interior Ministry (內政部)"],
  ["zh", /法務部|法务部/u, /Justice|\bMOJ\b/i, "Justice Ministry (法務部)"],
  ["zh", /地檢署|檢方|检方|檢察官|检察官/u, /prosecut/i, "prosecutors (檢方)"],
  ["zh", /警方|警察/u, /police|officer|\bcops?\b|\barrest|detain/i, "police (警方)"],
  ["zh", /美軍|美军/u, /\bU\.S\.|\bUS\b|American/i, "US military (美軍)"],
  ["zh", /自衛隊|自卫队/u, /Self-? ?Defen[cs]e (?:Force|soldier|personnel|troops|member|officer)|\b[JAGM]?SDF\b|Japan(?:ese)? (?:military|forces|troops)/i, "Japan Self-Defense Forces (自衛隊)"],
  ["zh", /北約|北约/u, /\bNATO\b|North Atlantic/i, "NATO (北約)"],
  ["zh", /聯合國|联合国/u, /\bUN[A-Z]{0,6}\b|United Nations|\bU\.N\./, "UN (聯合國)"],
  ["zh", /白宮|白宫/u, /White House|Washington/i, "White House (白宮)"],
  ["zh", /五角大廈|五角大楼/u, /Pentagon|Department of (?:Defen[cs]e|War)/i, "Pentagon (五角大廈)"],
  ["zh", /哈瑪斯|哈马斯/u, /Hamas/i, "Hamas (哈瑪斯)"],
  ["zh", /真主黨|真主党/u, /Hezbollah|Hizbollah/i, "Hezbollah (真主黨)"],
  ["zh", /胡塞|青年運動/u, /Houthi/i, "Houthis (胡塞)"],
  ["zh", /革命衛隊|革命卫队/u, /\bIRGC\b|Revolutionary Guard/i, "IRGC (革命衛隊)"],
  ["zh", /塔利班|神學士/u, /Taliban/i, "Taliban (塔利班)"],
  ["zh", /伊斯蘭國|伊斯兰国/u, /\bISIS\b|\bISIL\b|Islamic State|\bIS\b|Daesh/i, "Islamic State (伊斯蘭國)"],
  ["zh", /無人機|无人机/u, /drone|\bUAVs?\b|unmanned/i, "drone (無人機)"],
  // Thai: abbreviations with their dots (ตร., กกต.), never inside a word (บัตร.); อส. is in tools/mt_glossary.mjs.
  ["th", t("ตร\\.(?!ม\\.|ว\\.|กม)|ตำรวจ"), /police|officer|\bcops?\b|\barrest|detain|\bRTP\b/i, "police (ตร.)"],
  ["th", t("กกต\\.?"), /Elect(?:ion|oral) Commission|\bC?EC\b|\bECT\b|election (?:body|authorit|watchdog)/i, "Election Commission (กกต.)"],
  ["th", t("ครม\\.?"), /Cabinet|government|ministers/i, "Cabinet (ครม.)"],
  ["th", t("สว\\.|ส\\.ว\\."), /senat|\bSen\.|upper house/i, "senators (สว.)"],
  ["th", t("สส\\.|ส\\.ส\\."), /\bMPs?\b|lawmaker|parliament|legislat|deput|representative|Congress|\bHouse\b|member/i, "MPs (สส.)"],
  ["th", t("ทบ\\."), /Army|military|soldier|troop/i, "Army (ทบ.)"],
  ["th", t("ทร\\."), /Navy|naval|marine|warship/i, "Navy (ทร.)"],
  ["th", t("ทอ\\."), /Air Force|\bRTAF\b|air/i, "Air Force (ทอ.)"],
  ["th", t("กองทัพ"), /army|armed forces|military|troop|soldier|navy|air force/i, "armed forces (กองทัพ)"],
  ["th", t("กลาโหม|กห\\."), /Defen[cs]e|military|\bMoD\b/i, "Defense Ministry (กลาโหม)"],
  ["th", t("กอ\\.รมน\\.?"), /\bISOC\b|Internal Security Operations/i, "ISOC (กอ.รมน.)"],
  ["th", t("สมช\\.?"), /National Security Council|\bNSC\b/i, "National Security Council (สมช.)"],
  ["th", /DSI|ดีเอสไอ/u, /\bDSI\b|Department of Special Investigation|special investigat/i, "DSI (ดีเอสไอ)"],
  ["th", t("ป\\.?ป\\.?ช\\.?"), /\bNACC\b|Anti-? ?Corruption/i, "NACC (ป.ป.ช.)"],
  ["th", t("ป\\.?ป\\.?ง\\.?"), /\bAMLO\b|Anti-? ?Money Laundering|money laundering/i, "AMLO (ป.ป.ง.)"],
  ["th", t("ป\\.ป\\.ส\\.|ปปส\\."), /\bONCB\b|Narcotics Control|narcotic|drug/i, "ONCB (ป.ป.ส.)"],
  ["th", t("กสทช\\.?"), /\bNBTC\b|Broadcasting and Telecommunications|telecom regulator|regulator/i, "NBTC (กสทช.)"],
  ["th", t("สตม\\.|ตม\\."), /Immigration/i, "Immigration Bureau (ตม.)"],
  ["th", t("ศาลรัฐธรรมนูญ|ศาล รธน\\."), /Constitutional Court|charter court/i, "Constitutional Court (ศาลรัฐธรรมนูญ)"],
  ["th", t("ทหารพราน"), /ranger|paramilitar/i, "rangers (ทหารพราน)"],
  ["th", t("ศรชล\\.?"), /Thai-?MECC|Maritime Enforcement|maritime (?:security|enforcement)/i, "Thai-MECC (ศรชล.)"],
  ["th", /BRN|บีอาร์เอ็น/u, /\bBRN\b|Barisan Revolusi/i, "BRN (บีอาร์เอ็น)"],
  ["th", t("ปชน\\.|พรรคประชาชน"), /People'?s Party|\bPP\b/i, "People's Party (ปชน.)"],
  ["th", t("ปชป\\.|ประชาธิปัตย์"), /Democrat/i, "Democrat Party (ปชป.)"],
  ["th", t("ภท\\.|ภูมิใจไทย"), /Bhumjai ?thai|\bBJT\b|Bhumjaithai/i, "Bhumjaithai (ภท.)"],
  ["th", t("พท\\.|เพื่อไทย"), /Pheu ?Thai|\bPT\b|Phue Thai/i, "Pheu Thai (พท.)"],
  ["th", t("กล้าธรรม"), /Kla ?Tham|Klatham/i, "Kla Tham (กล้าธรรม)"],
  ["th", t("รทสช\\.|รวมไทยสร้างชาติ"), /United Thai Nation|\bUTN\b|\bRTSC\b/i, "United Thai Nation (รทสช.)"],
  ["th", t("พปชร\\.|พลังประชารัฐ"), /Palang Pracharath|\bPPRP\b/i, "Palang Pracharath (พปชร.)"],
  ["th", t("โดรน"), /drone|\bUAVs?\b|unmanned/i, "drone (โดรน)"],
  // Bengali (Bangladesh): names take their case endings (বিএনপির, BNP's), so only the start of the word is fixed
  ["bn", /(?<![\u0980-\u09FF])আওয়ামী লীগ|(?<![\u0980-\u09FF])আ\.? ?লীগ/u, /Awami|A\. ?League|\bAL\b/i, "Awami League (আওয়ামী লীগ)"],
  ["bn", /(?<![\u0980-\u09FF])বিএনপি/u, /\bBNP\b|Bangladesh Nationalist/i, "BNP (বিএনপি)"],
  ["bn", /(?<![\u0980-\u09FF])ছাত্রলীগ/u, /Chhatra ?League|Chatra ?League|BCL\b|student(?:s'?)? (?:league|wing)/i, "Chhatra League (ছাত্রলীগ)"],
  ["bn", /(?<![\u0980-\u09FF])জামায়াত/u, /Jamaat|Jamat/i, "Jamaat (জামায়াত)"],
  ["bn", /(?<![\u0980-\u09FF])এনসিপি/u, /\bNCP\b|National Citizen/i, "NCP (এনসিপি)"],
  ["bn", /(?<![\u0980-\u09FF])বিজিবি/u, /\bBGB\b|Border Guard/i, "BGB (বিজিবি)"],
  ["bn", /(?<![\u0980-\u09FF])র‍?্যাব/u, /\bRAB\b|Rapid Action/i, "RAB (র‍্যাব)"],
  ["bn", /(?<![\u0980-\u09FF])দুদক/u, /\bACC\b|Anti-? ?Corruption/i, "ACC (দুদক)"],
  ["bn", /(?<![\u0980-\u09FF])পুলিশ/u, /police|officer|\bcops?\b|\barrest|detain/i, "police (পুলিশ)"],
  ["bn", /(?<![\u0980-\u09FF])সেনাবাহিনী|(?<![\u0980-\u09FF])সেনা(?:সদস্য|প্রধান)?(?![\u0980-\u09FF])/u, /army|military|soldier|troop|armed forces|Chief of (?:the )?(?:Army|Defen[cs]e)/i, "army (সেনাবাহিনী)"],
  ["bn", /(?<![\u0980-\u09FF])মার্কিন/u, US, "the United States (মার্কিন)"],
  // Greek. A country named as a place label ("ΗΠΑ:", "EE.UU.", "États-Unis :") is not listed: the English often drops the label
  // and keeps the story, which is not a change of actor.
  ["el", w("ΝΑΤΟ"), /\bNATO\b|North Atlantic|Alliance/i, "NATO (ΝΑΤΟ)"],
  ["el", w("ΟΗΕ"), /\bUN[A-Z]{0,6}\b|United Nations|\bU\.N\./, "UN (ΟΗΕ)"],
  ["el", w("ΕΕ"), /\bEU\b|European Union|Europe|Brussels/i, "EU (ΕΕ)"],
  ["el", w("ΕΛ\\.ΑΣ\\.?|Ελληνική Αστυνομία|Ελληνικής Αστυνομίας"), /police|officer|\bcops?\b|\bELAS\b/i, "Hellenic Police (ΕΛ.ΑΣ.)"],
  ["el", w("Λιμενικ\\p{L}*"), /Coast ?Guard|port police|coastguard/i, "Coast Guard (Λιμενικό)"],
  ["el", w("ΓΕΕΘΑ"), /General Staff|\bHNDGS\b|\bGEETHA\b|armed forces/i, "General Staff (ΓΕΕΘΑ)"],
  ["el", w("ΕΥΠ"), /\bEYP\b|National Intelligence|intelligence/i, "EYP (ΕΥΠ)"],
  ["el", w("ΝΔ|Νέα Δημοκρατία|Νέας Δημοκρατίας"), /New Democracy|\bND\b/i, "New Democracy (ΝΔ)"],
  ["el", w("ΠΑΣΟΚ"), /PASOK/i, "PASOK (ΠΑΣΟΚ)"],
  ["el", w("ΣΥΡΙΖΑ"), /SYRIZA/i, "SYRIZA (ΣΥΡΙΖΑ)"],
  ["el", w("ΚΚΕ"), /\bKKE\b|Communist/i, "KKE (ΚΚΕ)"],
  // Spanish (es) and Portuguese (pt): only forms that are not ordinary words (PAN is also "bread", PT "points"); a bare PCC is
  // also Cuba's Communist Party, so only Brazil's full name is listed
  ["es", /\bFF\.\s?AA\.?/u, /armed forces|military|army|troops/i, "the armed forces (FF.AA.)"],
  ["es", /\bOTAN\b/u, /\bNATO\b|North Atlantic|Alliance|\bOTAN\b/i, "NATO (OTAN, also French and Portuguese)"],
  ["es", /\bONU\b/u, /\bUN[A-Z]{0,6}\b|United Nations|\bU\.N\./, "UN (ONU)"],
  ["es", /\bOEA\b/u, /\bOAS\b|Organi[sz]ation of American States/i, "OAS (OEA)"],
  ["es", /\bELN\b/u, /\bELN\b|National Liberation Army/i, "ELN"],
  ["es", /\bFARC\b/u, /\bFARC\b|Revolutionary Armed Forces/i, "FARC"],
  ["es", /\bCJNG\b|Cártel (?:de )?Jalisco/u, /\bCJNG\b|Jalisco/i, "CJNG (Jalisco cartel)"],
  ["es", /Tren de Aragua/u, /Tren de Aragua/i, "Tren de Aragua"],
  ["es", /Clan del Golfo/u, /Clan del Golfo|Gulf Clan/i, "Clan del Golfo"],
  ["es", /Sendero Luminoso/u, /Shining Path|Sendero Luminoso/i, "Shining Path (Sendero Luminoso)"],
  ["es", /\bSedena\b|\bSEDENA\b/u, /\bSedena\b|Defen[cs]e|army|military/i, "Sedena (Mexico's defense ministry)"],
  ["es", /\bSemar\b|\bSEMAR\b/u, /\bSemar\b|Navy|naval|marine/i, "Semar (Mexico's navy)"],
  ["es", /Guardia Nacional/u, /National Guard/i, "National Guard (Guardia Nacional)"],
  ["es", /Guardia Civil/u, /Civil Guard|Guardia Civil/i, "Civil Guard (Guardia Civil)"],
  ["es", /Carabineros/u, /Carabineros|police/i, "Carabineros"],
  ["es", /\bPSOE\b/u, /\bPSOE\b|Socialist/i, "PSOE"],
  ["es", /\bMorena\b/u, /Morena/i, "Morena"],
  ["es", /\bDEA\b/u, /\bDEA\b|Drug Enforcement/i, "DEA"],
  ["pt", /Primeiro Comando da Capital/u, /\bPCC\b|First Capital Command/i, "PCC"],
  ["pt", /Comando Vermelho/u, /Comando Vermelho|Red Command|\bCV\b/i, "Comando Vermelho"],
  ["pt", /Pol[ií]cia Federal/u, /Federal Police|\bPF\b/i, "Federal Police (Polícia Federal)"],
  ["pt", /\bSTF\b|Supremo Tribunal Federal/u, /\bSTF\b|Supreme (?:Federal )?Court|Supreme/i, "Supreme Federal Court (STF)"],
  // French
  ["fr", /\bFARDC\b/u, /\bFARDC\b|Congo(?:lese)? (?:army|armed forces|military)|armed forces/i, "FARDC (Congo's army)"],
  ["fr", /\bM23\b/u, /\bM23\b/i, "M23"],
  ["fr", /\bJNIM\b/u, /\bJNIM\b|Jama'?at Nusrat/i, "JNIM"],
  ["fr", /\bCédéao\b|\bCEDEAO\b/u, /\bECOWAS\b|\bCEDEAO\b|Economic Community of West African/i, "ECOWAS (Cédéao)"],
  ["fr", /\bDGSE\b/u, /\bDGSE\b|intelligence/i, "DGSE"],
  ["fr", /\bDGSI\b/u, /\bDGSI\b|intelligence|security service/i, "DGSI"],
  ["fr", /\bgendarmerie\b|\bgendarmes?\b/iu, /gendarm|police/i, "gendarmerie"],
  // Vietnamese
  ["vi", /Bộ Công an/u, /Public Security|police|\bMPS\b/i, "Ministry of Public Security (Bộ Công an)"],
  ["vi", /Bộ Quốc phòng/u, /Defen[cs]e|\bMoD\b|military/i, "Defense Ministry (Bộ Quốc phòng)"],
  ["vi", /Cảnh sát biển/u, /Coast ?Guard|maritime police/i, "Coast Guard (Cảnh sát biển)"],
  ["vi", /Quốc hội/u, /National Assembly|parliament|lawmaker|legislat|Congress|\bHouse\b|Knesset|Duma|Diet|Speaker/i, "National Assembly (Quốc hội)"],
  // Korean. Countries and their short forms (방중, 북러, 미·중) are checked in tools/mt_ko.mjs; these are the institutions.
  ["ko", /합참|합동참모본부/u, /Joint Chiefs|Joint Staff|\bJCS\b/i, "Joint Chiefs of Staff (합참)"],
  ["ko", /국정원|국가정보원/u, /\bNIS\b|National Intelligence Service|intelligence/i, "NIS (국정원)"],
  ["ko", /방첩사|국군방첩사령부/u, /counter-?intelligence|\bDCC\b/i, "Defense Counterintelligence Command (방첩사)"],
  ["ko", /공수처/u, /\bCIO\b|Corruption Investigation Office|corruption investigat/i, "CIO (공수처)"],
  ["ko", /검찰/u, /prosecut|\bDPPO\b|\bSPO\b/i, "prosecutors (검찰)"],
  ["ko", /경찰/u, /police|officer|\bcops?\b|\barrest|detain/i, "police (경찰)"],
  ["ko", /해경|해양경찰/u, /Coast Guard|(?:maritime|sea|marine) police|\bKCG\b/i, "Coast Guard (해경)"],
  ["ko", /주한미군/u, /\bUSFK\b|U\.?S\.? (?:Forces|troops|military|soldiers|service)|American (?:troops|forces|soldiers)/i, "USFK (주한미군)"],
  ["ko", /유엔사|유엔군사령부/u, /\bUNC\b|UN Command|United Nations Command/i, "UN Command (유엔사)"],
  ["ko", /북한군|조선인민군|인민군/u, /North Korea|\bKPA\b|\bDPRK\b|Korean People's Army|Pyongyang|\bN\.? ?Korea/i, "North Korean army (북한군)"],
  ["ko", /노동당/u, /Workers'? Party|\bWPK\b|Labou?r Party/i, "Workers' Party of Korea (노동당)"],
  ["ko", /조선중앙통신|조선중앙TV|노동신문/u, /\bKCNA\b|Korean Central|Rodong|state media|North Korea/i, "KCNA / Rodong Sinmun (조선중앙통신)"],
  ["ko", /국민의힘|(?<![가-힣])국힘/u, /People Power|\bPPP\b/i, "People Power Party (국민의힘)"],
  ["ko", /더불어민주당|(?<![가-힣])민주당/u, /Democratic Party|\bDP\b|\bDPK\b|Democrats/i, "Democratic Party (민주당)"],
  ["ko", /조국혁신당/u, /Rebuilding Korea|Cho Kuk|Cho Guk|innovation/i, "Rebuilding Korea Party (조국혁신당)"],
  ["ko", /개혁신당/u, /Reform Party|New Reform/i, "Reform Party (개혁신당)"],
  ["ko", /대통령실/u, /presiden|Cheong Wa Dae|Blue House|Yongsan|office/i, "presidential office (대통령실)"],
  ["ko", /청와대/u, /Cheong ?Wa ?Dae|Blue House|presiden/i, "Cheong Wa Dae (청와대)"],
  ["ko", /통일부/u, /Unification/i, "Unification Ministry (통일부)"],
  ["ko", /외교부/u, /Foreign (?:Ministry|Minister|Affairs)|\bMOFA\b|diplomat/i, "Foreign Ministry (외교부)"],
  ["ko", /국방부/u, /Defen[cs]e|\bMND\b|\bMoD\b|Pentagon|military/i, "Defense Ministry (국방부)"],
  ["ko", /국회/u, /National Assembly|parliament|lawmaker|legislat|Congress|Assembly/i, "National Assembly (국회)"],
  ["ko", /자위대/u, /Self-? ?Defen[cs]e Force|\bSDF\b|\bJSDF\b|Japan(?:ese)? (?:military|forces|troops|army|navy|air)/i, "Japan Self-Defense Forces (자위대)"],
  ["ko", /인민해방군|중국군/u, /\bPLA\b|People's Liberation Army|Chinese (?:military|army|forces|troops|navy|air)|China's (?:military|army|forces|navy)/i, "PLA (인민해방군)"],
  ["ko", /나토/u, /\bNATO\b|North Atlantic|Alliance/i, "NATO (나토)"],
  ["ko", /유엔(?!사|군)|국제연합/u, /\bUN[A-Z]{0,6}\b|United Nations|\bU\.N\./, "UN (유엔)"],
  ["ko", /백악관/u, /White House|Washington/i, "White House (백악관)"],
  ["ko", /국무부/u, /State Department|Department of State|Secretary of State|\bState Dept/i, "State Department (국무부)"],
  ["ko", /펜타곤|미 국방부|미국 국방부|전쟁부/u, /Pentagon|Department of (?:Defen[cs]e|War)|Defen[cs]e (?:Department|Secretary|Ministry)|War (?:Department|Secretary)/i, "Pentagon (펜타곤)"],
  ["ko", /방사청|방위사업청/u, /\bDAPA\b|Defen[cs]e Acquisition|procurement/i, "DAPA (방사청)"],
  ["ko", /특전사/u, /Special (?:Warfare|Forces|Operations)|commando/i, "Special Warfare Command (특전사)"],
  ["ko", /해병대/u, /Marine/i, "Marine Corps (해병대)"],
  ["ko", /(?<![가-힣])해군/u, /Navy|naval|warship|fleet/i, "Navy (해군)"],
  ["ko", /(?<![가-힣])공군/u, /Air Force|\bair\b|fighter|aircraft|jets?\b/i, "Air Force (공군)"],
  ["ko", /(?<![가-힣])육군/u, /Army|ground forces/i, "Army (육군)"],
  ["ko", /하마스/u, /Hamas/i, "Hamas (하마스)"],
  ["ko", /후티/u, /Houthi/i, "Houthis (후티)"],
  ["ko", /헤즈볼라/u, /Hezbollah|Hizbollah/i, "Hezbollah (헤즈볼라)"],
  ["ko", /혁명수비대/u, /\bIRGC\b|Revolutionary Guard/i, "IRGC (혁명수비대)"],
  ["ko", /탈레반/u, /Taliban/i, "Taliban (탈레반)"],
  ["ko", /무인기|드론/u, /drone|\bUAVs?\b|unmanned/i, "drone (무인기)"],
  ["ar", a("مسيّرة|مسيرة|مسيرات|مسيّرات|طائرة مسيرة|طائرات مسيرة"), /drone|\bUAVs?\b|unmanned|march|procession|rall|career|path|course|journey|parade/i, "drone (مسيرة)"],
];

// What the model is given in place of the name (tools/translate.mjs prepareForModel), for names that take no inflection or
// particle the English would need: acronyms, and Korean, Chinese and Thai names. Arabic and inflected Russian names are left
// to the guard. Checked on the stored index: every one of these names was lost or swapped in at least one stored line.
const GIVE = {
  "FSB (ФСБ)": "FSB", "Interior Ministry (МВД)": "Interior Ministry", "Investigative Committee (СК)": "Investigative Committee",
  "Emergencies Ministry (МЧС)": "Emergencies Ministry", "special military operation (СВО)": "special military operation", "DPR (ДНР)": "DPR",
  "LPR (ЛНР)": "LPR", "SBU (СБУ)": "SBU", "Ukraine's military intelligence (ГУР)": "Ukraine's military intelligence (HUR)",
  "Ukraine's recruitment centers (ТЦК)": "recruitment centers", "IRGC (КСИР)": "IRGC", "CIA (ЦРУ)": "CIA", "FBI (ФБР)": "FBI",
  "CSTO (ОДКБ)": "CSTO", "OSCE (ОБСЕ)": "OSCE", "IAEA (МАГАТЭ)": "IAEA",
  "Joint Chiefs of Staff (합참)": "Joint Chiefs of Staff", "NIS (국정원)": "National Intelligence Service", "CIO (공수처)": "Corruption Investigation Office",
  "Coast Guard (해경)": "Coast Guard", "USFK (주한미군)": "USFK", "UN Command (유엔사)": "UN Command", "Workers' Party of Korea (노동당)": "Workers' Party",
  "People Power Party (국민의힘)": "People Power Party", "Rebuilding Korea Party (조국혁신당)": "Rebuilding Korea Party", "Reform Party (개혁신당)": "Reform Party",
  "Cheong Wa Dae (청와대)": "Cheong Wa Dae", "Unification Ministry (통일부)": "Unification Ministry", "DAPA (방사청)": "DAPA", "IRGC (혁명수비대)": "IRGC",
  "Houthis (후티)": "Houthis",
  "DPP (民進黨)": "DPP", "KMT (國民黨)": "KMT", "TPP (民眾黨)": "TPP", "PLA (解放軍)": "PLA", "PLA (共軍)": "PLA", "China Coast Guard (中國海警)": "China Coast Guard",
  "Taiwan Affairs Office (國台辦)": "Taiwan Affairs Office", "United Front Work Department (統戰部)": "United Front Work Department",
  "National Security Bureau (國安局)": "National Security Bureau", "Executive Yuan (行政院)": "Executive Yuan", "Legislative Yuan (立法院)": "Legislative Yuan",
  "Central Election Commission (中選會)": "Central Election Commission", "Straits Exchange Foundation (海基會)": "Straits Exchange Foundation", "ARATS (海協會)": "ARATS",
  "Election Commission (กกต.)": "Election Commission", "Cabinet (ครม.)": "Cabinet", "senators (สว.)": "senators", "MPs (สส.)": "MPs",
  "Army (ทบ.)": "Army", "Navy (ทร.)": "Navy", "Air Force (ทอ.)": "Air Force", "ISOC (กอ.รมน.)": "ISOC", "National Security Council (สมช.)": "National Security Council",
  "NACC (ป.ป.ช.)": "NACC", "AMLO (ป.ป.ง.)": "AMLO", "ONCB (ป.ป.ส.)": "ONCB", "NBTC (กสทช.)": "NBTC", "Immigration Bureau (ตม.)": "Immigration Bureau",
  "People's Party (ปชน.)": "People's Party", "Democrat Party (ปชป.)": "Democrat Party", "Bhumjaithai (ภท.)": "Bhumjaithai", "Pheu Thai (พท.)": "Pheu Thai",
  "Kla Tham (กล้าธรรม)": "Kla Tham", "United Thai Nation (รทสช.)": "United Thai Nation", "Palang Pracharath (พปชร.)": "Palang Pracharath",
};
const GIVEN = ACTORS.filter(([, , , name]) => GIVE[name]).map(([, re, , name]) => [new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"), GIVE[name]]);
// a space between the name written in and a letter of the original next to it (as tools/mt_glossary.mjs does)
const spaced = (en) => (m, ...x) => {
  const at = x[x.length - 2], all = x[x.length - 1], before = all[at - 1] || "", after = all[at + m.length] || "";
  return (before && !/[\s"'“‘(\[«]/.test(before) ? " " : "") + en + (after && !/[\s"'”’)\].,…:;!?»]/.test(after) ? " " : "");
};
export function protectActors(text) {
  let s = String(text || "");
  if (!/[\u0400-\u04FF\uAC00-\uD7AF\u4E00-\u9FFF\u0E00-\u0E7F]/.test(s)) return text;
  for (const [re, en] of GIVEN) { re.lastIndex = 0; if (re.test(s)) { re.lastIndex = 0; s = s.replace(re, spaced(en)); } }
  return s;
}

const applies = (s, re) => { re.lastIndex = 0; return re.test(s); };
// Each language's entries run only on an original written in its script, so a Latin headline costs one test per script.
const SCRIPT = { ru: /[\u0400-\u04FF]/, ar: /[\u0600-\u06FF]/, ko: /[\uAC00-\uD7AF]/, zh: /[\u4E00-\u9FFF]/, th: /[\u0E00-\u0E7F]/, bn: /[\u0980-\u09FF]/,
  el: /[\u0370-\u03FF]/, es: /[A-Za-z]/, pt: /[A-Za-z]/, fr: /[A-Za-z]/, vi: /[ạảãấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđĐ]/i };
const BY_LANG = Object.entries(SCRIPT).map(([l, sc]) => [sc, ACTORS.filter((x) => x[0] === l)]);
// "" when the English keeps every listed actor its original names, else the actor it lost
export function actorLost(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (!orig || !en) return "";
  for (const [sc, list] of BY_LANG) if (sc.test(orig)) for (const [, re, must, name] of list) if (applies(orig, re) && !must.test(en)) return name;
  return "";
}

// Every listed actor the original names, with its language: [{ lang, name }]. Used by the nightly sample test
// (tools/mt_actor_sample.mjs) to pick fresh headlines that name an actor.
export function actorsIn(orig) {
  orig = String(orig || ""); const out = [];
  if (!orig) return out;
  for (const [sc, list] of BY_LANG) if (sc.test(orig)) for (const [lang, re, , name] of list) if (applies(orig, re)) out.push({ lang, name });
  return out;
}
