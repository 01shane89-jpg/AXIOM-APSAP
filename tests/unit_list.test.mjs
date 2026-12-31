// tests/unit.txt and its runner (tools/run_unit_list.mjs). Run from the repo root: node tests/unit_list.test.mjs
import { readFileSync } from "node:fs";
import { readList } from "../tools/run_unit_list.mjs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const yes = () => true;
ok(readList(readFileSync("tests/unit.txt", "utf8")).bad.length === 0, "the real list: every file is there, none twice");
ok(readList("# note\ntests/a.test.mjs\n\n", yes).list.length === 1, "notes and empty lines are skipped");
ok(readList("# only a note", yes).bad.length === 1, "an empty list is an error, never a quiet pass");
ok(readList("tests/a.test.mjs", () => false).bad.length === 1, "a missing file is an error");
ok(readList("tests/a.test.mjs\ntests/a.test.mjs", yes).bad.length === 1, "the same test twice is an error");
ok(readList("tools/seal_owner.mjs", yes).bad.length === 1, "only unit tests may be listed");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
