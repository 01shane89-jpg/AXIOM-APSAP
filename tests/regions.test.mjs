// Regions and security ties (tools/regions.txt, tools/build_regions.mjs, assets/osap-regions.js) and an alert over several
// countries on the push side (tools/push_lib.mjs). Run from the repo root: node --test tests/regions.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { build, countries, parse } from "../tools/build_regions.mjs";
import { validate, countriesOf, joinCountries, MAX_COUNTRIES } from "../tools/push_lib.mjs";
const REG = createRequire(import.meta.url)("../assets/osap-regions.js");
const file = fs.readFileSync("data/basemap/regions.js", "utf8"), L = JSON.parse(file.slice(file.indexOf("=") + 1).trim().replace(/;$/, ""));
const ids = (a) => a.map((t) => t.cc);

test("the published list is the one tools/regions.txt makes", () => assert.equal(file, build(), "run node tools/build_regions.mjs"));

test("every country in the menu has one region, and no suggestion names the country itself or one twice", () => {
  for (const c in countries()) {
    const s = REG.of(c, L), t = ids(s.ties);
    assert.ok(s.region, c);
    assert.ok(![...s.members, ...t, ...s.borders].includes(c), c);
    assert.equal(new Set(t).size, t.length, c);
    assert.ok(!s.borders.some((b) => t.includes(b)), c);
    const region = new Set([c, ...s.members]), ties = new Set([c, ...t, ...(s.bordersOn ? s.borders : [])]);
    assert.ok(region.size <= REG.MAX && ties.size <= REG.MAX, c + ": one tick fits in one alert");
  }
});

test("a country in two regions, an unknown one, a missing one and a tie without a source are refused", () => {
  const known = { aa: "", bb: "", cc: "" };
  const ok = "checked | 2026-01-01\nregion | One | aa bb\nregion | Two | cc\nwar | aa | bb | Reason | https://x.org/a\n";
  assert.equal(parse(ok, known).ties.length, 1);
  assert.throws(() => parse(ok.replace("Two | cc", "Two | cc aa"), known), /already in One/);
  assert.throws(() => parse(ok.replace("aa bb", "aa zz"), known), /unknown country zz[\s\S]*bb is in no region/);
  assert.throws(() => parse(ok.replace("https://x.org/a", ""), known), /not a tie/);
});

test("the stronger reason is the one shown, and land neighbors are ticked only where few ties are stated", () => {
  const T = { checked: "2026-01-01", regions: { One: ["aa", "bb", "cc"] }, borders: { aa: "bb dd" },
    ties: [["sea", "aa", "bb", "A strait", "https://x.org/1"], ["war", "aa", "bb", "A war", "https://x.org/2"], ["treaty", "aa", "cc ee", "A treaty", "https://x.org/3"]] };
  const s = REG.of("aa", T);
  assert.deepEqual(s.ties.map((t) => [t.cc, t.why]), [["bb", "A war"], ["cc", "A treaty"], ["ee", "A treaty"]]);
  assert.deepEqual([s.borders, s.bordersOn], [["dd"], false]);
  assert.equal(REG.of("bb", T).bordersOn, true);
});

const W = { id: "wregion", topic: "osap-0123456789abcdef01", cc: "jp", name: "Test" };
test("the push list takes the other countries, and refuses unknown ones and too many", () => {
  assert.equal(MAX_COUNTRIES, REG.MAX);
  assert.deepEqual(countriesOf(validate({ ...W, also: ["kr", "jp", "kr", "ph"] }).watch), ["jp", "kr", "ph"]);
  assert.ok(!("also" in validate(W).watch), "a one-country watch is kept as it was");
  assert.match(validate({ ...W, also: ["kr", "zzz"] }).error, /other countries/);
  assert.match(validate({ ...W, also: "kr" }).error, /other countries/);
  assert.match(validate({ ...W, also: Object.keys(countries()).filter((c) => c !== "jp").slice(0, 20) }).error, /up to 20/);
});

test("a story filed under two countries is kept once, under the first; two reports of one country both stay", () => {
  const m = (k, sk, th) => ({ k, sk, th });
  const out = joinCountries({ cc: "jp", also: ["kr", "ph"] }, { kr: [m("k1", "u1", ""), m("k2", "", "h2")], jp: [m("j1", "u1", ""), m("j2", "u1", "")], ph: [m("p1", "u9", "h2"), m("p2", "", "")] });
  assert.deepEqual(out.map((x) => x.cc + ":" + x.k), ["jp:j1", "jp:j2", "kr:k2", "ph:p2"]);
});
