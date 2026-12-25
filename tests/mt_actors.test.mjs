// Names that matter (tools/mt_actors.mjs, used by tools/mt_guard.mjs mtSuspect and tools/translate.mjs prepareForModel).
// Every rejected line is real MADLAD-400 output from OSAP's stored news index (10 Dec 2026). Run: node tests/mt_actors.test.mjs
import assert from "node:assert/strict";
import { ACTORS, actorLost, protectActors } from "../tools/mt_actors.mjs";
import { mtSuspect } from "../tools/mt_guard.mjs";
import { prepareForModel } from "../tools/translate.mjs";

const now = Date.parse("2026-12-10T09:00:00Z");
let ok = 0; const t = (name, f) => { f(); ok++; console.log("ok -", name); };

t("the list is well formed: 11 languages, every entry a language, a pattern, an English test and a name", () => {
  const langs = new Set(ACTORS.map((a) => a[0]));
  for (const l of ["ru", "ar", "ko", "zh", "th", "bn", "el", "es", "pt", "fr", "vi"]) assert.ok(langs.has(l), l);
  for (const a of ACTORS) { assert.equal(a.length, 4); assert.ok(a[1] instanceof RegExp && a[2] instanceof RegExp && a[3]); }
  assert.equal(new Set(ACTORS.map((a) => a[3])).size, ACTORS.length, "names are unique");
});
t("Russian: IRGC read as Islamic State, Ukraine's HUR as Russia's GRU, the Federation Council as the Soviet Union", () => {
  assert.match(actorLost("КСИР атаковал две американские базы в Бахрейне", "IS attacked two US bases in Bahrain"), /IRGC/);
  assert.equal(actorLost("КСИР атаковал две американские базы в Бахрейне", "IRGC attacked two US bases in Bahrain"), "");
  assert.match(actorLost("ГУР подтвердило удары по порту «Темрюк»", "GRU confirms strikes on Temryuk port"), /ГУР/);
  assert.equal(actorLost("ГУР подтвердило удары по порту «Темрюк»", "Ukraine's military intelligence (HUR) confirms strikes on Temryuk port"), "");
  assert.match(actorLost("В Совфеде назвали условия участия Европы в переговорах", "Soviet Union named the conditions of Europe's participation"), /Federation Council/);
  assert.match(actorLost("Лавров: линия РФ на переговорах будет выстроена так, чтобы достичь целей СВО", "Lavrov: Russia's line will be designed to achieve the goals of CSTO"), /СВО/);
  // Macedonian СВР is a police sector, not Russia's SVR: not listed
  assert.equal(actorLost("СВР Битола: Уапсено лицето", "Bitola Police: Person Arrested"), "");
});
t("Arabic: Sudan's former prime minister Hamdok written as 'Hamad' (Radio Dabanga, 19 Dec 2026)", () => {
  assert.match(actorLost("حمدوك يعلن المجاعة ويطلب العون الدولي لإنقاذ الأرواح", "Hamad declares famine and calls for international aid to save lives"), /Hamdok/);
  assert.equal(actorLost("حمدوك يعلن المجاعة ويطلب العون الدولي لإنقاذ الأرواح", "Hamdok declares famine and calls for international aid to save lives"), "");
});
t("Arabic: the Houthis' own strike written as Saudi Arabia's, drones as vehicles, the RSF as 'quick support'", () => {
  assert.match(actorLost("الحوثيون يعلنون استهداف الرياض ولحج بصواريخ باليستية", "Saudi Arabia launches ballistic missiles at Yemen"), /Houthis/);
  assert.equal(actorLost("الحوثيون يعلنون استهداف الرياض ولحج بصواريخ باليستية", "Houthis say they targeted Riyadh and Lahj with ballistic missiles"), "");
  assert.match(actorLost("لبنان: قصف إسرائيلي يستهدف 5 بلدات ومسيّرات تحلّق فوق بيروت", "Lebanon: Israeli shelling targets 5 towns and vehicles flying over Beirut"), /drone/);
  assert.match(actorLost("تصعيد عسكري في النيل الأزرق واتهامات للدعم السريع بارتكاب مجازر", "Military escalation in Blue Nile and accusations of quick support for massacres"), /RSF/);
  // the prefixes: للحوثيين, والحرس
  assert.match(actorLost("حصيلة قاسية للحوثيين في يومين", "357 soldiers killed in two days of Yemeni rebellion"), /Houthis/);
  // فتح alone is "open": only حركة فتح is Fatah; الداخلية alone can be "domestic"
  assert.equal(actorLost("يطالبون بفتح تحقيق", "demand an investigation be opened"), "");
  assert.equal(actorLost("شرف: السياحة الداخلية أولوية حكومية", "Honor: Domestic tourism a government priority"), "");
});
t("Korean: the People Power Party as the KMT or 'Nationalist Party', the NIS as the CIA or NSA", () => {
  assert.match(actorLost("국힘 차기 원내대표, 당권 경쟁 '최대 변수'로", "The next KMT leader, the party power competition"), /People Power/);
  assert.match(actorLost("한동훈 \"국힘 윤리위원, '조작 징계' 양심선언\"", "Han Dong-hyun \"Nationalist Party Ethics Committee\""), /People Power/);
  assert.match(actorLost("조태용 전 국정원장, 징역 2년6개월 확정", "Former CIA Director Cho Tae-young Sentenced to 2 Years and 6 Months"), /NIS/);
  assert.equal(actorLost("조태용 전 국정원장, 징역 2년6개월 확정", "Former NIS chief Cho Tae-young's 2.5-year sentence upheld"), "");
  // Latin "NATO" in another language's headline is not Korean 나토
  assert.equal(actorLost("Kušners: Tramps pieļauj Ukrainai NATO piektajam pantam līdzīgas garantijas", "Kushner: Trump allows Ukraine Article Five-like guarantees"), "");
});
t("Chinese: the Taiwan Affairs Office as a Taiwan bureau, the China Coast Guard as police; 美國安局 is the U.S. NSA", () => {
  assert.match(actorLost("國台辦稱跨國鎮壓是謊言 梁文傑：經不起檢驗", "The National Taiwan Bureau of Investigation says the transnational repression is a lie."), /Taiwan Affairs Office/);
  assert.match(actorLost("獨家》澎湖艦驅離中國海警船", "Penghu ship driven from Chinese police boat"), /China Coast Guard/);
  assert.equal(actorLost("中國海警越界巡查", "China Coast Guard crosses the line to patrol"), "");
  assert.equal(actorLost("美國安局最高機密網路突故障", "Top Secret Network Failure at the US agency"), "", "美 + 國安局 is not Taiwan's NSB");
  // 共軍 (the PLA, as Taiwan's press writes it), real lines from 20 Nov-14 Dec 2026
  assert.match(actorLost("年給500美元誘民眾裝中國北斗衛星定位站恐助共軍犯台！ 全台已布建47站", "The Chinese government has given people $500 a year to install China's Beidou satellite positioning station, which is used by the Communist Party of Taiwan."), /共軍/);
  assert.match(actorLost("國安官員：共軍百艦部署第一島鏈", "National Security Officer: 100 Korean Navy Ships Deployed in First Island Chain"), /共軍/);
  assert.match(actorLost("共軍反腐持續 選人用人要求對黨忠誠", "The Communist Party continues to fight corruption"), /共軍/);
  assert.equal(actorLost("共軍又「聯合戰備警巡」", "PLA conducts another joint combat readiness patrol"), "");
  assert.equal(actorLost("共軍反腐持續", "Chinese military keeps up its anti-corruption drive"), "");
  assert.equal(actorLost("國防部：未見中共軍演徵候", "Ministry of Defence: no signs of a CCP exercise"), "", "中共軍演 is the CCP's exercise, not 共軍");
  assert.equal(protectActors("恐助共軍犯台"), "恐助 PLA 犯台");
  assert.equal(protectActors("未見中共軍演徵候"), "未見中共軍演徵候");
});
t("Thai: party and agency names lost; ตร.ม. (square meters) is not the police", () => {
  assert.match(actorLost("ประชาธิปัตย์ เรียกร้อง นายกฯ สั่งการเอง", "Democracy calls for prime minister to take command"), /Democrat Party/);
  assert.match(actorLost("\"เพื่อไทย” แจงปมรับบริจาคช่วยน้ำท่วม", "\"For Thai\" explains the donations"), /Pheu Thai/);
  assert.equal(actorLost("บ้าน 50 ตร.ม. ราคา 2 ล้าน", "A 50 sq m house for 2 million"), "");
  assert.equal(actorLost("สส.สหรัฐฯ คว่ำญัตติถอดถอน", "U.S. Congress overturns impeachment"), "", "สส. of the United States is Congress");
});
t("mtSuspect rejects a lost actor; the model is given the name in English", () => {
  assert.match(mtSuspect("국힘 차기 원내대표, 당권 경쟁 '최대 변수'로", "The next KMT leader, the party power competition", now), /actor People Power/);
  assert.equal(protectActors("국힘 우재준 \"ARS 투표 차단 가능성\""), "People Power Party 우재준 \"ARS 투표 차단 가능성\"");
  assert.equal(protectActors("КСИР заявил"), "IRGC заявил");
  assert.equal(protectActors("國台辦稱"), "Taiwan Affairs Office 稱");
  assert.equal(protectActors("ปชป. เคาะ มติ"), "Democrat Party เคาะ มติ");
  assert.equal(protectActors("บ้าน 50 ตร.ม."), "บ้าน 50 ตร.ม.", "police (ตร.) is guarded, not rewritten");
  assert.equal(prepareForModel("КСИР заявил", "ru"), "IRGC заявил");
  assert.equal(protectActors("حزب الله"), "حزب الله", "Arabic is guarded, not rewritten (its prefixes)");
});
t("Bengali, Greek, Spanish, Portuguese, Vietnamese (11 Dec additions)", () => {
  assert.match(actorLost("ডিসেম্বর সামনে রেখে নেত্রকোনার সীমান্তে বিজিবির বাড়তি সতর্কতা", "BSF alerts Nethrakona border ahead of December"), /BGB/, "India's BSF for Bangladesh's BGB");
  assert.equal(actorLost("ডিসেম্বর সামনে রেখে নেত্রকোনার সীমান্তে বিজিবির বাড়তি সতর্কতা", "BGB on extra alert at the Netrokona border ahead of December"), "");
  assert.match(actorLost("বেনাপোলে নিষিদ্ধ আ.লীগ-ছাত্রলীগের ৪ নেতা গ্রেফতার", "Four leaders of banned A. League-Shutrali arrested in Benapol"), /Chhatra League/);
  assert.equal(actorLost("পালিয়ে থাকা আ.লীগ নেতার রক্তাক্ত লাশ মিললো পুকুরে", "A. League leader found dead in a pond"), "");
  assert.match(actorLost("Καρέ καρέ η έφοδος της ΕΛ.ΑΣ. σε 12 σπίτια", "The ELA raid on 12 houses"), /Hellenic Police/);
  assert.match(actorLost("Paraguay incluye al Tren de Aragua, el ELN y la Mara Salvatrucha en lista de terroristas", "Paraguay Includes the Aragua Train, ELN and Mara Salvatrucha on Terrorist List"), /Tren de Aragua/);
  assert.match(actorLost("PCC usou sistema clandestino de câmeras, diz MP; Primeiro Comando da Capital", "CCP used clandestine camera system"), /PCC/);
  assert.equal(actorLost("Tres gobernadores en menos de una semana: PCC también cambia a dirigente en Guantánamo", "Three Governors: Cuba's Communist Party also changes leader in Guantánamo"), "", "a bare PCC is also Cuba's party");
  assert.equal(actorLost("Phương Mỹ Chi và cuộc gặp gỡ", "Phuong My Chi and the meeting"), "", "Mỹ in a name is not the United States");
  assert.equal(actorLost("Quốc hội Israel xúc tiến cuộc điều tra", "The Israeli Knesset pushes for an investigation"), "");
  assert.equal(actorLost("ΗΠΑ: Καταιγίδα πλημμύρισε τους δρόμους του Λος Άντζελες", "Storm flooded streets of Los Angeles"), "", "a dropped place label is not a changed actor");
});
t("the Hausa are not the Houthis (Sudan SITREP, 22 Dec 2026)", () => {
  const o = "سقوط قتلى واصابات في اشتباكات قبلية بين الهوسا ومكونات محلية في مدينة الروصيرص";
  assert.match(actorLost(o, "Deaths and injuries in tribal clashes between Houthis and local components in the city of Rusayris"), /Hausa/);
  assert.equal(actorLost(o, "Deaths and injuries in tribal clashes between Hausa and local groups in Roseires"), "");
});
t("«الحشد» in quotation marks is Iraq's PMF; without them it is also the crowd (Iran war SITREP, 24 Dec 2026)", () => {
  const o = "العراق: استهداف أميركي لقيادي في «الحشد» وإيرانيين";
  assert.match(actorLost(o, "Iraq: American Targets Al-Qaeda Leader and Iranians"), /PMF/);
  assert.equal(actorLost(o, "Iraq: US strike targets a PMF commander and Iranians"), "");
  assert.equal(actorLost("قوة الحشد لتأمين استقبال شعبي", "The force of the crowd to secure a popular reception"), "");
});
console.log(ok + " passed");
// actors a translation ADDS ("Iran says it fired" for "tankers hit by projectiles") and denuncia read as "denies": run here so
// the required-lines job runs them without a workflow change (the merge bot cannot merge workflow edits)
await import("./mt_actor_added.test.mjs");
