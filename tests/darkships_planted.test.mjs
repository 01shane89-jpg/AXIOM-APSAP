// Planted case for ships gone quiet (tools/darkships_planted.mjs): the live rule must flag recorded Gulf of Finland traffic with
// one ship's reports removed, and must not flag it with them kept. Run from the repo root: node tests/darkships_planted.test.mjs
import { readPlanted, runPlanted, replay, PLANTED } from "../tools/darkships_planted.mjs";
import { RULES, landMask, sweepContext } from "../tools/darkships_lib.mjs";
import { readFileSync } from "node:fs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const c = readPlanted();
ok(c.v === PLANTED && c.box === "finland" && c.target === "200000001" && c.sweeps.length >= 40, "the recorded case: " + c.sweeps.length + " five-minute sweeps in the Gulf of Finland");
const all = c.sweeps.flatMap((s) => s.rows);
ok(all.every((r) => /^2000\d{5}$/.test(r[0])) && !JSON.stringify(c).match(/"name"|imo|destination/i), "stand-in MMSIs only, no names, IMOs or destinations");
ok(/Fintraffic/.test(c.src) && /CC BY 4\.0/.test(c.src), "the source and its licence are credited in the file");
const r = runPlanted(c);
ok(r.ok && r.flagged && r.control && r.gap_h >= 3, "rules " + RULES + " flag the ship whose reports were removed, and not with them kept: " + JSON.stringify(r));
const land = landMask(JSON.parse(readFileSync("tools/darkships_landmask.json", "utf8")));
const rl = runPlanted(c, { ctxFor: (st, f, t) => sweepContext(st, f, t, land) });
ok(rl.ok && rl.grade, "with the live sweep's context (land mask) it is flagged too, graded as a proposal: " + JSON.stringify(rl));
// a rule that can no longer fire must show up: with the silence taken away (cut at the end), the proof fails
const noCut = { ...c, cut: c.sweeps[c.sweeps.length - 1].t + 3600 };
ok(!runPlanted(noCut).ok, "no planted silence -> no flag -> proof fails (the job would go red)");
ok(!replay(c, { keep: true }).quiet.some((q) => q.mmsi === c.target), "control replay: the target heard throughout is never quiet");
let threw = false; try { runPlanted({ ...c, box: "nowhere" }); } catch (e) { threw = /not a chokepoint box/.test(e.message); }
ok(threw, "a case for a box that no longer exists fails loudly");
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
