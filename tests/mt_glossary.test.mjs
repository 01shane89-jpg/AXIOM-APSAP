// Terms a machine translation must keep (tools/mt_glossary.mjs, used by tools/mt_guard.mjs mtSuspect and tools/translate.mjs
// prepareForModel). The rejected lines are real MADLAD-400 output from the news pool, 2026-11-17 (Russian aircraft entering the
// Korean and Japanese air defense identification zones). Run: node tests/mt_glossary.test.mjs
import assert from "node:assert/strict";
import { protectTerms, termMissing, countryAdded, hedgeLost, verdictAdded } from "../tools/mt_glossary.mjs";
import { mtSuspect } from "../tools/mt_guard.mjs";
import { prepareForModel } from "../tools/translate.mjs";

const now = Date.parse("2026-11-17T09:00:00Z");
let ok = 0; const t = (name, f) => { f(); ok++; console.log("ok -", name); };

t("KADIZ read as the Spanish city is rejected", () => {
  assert.match(mtSuspect("새벽 러 군용기 카디즈 진입…공군 출격 대응", "Russian military aircraft enter Cádiz at dawn...", now, "ko"), /air defense identification zone/);
  assert.match(mtSuspect("러 군용기, 17일 카디즈 진입 후 이탈…軍 \"전투기 투입해 대비\"", "Russian military aircraft leaves Italy after entering Cadiz on 17th...", now, "ko"), /air defense/);
  assert.equal(mtSuspect("새벽 러 군용기 카디즈 진입…공군 출격 대응", "Russian military aircraft enter KADIZ at dawn, Air Force scrambles in response", now, "ko"), "");
  assert.equal(termMissing("러 군용기 카디즈 진입", "Russian aircraft enter the Korea Air Defense Identification Zone"), "");
  assert.equal(termMissing("러 군용기 카디즈 진입", "Russian military aircraft entered the Korean air defence and identification zone (KADIZ)"), "");
  assert.match(termMissing("러 군용기, 17일 카디즈 진입 후 이탈", "Russian military aircraft leaves Italy after entering Kadiz on 17th..."), /air defense/);
});

t("an air defense zone called airspace is rejected", () => {
  assert.match(mtSuspect("កូរ៉េខាងត្បូង បញ្ជូនយន្តហោះចម្បាំងស្ទាក់ចាប់ ក្រោយយន្តហោះរុស្ស៊ីហោះចូលតំបន់ ការពារដែនអាកាសរបស់ខ្លួន",
    "South Korea sends fighter jets to deter Russian aircraft flying into its airspace", now, "km"), /air defense/);
  // the Japanese report says airspace in the original: nothing to keep, nothing rejected
  assert.equal(termMissing("ភាពតានតឹងដែនអាកាស ជប៉ុនប្រើប្រាស់យន្តហោះចម្បាំង ឆ្លើយតបនិងយន្តហោះរុស្ស៊ី បានហោះរំលោភចូល ដែនអាកាសរបស់ខ្លួន",
    "Airspace tension Japan uses fighter jets in response to Russian aircraft flying into its airspace"), "");
  assert.equal(termMissing("不只共機擾台？2俄羅斯軍機逼進台灣 闖我防空識別區國軍緊盯", "Not only Chinese aircraft: two Russian military aircraft enter Taiwan's air defense zone, watched by Taiwan's armed forces."), "");
  assert.match(termMissing("中国军机进入日本防空识别区", "Chinese military aircraft enter Japanese airspace"), /air defense/);
});

t("a scramble turned into an attack is rejected, a real attack is not", () => {
  assert.match(mtSuspect("러 군용기 여러 대 KADIZ 진입…공군 전투기 출격 대응", "Russian military aircraft entered KADIZ... Air Force fighters respond to attack", now, "ko"), /출격/);
  assert.equal(termMissing("러 군용기 여러 대 KADIZ 진입…공군 전투기 출격 대응", "Russian military aircraft entered KADIZ; Air Force fighters scramble in response"), "");
  assert.equal(termMissing("북 미사일 공격에 전투기 출격", "Fighters scramble after North Korean missile attack"), "");
  assert.equal(termMissing("심정지로 숨져", "died of a heart attack"), "", "no 출격: the check does not apply");
});

t("the model is given the terms spelled out (Korean with the acronym, other scripts in English); the rest is left alone", () => {
  assert.equal(protectTerms("새벽 러 군용기 카디즈 진입…공군 출격 대응"), "새벽 러 군용기 한국 방공식별구역(KADIZ) 진입…공군 출격 대응");
  assert.equal(protectTerms("러 군용기, 동해 카디즈진입"), "러 군용기, 동해 한국 방공식별구역(KADIZ) 진입");
  assert.equal(protectTerms("러 군용기 여러 대 KADIZ 진입"), "러 군용기 여러 대 한국 방공식별구역(KADIZ) 진입");
  assert.equal(protectTerms("중국 군용기 한국 방공식별구역(KADIZ) 진입"), "중국 군용기 한국 방공식별구역(KADIZ) 진입", "already written out: unchanged");
  assert.equal(protectTerms("Chinese aircraft enter the KADIZ"), "Chinese aircraft enter the KADIZ", "English text is not touched");
  assert.equal(protectTerms("闖我防空識別區國軍緊盯"), "闖我 air defense identification zone Taiwan's armed forces 緊盯");
  assert.equal(protectTerms("중국 방공식별구역 선포"), "중국 air defense identification zone 선포");
  assert.equal(protectTerms("ខ្លួនហោះចូលតំបន់ការពារដែនអាកាស"), "ខ្លួនហោះចូល air defense zone");
  assert.equal(protectTerms("Ohne Begriff"), "Ohne Begriff");
  assert.equal(prepareForModel("새벽 러 군용기 카디즈 진입", "ko"), "새벽 러 군용기 한국 방공식별구역(KADIZ) 진입");
});

