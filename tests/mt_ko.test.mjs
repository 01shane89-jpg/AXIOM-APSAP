// Korean, Chinese and Japanese amounts on the wrong scale, and Korean names romanized as another person's (tools/mt_ko.mjs, used by
// tools/mt_guard.mjs mtSuspect). The rejected lines are real MADLAD-400 output from the news index, 2026-11-21 to 23.
// Run: node tests/mt_ko.test.mjs
import assert from "node:assert/strict";
import { cjkAmounts, cjkAmountWrong, koNameWrong, cjkMonthAdded, koCountryLost, koCountryAdded, expandKoCountries } from "../tools/mt_ko.mjs";
import { mtSuspect } from "../tools/mt_guard.mjs";

const now = Date.parse("2026-11-23T09:00:00Z");
let ok = 0; const t = (name, f) => { f(); ok++; console.log("ok -", name); };

t("amounts written in 만 and 억 (萬, 億) are read at their scale", () => {
  assert.deepEqual(cjkAmounts("3억1000만원, 1千万, 55만원, 1억 원, 1.5억, 2조4098억"), [310000000, 10000000, 550000, 100000000, 150000000, 2409800000000]);
});

t("an English amount on another scale is rejected", () => {
  const o = "대통령 \"AI 부정행위 신고하면 건당 1억 원 포상\"";
  assert.equal(cjkAmountWrong(o, "President: 1 million won per case of cheating reported"), "1 million");
  assert.match(mtSuspect(o, "President: 1 million won per case of cheating reported", now, "ko"), /amount 1 million not in the original/);
  assert.equal(cjkAmountWrong(o, "President: 100 million won reward per AI cheating case"), "");
  assert.equal(cjkAmountWrong("3억 투입해 ‘55만원’ 지급한 제주 기후보험", "30 million invested in Jeju Climate Insurance"), "30 million");
  assert.equal(cjkAmountWrong("벌금 700만원", "Fined 700 million won"), "700 million");
  assert.equal(cjkAmountWrong("벌금 700만원", "Fined 7 million won"), "");
  assert.equal(cjkAmountWrong("거제시, 2027년도 당초예산안 1조 4152억 편성", "Geoje City, 2027 budget of 1 trillion 415.2 billion"), "", "a split amount is one amount");
  assert.equal(cjkAmountWrong("방한 중국인 547만명", "5.47 million Chinese visitors"), "");
  assert.equal(cjkAmountWrong("失智症基本法 條文3.5萬字", "35,000 characters of text"), "");
  assert.equal(cjkAmountWrong("1월 15일 2,000명", "2,000 people on 15 January"), "", "no 만/억 in the original: left to the number check");
});

t("a Korean name must be the original's", () => {
  const en = "Minister of Education Ju Ji-jin: \"exams will go ahead\"";
  assert.equal(koNameWrong("최교진 \"수능 연기하면 더 혼란\"", en), "Ju Ji-jin");
  assert.match(mtSuspect("최교진 \"수능 연기하면 더 혼란\"", en, now, "ko"), /name Ju Ji-jin not in the original/);
  assert.equal(koNameWrong("최교진 교육장관", "Minister of Education Su Chu-jin"), "Su Chu-jin", "a hyphenated name is judged even with an unlisted surname");
  assert.equal(koNameWrong("이 대통령 오늘 출국", "President Kim Jong Un to leave today"), "Kim Jong Un");
  assert.equal(koNameWrong("최교진 교육장관", "Education Minister Choi Kyo-jin"), "");
  assert.equal(koNameWrong("이재명 대통령", "President Lee Jae-myung"), "");
  assert.equal(koNameWrong("윤석열 전 대통령", "Former President Yoon Suk Yeol"), "");
  assert.equal(koNameWrong("김정은 위원장", "Kim Jong Un inspects"), "");
  assert.equal(koNameWrong("트럼프 대통령", "President Donald Trump"), "", "a foreign name is not judged");
  assert.equal(koNameWrong("대구 동구, 등산로", "Daegu Dong-gu, 8 trails"), "");
  assert.equal(koNameWrong("경찰, 출국 금지", "Police Ban From Exit"), "", "English words are not a name");
  assert.equal(koNameWrong("도쿄돔 10개 크기", "Tokyo Dome-size island"), "");
});

