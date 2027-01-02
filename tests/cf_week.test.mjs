// A war tab keeps its readable reports (tools/conflict_lib.mjs capReports): posts held only as a link never push one out.
//   node tests/cf_week.test.mjs
import { readFileSync } from "node:fs";
import { capReports } from "../tools/conflict_lib.mjs";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const row = (n, notext) => ({ n, ...(notext ? { notext: 1 } : {}) });
// newest first, three posts for each readable report
const mixed = Array.from({ length: 400 }, (_, n) => row(n, n % 4 !== 0)), out = capReports(mixed, 90);
ok(out.filter((i) => !i.notext).length === 90, "the cap counts readable reports only");
ok(out.filter((i) => i.notext).length === 30, "link-only posts are kept beside them, a third as many");
ok(out.every((i, k) => !k || i.n > out[k - 1].n) && out[0].n === 0 && out.find((i) => i.notext).n === 1, "the newest of each are kept, in order");
ok(capReports(mixed.filter((i) => !i.notext), 90).length === 90 && capReports([], 90).length === 0, "a tab without such posts is capped as before");
ok(/capReports\(\[\.\.\.byLink\.values\(\)\]/.test(readFileSync("tools/refresh_conflicts.mjs", "utf8")), "the refresh uses it");
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
