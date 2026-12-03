// Chinese and Japanese headlines: a country named by shorthand (訪中, 米中ロ, 中日) kept, and no country the original does not name
// (tools/mt_cjk_country.mjs, used by tools/mt_guard.mjs mtSuspect). Real MADLAD-400 lines from the news index, Nov-Dec 2026.
// Run: node tests/mt_cjk_country.test.mjs
import assert from "node:assert/strict";
import { zjCountryLost, zjCountryAdded } from "../tools/mt_cjk_country.mjs";
import { mtSuspect } from "../tools/mt_guard.mjs";

const now = Date.parse("2026-12-03T15:00:00Z");
let ok = 0; const t = (name, f) => { f(); ok++; console.log("ok -", name); };

t("a country named by shorthand must stay that country", () => {
  assert.equal(zjCountryLost("国賓訪中でも金正恩氏は北朝鮮大使館に宿泊？ 身体情報の漏えい警戒", "Kim Jong-un stayed at the North Korean embassy during his visit to Japan."), "China (訪中)");
  assert.match(mtSuspect("金正恩氏訪中可能性と報道 韓国、北朝鮮動向を注視", "The possibility of Kim Jong-un's visit to South Korea and reporting on it.", now, "ja"), /country China \(訪中\) left out/);
  assert.equal(zjCountryLost("同床異夢の大国外交始動 米焦り、秩序再編加速か 初の米中ロ首脳会談", "The first US-Russian summit"), "China (米中ロ)");
  assert.equal(zjCountryLost("美中俄峰會恐成「新雅爾達密約」？ 行政院：與美方保持密切聯繫", "The US-China summit may be a new Yalta deal?"), "Russia (美中俄)");
  assert.equal(zjCountryLost("中國駐大阪總領事薛劍任期屆滿離任 「砍掉骯髒的腦袋」言論曾引爆中日外交風波", "Chinese Consul General in Osaka, Xue Jian, leaves office"), "Japan (中日)");
  assert.equal(zjCountryLost("初の米中ロ首脳会談", "First US-China-Russia summit"), "");
  assert.equal(zjCountryLost("国賓訪中でも金正恩氏は北朝鮮大使館に宿泊？", "Kim Jong Un stayed at North Korea's embassy even on his state visit to China?"), "");
});

t("shorthand that is not a country is left alone", () => {
  assert.equal(zjCountryLost("［社説］米中間選挙で共和党大敗", "[Editorial] Republicans routed in US midterms"), "", "米中間選挙 is the US midterms");
  assert.equal(zjCountryLost("小笠原欣幸：洋流外溢影響新北、基隆、台中、竹市選情", "Ogasawara: the tide spills over into New Taipei, Keelung, Taichung and Hsinchu"), "", "台中 is Taichung");
  assert.equal(zjCountryLost("中美洲4國議員訪台 林佳龍：樂見常態性對話機制", "Lawmakers from four Central American countries visit Taiwan"), "", "中美洲 is Central America");
  assert.equal(zjCountryLost("韓客來台連兩年破百萬 觀光署邀KATA踩線團走訪日月潭", "Korean visitors top a million; KATA team visits Sun Moon Lake"), "", "訪日月潭 is a visit to Sun Moon Lake");
  assert.equal(zjCountryLost("北朝鮮、朝中社が報道", "North Korea's KCNA reports"), "", "朝中社 is KCNA");
  assert.equal(zjCountryLost("黃仁勳真大膽！2次訪台", "Jensen Huang visits Taiwan a second time"), "", "Taiwan is never required");
  assert.equal(zjCountryLost("김정은 방중", "Kim visits the US"), "", "Korean is tools/mt_ko.mjs's");
});

t("a country the original does not name is rejected", () => {
  assert.equal(zjCountryAdded("高雄32歲女開車突昏厥！保齡球式撞斷燈桿+4機車", "32-year-old woman suddenly passes out while driving in Kaohsiung, China."), "China");
  assert.equal(zjCountryAdded("快訊／新莊新建案磚牆突倒塌！傳3人遭活埋", "3 people buried alive in the collapse of a new building in Sinchon, South Korea."), "South Korea");
  assert.equal(zjCountryAdded("打臉黃國昌？國防預算審查白委大遲到", "The White House's defense budget review committee is late."), "United States", "白委 are TPP legislators");
  assert.equal(zjCountryAdded("(影) 15天連炸10大煉油廠! 烏猛轟俄石油設施", "15 days of bombing ten major oil refineries! U.S. bombs Russian oil facilities"), "United States", "烏 is Ukraine");
  assert.equal(zjCountryAdded("國民黨團挺高金素梅！批檢方草率起訴", "The Nationalist Party group supports Kim Jong-un!"), "North Korea");
  assert.equal(zjCountryAdded("F-16V抵台「抗炸機庫卻要再等兩年」", "F-16V arrives in Japan, but the bomb shelter will wait another two years."), "Japan");
  assert.match(mtSuspect("「披露宴」で邦人３人逮捕 違法な国際結婚あっせん―フィリピン", "Three Chinese arrested for illegal international marriages in the Philippines", now, "ja"), /country China not in the original/);
  // named in some form: kept
  assert.equal(zjCountryAdded("宮城 山中の2人遺体", "Two bodies found in the mountains of Miyagi, Japan"), "", "Japan for a Japanese paper is context");
  assert.equal(zjCountryAdded("習近平氏、APECで演説", "China's Xi speaks at APEC"), "");
  assert.equal(zjCountryAdded("ルビオ米国務長官「キム・ジョンウン氏と会う意向」", "US Secretary of State Rubio on meeting Kim Jong Un"), "");
  assert.equal(zjCountryAdded("又有紅州翻轉成藍州！ 喬治亞選出首位非裔女性州長", "Georgia elects first African-American woman governor"), "", "African-American is not the US named");
  assert.equal(zjCountryAdded("快訊／華盛頓特區爆槍擊1死4傷", "1 dead, 4 injured in Washington DC shooting"), "");
});
console.log(ok + " passed");