t("a day-only date does not get a month (蕃新聞 九合一 as \"September 1\", 2026-11-26)", () => {
  assert.equal(cjkMonthAdded("九合一選舉前強化國境維安 中部海巡陸海空聯手大規模掃蕩", "Joint sweep before the elections of September 1"), "September 1");
  assert.equal(cjkMonthAdded("消費減税、６日にも衆院通過", "Consumer tax cut to pass the lower house on June 6"), "June 6");
  assert.equal(cjkMonthAdded("도로공사, 28일 재난대응 안전 훈련", "28th of July, emergency response drill"), "28th of July");
  assert.equal(cjkMonthAdded("澎湖8旬翁頭部外傷", "Head injury in Penghu, 8th of June."), "8th of June");
  assert.equal(cjkMonthAdded("因應九合一選舉 立院11月23日至27日停開", "Legislature adjourns November 23 to 27 for the elections"), "", "the original gives the month");
  assert.equal(cjkMonthAdded("北, 中 6·25 참전 76주년", "North Korea marks 76 years since China joined the June 25 war"), "", "6·25 is a month and day");
  assert.equal(cjkMonthAdded("消費減税、６日にも衆院通過", "Consumer tax cut to pass the lower house on the 6th"), "");
  assert.equal(cjkMonthAdded("Le 6 juin", "On June 6"), "", "not Chinese, Japanese or Korean");
});
// 2026-12-03, Yonhap's North Korea desk (Kim Jong Un's state visit to China): real MADLAD-400 lines from the news index
t("a country named by abbreviation (방중, 방러, 북중, 북러, 미·러·우) must stay that country", () => {
  const visit = "김정은, 첫 국빈방중 마무리…사흘간 '최고 예우' 받고 귀국길(종합3보)";
  assert.equal(koCountryLost(visit, "Kim Jong Un completes first visit to the United States... receives three days of 'highest treatment' and returns home"), "China (방중)");
  assert.match(mtSuspect(visit, "Kim Jong Un completes first visit to the United States... returns home", now, "ko"), /country China \(방중\) left out/);
  assert.equal(mtSuspect(visit, "Kim Jong Un wraps up first state visit to China after three days of 'highest honours'", now, "ko"), "");
  const del = "\"김덕훈 北내각 제1부총리 등 대표단 방러…북러 밀월 유지\"(종합)";
  assert.equal(koCountryLost(del, "\"Kim Dae-hyun, First Deputy Prime Minister of North Korea Visits the United States\"."), "Russia (방러)");
  assert.equal(koCountryLost(del, "North Korean delegation led by first vice premier Kim Tok Hun visits Russia, honeymoon goes on"), "");
  const rift = "美 전문가들 \"김정은 방중, '밀착기조' 북러 균열 시사\"";
  assert.equal(koCountryLost(rift, "U.S. experts: Kim Jong-un's visit to China indicates \"close ties\" between North and South"), "Russia (북러)");
  assert.equal(koCountryLost(rift, "US experts: Kim's China visit hints at a North Korea-Russia rift"), "");
  const talks = "여야, 북중회담 평가분분…與 \"북미회담 가능성\"·野 \"北각설이\"";
  assert.equal(koCountryLost(talks, "North Korea and the United States are expected to hold a summit in June."), "China (북중)");
  assert.equal(koCountryLost("미·러·우 종전 협상 이틀 만에 종료…포로 교환만 합의", "North and South Korea end war negotiations after two days of talks"), "United States (미·러·우)");
  assert.equal(koCountryLost("中정부 관계자 \"북중 공식 정상회담 2일 개최\"", "\"North-South Summit to Be Held in Two Days\""), "China (북중)");
  // 북미회담 is North Korea-US talks, never "North American talks"
  assert.equal(koCountryLost("APEC 닷새 앞 방중 조현 \"북미회담 가능성 있다\"", "Cho Hyun, visiting China: \"There is a possibility of North American talks\""), "United States (북미)");
});

t("words that only look like a country abbreviation are left alone", () => {
  assert.equal(koCountryLost("지방중소기업 지원 확대", "Support for local small businesses expanded"), "", "지방중소 is not 방중");
  assert.equal(koCountryLost("한미약품 \"항암신약 2종, 1상서 항종양 활성\"", "Hanmi Pharm: two cancer drugs active in phase 1"), "", "한미약품 is a company");
  assert.equal(koCountryLost("K팝 그룹, 북미 투어 시작", "K-pop group starts North America tour"), "", "북미 투어 is North America");
  assert.equal(koCountryLost("울산 중·남·동구청장, 선거법 위반 혐의로 재판행", "Ulsan's Jung, Nam and Dong district heads on trial"), "", "districts");
  assert.equal(koCountryLost("[현장] \"부작용 누적\" vs \"아직 일러\"", "\"Side effects pile up\" vs \"too early\""), "", "일러 is 'too early'");
  assert.equal(koCountryLost("[미 중간선거] 민주당 하원 승리 확률 96%", "[US midterm election] Democrats' House win chance 96%"), "", "미 중간선거 is the US midterms");
  assert.equal(koCountryLost("Kim visits China", "Kim visits the US"), "", "not Korean");
});

