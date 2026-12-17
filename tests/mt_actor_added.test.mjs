// Actors a translation adds, and a denunciation turned into a denial (tools/mt_actor_added.mjs; Claim Trail issue 1, 13 Dec 2026).
// The positive cases are the stored OSAP rows from the Strait of Hormuz trail; the negative cases are stored rows that name the
// actor in the original in another language's form and must keep their English.
import assert from "node:assert/strict";
import { actorAdded, stanceFlipped, ACTOR_ADDED_NAMES } from "../tools/mt_actor_added.mjs";
import { mtSuspect, heldWhy, dropSuspectMt } from "../tools/mt_guard.mjs";

let n = 0;
const test = (name, fn) => { fn(); n++; console.log("ok - " + name); };
const NOW = Date.parse("2026-12-13T00:00:00Z");

// [original, OSAP's English, the actor it added]
const ADDED = [
  ["Două petroliere, lovite de proiectile în Strâmtoarea Ormuz", "Iran says it fired missiles at two oil tankers in the Strait of Hormuz", "Iran"],
  ["LIVE MIDDEN-OOSTEN. Opnieuw tankers geraakt door projectielen in Straat van Hormuz", "Iran says it fired missiles at oil tankers in Strait of Hormuz", "Iran"],
  ["Hormuzo sąsiauryje atakuoti du tanklaiviai, praneša jūrų agentūra", "Iran says two oil tankers attacked in Strait of Hormuz", "Iran"],
  ["V Hormuzském průlivu hoří další tanker, zasáhl ho neznámý projektil", "Iran says it fired a missile at tanker in Strait of Hormuz", "Iran"],
  ["Aknára futott egy tartályhajó a lezárt övezetben a Hormuzi-szorosban", "Iran says it has mined a tanker in the Strait of Hormuz", "Iran"],
  ["Atacado un nuevo petrolero en el estrecho de Ormuz por un proyectil desconocido", "Iran attacks new tanker in Strait of Hormuz with unknown missile", "Iran"],
  // CENTCOM said friendly fire; the English gave the shoot-down to Iran
  ["سنتکام سقوط اف۱۶ آمریکایی در تنگه هرمز بر اثر «آتش خودی» را تایید کرد", "\"Iran says it has shot down US F-16 in Strait of Hormuz\".", "Iran"],
  ["미군 “호르무즈 F-16 추락은 아군 ‘표적 오인’ 때문”", "\"F-16 crashes in Hormuz, Iran says\".", "Iran"],
  // a source the original never names, added at the end
  ["V Hormuzskom prielive zaútočili na dva tankery, zasiahli ich neznáme projektily", "Iran attacks two oil tankers in Strait of Hormuz, says US", "Iran"],
  ["Krieg in der Ukraine: Krim-Brücke nach Angriff teilweise eingestürzt", "Crimea bridge collapses after attack, says Russian military", "Russia"],
  ["Sila od koje svima klecaju noge pokrenula nosač aviona; Ispaljena interkontinentalna balistička raketa FOTO", "North Korea launches intercontinental ballistic missile, says US Navy", "United States"],
  ["أمن البيضاء يوقف متورطين في الشغب", "The White House says it will investigate the incident.", "United States"],
  ["Menlu RI Tegaskan Keamanan Tak Boleh Jadi Alasan Tunda Kemerdekaan Palestina", "Chinese Foreign Minister Says Security Cannot Be the Reason for Suspending Palestinian Independence", "China"],
];