// 2026-11-17, Hormuz: real output from the stored index
t("a mine read as a whale, a ranch, a bomb or a jetty is rejected", () => {
  assert.match(mtSuspect("Kapal Tanker Super Angkut 2 Juta Barel Minyak Tenggelam di Selat Hormuz Usai Tabrak Ranjau",
    "Supertanker Carrying 2 Million Barrels of Oil Sunk in Strait of Hormuz After Collision with a Whale", now, "id"), /term mine/);
  assert.match(termMissing("Dua Kapal Tangker Arahan Militer AS Hantam Ranjau Laut", "Two US-Ordered Tanker Ships Hit a Sea Ranch"), /mine/);
  assert.match(termMissing("อิหร่านเผยมีเรือบรรทุกน้ำมัน 3 ลำ ชนทุ่นระเบิดในช่องแคบฮอร์มุซ", "Iran says three oil tankers hit a bomb in the Strait of Hormuz."), /mine/);
  assert.match(termMissing("Lại thêm tàu chở dầu phát nổ vì trúng thủy lôi ở eo biển Hormuz", "Another oil tanker exploded after hitting a jetty in the Strait of Hormuz."), /mine/);
  assert.equal(termMissing("Kapal Tanker Tenggelam Usai Tabrak Ranjau", "Supertanker sank after hitting a mine"), "");
  assert.equal(termMissing("รถแบ็กโฮเหยียบทุ่นระเบิด", "Backhoe hits a landmine"), "");
  // Arabic only as a whole word: لغمان is Laghman, الغموض "mystery"
  assert.equal(termMissing("تیراندازی هوایی در مراسم عروسی در لغمان", "Aerial shooting at wedding in Laghman kills two people"), "");
  assert.equal(termMissing("5 انفجارات تهز جزيرة قشم الإيرانية.. وتحليق طائرات يثير الغموض", "Five explosions shake Qeshm island"), "");
  assert.match(termMissing("تصعيد بعد اصطدام ناقلتي نفط بألغام", "Escalation after two tankers collide"), /mine/);
});

t("Hormuz read as Homs or Hermes is rejected", () => {
  assert.match(termMissing("荷姆茲海峽單月37船遇襲創新高!", "37 ships attacked in a month in the Strait of Homs, record high!"), /Hormuz/);
  assert.match(termMissing("«مجموعة السبع» تطالب إيران بوقف الهجمات في «هرمز»", "G7 Demands Iran to Stop Hermès Attacks"), /Hormuz/);
  assert.equal(termMissing("تصعيد بهرمز", "Escalation in Hormuz"), "", "بهرمز is \"in Hormuz\"");
  assert.equal(termMissing("بيان هام للشيخ كمال باهرمز", "Important statement by Sheikh Kamal Bahormuz"), "", "باهرمز is a family name");
  assert.equal(termMissing("3油輪在荷姆茲觸雷爆炸!", "Three oil tankers hit a mine in Hormuz"), "");
});

t("Iraq or Syria the original does not name is rejected", () => {
  assert.equal(countryAdded("3油輪在荷姆茲觸雷爆炸! 伊怪美軍引導關閉AIS 迄今至少25海員在此喪生",
    "Three oil tankers hit a mine in Homs, Iraqi forces shut down AIS and at least 25 seamen have died."), "Iraq");
  assert.match(mtSuspect("川普稱「極不可能」大規模再襲伊! 美軍陸海封鎖", "Trump Says It Is 'Extremely Unlikely' That Syria Will Re-Attack On A Large Scale", now, "zh"), /country Syria/);
  assert.equal(countryAdded("'기름값 심판' 받은 트럼프…이란 전쟁이 부메랑 됐다", "The war in Iraq has turned into a boomerang."), "Iraq");
  assert.equal(countryAdded("Stravičan napad: 24 osobe poginule, Rusi gađali školu", "24 killed in Syrian attack, Russians fire on school"), "Syria");
  // named in any language, inflected, or by its capital
  assert.equal(countryAdded("Alarm na letališču v Münchnu: Iračana sta se izdajala za grška diplomata", "Two Iraqis posing as Greek diplomats"), "");
  assert.equal(countryAdded("Γερμανία: συνελήφθησαν δύο Ιρακινοί", "Germany: Two Iraqis arrested"), "");
  assert.equal(countryAdded("سەرۆکوەزیرانی عێراق", "Iraqi Prime Minister"), "");
  assert.equal(countryAdded("دمشق تعلن بدء تحقيقات", "Syrian government announces investigation"), "");
  assert.equal(countryAdded("সিরিয়ায় বন্যা", "Syria Floods"), "");
  assert.equal(countryAdded("伊朗再攻荷姆茲海峽油輪", "Iran attacks oil tanker in Strait of Hormuz"), "", "Iran is not checked");
});

t("the model is given Hormuz and the mine in English", () => {
  assert.equal(protectTerms("Kapal Tanker Tenggelam Usai Tabrak Ranjau"), "Kapal Tanker Tenggelam Usai Tabrak mine");
  assert.equal(protectTerms("Dua Kapal Tangker Hantam Ranjau Laut"), "Dua Kapal Tangker Hantam mine");
  assert.equal(protectTerms("荷姆茲海峽單月37船遇襲"), "Hormuz 海峽單月37船遇襲");
  assert.equal(protectTerms("تطالب إيران بوقف الهجمات في «هرمز»"), "تطالب إيران بوقف الهجمات في «Hormuz»");
  assert.equal(protectTerms("ชนทุ่นระเบิดในช่องแคบฮอร์มุซ"), "ชน mine ในช่องแคบ Hormuz");
  assert.equal(protectTerms("trúng thủy lôi ở eo biển Hormuz"), "trúng naval mine ở eo biển Hormuz");
  assert.equal(protectTerms("北 지뢰폭발"), "北 지뢰폭발", "Korean is left alone");
});

// 2026-11-18, the Iranian "dirty bomb" warning: real output from the stored index
t("a possible attack made into one that happened is rejected", () => {
  assert.match(mtSuspect("ASV izlūkdienesti brīdina par iespējamu Irānas netīrās bumbas uzbrukumu Vašingtonā",
    "Iran's Dirty Bomb Attack on Washington, D.C.", now, "lv"), /possible or suspected/);
  assert.equal(hedgeLost("ASV izlūkdienesti brīdina par iespējamu Irānas netīrās bumbas uzbrukumu Vašingtonā",
    "US intelligence warns of a possible Iranian dirty bomb attack in Washington"), "");
  assert.match(hedgeLost("Zeker 180 mensen met mogelijk ebola op de vlucht", "180 people with Ebola on the run"), /possible/);
  assert.match(hedgeLost("Fallece estudiante presuntamente en accidente de motocicleta", "Medical Student Dies in Motorcycle Accident"), /possible/);
  assert.equal(hedgeLost("Caso La Reina: prisión preventiva por presunto lavado de activos", "Detained on Suspicion of Asset Laundering"), "");
  // not hedges: "opportunities", "impossible", "make possible", "did our best"
  assert.equal(hedgeLost("Suriname en VAE onderzoeken nieuwe investeringsmogelijkheden", "Suriname and UAE explore new investment opportunities"), "");
  assert.equal(hedgeLost("Возобновление транзита газа через Украину невозможно", "Gas transit through Ukraine is ruled out"), "");
  assert.equal(hedgeLost("Nieuwe regels maken harder optreden tegen milieucriminaliteit mogelijk", "New rules allow tougher action against environmental crime"), "");
  assert.equal(hedgeLost("« Convaincus d’avoir fait tout notre possible »", "“Convinced we did our best”"), "");
  assert.equal(hedgeLost("習近平再提「一國兩制」 陸委會：不可能接受", "Mainland Affairs Council rejects Xi's call"), "");
});

