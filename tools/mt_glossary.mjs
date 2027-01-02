// Terms whose meaning a machine translation must keep (tools/translate.mjs prepareForModel, tools/mt_guard.mjs mtSuspect).
// 2026-11-17, Russian aircraft near Korea and Japan: MADLAD-400 read 카디즈 (KADIZ, the Korea Air Defense Identification Zone)
// as "Cádiz" ("enter Cádiz after leaving Italy"), a Khmer "flew into its air defense zone" (ហោះចូលតំបន់ការពារដែនអាកាស) as
// "flying into its airspace", and 공군 전투기 출격 대응 (fighters scrambled in response) as "fighters respond to attack".
// Entering an ADIZ is not entering a country's airspace, and a scramble is not an attack.
//   protectTerms(text): what the model is given, each term written in English ("카디즈" -> "KADIZ"). The original stays the
//     cache key, the guard input and what is shown.
//   termMissing(orig, en): the guard. A translation that drops an ADIZ (calls it airspace or a Spanish city), or that turns a
//     scramble into an attack when the original names none, is rejected and the original is shown.
// the acronym in capitals only: "Cadiz" is the city the model made of 카디즈
const ZONE_EN = (en) => /\b[KJC]?ADIZ\b/.test(en) || /\bair[- ]defen[cs]e (?:and )?(?:identification )?zones?\b|\bidentification zones?\b/i.test(en);
// [source pattern, what the model is given, the script the text must have]; each one is an air defense identification zone
const ZONES = [
  // Korean: written out in Korean with the acronym, which the model keeps ("Korean air defense identification zone (KADIZ)");
  // given "KADIZ" alone it wrote "Kadiz" in 3 of 4 headlines (local probe, 2026-11-17)
  [/(?:한국\s*)?(?:카디즈|KADIZ)(?=[^A-Za-z)]|$)/g, "한국 방공식별구역(KADIZ)", /[\uAC00-\uD7AF]/],
  [/(?:일본\s*)?(?:자디즈|JADIZ)(?=[^A-Za-z)]|$)/g, "일본 방공식별구역(JADIZ)", /[\uAC00-\uD7AF]/],
  [/(?:중국\s*)?(?:차디즈|CADIZ)(?=[^A-Za-z)]|$)/g, "중국 방공식별구역(CADIZ)", /[\uAC00-\uD7AF]/],
  [/방공\s*식별\s*구역(?!\()/g, "air defense identification zone"],
  [/防空識別圏/g, "air defense identification zone"],
  [/防空識別區|防空识别区/g, "air defense identification zone"],
  [/តំបន់\s*ការពារ\s*ដែនអាកាស/g, "air defense zone"],
  [/เขตแสดงตนเพื่อการป้องกันภัยทางอากาศ/g, "air defense identification zone"],
  [/vùng nhận dạng phòng không/gi, "air defense identification zone"],
  [/(?:опознавательн\p{L}*\s+)?зон\p{L}*\s+(?:опознавания\s+)?ПВО/gu, "air defense identification zone"],
];
// 2026-11-17, mines in the Strait of Hormuz: Republika's "Tabrak Ranjau" (hit a mine) came out as "Collision with a Whale",
// "Hantam Ranjau Laut" as "Hit a Sea Ranch", Thai ทุ่นระเบิด (a mine) as "bomb truck", Vietnamese thủy lôi as "a jetty", and
// Newtalk's 荷姆茲 (Hormuz) as "Homs" (Syria), Arabic هرمز as "Hermes". [source pattern, what the model is given (null: the
// original is kept), what the English must have, what was lost].
const MINE_EN = /\b(?:land|sea)?mine|\bde-?min/i;
const ATTACHE_EN = /\battach[eé]/i;
const NUKE_ARMED = /^(?![\s\S]*nuclear[- ]powered)[\s\S]*(?:nuclear[- ]?(?:armed|warheads?|weapons?|tipped|capable|payloads?|arms|missiles?|bombs?)|warheads?|carrying nuclear|nuclear-carrying)/i;
// Ukraine's armed forces (ВСУ, ЗСУ) in the English: named as Ukraine's ("in Ukraine" is a place, not who acted), never as
// the USSR's or the Soviet army's
const UA_FORCES_EN = /^(?![\s\S]*\b(?:USSR|Soviet)\b)[\s\S]*(?:Ukrainian|Ukraine['’]s|of Ukraine\b|Ukraine(?:'s)? (?:armed|forces|army|military|troops|drones?|attacks?|strikes?)|\bAFU\b|\bKyiv['’]s|\bKiev['’]s)/i;
// the United States in the English of a ВСУ line needs it in the original too (США, САЩ, ЗША, Washington, the Pentagon, Trump)
const UA_FORCES = /(?<![\p{L}\p{N}])[ВЗ]СУ(?![\p{L}\p{N}])/u;
// 2027-01-02, TASS: пострадавшим при атаках ВСУ (people hurt in attacks BY Ukraine's forces) came out as "victims of attacks on Ukrainian
// Armed Forces", which turns the attacker into the target. In Russian the noun with no preposition names who attacks; атака на ВСУ is an attack on them.
const UA_ATTACKS = /(?<![\p{L}])(?:атак(?:а|и|е|у|ой|ам|ах|ами)?|удар(?:а|у|ом|е|ы|ов|ам|ах|ами)?|обстрел(?:а|у|ом|е|ы|ов|ам|ах|ами)?)\s+[ВЗ]СУ(?![\p{L}])/iu;
const AGAINST_UA = /(?<![\p{L}])(?:на|по|против|проти)\s+(?:\p{L}+\s+){0,2}[ВЗ]СУ(?![\p{L}])/iu;
const ON_UA_EN = /\b(?:attacks?|strikes?|shelling|assaults?) (?:on|against) (?:the )?(?:Ukrainian (?:Armed Forces|army|forces|military|troops)|AFU)\b/i;
const US_EN = /\bU\.\s?S\.?|\bUS(?:A)?\b|\bAmerica|\bUnited States\b/;
const US_CYR = /США|САЩ|ЗША|Соедин[её]нн\p{L}*\s+Штат|Злучан\p{L}*\s+Штат|Сполучен\p{L}*\s+Штат|америк|Америк|Вашингтон|Пентагон|Трамп|Рубио|Рубіо|Уиткофф|Віткофф|Хегсет|Вэнс|Венс/u;
const EISENKOT_EN = /\b(?:Ei[sz]|A[ijy]z)enkot/i;
// raised when words are added below, so a conflict tab asks once more for a headline whose translation had lost one of them
export const GLOSSARY_V = 3;
const KEEP = [
  [/\branjau(?:\s+laut)?\b/gi, "mine", MINE_EN, "mine"],                   // Indonesian, Malay
  [/ทุ่นระเบิด/g, "mine", MINE_EN, "mine"],                                // Thai
  [/\bthủy lôi\b/gi, "naval mine", MINE_EN, "mine"],                       // Vietnamese
  [/觸雷|触雷|水雷|機雷|地雷|기뢰|지뢰/g, null, MINE_EN, "mine"],
  // Arabic as a whole word with its prefixes (لغمان is Laghman, الغموض "mystery")
  [/(?<![\u0600-\u06FF])(?:ال|[وبل]|بال|وال)?(?:لغم|ألغام|الغام)(?![\u0600-\u06FF])/g, null, MINE_EN, "mine"],
  [/荷姆茲|霍爾木茲|霍尔木兹|荷莫茲|ホルムズ/g, "Hormuz", /\bH[oe]rmoz|\bHormuz|\bOrmuz/i, "Strait of Hormuz"],
  // Arabic, with its prefixes (بهرمز "in Hormuz"); باهرمز is a family name
  [/(?<![\u0600-\u06FF])(?:ال|[وبل]|وب)?هرمز(?![\u0600-\u06FF])/g, "Hormuz", /\bH[oe]rmoz|\bHormuz/i, "Strait of Hormuz"],
  [/ฮอร์มุซ/g, "Hormuz", /\bH[oe]rmoz|\bHormuz/i, "Strait of Hormuz"],
  // Thai "radioactive bomb", which the model wrote as "nuclear bomb" (Naewna, 2026-11-18)
  [/ระเบิดกัมมันต(?:ภาพ)?รังสี/g, "radioactive bomb", /radioactiv|radiolog|dirty/i, "radioactive bomb"],
  [/호르무즈/g, null, /\bH[oe]rmoz|\bHormuz/i, "Strait of Hormuz"],
  // 2026-11-20, the UK expelling Myanmar's defence attaché: Berita Harian's "atase pertahanan" came out as "defence chief",
  // Myanmar Now's စစ်သံမှူး as "ambassador", and every Thai ทูตทหาร (military attaché) in the stored index as a "military
  // ambassador" (12 of 12 lines, Thai, Malay, Burmese, Chinese). An attaché is neither an ambassador nor a chief.
  [/(?:ผู้ช่วย)?ทูต(?:ฝ่าย)?ทหาร(?:บก|เรือ|อากาศ)?/g, "military attaché", ATTACHE_EN, "attaché"],
  [/ผู้ช่วยทูต/g, "attaché", ATTACHE_EN, "attaché"],
  [/\batase\s+pertahanan\b/gi, "defence attaché", ATTACHE_EN, "attaché"],
  [/\batase\s+(?:militer|tentera|ketenteraan)\b/gi, "military attaché", ATTACHE_EN, "attaché"],
  [/\batase\b/gi, "attaché", ATTACHE_EN, "attaché"],
  [/စစ်သံမှူး/g, "military attaché", ATTACHE_EN, "attaché"],
  [/武官/g, "military attaché", ATTACHE_EN, "attaché"],
  // 2026-11-21, Taiwan (IG Post 45): the model read 共機 (PLA aircraft) and 共艦 (PLA warships) as "joint aircraft" or "joint
  // flights", 國軍 (Taiwan's armed forces) as "Japan's army" (30 of 98 stored lines), and the Mainland Affairs Council (陸委會) as
  // "the National People's Congress", "Land Commission" or "National Committee" (123 of 123 stored lines: Taiwan's
  // China-policy body written as Beijing's). Each changes who acts. 公共機関 is Japanese for "public institutions", not 共機, and
  // 共機艦 is a combined count of aircraft and warships (tools/mt_zh.mjs).
  [/(?<![公])共(?:機|机)(?![艦舰船])/g, "PLA aircraft", /\b(?:Chinese|China|PLA|Communist|CCP|CPC)\b/i, "PLA aircraft (共機)"],
  [/(?<![公])共(?:艦|舰)/g, "PLA warships", /\b(?:Chinese|China|PLA|PLAN|Communist|CCP|CPC)\b/i, "PLA warships (共艦)"],
  [/國軍/g, "Taiwan's armed forces", /^(?![\s\S]*\bJapan)[\s\S]*\b(?:Taiwan(?:ese)?|ROC|armed forces|military|army|troops|soldiers|defen[cs]e|forces)\b/i, "Taiwan's armed forces (國軍)"],
  // 2026-11-24, Russian aircraft near Ulleungdo (IG P62): 울릉도 came out as "Ulsan" or "Ulju", a city 150 km away, in 38 of 40
  // stored Korean lines; 독도 (Dokdo) as "Indochina" or "Donghae" in 17 of 17; 백령도 (Baengnyeongdo, on the northern limit line)
  // lost in its one line. 대마도 is not pinned: 대마 is also "cannabis" and 도 "also".
  [/울릉도/g, "Ulleungdo", /Ulleung|Ullung/i, "Ulleungdo (울릉도)"],
  [/울릉(?!도)/g, "Ulleung", /Ulleung|Ullung/i, "Ulleung (울릉)"],
  [/독도/g, "Dokdo", /Dokdo|Tokdo|Liancourt|Takeshima/i, "Dokdo (독도)"],
  [/백령도/g, "Baengnyeongdo", /Baengnyeong|Paengnyong/i, "Baengnyeongdo (백령도)"],
  [/陸委會|陆委会/g, "Mainland Affairs Council", /Mainland Affairs Council|\bMAC\b/, "Mainland Affairs Council (陸委會)"],
  // 2026-11-24, Russia's satellite (IG Post 63): Jiji's 核搭載衛星 (a satellite carrying nuclear arms) came out as a
  // "nuclear-powered satellite". 核搭載 and 核弾頭搭載 are about weapons on board, not the power source (原子力).
  [/核弾頭搭載/g, "carrying nuclear warheads", NUKE_ARMED, "nuclear-armed (核弾頭搭載)"],
  [/核(?:兵器)?搭載/g, "nuclear-armed", NUKE_ARMED, "nuclear-armed (核搭載)"],
  // 2026-11-26, Taiwan (蕃新聞, flagged by owner): 九合一選舉 (the nine-in-one local elections) came out as "the elections of
  // September 1" (30 of 32 stored lines lost it: "9-1", "September 1", "28 September"), and 海巡 (Taiwan's Coast Guard) as
  // "Sea, Land and Air Forces", "the Australian Navy" or "the Chinese Navy" (96 of 150). Each changes the event or who acts.
  [/九合一/g, "nine-in-one local", /nine[- ]in[- ]one|9[- ]in[- ]1|local elections?|municipal elections?/i, "nine-in-one local elections (九合一)"],
  [/海巡(?:署)?/g, "Coast Guard", /^(?![\s\S]*\b(?:Navy|naval)\b)[\s\S]*(?:coast ?guard|\bCGA\b|\b(?:marine|maritime|sea|coastal) (?:patrol|guard|police)\b)/i, "Taiwan's Coast Guard (海巡)"],
  // 2026-12-27, Taiwan's Coast Guard (owner's screenshot): 中國海警編隊侵擾金門 (China's coast guard harasses Kinmen, Taiwan's islands off
  // Xiamen) came out as "China Coast Guard forces invaded Golden Gate Bridge", and Kinmen's health director as "of Golden Gate". 金門 is
  // also San Francisco's Golden Gate: the bridge (Kinmen has a 金門大橋 too), the strait and the park are left alone, and so is any line
  // naming San Francisco or California, and Hong Kong's Gammon Construction (金門建築).
  [/(?<!(?:舊金山|旧金山|三藩市|加州|サンフランシスコ)[\s\S]*)金[門门](?!大[橋桥]|海峽|海峡|公園|公园|建築|建筑)(?![\s\S]*(?:舊金山|旧金山|三藩市|加州|サンフランシスコ))/g, "Kinmen", /\b(?:Kinmen|Quemoy|Jinmen|Chinmen)/i, "Kinmen (金門)"],
  // 2026-12-02, Matichon (Deep South): ยิง 4 อส.ดับ (4 defence volunteers shot dead) came out as "four policemen"; every stored
  // อส. line had lost it ("Sgt.", "sub-inspectors", "a police officer"). อส. (อาสารักษาดินแดน) is the Interior Ministry's
  // Volunteer Defence Corps, not the police or the army. ธอส. (a bank) is not อส.
  [/(?<![\u0E00-\u0E7F])อส\./g, "defence volunteers", /volunteer/i, "defence volunteers (อส.)"],
  // 2026-12-10, TASS, Interfax, Kommersant (Russian) and Sega, OFFNews (Bulgarian): ВСУ (Вооружённые силы Украины, Ukraine's
  // armed forces) came out as "the U.S. Armed Forces", "U.S. Army" or "U.S. forces" (41 of 362 stored lines), "the USSR" or
  // "the Russian Armed Forces" (TASS: Kherson "came under a massive attack of the U.S. Armed Forces", "espionage in favour of
  // the U.S. Armed Forces"), or was dropped, leaving who struck unsaid ("three killed in a UAV strike"): 151 of 362 stored lines fail. ЗСУ is the Ukrainian and
  // Belarusian form (Belsat: "the USSR attacked"). Each changes who acts. ВС РФ (Russia's armed forces, or its Supreme Court)
  // is checked but not rewritten: the English must name Russia either way.
  [/(?<![\p{L}\p{N}])ВСУ(?![\p{L}\p{N}])/gu, "Ukrainian Armed Forces", UA_FORCES_EN, "Ukrainian Armed Forces (ВСУ)"],
  [/(?<![\p{L}\p{N}])ЗСУ(?![\p{L}\p{N}])/gu, "Ukrainian Armed Forces", UA_FORCES_EN, "Ukrainian Armed Forces (ЗСУ)"],
  [/(?<![\p{L}\p{N}])ВС\s?(?:РФ|России)(?![\p{L}\p{N}])/gu, null, /\bRussia|\bRF\b/i, "Russian Armed Forces (ВС РФ)"],
  // 2026-12-22, Sudan SITREP. القوات المسلحة ("the armed forces", in Sudan the army) came out as "an FARDC drone", the DR Congo's
  // army; checked, not rewritten, and left alone when the original names the Congo. Turkish HDK (Hızlı Destek Kuvvetleri, the
  // Rapid Support Forces) came out as "KDF"; only beside Sudan, since HDK is also a party in Türkiye.
  [/^(?![\s\S]*كونغو)[\s\S]*قوات المسلحة/g, null, /^(?![\s\S]*\bFARDC\b)/, "the armed forces (القوات المسلحة), not the DR Congo's"],
  [/(?<=\bSudan[\s\S]*)\bHDK\b|\bHDK\b(?=[\s\S]*\bSudan)/g, "RSF", /\bRSF\b|Rapid Support|\bHDK\b/i, "RSF (HDK)"],
  // 2026-12-26, Ukraine SITREP. Жмеринка (Zhmerynka, a rail town in Vinnytsia region) came out as "Zhytomyr", a city 130 km away.
  [/(?<![\p{L}])Жмерин(?:к|ц)\p{L}*/giu, "Zhmerynka", /Zhmer[iy]nk/i, "Zhmerynka (Жмеринка)"],
  // 2027-01-02, Ukraine SITREP, a week of stored Russian and Ukrainian lines. Льгов (Lgov, a Russian town) came out as "Lviv", a Ukrainian city,
  // in 5 of 28 ("the attack on Lviv by Ukrainian Armed Forces"), or as "Ligov". ЗАЭС and ЗАЕС (the occupied Zaporizhzhia nuclear plant)
  // came out as "WAEC", "ZAEC" or "WEU" in 7 of 11. Мирошник (Russia's envoy) as "Miroshnichenko" in 6 of 8; Слюсарь (Rostov region's governor)
  // as "the plumber"; Сальдо (the Russian-installed head of occupied Kherson region) as "Balance", so only beside a war word, since
  // it is also an accounting term. Слюсар without the soft sign is Ukrainian for a locksmith: left alone unless a Rostov or war word is near.
  [/(?<![\p{L}])Льгов(?:а|у|ом|е|і)?(?![\p{L}])/gu, "Lgov", /\bL['’]?gov\b/i, "Lgov, Russia (Льгов)"],
  [/(?<![\p{L}])ЗА[ЭЕ]С(?![\p{L}])/gu, "Zaporizhzhia nuclear plant", /Zap[oa]r[io]zh|\bZNPP\b/i, "Zaporizhzhia nuclear plant (ЗАЭС)"],
  [/(?<![\p{L}])Мирошник(?:а|у|ом|е)?(?![\p{L}])/gu, "Miroshnik", /\bMiroshnik\b/i, "Miroshnik, Russia's envoy (Мирошник)"],
  [/(?<![\p{L}])Слюсарь(?![\p{L}])|(?<![\p{L}])Слюсар(?:я|ю|ем|е)(?![\p{L}])(?=[\s\S]*(?:Ростов|губернатор|ВСУ|Ukrainian Armed|ПВО|БПЛА))|(?<=(?:Ростов|губернатор|ВСУ|Ukrainian Armed|ПВО|БПЛА)[\s\S]*(?<![\p{L}]))Слюсар(?:я|ю|ем|е)(?![\p{L}])/gu, "Slyusar", /\bSl[iy]+u?sar/i, "Slyusar, Rostov region's governor (Слюсарь)"],
  [/(?<![\p{L}])Сальдо(?![\p{L}])(?=[\s\S]*(?:ВСУ|Ukrainian Armed|Херсон|БПЛА|обстрел|Генич))|(?<=(?:ВСУ|Ukrainian Armed|Херсон|БПЛА|обстрел|Генич)[\s\S]*(?<![\p{L}]))Сальдо(?![\p{L}])/gu, "Saldo", /\bSaldo\b/, "Saldo, the Russian-installed head of Kherson region (Сальдо)"],
  // тривога, тревога (an air-raid alert) came out as "a state of emergency" in Kyiv; checked, not rewritten
  [/^(?![\s\S]*(?:надзвичайн|чрезвычайн))[\s\S]*(?:тривог|тревог)/giu, null, /^(?![\s\S]*state of emergency)/i, "an alert (тривога), not a state of emergency"],
  // 2026-12-24, Iran war SITREP. Israel's new prime minister, Gadi Eisenkot, came out as "Eisenhower" (247 different stored headlines from
  // 17 to 24 December, in 20 or so languages), "Eisenstein", "Iron Throat" (German) or "Prime Minister Benjamin Netanyahu" (Korean):
  // 284 different headlines lost his name. The name is given to the model in Latin letters; case endings (Айзенкота, আইজেনকটের,
  // 아이젠코트가) are left where they are.
  [/[آأإا][يی]ز[يی]?ن[كک]وت|איזנקוט|(?:А[йиј]|Э[йи]|Е[йи])зенкот|[ΆΑάα][ιϊΐ]ζενκ[οό]τ|아이젠코트|アイゼンコット|艾森科特|আইজেনকট|आइजेनकोट|ไอเซนคอ[ตท]|ეიზენკოტ/gu, "Eisenkot", EISENKOT_EN, "Eisenkot, Israel's prime minister"],
  [/\b(?:Ei[sz]enkot|Ajzenkot|Aizenkot)/g, null, EISENKOT_EN, "Eisenkot, Israel's prime minister"],
  // ذي قار (Dhi Qar, the Iraqi province) came out as "Dajr al-Qar" in 2 of 15 stored lines
  [/ذي قار(?![\u0600-\u06FF])/g, "Dhi Qar", /\b(?:Dh?[iy]|Th[iy]|Z[iy])[ -]?Qar\b/i, "Dhi Qar (ذي قار)"],
  // ناقلتان ("two tankers") came out as "two carriers" exploding in the Strait of Hormuz. Only beside a sea or mine word, and
  // not where the cargo follows (ناقلتي نفط, ناقلتان للغاز): the model reads those right.
  [/(?<=(?:هرمز|Hormuz|لغم|ألغام|بحري)[\s\S]*)ناقلت(?:ان|ين)(?![\u0600-\u06FF]|\s+(?:ال|لل)?(?:نفط|غاز|بضائع|حاويات|جند))|ناقلت(?:ان|ين)(?![\u0600-\u06FF]|\s+(?:ال|لل)?(?:نفط|غاز|بضائع|حاويات|جند))(?=[\s\S]*(?:هرمز|Hormuz|لغم|ألغام|بحري))/g,
    "two tankers", /tanker|\bships?\b|vessel|\bLNG\b|(?:oil|gas|bulk|crude) carrier/i, "tankers (ناقلتان)"],
  // 2026-12-29, Sudan SITREP (the fighting on the Ethiopian border). القلابات (Gallabat, the border town) was lost in 10 of 10 lines:
  // "Qal`abat", "Qallaba", "Galgala", and Radio Dabanga's "«Tasis» declares control of Gallabat" as "control of the heartlands".
  // خشم القربة (Khashm el Girba, Kassala state) came out as "Raqqah", a city in Syria; القضارف (Gedaref) as "Darfur" or "Qadarfah" ("Qadarf" is let through);
  // باسندة and دوكة (Basunda, Doka, both in Gedaref state) as "Basda" and "Duqah"; الروصيرص (Roseires) as "Ruseris"; النهود (En Nahud,
  // West Kordofan; also an ordinary word, so only beside a Sudan word) as "Nahda". The article is part of the name; و ف ب stay.
  [/(?<=(?<![\u0600-\u06FF])[وفب]{0,2})(?:ال|لل)قلابات(?![\u0600-\u06FF])/g, "Gallabat", /\b(?:G|Q)all?abat\b|\bMetem+a\b/i, "Gallabat (القلابات)"],
  [/(?<=(?<![\u0600-\u06FF])[وفبل]{0,2})خشم القربة(?![\u0600-\u06FF])/g, "Khashm el Girba", /\b(?:Girba|Gerba|Qirbah?)\b/i, "Khashm el Girba (خشم القربة)"],
  [/(?<=(?<![\u0600-\u06FF])[وفب]{0,2})(?:ال|لل)قضارف(?![\u0600-\u06FF])/g, "Gedaref", /\b(?:Al-?|El-?)?(?:G[ae]d+ar[aei]f|Qa?dar[ie]?f)\b/i, "Gedaref (القضارف)"],
  [/(?<=(?<![\u0600-\u06FF])[وفبل]{0,2})باسند[ةه](?![\u0600-\u06FF])/g, "Basunda", /\bBas[uo]nda/i, "Basunda (باسندة)"],
  [/(?<=(?<![\u0600-\u06FF])[وفبل]{0,2})دوك[ةها](?![\u0600-\u06FF])(?=[\s\S]*(?:قضارف|Gedaref))|(?<=(?:قضارف|Gedaref|قلابات|Gallabat)[\s\S]*(?<![\u0600-\u06FF])[وفبل]{0,2})دوك[ةها](?![\u0600-\u06FF])/g, "Doka", /\bDok[ae]h?\b/i, "Doka (دوكة)"],
  [/(?<=(?<![\u0600-\u06FF])[وفب]{0,2})(?:ال|لل)رو?صيرص(?![\u0600-\u06FF])/g, "Roseires", /\bRos+[ae]i?r[ei]s\b|\bRuse?ires\b/i, "Roseires (الروصيرص)"],
  [/(?<=(?:كردفان|السودان|الدعم السريع)[\s\S]*)النهود(?![\u0600-\u06FF])|النهود(?![\u0600-\u06FF])(?=[\s\S]*(?:كردفان|السودان|الدعم السريع))/g, "En Nahud", /\bNah[ou]+d\b/i, "En Nahud (النهود)"],
  // the same week: Sudan's army chief البرهان came out as "ElBaradei", the Egyptian politician (Radio Dabanga, 28 Dec); the word also
  // means "the proof". Ethiopia's prime minister آبي أحمد (Abiy Ahmed) came out as "Abe" in 2 of 2 lines.
  [/(?<=(?<![\u0600-\u06FF])[وفب]{0,2})(?:ال|لل)برهان(?![\u0600-\u06FF])/g, null, /Burhan|\bproof|\bproves?\b|\bproven\b|\bevidence|demonstrat/i, "Burhan (البرهان)"],
  [/[آأا]بي\s+[أا]حمد(?![\u0600-\u06FF])/g, "Abiy Ahmed", /\bAbiy\b/i, "Abiy Ahmed, Ethiopia's prime minister"],
  // مسيّرات انقضاضية (one-way attack drones, which dive on the target) came out as "exterminatory drones"
  [/(?<![\u0600-\u06FF])(?:ال)?انقضاضي(?:ة|ات)?(?![\u0600-\u06FF])/g, "one-way attack", /one[- ]way|kamikaze|suicide|loiter|\battack|\bdiv(?:e|ing)\b|swoop|pounc/i, "one-way attack drone (انقضاضية)"],
  // «تأسيس» (Tasis, the RSF-led alliance) and «صمود» (Somoud, the civilian coalition), in quotation marks or brackets, or after a word
  // for forces or an alliance: both are also ordinary words ("founding", "steadfastness"), and were dropped or written as "rebel forces".
  [/(?<=[«"“(]|(?:قوات|تحالف|حكومة|ائتلاف)\s+)تأسيس(?=[»"”)]|\s+(?:تسيطر|تعلن|تتهم|تقول|تنفي|بقيادة|السودان))/g, "Tasis", /\bTa['’`]?a?s+[ie]+s\b/i, "Tasis, the RSF-led alliance (تأسيس)"],
  [/(?<=(?:تحالف|ائتلاف|التحالف المدني)\s+[«"“(]?)صمود(?![\u0600-\u06FF])/g, "Somoud", /\bS[ou]m[ou]+d\b/i, "Somoud (صمود)"],
  // 2026-12-31, Iran war SITREP, a week of stored Arabic and Persian lines. عراقجي (Araghchi, Iran's foreign minister) came out as "Iraqi:"
  // in 9 of 9, so Iran's words read as Iraq's. بزشكيان (President Pezeshkian) was lost in 4 of 4 ("Beshkek", "Medicalian"), قاليباف
  // (Ghalibaf, the speaker of parliament) in 4 of 4 ("Khalipov", "Khalilzad", another person), سنتكوم (CENTCOM) in 3 of 3 (once as "Iran's
  // minesweeper"), and جرف الصخر (Jurf al-Sakhar, Iraq) in 18 of 18 ("the rocky ridge"). قالیبافی (carpet weaving) is another word.
  [/(?<=(?<![\u0600-\u06FF])[وفبل]{0,2})عراق[جچ][يی](?![\u0600-\u06FF])/g, "Araghchi", /\bAra[gq]h?ch?[iy]\b|\bAraghtchi\b/i, "Araghchi, Iran's foreign minister (عراقجي)"],
  [/(?<=(?<![\u0600-\u06FF])[وفبل]{0,2})[بپ][يی]?ز[شس][كک][يی]ان(?![\u0600-\u06FF])/g, "Pezeshkian", /\bPe[sz]e[sz]h?k[iy]an/i, "Pezeshkian, Iran's president (بزشكيان)"],
  [/(?<=(?<![\u0600-\u06FF])[وفبل]{0,2})قال[يی]باف(?![\u0600-\u06FF])/g, "Ghalibaf", /\b(?:Gh?|Q|K)al[iy]baf/i, "Ghalibaf, Iran's speaker (قاليباف)"],
  [/(?<=(?<![\u0600-\u06FF])[وفبل]{0,2})سنت[كک](?:وم|ام)(?![\u0600-\u06FF])/g, "CENTCOM", /\bCENTCOM\b|\bSENTCOM\b|Central Command/i, "CENTCOM (سنتكوم)"],
  [/(?<=(?<![\u0600-\u06FF])[وفبل]{0,2})جرف الصخر(?![\u0600-\u06FF])/g, "Jurf al-Sakhar", /\bJ[ua]rf\b/i, "Jurf al-Sakhar (جرف الصخر)"],
  [/(?<=(?<![\u0600-\u06FF])[وفبل]{0,2})جرف النصر(?![\u0600-\u06FF])/g, "Jurf al-Nasr", /\bJ[ua]rf\b/i, "Jurf al-Nasr (جرف النصر)"],
  // النجباء (Nujaba, the Iraqi militia) came out as "Najaf", a city, and "Al-Najjab"; it also means "the noble ones", so only beside
  // Iraq, a militia word or weapons
  [/(?<=(?:حركة|فصائل|الفصائل|كتائب|سلاح|السلاح|لواء|العراق|عراقي|الحشد)[\s\S]*)النجباء(?![\u0600-\u06FF])|النجباء(?![\u0600-\u06FF])(?=[\s\S]*(?:فصائل|كتائب|سلاح|لواء|اللواء|العراق|عراقي|الحشد))/g, "Nujaba", /\bN[ou]jaba/i, "Nujaba (النجباء)"],
];
// Iraq and Syria named in the English when the original names neither (Newtalk's 伊, Iran, read as "Iraqi forces" and
// "Syria"; Korean 이란 as "Iraq"; a Croatian "Russians fired on a school" as "a Syrian attack"). Measured on the stored
// index, 2026-11-17: 43 of 1,278 English lines naming Iraq or Syria, nearly all wrong. Iran is not checked: the model writes
// it for the Revolutionary Guard and the like, which is the reader's context, not an invention.
export const fold = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// The country's name in 68 languages (Intl.DisplayNames; a Latin, Cyrillic or Greek name without its last letter, for its
// inflected forms: Iračana, Ιρακινή, Сирії), its capital, and the short forms the news uses (叙, 敘; Arabic سوري "Syrian").
const LOCALES = ("af am ar az be bg bn bs ca cs cy da de el es et eu fa fi fil fr ga gl gu he hi hr hu hy id is it ja ka kk km kn " +
  "ko ky lo lt lv mk ml mn mr ms my ne nl no pa pl ps pt ro ru si sk sl so sq sr sv sw ta te th tk tr uk ur uz vi zh-Hans zh-Hant zu").split(" ");
export const named = (cc, extra) => {
  const f = new Set(extra.split(" "));
  for (const l of LOCALES) {
    let n = ""; try { n = new Intl.DisplayNames([l], { type: "region" }).of(cc); } catch { continue; }
    if (!n || n === cc) continue;
    f.add(/^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(n) && n.length > 4 ? n.slice(0, -1) : n);
  }
  return [...f].map(fold).filter(Boolean);
};
const ADDED = [
  ["Iraq", /\bIraq(?:i|is)?\b/, named("IQ", "irak iraq iraak irač irák ірак ιρακ عراق عێراق بغداد baghdad bagdad багдад 巴格達 巴格达 バグダッド 바그다드")],
  ["Syria", /\bSyria(?:n|ns)?\b/, named("SY", "syri siri suri suuri szir syyri sýr σύρ سوري سوری شام 叙 敘 دمشق damas damask damasc дамаск 大馬士革 大马士革 ダマスカス 다마스쿠스")],
];
// 2026-11-18, an Iranian "dirty bomb" warning: LSM's "ASV izlūkdienesti brīdina par iespējamu Irānas netīrās bumbas uzbrukumu"
// (US intelligence warns of a possible Iranian dirty bomb attack) came out as "Iran's Dirty Bomb Attack on Washington, D.C.",
// and Naewna's ระเบิดกัมมันตรังสี (a radioactive bomb) as "nuclear bomb". A radioactive or dirty bomb is not a nuclear one,
// and a possible or suspected event is not one that happened.
const RADIO = /กัมมันตรังสี|กัมมันตภาพรังสี|radioakti|radioacti|radiactiv|radioattiv|radioaktīv|радиоактив|радіоактив|放射性|放射能|방사능|방사성|phóng xạ|radyoakti|ραδιενεργ|רדיואקטיב|netīr\S* bumb|schmutzige\S* bombe|bombe sale|bomba sucia|bomba suja|грязн\S* бомб|脏弹|髒彈|ダーティボム|더티\s?밤|ระเบิดสกปรก|bom bẩn|bom kotor/i;
const NUCLEAR = /นิวเคลียร์|nukle|nuclé|nuclea|ядерн|атомн|核|원자|핵|hạt nhân|nükleer|πυρην|نووي|גרעינ|kodol|atom/i;
// A word saying the event is possible, suspected or alleged, in the languages of the index. The nouns for "possibilities,
// opportunities" (mogelijkheden, возможности, možnosti) and 不可能 "impossible" are not hedges.
const HEDGE = /iespējam|varētu|\bmöglich(?!keit)|mutma(?:ß|ss)lich|angeblich|(?<!notre |votre |leur )\bpossibles?\b|présumé|pourrait|\bposibles?\b|possíve(?:l|is)|\bpresunt|\bsupuest|\bsuposto|podría|poderia|\bpossibil[ei]\b|potrebbe|(?<!не)возможн(?!ост)|(?<!не)можлив(?!іст)|предполага|якобы|możliw(?!oś)|rzekom|domniema|(?<!不)可能(?!性?(?:接受|是))|疑似|가능성|kemungkinan|diduga|có thể|محتمل|مزعوم|يشتبه|olası|muhtemel|pravděpodob|\bmožn(?:é|á|ý)\b|lehetséges|feltételez|mogelijk(?!he)|vermoedelijk|πιθαν|\bmoguć(?!nost)/i;
// what an English line keeps of it: a hedge, an attribution, a question
const HEDGE_EN = /possib|potential|\bmay\b|might|could|likely|alleg|suspect|suspic|report|warn|fear|risk|threat|plan|claim|\bsa(?:y|ys|id)\b|accus|probe|investigat|probabl|\?|rumou?r|expect|would|\bcan\b|cannot|can't|unable|allow|enabl|presum|purport|supposed|perhaps|maybe|whether|consider|prepar|\bif\b|in case|\bany\b|unconfirmed|believ|estimat|chance|scenario|prospect|question|\bnot\b|\bno\b|doubt|unlikely|odds/i;
// 출격 (a sortie, aircraft scrambled): "attack" in the English needs an attack word in the Korean
const SORTIE = /출격/;
// 2026-11-19, Russian aircraft near Japan, Korea and Taiwan: PTS News' 俄軍機侵擾日韓台 (intruded on, harassed) came out as
// "attacked", Kampuchea Thmey's fighters sent to intercept (យន្តហោះចម្បាំងស្ទាក់) as "Fighter Rescue Aircraft". In the stored
// index every Chinese or Japanese intrusion headline translated with "attack" and no attack word in the original was wrong
// (coast guard ships "harassing" Kinmen as "attacked the Golden Gate Bridge", a drone 侵入 as "drone attack").
const INTRUDE = /侵擾|侵扰|擾台|扰台|擾日|擾我|機擾|机扰|闖入|闯入|逼近|侵犯|進入|进入|穿越|飛越|飞越|繞台|绕台|侵入/;
const ZH_ATTACK = /攻|襲|袭|轟炸|轰炸|打擊|打击|擊落|击落|開火|开火|交火|炮擊|炮击|射擊|射击|發射|发射|入侵|侵略|戰爭|战争|爆炸|空爆|砲撃|撃墜/;
// 2026-12-28, Taiwan: China's coast guard harassing (侵擾) Kinmen, the Pratas or waters east of Taiwan came out as "invaded", and
// Japan's 領海侵入 (entering territorial waters off the Senkakus) as "invaded the territorial waters". In the stored index (30 days)
// 33 Chinese and Japanese lines say invade or invasion in English, 12 of them wrongly. An intrusion is not an invasion; the English may say so only
// when the original does (入侵, 侵略, 侵攻, 侵台, an attack or a landing, or a war: 認知戰, "cognitive warfare", is not one). A home
// invasion (住居侵入) and an invasive species or pest are left alone.
const HARASS = /騷擾|骚扰|滋擾|滋扰|襲擾|袭扰|越界/;
const ZH_INVADE = /入侵|侵略|侵攻|侵[占佔吞]|侵(?=[台臺華华烏乌])|進攻|进攻|攻打|攻[占佔台臺]|攻擊|攻击|攻撃|犯[台臺]|奪島|夺岛|登陸|登陆|上陸|[戰战戦][爭争火]|[開开][戰战戦]|[俄烏乌][戰战]|武[統统]|[併并]吞/;
const INVADE_OTHER = /住居|住宅|民宅|家宅|外[来來][種种]|病害|害[虫蟲]/;
const KO_ATTACK = /공격|습격|공습|타격|피격|테러|폭격|침공|기습|격추|포격|사격|발사|교전|공세|피습|침략|역습|반격/;

// 2026-12-20, Sudan SITREP: Sudan War Monitor's قصف مسيرات الجيش على سوقين في نيالا (army drone strikes on two markets in
// Nyala) came out as "Bombing of army parades", and Radio Dabanga's قصف بمسيرة لمعسكر دريج (a drone strike on Dreig camp) as
// "shelling of a march to Drieg camp". In Sudanese and Gulf Arabic مسيرة / مسيّرة is a drone (طائرة مسيرة); it is also a
// march or procession. Pinned to "drone" only next to a strike or casualty word, and never beside a protest word.
const AR_DRONE = /(?<![\u0600-\u06FF])(?:ال|[وبل]|بال|وال|لل|وب)?مسي\u0651?ر(?:ة|ات)(?![\u0600-\u06FF])/g;
const AR_STRIKE_CTX = /قصف|ضرب|هجوم|هجمات|استهدا?ف|غار[ةا]|أسقط|إسقاط|اسقاط|تصد[ىي]|اعتراض|انفجار|قتل|قتلى|جرحى|مصاب|طائر[ةا]|انتحاري|دفاع/;
const AR_MARCH_CTX = /احتجاج|تظاهر|متظاهر|سلمي|مليوني|حاشد|جماهير|راجل|موكب|العودة|تضامن|شموع|تشييع|كشاف/;
const DRONE_EN = /\bdrones?\b|\bUAVs?\b|unmanned/i;
export function arDrone(s) { s = String(s || ""); AR_DRONE.lastIndex = 0; return AR_DRONE.test(s) && AR_STRIKE_CTX.test(s) && !AR_MARCH_CTX.test(s); }

// 2026-12-24, Iran war SITREP: a group or a role the original does not name. «الحشد» (Iraq's PMF) came out as "Al-Qaeda Leader" and
// «يقين» (a fact-check site) as "Iran's Al-Qaeda"; BBC Persian's سه ایرانی (three Iranians) as "three Iranian soldiers".
const AR_FA = /[\u0600-\u06FF]/;
const FA_MILITARY = /سرباز|نظامی|نیرو|ارتش|سپاه|پاسدار|رزمنده|تکاور|افسر|بسیج/;

const applies = (s, re, script) => { re.lastIndex = 0; return (!script || script.test(s)) && re.test(s); };
const hasZone = (s) => ZONES.some(([re, , script]) => applies(s, re, script));
const hasTerm = (s) => hasZone(s) || arDrone(s) || KEEP.some(([re, en]) => en && applies(s, re));
const spaced = (en) => (m, ...a) => {
  const at = a[a.length - 2], all = a[a.length - 1], before = all[at - 1] || "", after = all[at + m.length] || "";
  return (before && !/[\s"'“‘(\[«]/.test(before) ? " " : "") + en + (after && !/[\s"'”’)\].,…:;!?»]/.test(after) ? " " : "");
};

export function protectTerms(text) {
  let s = String(text || "");
  if (!hasTerm(s)) return text;
  for (const [re, en, script] of ZONES) if (applies(s, re, script)) s = s.replace(re, spaced(en));
  for (const [re, en] of KEEP) if (en && applies(s, re)) s = s.replace(re, spaced(en));
  if (arDrone(s)) { AR_DRONE.lastIndex = 0; s = s.replace(AR_DRONE, (m, ...a) => spaced(/ات$/.test(m) ? "drones" : "drone")(m, ...a)); }
  return s;
}

// "" when the English keeps the terms, else what it lost
export function termMissing(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (hasZone(orig) && !ZONE_EN(en)) return "air defense identification zone";
  for (const [re, , must, lost] of KEEP) if (applies(orig, re) && !must.test(en)) return lost;
  if (arDrone(orig) && !DRONE_EN.test(en)) return "drone (مسيرة)";
  if (UA_FORCES.test(orig) && US_EN.test(en) && !US_CYR.test(orig)) return "Ukrainian Armed Forces (ВСУ), not the United States";
  if (UA_ATTACKS.test(orig) && !AGAINST_UA.test(orig) && ON_UA_EN.test(en)) return "attacks by the Ukrainian Armed Forces (атаки ВСУ), not on them";
  if (/\bal[- ]?Qa[ei]da/i.test(en) && AR_FA.test(orig) && !/قاعد/.test(orig)) return "al-Qaeda (the original does not name it)";
  if (/\bIranian soldiers?\b/i.test(en) && /ایرانی/.test(orig) && !FA_MILITARY.test(orig)) return "Iranians (the original does not say soldiers)";
  if (INTRUDE.test(orig) && /\battack/i.test(en) && !ZH_ATTACK.test(orig) && !/\battack/i.test(orig)) return "attack (the original says an intrusion)";
  if ((INTRUDE.test(orig) || HARASS.test(orig)) && /\binva(?:d|sion)/i.test(en) && !ZH_INVADE.test(orig) && !INVADE_OTHER.test(orig) && !/\binva(?:d|sion)/i.test(orig)) return "invasion (the original says an intrusion or harassment)";
  if (/ស្ទាក់/.test(orig) && /\brescu/i.test(en) && !/សង្គ្រោះ/.test(orig)) return "rescue (ស្ទាក់ is an intercept)";
  if (SORTIE.test(orig) && /\battack/i.test(en) && !KO_ATTACK.test(orig) && !/\battack/i.test(orig)) return "attack (출격 is a scramble)";
  return "";
}

// "" when the English keeps the original's hedge and kind of bomb, else what it dropped or hardened
export function hedgeLost(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  if (RADIO.test(orig) && !NUCLEAR.test(orig) && /\bnuclear|\batom/i.test(en) && !/radioactiv|radiolog|dirty|radiation/i.test(en)) return "radioactive, not nuclear";
  if (HEDGE.test(orig) && !HEDGE_EN.test(en)) return "possible or suspected";
  return "";
}

// The country the English names that the original does not (Iraq, Syria), or "".
export function countryAdded(orig, en) {
  const o = fold(orig);
  for (const [name, re, forms] of ADDED) if (re.test(String(en || "")) && !forms.some((f) => o.includes(f))) return name;
  return "";
}

// 2026-11-20, the ICJ's Rohingya genocide case: Thai Post's "ICJ announces its verdict on Myanmar" (ประกาศคำตัดสิน) came out
// as "has ruled Myanmar guilty" 15 days before the ruling. A finding of guilt or a conviction in the English needs a word for
// guilt, a conviction, a sentence or a verdict against someone in the original. Measured on the stored index (20 Nov): 27
// of 1,184 English lines saying guilty or convicted, nearly all wrong: a suspect (ผู้ต้องหา, 涉), a case sent to prosecutors
// (송치), a sentence asked for (求刑), an impeachment (luận tội) or a hearing to drop the charges read as a conviction or plea.
const GUILT = /culp|conden|convict|coupable|schuld|verurteil|colpevol|bersalah|ผิด|พิพากษ|จำคุก|โทษ|有罪|判|罪|유죄|선고|징역|형|виновн|вінават|винуват|осужд|осуд|засуд|присуд|приговор|вирок|مذنب|إدان|ادان|أدين|يدين|تدين|ارتكاب|محكوم|حكم|حکم|suçlu|mahk[uû]m|có tội|kết án|tuyên án|phạm tội|ένοχ|καταδικ|skaz|winn|winien|vinen|vinn|odsouz|odsúd|osuđ|осуђ|bűnös|elítél|ítél|skyldig|dömd|dömt|dømt|domfelt|syyllin|tuomi|veroordeel|dihukum|divonis|vonis|penjara|kesalahan|အပြစ်|ပြစ်ဒဏ်|ထောင်|ពិរុទ្ធ|កាត់ទោស|ទោស|দোষী|দণ্ড|সাজা|दोषी|सजा|मुजरिम|مجرم|محکوم|אשם|הורשע|דין|დამნაშავ|მსჯავრ|გაასამართლ|condamn|kalt|pinarusahan|nahatulan|süüdi|mõist|مدان|مدين|καταδ|tiền án|lãnh án|xử tội|án tù|reo\b|notiesā|tiesāt|fajtor|fajës|fajes|dënim|dënua|dënon|dënuar|dënonte|vinov|nuteist|nuosprend|осъд|kriv|obsoj|obsod|syylli|döms|veroordel|condann|julgad|təqsir|təqsirli|viinov|виновен|sentenc|guilty|culpa|grižnj|savjest|元凶|usvedč|məhkum|teist|内疚|內疚|귀책|mang tội|nhận tội|혐의 인정|гэм буру|ნასამართლ|kết tội|yahamije|icyaha|ενοχ|vainīg|vainig|vaini|vině|vina\b|вина|usvědč|souzen|fäll|döm|dæm|domm|մեղավոր|դատապարտ|günä|condemn|en tort|ސާބިތ|죄|ادين|اُدين|кривиц|крив/i;
// "" when the English adds no finding of guilt, else the word it added
export function verdictAdded(orig, en) {
  orig = String(orig || ""); en = String(en || "");
  const m = en.match(/\bguilty\b|\bconvicted\b/i);
  if (!m || /\bnot guilty\b|\binnocent\b/i.test(en)) return "";
  return GUILT.test(orig) || GUILT.test(fold(orig)) ? "" : m[0].toLowerCase();
}