// [original that names the actor its own way, English]
const KEPT = [
  ["Irán anuncia que dos petroleros chocaron contra minas en Ormuz", "Iran says two oil tankers crashed into mines in Hormuz"],
  ["Tanker se zemním plynem v Hormuzském průlivu narazil na minu, tvrdí Íránské revoluční gardy", "Iran's Revolutionary Guard Force says oil tanker hit mine in Strait of Hormuz"],
  ["Revolučné gardy tvrdia, že dva tankery narazili v Hormuzskom prielive na míny", "Iran says two oil tankers hit mines in Strait of Hormuz"],
  ["Δύο πετρελαιοφόρα προσέκρουσαν σε νάρκες στα Στενά του Ορμούζ, ανακοίνωσαν οι Φρουροί της Επανάστασης", "Iran's Revolutionary Guard Force says two oil tankers hit mines in Strait of Hormuz"],
  ["Liveblog Nahost: Revolutionsgarden melden Angriff auf US-Stützpunkt in Bahrain", "Middle East: Revolutionary Guards Report Attack on US Base in Bahrain"],
  ["КСИР сообщил об уничтожении 59-го американского беспилотника MQ-9", "IRGC Reports Destruction of 59th US MQ-9 Drone"],
  ["Bahrein atingido por ataque. Teerão diz ser resposta a manobras dos EUA", "Bahrain hit by attack, Tehran says it is response to US maneuvers"],
  ["L'Iran attacca una base americana in Bahrein. I pasdaran: \"Affondata una superpetroliera a Hormuz\"", "Iran attacks US base in Bahrain, Pasdaran: \"Supertanker sunk in Hormuz\""],
  ["Hormuzo sąsiauryje – nauji incidentai: Iranas praneša apie tris užsiliepsnojusius tanklaivius", "Iran says three oil tankers caught on fire in Strait of Hormuz"],
  ["អ៊ី​រ៉ង់ ចោទ ​អាមេរិក​ពីបទ​ឈ្លានពាន", "Iran Accuses US of Aggression"],
  ["Vita huset meddelar: Middag med Xi under G20", "White House announces: Dinner with Xi during G20"],
  ["ΗΠΑ: Θα ενταθεί η οικονομική πίεση στο Ιράν, προαναγγέλλει το Στέιτ Ντιπάρτμεντ", "US: Economic pressure on Iran will intensify, State Department predicts"],
  ["SAD odbija UN-ove provjere ljudskih prava", "US Rejects UN Human Rights Audit"],
  ["Kremelj: Evropa za pogajalsko mizo ne prinaša dodane vrednosti", "Kremlin: Europe at the negotiating table does not bring added value"],
  ["[속보] 합참 \"북, 동해상으로 단거리 탄도미사일 발사\"", "[Update] Joint Chiefs of Staff: \"North Korea launches short-range ballistic missile in the East Sea\""],
  ["ウクライナに「報復する」 クリミア橋攻撃、ロ大統領", "Russia's President Says Ukraine Will \"Retribute\" for Crimean Bridge Attack"],
  // the English names the actor without making it speak or act: left alone
  ["Două petroliere, lovite de proiectile în Strâmtoarea Ormuz", "Two oil tankers hit by projectiles in the Strait of Hormuz near Iran"],
  ["Două petroliere, lovite de proiectile în Strâmtoarea Ormuz", "Two tankers hit off Iran's coast"],
  ["Sancțiuni noi", "Iran hit by new sanctions"],
  ["Ataque contra un petrolero", "Tanker attacked by Iran, say officials"],
];

test("an actor the original does not name, made to speak or act, is caught", () => {
  for (const [o, en, who] of ADDED) assert.equal(actorAdded(o, en), who, en);
});

test("an original that names the actor in its own words passes, and a mention that is not an attribution passes", () => {
  for (const [o, en] of KEPT) assert.equal(actorAdded(o, en), "", en);
});

test("\"US\" needs capitals; a broken character in the original is not judged", () => {
  assert.equal(actorAdded("Two tankers hit", "Tell us what happened, they say"), "");
  assert.equal(actorAdded("Ir� ataca navios e drones dos EUA no estreito de Hormuz", "Iran attacks U.S. ships and drones in Strait of Hormuz"), "");
});

test("denuncia, dénonce, denunța read as a denial is caught; a real denial or a faithful verb passes", () => {
  assert.equal(stanceFlipped("Irán denuncia choque de tres buques con minas en Ormuz", "Iran Denies Clash of Three Ships with Mines in Hormuz"), "Denies");
  assert.equal(stanceFlipped("Bloqueo naval de EEUU viola el derecho internacional, denuncia Irán", "US Naval Blockade Violates International Law, Iran Denies"), "Denies");
  assert.equal(stanceFlipped("Bad Bunny dénonce l’utilisation de sa musique dans une vidéo de la Maison Blanche", "Bad Bunny Denies Use of His Music in White House Video"), "Denies");
  assert.equal(stanceFlipped("Irán denuncia choque de tres buques con minas en Ormuz", "Iran reports three ships struck mines in Hormuz"), "");
  assert.equal(stanceFlipped("Irán niega y denuncia las acusaciones", "Iran denies and denounces the accusations"), "");
  assert.equal(stanceFlipped("Irán desmiente el ataque", "Iran denies the attack"), "");
});

test("the guard rejects these lines and holds them as an actor change, beside the original", () => {
  const [o, en] = ADDED[0];
  const why = mtSuspect(o, en, NOW, "ro");
  assert.match(why, /^actor Iran added/);
  assert.equal(heldWhy(why), "actor");
  const st = mtSuspect("Irán denuncia choque de tres buques con minas en Ormuz", "Iran Denies Clash of Three Ships with Mines in Hormuz", NOW, "es");
  assert.match(st, /^stance "Denies"/);
  assert.equal(heldWhy(st), "actor");
  const i = { title: o, title_en: en, lang: "ro", mt: "madlad" };
  assert.equal(dropSuspectMt(i, NOW), true);
  assert.equal(i.title_en, undefined);
  assert.deepEqual(i.mt_held, { en, why: "actor" });
});

test("the faithful Hormuz lines still pass the whole guard", () => {
  for (const [o, en] of KEPT.slice(0, 9)) assert.equal(mtSuspect(o, en, NOW), "", en);
});

test("the list covers the actors of the Hormuz trail and the main state actors", () => {
  for (const a of ["Iran", "United States", "Israel", "Russia", "Ukraine", "China", "North Korea", "the Houthis"]) assert.ok(ACTOR_ADDED_NAMES.includes(a), a);
});

console.log(`${n} tests passed`);