t("a country the Korean does not name is rejected", () => {
  assert.equal(koCountryAdded("청와대, 새 유튜브 프로그램 '대통령의 Y' 런칭", "The Chinese government launches new YouTube program"), "China", "청와대 is Korea's presidential office");
  assert.equal(koCountryAdded("청해부대 작전구역, 호르무즈 650km 앞까지 확대", "China's sea force expanded its operational zone to 650 kilometres in front of Hormuz."), "China", "청해부대 is Korea's Cheonghae unit");
  assert.equal(koCountryAdded("北, 동해안에 해군기지 건설…김정은 \"해상주권과 직결\"", "North Korea to build naval base in East China Sea, Kim Jong Un says"), "China", "동해 is the East Sea");
  assert.equal(koCountryAdded("국내서 생산·판매한 전기차도 세액공제 혜택 받는다", "Electric cars produced and sold in Japan will also receive tax deductions"), "Japan", "국내 is Korea");
  assert.equal(koCountryAdded("러트닉 '친중' 의혹 증폭…가족회사가 中관련 AI기업과 거래", "Russian \"pro-China\" suspicion intensifies"), "Russia", "러트닉 is Lutnick");
  assert.equal(koCountryAdded("루마니아 주북 대사관 운영 재개", "Romanian Embassy in the United States of America"), "United States", "주북 is in North Korea");
  assert.match(mtSuspect("[인사] 대법원", "Supreme Court of the United States", now, "ko"), /country United States not in the original/);
  // the Korean names it in some form: kept
  assert.equal(koCountryAdded("美 전문가들 \"김정은 방중\"", "US experts on Kim's China visit"), "");
  assert.equal(koCountryAdded("中, 스카버러 암초 순찰", "China patrols Scarborough Shoal"), "");
  assert.equal(koCountryAdded("푸틴 \"우크라 협상 준비\"", "Putin ready for Ukraine talks, Russia says"), "");
  assert.equal(koCountryAdded("다카이치 \"한국은 중요한 이웃\"", "Japan's Takaichi: Korea is an important neighbor"), "");
  assert.equal(koCountryAdded("트럼프 \"관세 인상\"", "Trump: tariffs go up, US says"), "");
  assert.equal(koCountryAdded("러·우 종전 협상서 미·유럽 대표단 공동 성명", "US and European delegations issue joint statement at Russia-Ukraine talks"), "");
  assert.equal(koCountryAdded("기존 입장 되풀이…풀릴 기미 없는 중·일관계", "China-Japan relations show no signs of easing"), "");
  assert.equal(koCountryAdded("스페인 총리, 중남미에 규제 협력 촉구", "Spain's prime minister calls for cooperation with Latin America"), "", "Latin America is not the US");
  assert.equal(koCountryAdded("北, 동해상으로 탄도미사일 발사", "North Korea fires ballistic missile into the Sea of Japan"), "", "the East Sea's other name");
  assert.equal(koCountryAdded("\"피싱 위험하니 연락해보세요\"", "\"Phishing is dangerous, contact us\""), "", "'us' is not the US");
});

t("the model is given the abbreviations written out", () => {
  assert.equal(expandKoCountries("김정은, 첫 국빈방중 마무리…사흘간 '최고 예우'"), "김정은, 첫 중국 국빈 방문 마무리…사흘간 '최고 예우'");
  assert.equal(expandKoCountries("대표단 방러…북러 밀월 유지"), "대표단 러시아 방문…북한·러시아 밀월 유지");
  assert.equal(expandKoCountries("여야, 북중회담 평가분분"), "여야, 북한·중국 회담 평가분분");
  assert.equal(expandKoCountries("미·러·우 종전 협상"), "미국·러시아·우크라이나 종전 협상");
  assert.equal(expandKoCountries("김정은 방중했다"), "김정은 중국 방문했다");
  for (const keep of ["지방중소기업 지원", "한미약품 신약", "북미 지역 매출", "울산 중·남·동구청장", "아직 일러"]) assert.equal(expandKoCountries(keep), keep);
});
console.log(ok + " passed");