t("a radioactive bomb made into a nuclear one is rejected", () => {
  assert.match(mtSuspect("ผวาทั้งประเทศ ข่าวกรองสหรัฐฯ แฉแผนลับ 'อิหร่าน' เตรียมใช้ 'ระเบิดกัมมันตรังสี' สังหารคนของ",
    "\"Iran's secret plan to use nuclear bomb against Trump administration\".", now, "th"), /radioactive/);
  assert.equal(termMissing("แฉอิหร่านวางแผนลอบวาง 'ระเบิดกัมมันตรังสี-อาวุธเคมี'", "Iran plans to smuggle 'radiological-chemical bomb'"), "");
  assert.equal(hedgeLost("อิหร่านเร่งพัฒนาอาวุธนิวเคลียร์และสารกัมมันตรังสี", "Iran speeds up nuclear weapons work"), "", "the original says nuclear too");
  assert.equal(protectTerms("เตรียมใช้ 'ระเบิดกัมมันตรังสี' สังหาร"), "เตรียมใช้ 'radioactive bomb' สังหาร");
});

// 2026-11-19, Russian aircraft near Japan, Korea and Taiwan: real output from the stored index
t("an intrusion turned into an attack, and an intercept into a rescue, are rejected", () => {
  assert.match(mtSuspect("APEC前夕俄軍機侵擾日韓台 國防部譴責批威脅區域穩定", "Russian military aircraft attacked Japan and Korea on the eve of APEC", now, "zh"), /intrusion/);
  assert.match(termMissing("風強浪大仍闖金門！中國海警4船編隊侵擾 海巡2小時全數驅離", "Four Chinese police boats attacked, two hours of patrols and all were driven out"), /intrusion|Coast Guard|Kinmen/);
  assert.match(termMissing("風強浪大仍闖金門！中國海警4船編隊侵擾 海巡2小時全數驅離", "Four Chinese police boats attacked off Kinmen; the Coast Guard drove all of them out in two hours"), /intrusion/);
  assert.match(termMissing("リトアニアでドローン侵入、警報発令", "NATO aircraft take off from Lithuania after drone attack"), /intrusion/);
  assert.equal(termMissing("APEC前夕俄軍機侵擾日韓台", "Russian military aircraft harass Japan, South Korea and Taiwan on the eve of APEC"), "");
  assert.equal(termMissing("共機侵擾後發射飛彈", "Chinese aircraft intrude, then fire missiles in an attack drill"), "", "the original names an attack word");
  assert.match(mtSuspect("ជប៉ុន-​កូរ៉េខាងត្បូង បញ្ជូន​យន្តហោះចម្បាំង​​ស្ទាក់​បន្ទាន់ ក្រោយ​ យន្តហោះ​យោធា​​រុស្ស៊ី ២គ្រឿង រំលោភ​ចូលដែនអាកាស ជប៉ុន ​",
    "Japan-South Korea Deploys Emergency Fighter Rescue Aircraft After Two Russian Military Planes Violate Japanese Airspace", now, "km"), /rescue/);
  assert.equal(termMissing("សមត្ថកិច្ចកម្ពុជាស្ទាក់ចាប់លុយ១២.៨លានដុល្លារ", "Cambodia Police Seize 12.8 Million Dollars from Online Scammers"), "", "ស្ទាក់ចាប់ is also a seizure");
});

// 2026-11-20, the ICJ's Rohingya genocide ruling and the UK expelling Myanmar's defence attaché: real output from the stored index
t("a verdict, an amount of money or an ambassador the original does not give is rejected", () => {
  assert.match(mtSuspect("ศาลยุติธรรมระหว่างประเทศประกาศคำตัดสินเมียนมา ในคดีฆ่าล้างเผ่าพันธุ์โรฮิงยา",
    "The International Court of Justice has ruled Myanmar guilty of genocide against the Rohingya.", now, "th"), /guilty/);
  assert.match(mtSuspect("শেখ হাসিনাসহ ৪১ আসামির অব্যাহতি চেয়ে শুনানি আজ", "41 accused including Sheikh Hasina plead guilty to murder", now, "bn"), /guilty/);
  assert.match(mtSuspect("“호감 품고 있었다” 세 번째 만남서 일본인 여성 살해한 30대 송치",
    "30-year-old man convicted of murdering Japanese woman at third meeting", now, "ko"), /convicted/);
  assert.equal(verdictAdded("Gjykata Speciale e shpall fajtor Hashim Thaçin, e dënon me 17 muaj burgim", "Special Court Finds Hashim Thaci Guilty"), "");
  assert.equal(verdictAdded("محكمة العدل الدولية تقضي بارتكاب ميانمار إبادة جماعية بحق الروهينجا", "ICJ finds Myanmar guilty of genocide"), "");
  assert.equal(verdictAdded("Υπόθεση Μάγγου: Ενοχοι πέντε αστυνομικοί για βασανιστήρια", "Five policemen found guilty of torture"), "", "Greek without accents");
  assert.equal(verdictAdded("Excónsul se declara no culpable de tres cargos", "Ex-Consul Pleads Not Guilty to Three Charges"), "");
  assert.match(mtSuspect("ရိုဟင်ဂျာလူမျိုးသုဉ်း သတ်ဖြတ်မှုမြန်မာနိုင်ငံတွင် တာဝန်ရှိကြောင်း ICJ တရားရုံး ဆုံးဖြတ်လိုက်ပြီ",
    "Myanmar to Pay $10 Million in Damage Compensation for Rohingya Genocide", now, "my"), /10 Million/);
  assert.match(mtSuspect("Štai kokį atlygį Nyderlandai siūlo už ieškomą narkomafijos bosą", "The Netherlands Offers $10 Million Reward for Wanted Drug Boss", now, "lt"), /10 Million/);
  assert.equal(mtSuspect("Trump anuncia recompensa de un millón de dólares a quien avise de fraude", "Trump announces $1 million reward for information on fraud", now, "es"), "");
  assert.equal(mtSuspect("RS izdvojila šest miliona eura za bjeloruske traktore", "RS allocated 6 million euros for Belarusian tractors", now, "bs"), "");
  assert.equal(mtSuspect("Seis muertos en un tiroteo en Lima", "Six dead in Lima shooting", now, "es"), "", "a number word is not money");
  assert.match(mtSuspect("Genosid: UK usir atase pertahanan Myanmar", "Genocide: UK expels Myanmar defence chief", now, "ms"), /attaché/);
  assert.match(termMissing("อังกฤษสั่งขับทูตทหารเมียนมา เรียกอุปทูตเข้าพบ", "UK expels Myanmar military ambassador, summons deputy"), /attaché/);
  assert.match(termMissing("မြန်မာစစ်သံမှူးကို ဗြိတိန် ချက်ချင်းနှင်ထုတ်", "UK immediately expels Myanmar ambassador"), /attaché/);
  assert.equal(termMissing("Genosid: UK usir atase pertahanan Myanmar", "Genocide: UK expels Myanmar defence attaché"), "");
  assert.equal(protectTerms("Genosid: UK usir atase pertahanan Myanmar"), "Genosid: UK usir defence attaché Myanmar");
  assert.equal(protectTerms("ปลัดกลาโหม ต้อนรับ ‘ผู้ช่วยทูตทหารปากีสถาน’"), "ปลัดกลาโหม ต้อนรับ ‘military attaché ปากีสถาน’");
});

