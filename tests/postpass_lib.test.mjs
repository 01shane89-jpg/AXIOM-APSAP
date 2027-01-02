// Postpass answers cut short are refused (tools/postpass_lib.mjs), and every query of tools/build_infra.mjs asks for its own count.
// No network. Usage: node tests/postpass_lib.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { whole, checkWhole } from "../tools/postpass_lib.mjs";

const rows = (n, total) => Array.from({ length: n }, (_, i) => ({ properties: { osm_id: i, total } }));
assert.equal(checkWhole(rows(3, 3)).length, 3);
assert.deepEqual(checkWhole([]), [], "an empty area is an answer");
assert.throws(() => checkWhole(rows(62, 2668)), /short answer: 62 of 2668/);
assert.throws(() => checkWhole(rows(5)), /short answer/, "an answer with no count cannot be trusted");
assert.match(whole("SELECT 1"), /count\(\*\) OVER \(\)/);

const src = fs.readFileSync(new URL("../tools/build_infra.mjs", import.meta.url), "utf8");
const calls = src.match(/await postpass\([^;]*/g) || [];
assert.ok(calls.length >= 2 && calls.every((c) => c.startsWith("await postpass(whole(")), "every Postpass query is wrapped: " + calls);
assert.ok(!src.includes("ST_LineInterpolatePoint"), "a line's point comes from MID, which also takes a line in several parts");
console.log("postpass answer tests passed");
