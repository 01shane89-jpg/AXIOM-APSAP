// Held translations (11 Dec 2026, Shane's brief rule): a translation that gives an actor to someone else, or names another
// country, is held: never the headline, kept only to show under the original, cleared by a clean translation.
import assert from "node:assert/strict";
import { heldWhy, heldLine, dropSuspectMt, mtSuspect } from "../tools/mt_guard.mjs";
import { translateAll, seed, MT_TOOL } from "../tools/translate.mjs";

let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log("ok - " + name); };
const NOW = Date.parse("2026-12-11T00:00:00Z");
const VSU = "ВСУ нанесли удар по Херсону", VSU_US = "U.S. Armed Forces strike Kherson";

await test("heldWhy: actor and country reasons are held, numbers, dates and hedges are not", () => {
  assert.equal(heldWhy("actor IRGC (КСИР) not kept"), "actor");
  assert.equal(heldWhy("name 김정은 not in the original"), "actor");
  assert.equal(heldWhy("term Ukrainian Armed Forces (ВСУ) not kept"), "actor");
  assert.equal(heldWhy("term Ukrainian Armed Forces (ВСУ), not the United States not kept"), "actor");
  assert.equal(heldWhy("country United States not in the original"), "country");
  assert.equal(heldWhy("country China left out"), "country");
  assert.equal(heldWhy("term air defense identification zone not kept"), "");
  assert.equal(heldWhy("number 12 not in the original"), "");
  assert.equal(heldWhy("year 2015 not in the original"), "");
  assert.equal(heldWhy(""), "");
  assert.equal(heldLine("x".repeat(500), "country X not in the original").en.length, 300);
  assert.equal(heldLine("", "country X not in the original"), null);
  assert.equal(heldLine("Some text", "loop"), null);
});

await test("the guard rejects the ВСУ line as an actor change", () => {
  assert.match(mtSuspect(VSU, VSU_US, NOW, "ru"), /^term Ukrainian Armed Forces/);
});

await test("dropSuspectMt keeps an actor-changed headline as mt_held, never as title_en", () => {
  const i = { title: VSU, title_en: VSU_US, lang: "ru", mt: MT_TOOL };
  assert.equal(dropSuspectMt(i, NOW), true);
  assert.equal(i.title_en, undefined);
  assert.equal(i.mt, "untranslated");
  assert.deepEqual(i.mt_held, { en: VSU_US, why: "actor" });
});

await test("a headline dropped for a number is not held", () => {
  const i = { title: "Взрыв в Киеве", title_en: "Explosion in Kyiv in 2015", lang: "ru", mt: MT_TOOL };
  assert.match(mtSuspect(i.title, i.title_en, NOW, "ru"), /^year/);
  dropSuspectMt(i, NOW);
  assert.equal(i.title_en, undefined);
  assert.equal(i.mt_held, undefined);
});

await test("a clean English headline clears an earlier hold", () => {
  const i = { title: VSU, title_en: "Ukrainian Armed Forces strike Kherson", lang: "ru", mt: MT_TOOL, mt_held: { en: VSU_US, why: "actor" } };
  assert.equal(dropSuspectMt(i, NOW), false);
  assert.equal(i.mt_held, undefined);
  const e = { title: "Ukraine strikes", title_en: "Ukraine strikes", lang: "ru", mt: MT_TOOL, mt_held: { en: "x", why: "actor" } };
  dropSuspectMt(e, NOW);
  assert.equal(e.mt_held, undefined, "already English: shown as written, nothing held");
});

await test("translateAll returns the held line with no English, so callers never show it as the headline", async () => {
  const text = VSU + " и Николаеву";
  seed([{ text, lang: "ru", en: VSU_US + " and Mykolaiv", tool: MT_TOOL }]);
  const [r] = await translateAll([{ text, lang: "ru" }], { model: false, verify: false });
  assert.equal(r.en, null);
  assert.deepEqual(r.held, { en: VSU_US + " and Mykolaiv", why: "actor" });
  const [ok] = await translateAll([{ text: "Hello world, this is English text", lang: "en" }], { model: false, verify: false });
  assert.equal(ok.held, undefined);
});

console.log(n + " passed");
