// Count-jump alerts (tools/count_jump_lib.mjs, COUNT_SERIES in tools/news_adapters.mjs). Run: node tests/count_jump.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { judge, jumpFor, jumpLine, countOf, readDays, MIN_DAYS } from "../tools/count_jump_lib.mjs";
import { ADAPTERS, COUNT_SERIES } from "../tools/news_adapters.mjs";

let ok = 0; const t = (name, f) => { f(); ok++; console.log("ok -", name); };
const S = COUNT_SERIES.find((s) => s.id === "mnd-pla"), URL0 = "https://www.mnd.gov.tw/en/News/PLAAct/88549";
const fx = JSON.parse(fs.readFileSync("tests/fixtures/count_jump_days.json", "utf8")).days, REAL = {};
fx.forEach(([d, aircraft, ships]) => { REAL[d] = { aircraft, ships }; });
const day = (i) => new Date(Date.UTC(2026, 5, 1) + i * 864e5).toISOString().slice(0, 10);
const flat = (n, v) => Object.fromEntries(Array.from({ length: n }, (_, i) => [day(i), v]));

t("the series reads back exactly what the page reader writes, singular ships and balloons included", () => {
  for (const [a, s, tail] of [[23, 6, "5 official ships"], [1, 1, "1 official ship"], [0, 5, "1 official ship"]]) {
    const r = ADAPTERS["mnd-pla"](`<p>PLA activities: ${a} sorties of PLA aircraft, ${s} PLAN ${s === 1 ? "ship" : "ships"} and ${tail} operating around were detected up until 6 a.m. today. ${a > 2 ? a - 2 + " out of " + a + " sorties crossed the median line." : ""}</p> Keywords`);
    assert.deepEqual(S.read(r.title), { aircraft: a, ships: s }, r.title);
  }
});
t("only the ministry's own page counts: another outlet quoting the numbers does not", () => {
  const title = "Taiwan MND: 40 PLA aircraft, 6 PLAN ships, 5 official ships detected around Taiwan";
  assert.ok(countOf(S, title, URL0, "2026-12-24T00:00"));
  assert.equal(countOf(S, title, "https://news.example/PLAAct/1", "2026-12-24T00:00"), null);
  assert.equal(countOf(S, "PLA activities in the waters and airspace around Taiwan", URL0, "2026-12-24T00:00"), null);
  assert.equal(countOf(S, title, URL0, ""), null);
});
t("a planted jump fires, for each number on its own", () => {
  const past = flat(28, { aircraft: 4, ships: 7 });
  assert.deepEqual(judge(S, day(28), { aircraft: 40, ships: 7 }, past).jumps.map((j) => [j.key, j.n, j.normal]), [["aircraft", 40, 4]]);
  assert.deepEqual(judge(S, day(28), { aircraft: 4, ships: 14 }, past).jumps.map((j) => j.key), ["ships"]);
});
t("a small rise on a low normal, and a modest rise on a high one, stay silent", () => {
  assert.equal(judge(S, day(28), { aircraft: 12, ships: 5 }, flat(28, { aircraft: 0, ships: 5 })).jumps.length, 0);
  assert.equal(judge(S, day(28), { aircraft: 45, ships: 10 }, flat(28, { aircraft: 25, ships: 7 })).jumps.length, 0);
});
t("too few days on record: not judged, and said so; days older than 28, or later, do not count", () => {
  const few = judge(S, day(MIN_DAYS - 1), { aircraft: 90, ships: 30 }, flat(MIN_DAYS - 1, { aircraft: 1, ships: 1 }));
  assert.deepEqual([few.judged, few.jumps.length], [false, 0]);
  assert.equal(judge(S, day(60), { aircraft: 90, ships: 30 }, flat(28, { aircraft: 1, ships: 1 })).judged, false);
  assert.equal(judge(S, day(0), { aircraft: 90, ships: 30 }, flat(28, { aircraft: 1, ships: 1 })).judged, false);
});
t("87 real days: the jump days, and a quiet stretch with none", () => {
  const hit = [], judged = [];
  for (const d of Object.keys(REAL)) { const r = judge(S, d, REAL[d], REAL); if (r.judged) judged.push(d); if (r.jumps.length) hit.push(d.slice(5)); }
  assert.equal(judged.length, 77);
  assert.deepEqual(hit, ["10-10", "10-21", "11-01", "11-03", "11-04", "11-13", "11-22", "11-23", "11-28", "12-05", "12-24"]);
  assert.equal(hit.filter((d) => d >= "12-06" && d <= "12-23").length, 0);
});
t("the newest matching count of the watch's country is judged; no daily count, no answer", () => {
  const m = (n, d, u = URL0) => ({ k: d, gk: d, rt: `Taiwan MND: ${n} PLA aircraft, 5 PLAN ships, 1 official ship detected around Taiwan`, url: u, ts: d + "T00:00" });
  const past = () => flat(28, { aircraft: 3, ships: 5 });
  assert.equal(jumpFor("tw", [m(60, day(27)), m(2, day(28))], past).jumps.length, 0);
  const j = jumpFor("tw", [m(2, day(27)), m(60, day(28))], past);
  assert.equal(jumpLine(j), "Well above recent normal: 60 aircraft (usually about 3).");
  assert.equal(jumpFor("jp", [m(60, day(28))], past), null);
  assert.equal(jumpFor("tw", [{ rt: "Something else", url: "https://a.test/", ts: day(28) }], past), null);
});
t("the earlier days come from the news index; a missing or broken file is a missing day, never a 0", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cj-"));
  const row = (d, n) => ["tw", d + "T00:00", `Taiwan MND: ${n} PLA aircraft, 5 PLAN ships, 1 official ship detected around Taiwan`, "", "x", URL0, "", "g", "", ""];
  const put = (d, rows) => fs.writeFileSync(path.join(dir, d + ".js"), `window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY["${d}"]=${JSON.stringify(rows)};\n`);
  put(day(27), [["us", day(27), "A headline with ]=[ in it", "", "x", "https://a.test/", "", "", "", ""], row(day(27), 7)]);
  put(day(26), []); fs.writeFileSync(path.join(dir, day(25) + ".js"), "broken");
  put(day(28), [row(day(28), 99)]);
  assert.deepEqual(readDays(S, day(28), dir), { [day(27)]: { aircraft: 7, ships: 5 } });
  fs.rmSync(dir, { recursive: true, force: true });
});
console.log(`\n${ok} passed`);
