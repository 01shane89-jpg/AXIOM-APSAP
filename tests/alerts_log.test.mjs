// SITREP gap 26 Dec 2026: ubilling gives its own cache time as "changed" for every region with no alert, so each read logged an "off"
// row for every region and the 1,500-row log held under two days. A region that stays off keeps its first off time and logs nothing;
// real changes are still logged.
// Usage: node tests/alerts_log.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { run } from "../tools/conflict_extras/russia-ukraine.mjs";

const conflict = JSON.parse(fs.readFileSync("tools/conflicts.json", "utf8")).conflicts.find((c) => c.id === "russia-ukraine");
const kyiv = (t) => new Date(t).toLocaleString("sv-SE", { timeZone: "Europe/Kyiv" });   // "2026-12-26 07:00:00"
const t0 = Date.now() - 6 * 36e5;
const read = async (prev, mins, states) => {
  const at = kyiv(t0 + mins * 6e4);
  const json = JSON.stringify({ cachedat: at, states: Object.fromEntries(Object.entries(states).map(([k, on]) => [k, { alertnow: !!on, changed: typeof on === "number" ? kyiv(t0 + on * 6e4) : at }])) });
  const get = async (u) => { if (/ubilling/.test(u)) return json; throw new Error("offline in test"); };
  return { alerts: (await run({ conflict, prev, get, sha256: () => "0".repeat(64), stamp: new Date().toISOString(), tgItems: () => [], readJs: () => null, errMsg: (e) => String(e.message || e) })).alerts };
};
const K = "\u041a\u0438\u0457\u0432", L = "\u041b\u044c\u0432\u0456\u0432\u0441\u044c\u043a\u0430 \u043e\u0431\u043b\u0430\u0441\u0442\u044c";   // Kyiv city, Lviv region
let s = await read({}, 0, { [K]: false, [L]: false });
const first = s.alerts.regions.find((r) => r.key === K).since;
assert.equal(s.alerts.log.length, 2, "the first read logs each region once");
for (const m of [15, 30, 45]) s = await read(s, m, { [K]: false, [L]: false });
assert.equal(s.alerts.log.length, 2, "regions that stay off add nothing");
assert.equal(s.alerts.regions.find((r) => r.key === K).since, first, "the time first seen off is kept");
s = await read(s, 60, { [K]: 50, [L]: false });        // an alert that began at minute 50
assert.deepEqual(s.alerts.log.filter((e) => e.key === K).map((e) => e.on), [true, false], "the alert is logged");
s = await read(s, 75, { [K]: 50, [L]: false });
assert.equal(s.alerts.log.length, 3, "an alert that goes on is not logged twice");
s = await read(s, 90, { [K]: false, [L]: false });
assert.deepEqual(s.alerts.log.filter((e) => e.key === K).map((e) => e.on), [false, true, false], "its end is logged once");
assert.ok(s.alerts.regions.find((r) => r.key === K).since > first, "and the region's off time moves on");
s = await read(s, 105, { [K]: false, [L]: false });
assert.equal(s.alerts.log.length, 4, "nothing more after the end");
console.log("alert log test passed");