t("Taiwan's actors keep their names: 共機, 共艦, 國軍, 陸委會 (CNA, PTS, ETtoday, 2026-11-21)", () => {
  const cna = "15架次共機上午越中線配合共艦擾台 國軍掌握應處";
  assert.match(termMissing(cna, "15 joint flights crossed the median line in the morning, Japan's army has taken control of the situation"), /PLA aircraft/);
  assert.match(termMissing(cna, "15 Chinese aircraft cross the median line with Chinese warships; Japan's army responds"), /armed forces/);
  assert.equal(termMissing(cna, "15 PLA aircraft cross the median line with PLA warships; Taiwan's armed forces respond"), "");
  assert.equal(protectTerms(cna), "15架次 PLA aircraft 上午越中線配合 PLA warships 擾台 Taiwan's armed forces 掌握應處");
  assert.match(termMissing("陸委會民調：8成民眾支持修法反制「跨境鎮壓」", "The National People's Congress poll: 80% of the population supported the amendment"), /Mainland Affairs Council/);
  assert.equal(termMissing("陸委會民調：8成民眾支持修法", "Mainland Affairs Council poll: 80% back the amendment"), "");
  assert.equal(termMissing("【寄稿】公共機関の無理な地方分散", "Unreasonable decentralization of public institutions"), "", "Japanese 公共機関 is not 共機");
  assert.equal(protectTerms("偵獲15共機艦、4氣球侵擾"), "偵獲15共機艦、4氣球侵擾", "a combined 機艦 count is left to tools/mt_zh.mjs");
});
t("Korean island names are kept: 울릉도, 독도, 백령도 (Dong-A, Newsis, Kyunghyang, 2026-11-24)", () => {
  const o = "러 군용기, 울릉도 코앞까지 접근…주민 대피 사이렌 울려";
  assert.match(termMissing(o, "Russian military aircraft approaches Ulsan, and residents evacuation sirens sound"), /Ulleungdo/);
  assert.equal(termMissing(o, "Russian military aircraft come close to Ulleungdo; evacuation sirens sound for residents"), "");
  assert.equal(protectTerms(o), "러 군용기, Ulleungdo 코앞까지 접근…주민 대피 사이렌 울려");
  assert.match(termMissing("울릉 주민들 대피", "Ulju residents evacuate"), /Ulleung/);
  assert.match(termMissing("日시마네현 지사, 또 독도 영유권 주장", "Shimane governor again presses claims to Indochina"), /Dokdo/);
  assert.equal(termMissing("日시마네현 지사, 또 독도 영유권 주장", "Shimane governor again claims Dokdo"), "");
});
t("核搭載 stays nuclear-armed, not nuclear-powered (Jiji, 2026-11-24)", () => {
  const jiji = "ロシアが核搭載衛星計画か 年内打ち上げも";
  assert.match(termMissing(jiji, "Russia's nuclear-powered satellite program likely to be launched in the year"), /nuclear-armed/);
  assert.equal(termMissing(jiji, "Russia plans a nuclear-armed satellite, launch possible within the year"), "");
  assert.match(termMissing("ロシアが年内に核弾頭搭載の衛星打ち上げ計画か", "Russia plans to launch a nuclear-powered satellite this year"), /nuclear-armed/);
  assert.equal(termMissing("ロシアが年内に核弾頭搭載の衛星打ち上げ計画か", "Russia plans to launch a satellite carrying nuclear warheads this year"), "");
  assert.equal(protectTerms(jiji), "ロシアが nuclear-armed 衛星計画か 年内打ち上げも");
});
t("九合一 and 海巡 are kept (蕃新聞, 2026-11-26)", () => {
  const o = "九合一選舉前強化國境維安 中部海巡陸海空聯手大規模掃蕩";
  assert.match(termMissing(o, "Large-scale joint sweep by the Central Sea, Land and Air Forces to strengthen border security before the elections of September 1"), /nine-in-one|Coast Guard/);
  assert.equal(termMissing(o, "Before the nine-in-one local elections, the central Coast Guard and land, sea and air units sweep to tighten border security"), "");
  assert.equal(protectTerms(o), "nine-in-one local 選舉前強化國境維安 中部 Coast Guard 陸海空聯手大規模掃蕩");
  assert.match(termMissing("中國海警船2度侵擾金門水域 海巡驅離", "Chinese ships enter Kinmen waters twice; the Navy drives them off"), /Coast Guard/);
  assert.equal(termMissing("中國海警船2度侵擾金門水域 海巡驅離", "Chinese coast guard ships enter Kinmen waters twice; Taiwan's Coast Guard drives them off"), "");
});
t("อส. stays defence volunteers, not police (Matichon, 2026-12-02)", () => {
  const o = "คนร้ายที่ถูกวิสามัญเหตุปะทะบันนังสตา พบประวัติ สมาชิกกลุ่มรุนแรงปัตตานี มีหมายจับคดีเอี่ยวยิง 4 อส.ดับ";
  assert.match(termMissing(o, "The man who killed four policemen in Bannang Sata has a history of belonging to the Pattani extremist group."), /defence volunteers/);
  assert.equal(termMissing(o, "Suspect killed in Bannang Sata clash was a Pattani militant wanted over the shooting deaths of 4 defence volunteers"), "");
  assert.equal(protectTerms("ยิง 4 อส.ดับ"), "ยิง 4 defence volunteers ดับ");
  assert.equal(termMissing("ธอส.มอบสินเชื่อบ้าน", "GHB gives home loans"), "", "ธอส. is a bank");
});
t("ВСУ and ЗСУ stay Ukraine's armed forces, not the U.S. or USSR (TASS, Interfax, Belsat, 2026-12-10)", () => {
  const kherson = "Херсонская область подверглась массированной атаке ВСУ";
  assert.match(termMissing(kherson, "Kherson region came under a massive attack of the U.S. Armed Forces"), /Ukrainian Armed Forces \(ВСУ\)/);
  assert.equal(termMissing(kherson, "Kherson region came under a massive attack by the Ukrainian Armed Forces"), "");
  assert.equal(protectTerms(kherson), "Херсонская область подверглась массированной атаке Ukrainian Armed Forces");
  // the U.S. named in a line whose original names neither the U.S. nor Washington (Kommersant)
  assert.match(termMissing("Двух украинцев осудили за шпионаж в пользу ВСУ", "Two Ukrainians convicted for espionage in favour of the U.S. Armed Forces"), /not the United States/);
  // the U.S. in the original too: kept (Kaktus Media)
  assert.equal(termMissing("Зеленский: США спросили о выводе ВСУ из Донбасса", "Zelensky: US asked about withdrawing Ukrainian forces from Donbas"), "");
  assert.match(termMissing("Зеленский: США спросили о выводе ВСУ из Донбасса", "Zelensky: US asked for withdrawal of U.S. forces from Donbass"), /ВСУ/);
  // the USSR, the Russian army, or dropped altogether
  assert.match(termMissing("В Брянской области при атаке ВСУ погибла четырехлетняя девочка", "In Bryansk region, a four-year-old girl died in the attack of USSR"), /ВСУ/);
  assert.match(termMissing("Минобороны сообщило об ударах по пунктам управления БПЛА ВСУ в Сумской области", "Defence Ministry reported on attacks on UAV control points of the Russian Armed Forces in Sumy region"), /ВСУ/);
  assert.match(termMissing("Беженец из Константиновки рассказал об обстрелах артиллерией ВСУ мирных жителей", "Refugee from Konstantinovka told about the UAV artillery shelling of civilians"), /ВСУ/);
  assert.equal(termMissing("ВСУ ударили по НПЗ", "Ukraine's forces hit a refinery"), "");
  assert.equal(termMissing("ВСУ ударили по НПЗ", "The AFU hit a refinery"), "");
  // a bare transliteration tells an English reader nothing (TASS "after attack VSU")
  assert.match(termMissing("В Таганроге восемь человек погибли в результате атаки ВСУ", "In Taganrog eight people died as a result of the attack VSU"), /ВСУ/);
  // Bulgarian uses ВСУ too (Sega); Ukrainian and Belarusian write ЗСУ (Belsat)
  assert.match(termMissing("ВСУ поразиха два ключови обекта за руската армия", "Russian Army strikes two key sites in Ukraine"), /ВСУ/);
  assert.match(termMissing("ЗСУ другі раз за тыдзень атакавалі НПЗ у Растоўскай вобласці", "The second time in a week the USSR attacked the NPO in Rastovo."), /ЗСУ/);
  assert.equal(termMissing("Після ударів ЗСУ по Кримському мосту", "After strikes by the Ukrainian Armed Forces on the Crimean bridge"), "");
  // ВС РФ: Russia must be named; it is not rewritten (it can also be the Supreme Court)
  assert.equal(termMissing("ВС РФ поразили судно ВСУ в порту Одесса", "Russian forces hit a vessel of the Ukrainian Armed Forces in Odessa port"), "");
  assert.match(termMissing("Пушилин: ВС РФ атакуют трассы снабжения ВСУ", "Pushilin: Russian Armed Forces attack U.S. Army supply routes"), /ВСУ/);
  assert.match(termMissing("ВС РФ поразили судно", "The armed forces hit a vessel"), /ВС РФ/);
  assert.equal(protectTerms("ВС РФ поразили судно"), "ВС РФ поразили судно");
  // only the whole acronym: ВСУшники (slang) and a Latin "VSU" are not touched
  assert.equal(termMissing("ВСУшники бежали", "They ran"), "");
  assert.equal(protectTerms("ВСУшники бежали"), "ВСУшники бежали");
});
t("Arabic مسيرة next to a strike is a drone, not a march (Sudan SITREP, 20 Dec 2026)", () => {
  const swm = "قصف مسيرات الجيش على سوقين في نيالا وضربات في زالنجي يخلف عشرات القتلي والمصابين";
  const dab = "قتلى وجرحى مدنيون في قصف بمسيرة لمعسكر دريج للنازحين في نيالا";
  assert.match(termMissing(swm, "Bombing of army parades on two markets in Nyala and attacks in Zalingei leave dozens dead and wounded"), /drone/);
  assert.match(termMissing(dab, "Civilians killed and wounded in shelling of a march to Drieg camp for internally displaced persons in Nyala"), /drone/);
  assert.equal(termMissing(swm, "Army drone strikes on two markets in Nyala and strikes in Zalingei leave dozens dead and wounded"), "");
  assert.equal(termMissing(dab, "Civilians killed and wounded in a drone strike on Dreig camp for displaced people in Nyala"), "");
  assert.match(protectTerms(swm), /قصف drones الجيش/);
  assert.match(protectTerms(dab), /قصف drone لمعسكر/);
  assert.match(protectTerms("هجوم بطائرة مسيّرة يستهدف معبر أديكونق بغرب دارفور"), /بطائرة drone يستهدف/);
  // a march or procession stays a march
  for (const m of ["مسيرة احتجاجية في الخرطوم للمطالبة بوقف الحرب", "قتلى في تفريق مسيرة سلمية للمتظاهرين", "مسيرة حاشدة في بورتسودان"]) {
    assert.equal(protectTerms(m), m, m); assert.equal(termMissing(m, "A protest march in Khartoum"), "", m);
  }
  // no strike word: left alone ("the march of the economy")
  assert.equal(protectTerms("مسيرة الاقتصاد السوداني في عام"), "مسيرة الاقتصاد السوداني في عام");
});
t("Sudan's army is not the DR Congo's, and HDK beside Sudan is the RSF (Sudan SITREP, 22 Dec 2026)", () => {
  const camp = "استهداف معسكر دريج بنيالا يسفر عن مقتل 10 افراد ويخلف 17 جريحا نتيجة استهداف طائرة مسيرة تتبع للقوات المسلحة";
  assert.match(termMissing(camp, "Targeting of the Drieg Nyala camp resulting in 10 deaths and 17 injuries as a result of targeting an FARDC drone"), /not the DR Congo/);
  assert.equal(termMissing(camp, "Strike on Dreig camp in Nyala by an armed forces drone kills 10 and wounds 17"), "");
  assert.equal(termMissing("القوات المسلحة في الكونغو تصد هجوما", "The FARDC repels an attack"), "", "the Congo is named");
  const tr = "Sudan'da ordu HDK'ye ait İHA'ları düşürürken insani kriz derinleşiyor";
  assert.match(protectTerms(tr), /ordu RSF'ye ait/);
  assert.match(termMissing(tr, "Sudan's military shoots down KDF drone, humanitarian crisis deepens"), /RSF/);
  assert.equal(termMissing(tr, "Sudan's army shoots down RSF drones as humanitarian crisis deepens"), "");
  assert.equal(protectTerms("HDK eş sözcüsü Diyarbakır'da konuştu"), "HDK eş sözcüsü Diyarbakır'da konuştu", "the party in Türkiye is left alone");
});

t("Israel's Prime Minister Eisenkot is not Eisenhower (Iran war SITREP, 24 Dec 2026)", () => {
  for (const o of ["ترامب يستبعد هجوما جديدا ضد إيران بعد لقاء آيزنكوت", "ترامب: سأدعم آيزينكوت إذا قرر اتخاذ إجراء ضد حماس", "아이젠코트, 美중부사령관과 회동…이란 문제 논의",
    "Επικοινωνία Άιζενκοτ με τον Πρόεδρο Χριστοδουλίδη", "Първи протест срещу правителството на Айзенкот", "Ајзенкот: Израелската армија нема да се повлече", "川普首會晤艾森科特",
    "ট্রাম্পের সঙ্গে আইজেনকটের প্রথম বৈঠক", "आइजेनकोटसँग भेटपछि ट्रम्पले भने", "\"ไอเซนคอต\" ถึงสหรัฐฯ", "ნეთანიაჰუ ეიზენკოტის მთავრობის დამხობისკენ"]) {
    assert.match(protectTerms(o), /Eisenkot/, o);
    assert.match(termMissing(o, "Trump rules out an attack after meeting Eisenhower"), /Eisenkot/, o);
    assert.equal(termMissing(o, "Trump rules out an attack after meeting Eisenkot"), "", o);
  }
  const hr = "Eisenkotova vlada odobrila 3.000 novih stanova";
  assert.equal(protectTerms(hr), hr, "a Latin spelling is checked, not rewritten");
  assert.match(termMissing(hr, "Eisenhower's cabinet approves 3,000 new flats"), /Eisenkot/);
  assert.match(termMissing("Polizisten bei Protest gegen Eisenkot-Regierung verletzt", "Policemen injured during protest against Iron Throat government"), /Eisenkot/);
  assert.equal(termMissing("Ajzenkot: Nećemo stajati skrštenih ruku", "Ajzenkot: We will not stand idly by"), "");
  assert.equal(termMissing("حاملة الطائرات أيزنهاور تصل", "The aircraft carrier Eisenhower arrives"), "", "the carrier Eisenhower is left alone");
});
t("Dhi Qar, two tankers, and names or roles the original does not give (Iran war SITREP, 24 Dec 2026)", () => {
  const dq = "طهران تتهم واشنطن بشن هجوم ذي قار... ورضائي يتوعد بالرد";
  assert.match(protectTerms(dq), /Dhi Qar/);
  assert.match(termMissing(dq, "Tehran accuses Washington of launching Dajr al-Qar attack"), /Dhi Qar/);
  assert.equal(termMissing(dq, "Tehran accuses Washington of the Dhi Qar attack"), "");
  const tk = "«الحرس الثوري»: ناقلتان انفجرتا بألغام في مضيق هرمز";
  assert.match(protectTerms(tk), /two tankers/);
  assert.match(termMissing(tk, "Revolutionary Guard: two carriers exploded with mines in the Strait of Hormuz"), /tankers/);
  assert.equal(termMissing(tk, "Revolutionary Guard: two tankers exploded on mines in the Strait of Hormuz"), "");
  const oil = "اندلاع حريق بناقلتين نفط في مضيق هرمز";
  assert.match(protectTerms(oil), /ناقلتين نفط/, "the cargo is named: left alone");
  assert.match(protectTerms("بحرية إيران: ناقلتان اشتعلتا شرق هرمز"), /two tankers/, "هرمز is already written Hormuz when this entry runs");
  assert.equal(protectTerms("تدمير ناقلتين للجند"), "تدمير ناقلتين للجند", "troop carriers are left alone");
  assert.match(termMissing("العراق: استهداف أميركي لقيادي في «الحشد» وإيرانيين", "Iraq: American Targets Al-Qaeda Leader and Iranians"), /al-Qaeda/);
  assert.equal(termMissing("الكويت تحبط مخططين لتنظيمي داعش والقاعدة", "Kuwait foils two ISIS and Al-Qaeda plots"), "");
  assert.match(termMissing("کشته شدن سه ایرانی بر اثر انفجار یک خودرو در جنوب عراق", "Three Iranian soldiers were killed in a car bomb attack"), /does not say soldiers/);
  assert.equal(termMissing("کشته شدن سه سرباز ایرانی", "Three Iranian soldiers killed"), "");
});
t("Zhmerynka is not Zhytomyr (Ukraine SITREP, 26 Dec 2026)", () => {
  const uk = "Війська РФ вдарили по центру Жмеринки: загинув підліток, 18 людей постраждали";
  assert.match(protectTerms(uk), /Zhmerynka/);
  assert.match(termMissing(uk, "Russian troops hit the center of Zhytomyr: a teenager was killed, 18 people were injured"), /Zhmerynka/);
  assert.equal(termMissing(uk, "Russian troops hit the center of Zhmerynka"), "");
  assert.match(protectTerms("удари по Жмеринці та Слов’янську"), /Zhmerynka/);
  assert.equal(termMissing("Удар по Житомиру", "Strike on Zhytomyr"), "");
});
t("Kinmen is not the Golden Gate (Taiwan's Coast Guard, 27 Dec 2026)", () => {
  const cga = "連假前夕中國海警編隊侵擾金門 海巡併航驅離強勢守護國家主權";
  assert.match(mtSuspect(cga, "On the eve of holidays, China Coast Guard forces invaded Golden Gate Bridge and forced out a powerful defender of national sovereignty.", now, "zh"), /Kinmen/);
  assert.match(termMissing("金門衛生局長拿大陸醫師執照 陸委會：依法不予採認", "The Health Director of Golden Gate granted the Mainland doctors' license. Mainland Affairs Council: Legally not recognizable."), /Kinmen/);
  assert.equal(termMissing(cga, "China Coast Guard formation harasses Kinmen on the eve of the holiday; Taiwan's Coast Guard shadows it and drives it away"), "");
  assert.equal(termMissing("金门海域", "Waters off Quemoy"), "");
  assert.match(prepareForModel(cga, "zh"), /侵擾 Kinmen /);
  // the real Golden Gate, and Hong Kong's Gammon Construction, are left alone
  for (const [o, e] of [["舊金山金門大橋關閉", "San Francisco's Golden Gate Bridge closed"], ["金門公園槍擊 舊金山警方調查", "Shooting in Golden Gate Park, San Francisco police investigate"],
    ["灣區金門一帶濃霧 加州發警報", "Fog around the Golden Gate, California issues alert"], ["金門建築中標", "Gammon Construction wins tender"]]) {
    assert.equal(termMissing(o, e), ""); assert.doesNotMatch(protectTerms(o), /Kinmen/);
  }
});
// real output from the stored index, 30 days to 28 Dec 2026
t("harassment or an intrusion is never an invasion; a real invasion keeps the word (Taiwan, 28 Dec 2026)", () => {
  for (const [o, e] of [
    ["連假前夕中國海警編隊侵擾金門 海巡併航驅離強勢守護國家主權", "On the eve of holidays , Chinese Coast Guard troops invaded Kinmen Coast Guard ships and forced them out of their stronghold to protect national sovereignty ."],
    ["中共海警侵扰台湾东部 台海巡舰艇掌握监控", "China's Coast Guard Invades Eastern Taiwan"],
    ["中國侵擾東部海域再搞認知戰！ 海巡署籲船舶：別理會呼叫", "Coast Guard Calls Ships to Disregard China's Eastern Sea Area Invasion"],
    ["中国公船４隻が一時領海侵入 沖縄・尖閣沖", "Four Chinese government ships temporarily invaded the territorial waters of Okinawa and off Senkaku"],
    ["共機進入西南空域", "PLA aircraft invade southwestern airspace"]]) assert.match(mtSuspect(o, e, now, /[\u3040-\u30ff]/.test(o) ? "ja" : "zh"), /invasion \(the original/, o);
  for (const [o, e] of [
    ["美眾院委員會PO影片挺台 示警中共若侵台衝擊美利益", "The U.S. House committee's video warns of the impact on U.S. interests if the CCP invades Taiwan"],
    ["共軍入侵台灣 國軍反擊", "PLA invades Taiwan, Taiwan's armed forces fight back"],
    ["共機進入台海 共軍登陸金門", "PLA aircraft enter the Taiwan Strait, Chinese troops invade Kinmen"],
    ["共軍攻台 艦隊逼近台灣", "China invades Taiwan, fleet nears the island"],
    ["蒲亭G20峰會否認入侵烏克蘭 歐洲多位領袖要求立即停火", "Putin denies invasion of Ukraine at G20, European leaders call for immediate ceasefire"],
    ["ウクライナ侵攻 ロシア軍が首都に進入", "Invasion of Ukraine: Russian forces enter the capital"],
    ["俄烏戰爭進入第四年", "Russia's invasion of Ukraine enters its fourth year"],
    ["在沖縄米兵が住居侵入疑い", "U.S. soldier in Okinawa suspected of home invasion"],
    ["中國海警編隊侵擾金門", "China Coast Guard formation harasses Kinmen"]]) assert.equal(termMissing(o, e), "", o);
});

t("Gallabat, Gedaref, Khashm el Girba, Burhan, Abiy and Tasis (Sudan SITREP, 29 Dec 2026)", () => {
  // the stored line, what the model wrote, what is lost, a right translation
  for (const [o, bad, lost, good, given] of [
    ["(تأسيس) تعلن السيطرة على القلابات ومجلس الامن يبحث الموقف بالاثنين", "Declares control of the heartlands and Security Council considers situation on Monday.", /Gallabat/, "(Tasis) declares control of Gallabat, Security Council to consider the situation on Monday", /\(Tasis\)[\s\S]*Gallabat/],
    ["هجوم بمسيرات انقضاضية يستهدف خشم القربة بولاية كسلا", "Exterminatory drone attack targeting Raqqah in Kassala State", /Girba/, "One-way drone attack targets Khashm el Girba in Kassala state", /one-way attack[\s\S]*Khashm el Girba/],
    ["الاتحاد الأوروبي يحذر إثيوبيا من استخدام أراضيها لمهاجمة السودان بعد مواجهات القضارف والقلابات", "EU warns Ethiopia against using its territory to attack Sudan after clashes in Darfur and Galgala", /Gallabat|Gedaref/, "EU warns Ethiopia against using its territory to attack Sudan after clashes in Gedaref and Gallabat", /Gedaref[\s\S]*Gallabat/],
    ["القوات المسلحة: مسيّرات قادمة من إثيوبيا استهدفت باسندة ودوكة بولاية القضارف", "Armed Forces: drones from Ethiopia targeted Basda and Duqa in Al-Qadarf State", /Basunda/, "Armed Forces: drones from Ethiopia targeted Basunda and Doka in Gedaref state", /Basunda[\s\S]*Doka[\s\S]*Gedaref/],
    ["البرهان يشترط تجريد الدعم السريع من السلاح قبل أي هدنة", "ElBaradei calls for demilitarization of rapid support before any truce", /Burhan/, "Al-Burhan demands the RSF be disarmed before any truce", null],
    ["مستشار آبي أحمد: سياسة خارجية", "Abe's Adviser Ahmed: foreign policy", /Abiy/, "Abiy Ahmed's adviser: foreign policy", /Abiy Ahmed/],
    ["انفلات أمني في النهود السودانية يحصد نحو 20 قتيلاً", "20 killed in security breakdown in Sudanese Nahda", /Nahud/, "Security breakdown in Sudan's En Nahud kills about 20", /En Nahud/],
    ["تحالف صمود يدعو لتوجيه جهود وقف الحرب", "A Coalition of Resilience calls for steering the ceasefire efforts", /Somoud/, "Somoud alliance calls for steering ceasefire efforts", /Somoud/]]) {
    assert.match(termMissing(o, bad), lost); assert.equal(termMissing(o, good), "", good);
    if (given) assert.match(protectTerms(o), given); else assert.equal(protectTerms(o), o);
  }
  assert.equal(termMissing("هجوم على القضارف", "Attack on Qadarf"), "", "a readable spelling stays");
  // ordinary words are left alone
  for (const [o, e] of [["الذكرى الخمسون لتأسيس الشركة", "The company's fiftieth anniversary"], ["أسطول الصمود يبحر نحو غزة", "The Resilience Flotilla sails to Gaza"],
    ["البرهان على صحة النظرية", "The proof of the theory"], ["سرطان النهود", "Breast cancer"], ["دوكة الحديد", "The iron disc"]]) {
    assert.equal(termMissing(o, e), "", o); assert.equal(protectTerms(o), o);
  }
});

t("Araghchi, Pezeshkian, Ghalibaf, CENTCOM, Jurf al-Sakhar and Nujaba (Iran war SITREP, 31 Dec 2026)", () => {
  // the stored line, what the model wrote, what is lost, a right translation
  for (const [o, bad, lost, good, given] of [
    ["عراقجي: السياسة النووية الإيرانية لم يطرأ عليها أي تغيير", "Iraqi: Iran’s nuclear policy has not changed", /Araghchi/, "Araghchi: Iran's nuclear policy has not changed", /^Araghchi:/],
    ["عراقجي يؤكد تضامن إيران مع كوبا في مواجهة الولايات المتحدة", "Iraqi President Reaffirms Iran’s Solidarity with Cuba in Face of the United States", /Araghchi/, "Araqchi reaffirms Iran's solidarity with Cuba", /Araghchi/],
    ["عراقچی: پس از حمله به تاسیسات هسته‌ای", "Iraqi: After attack on nuclear facilities", /Araghchi/, "Araghchi: after the attack on nuclear facilities", /Araghchi/],
    ["بزشكيان: «نبض الاقتصاد العالمي» يمر عبر مضيق هرمز", "Beshkek: The “World Economy Pulse” Passes Through the Strait of Hormuz", /Pezeshkian/, "Pezeshkian: the pulse of the world economy passes through the Strait of Hormuz", /Pezeshkian/],
    ["پزشکیان: ایران در حال مذاکره با طالبان", "Medicalian: Iran is negotiating with Taliban", /Pezeshkian/, "Pezeshkian: Iran is negotiating with the Taliban", /Pezeshkian/],
    ["قاليباف: \"حزب الله\" يملك الحق في ردّ حاسم", "Khalilzad: Hezbollah has the right to a decisive response", /Ghalibaf/, "Qalibaf: Hezbollah has the right to a decisive response", /Ghalibaf/],
    ["سنتکام: یک شهپاد ماین‌گذار ایران در تنگه‌ی هرمز منهدم شد", "\"Iran's minesweeper destroyed in Strait of Hormuz\".", /CENTCOM/, "CENTCOM: an Iranian mine-laying drone destroyed in the Strait of Hormuz", /CENTCOM/],
    ["مكتب القائد العام: لم يثبت وقوع قصف جوي في جرف الصخر", "Office of the Commander-in-Chief: no confirmed aerial bombing in the rocky ridge", /Jurf/, "No confirmed air strike in Jarf al-Sakhr", /Jurf al-Sakhar/],
    ["مصدر أمني ينفي تعرض جرف النصر لقصف جوي", "Security source denies that the Nasser hill was bombed", /Jurf/, "Security source denies an air strike on Jurf al-Nasr", /Jurf al-Nasr/],
    ["حسم ملف تنظيم السلاح قبل حزيران 2027 والنجباء تستجيب لقرار الدولة", "Weapons Regulation File Solved Before June 2027 and Najaf Responds to State Decision", /Nujaba/, "Weapons file settled before June 2027 and Nujaba responds to the state's decision", /Nujaba/]]) {
    assert.match(termMissing(o, bad), lost, o); assert.equal(termMissing(o, good), "", good); assert.match(protectTerms(o), given);
  }
  // an Iraqi is not Araghchi, carpet weaving is not Ghalibaf, and the noble ones are not the militia
  for (const [o, e] of [["عراقي يفوز بالجائزة", "An Iraqi wins the prize"], ["نمایشگاه قالیبافی", "Carpet weaving exhibition"], ["تكريم الطلبة النجباء", "Honouring outstanding students"], ["پزشکان ایران", "Iran's doctors"]]) {
    assert.equal(termMissing(o, e), "", o); assert.equal(protectTerms(o), o);
  }
});

t("Lgov, the ZNPP, Miroshnik, Slyusar, Saldo, alerts and attacks by the ВСУ (Ukraine SITREP, 2 Jan 2027)", () => {
  // the stored line, what the model wrote, what is lost, a right translation, what the model is given (null: nothing new)
  for (const [o, bad, lost, good, given] of [
    ["Число погибших при атаке ВСУ на Льгов выросло до 23", "The number of victims in the attack on Lviv by Ukrainian Armed Forces rose to 23", /Lgov/, "The death toll of the Ukrainian Armed Forces' attack on Lgov rose to 23", /Lgov/],
    ["Число жертв атаки на Льгов в Курской области увеличилось до 23", "The number of victims of the attack on Ligov in Kursk region increased to 23", /Lgov/, "The toll of the attack on Lgov in Kursk region rose to 23", /Lgov/],
    ["Сотрудница ЗАЭС погибла при атаке БПЛА", "A WAEC employee was killed in an UAV attack", /Zaporizhzhia/, "A Zaporizhzhia nuclear plant employee was killed in a drone attack", /^Сотрудница Zaporizhzhia nuclear plant погибла/],
    ["Гросси заявил об угрозе ядерной безопасности из-за атак на ЗАЭС", "Grossi says nuclear security is threatened by attacks on the WEU", /Zaporizhzhia/, "Grossi says attacks on the ZNPP threaten nuclear safety", /Zaporizhzhia nuclear plant$/],
    ["Мирошник: режим прекращения огня снизил число пострадавших жителей РФ", "Miroshnichenko: Ceasefire reduced number of Russian residents affected", /Miroshnik/, "Miroshnik: the ceasefire reduced the number of Russians hurt", /^Miroshnik:/],
    ["Слюсарь поблагодарил военнослужащих сил ПВО на фоне атак в Ростовской области", "The plumber thanked the soldiers of air defence forces against the background of attacks in Rostov region", /Slyusar/, "Slyusar thanked air defence troops amid attacks in Rostov region", /^Slyusar /],
    ["Сальдо: ВСУ сознательно атакуют автобусы", "Balance: Ukrainian Armed Forces deliberately attack buses", /Saldo/, "Saldo: Ukrainian Armed Forces deliberately attack buses", /^Saldo:/]]) {
    assert.match(termMissing(o, bad), lost, o); assert.equal(termMissing(o, good), "", good); assert.match(protectTerms(o), given, o);
  }
  assert.match(termMissing("У Києві двічі за ніч оголошували тривогу", "Kyiv declared a state of emergency twice during the night"), /alert/);
  assert.equal(termMissing("У Києві двічі за ніч оголошували тривогу", "Air raid alerts were declared in Kyiv twice during the night"), "");
  assert.equal(termMissing("Тривога і надзвичайний стан у Києві", "Alert and state of emergency in Kyiv"), "");
  // who attacks: the noun with ВСУ names the attacker; атаки на ВСУ are attacks on them
  const by = "Росатом поможет семьям пострадавших при атаках ВСУ";
  assert.match(termMissing(by, "Rosatom to help families of victims of attacks on Ukrainian Armed Forces"), /not on them/);
  assert.equal(termMissing(by, "Rosatom to help families of victims of attacks by the Ukrainian Armed Forces"), "");
  assert.equal(termMissing("Удары по ВСУ нанесены в Сумской области", "Strikes on Ukrainian Armed Forces carried out in Sumy region"), "");
  assert.equal(termMissing("Россия нанесла удар по позициям ВСУ", "Russia carried out strikes on Ukrainian forces"), "");
  // other words and names are left alone
  for (const [o, e] of [["Во Львове прогремели взрывы", "Explosions in Lviv"], ["Мирошниченко забил гол", "Miroshnichenko scored a goal"], ["Слюсар відремонтував замок", "A locksmith repaired the lock"],
    ["Сальдо торгового баланса выросло", "The trade balance grew"]]) {
    assert.equal(termMissing(o, e), "", o); assert.equal(protectTerms(o), o);
  }
});


console.log(ok + " passed");
