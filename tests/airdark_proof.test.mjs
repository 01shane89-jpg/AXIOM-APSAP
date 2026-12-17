// Planted case replay for aircraft gone quiet (tools/airdark_proof.mjs). A made-up flight (not the sealed recorded one, which
// stays owner-only) proves the replay fires through the live rule, stays silent when the flight is heard throughout, and
// marks the job red when the case cannot be read.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as proof from "../tools/airdark_proof.mjs";
import * as airdark from "../tools/airdark_lib.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// one flight east over the Ukraine box at 450 kt and 35,000 ft, heard every 5 min for 30 min; neighbours heard all along
const T0 = 1797240000, LAT = 48.6, LO0 = 29.0, KT = 450;
const at = (min) => airdark.dest(LAT, LO0, 90, (KT * min) / 60);
const row = (hex, cs, la, lo, alt, gs, trk, t) => [hex, cs, null, "A320", null, la, lo, alt, gs, trk, t, 0, "1000", "A3", 0];
function fixture({ stopAt = 30, minutes = 55 } = {}) {
  const sweeps = [];
  for (let m = 0; m <= minutes; m += 5) {
    const t = T0 + m * 60, rows = [];
    if (m <= stopAt) { const p = at(m); rows.push(row("abc123", "TST1", p[0], p[1], 35000, KT, 90, t - 20)); }
    // three others in every cell the flight and its dead-reckoned path cross, heard fresh each sweep
    for (let lo = 28; lo <= 36; lo++) for (let k = 0; k < 3; k++)
      rows.push(row((0xd00000 + lo * 8 + k).toString(16), "OTH" + lo + k, 48.2 + k * 0.2, lo + 0.5, 30000 + k * 1000, 420, 270, t - 30));
    sweeps.push({ t, rows });
  }
  // airfields: one medium airport far from the path, and a heliport and a farm strip right under it (v2 dropped such a flight;
  // v3 knows an airliner level at 35,000 ft is not landing there)
  const airfields_csv = "ident,type,name,latitude_deg,longitude_deg,icao_code,gps_code\nXX01,medium_airport,Test field,50.4,29.0,XX01,\n" +
    "XX02,heliport,Test pad,48.65,30.2,,\nXX03,small_airport,Test strip,48.55,31.0,,\n";
  return { schema: proof.CASE_SCHEMA, id: "test-1", hex: "abc123", box: "ukraine", recorded: "made up for the test", airfields_csv, sweeps };
}

const r1 = proof.replay(fixture());
ok(r1.fired, "a flight that stops broadcasting in covered airspace is flagged by the live rule (" + r1.sweeps + " sweeps)");
ok(r1.ev && r1.ev.misses >= airdark.MISS_MIN, "flagged only after " + airdark.MISS_MIN + " or more sweeps asked and did not hear it");
ok(r1.ev && r1.ev.box === "ukraine", "the event names its hot-spot box");

const r2 = proof.replay(fixture({ stopAt: 99 }));
ok(!r2.fired, "a flight heard all the way through is not flagged");

const r3 = proof.replay(fixture({ minutes: 35 }));
ok(!r3.fired, "one missed sweep is not enough to flag (the rule wants two)");

const broken = { ...airdark, step: (st, prev, now, c, tr, nowS, f, src, o) => { const s = airdark.step(st, prev, now, c, tr, nowS, f, src, o); s.events = []; return s; } };
ok(!proof.replay(fixture(), broken).fired, "a rule that never flags fails the planted case");

// a set: passes only when every case fires; the result lists each case by box, never by aircraft
const set = { schema: proof.SET_SCHEMA, cases: [fixture(), { ...fixture(), id: "test-2", box: "ukraine-2" }] };
const rs = proof.replayAll(set);
ok(rs.length === 2 && rs.every((x) => x.fired), "a set of two cases: both replayed, both fire");
const resS = proof.result(set, rs, null, null, Date.parse("2026-12-16T03:00:00Z"));
ok(resS.ok && resS.cases.length === 2 && resS.cases.every((c) => c.fired && c.quiet_min >= 10) && resS.case.id === "test-1", "set result: ok, each case listed with its gap");
const setBad = { schema: proof.SET_SCHEMA, cases: [fixture(), { ...fixture({ stopAt: 99 }), id: "test-2", box: "levant" }] };
const resB = proof.result(setBad, proof.replayAll(setBad), null, resS, Date.parse("2026-12-17T03:00:00Z"));
ok(!resB.ok && /in levant/.test(resB.why) && resB.last_ok === resS.last_ok && resB.cases[0].fired && !resB.cases[1].fired, "one case of a set not firing fails the whole set and says which box");
let threw = false; try { proof.replay({ schema: "x" }); } catch (e) { threw = true; }
ok(threw, "a file that is not a planted case is refused");

// result file: no aircraft identity, date of the last success carried over when a run fails
const res1 = proof.result(fixture(), r1, null, null, Date.parse("2026-12-16T03:00:00Z"));
ok(res1.ok && res1.last_ok === "2026-12-16T03:00:00.000Z" && res1.rules === airdark.RULES, "a run that fires records itself as the last proof");
ok(!JSON.stringify(res1).includes("abc123") && !JSON.stringify(res1).includes("TST1"), "the result names no aircraft");
const res2 = proof.result(fixture(), r2, null, res1, Date.parse("2026-12-17T03:00:00Z"));
ok(!res2.ok && res2.last_ok === res1.last_ok && /did not flag/.test(res2.why), "a run that does not fire keeps the last good date and says why");
const res3 = proof.result(null, null, "Unexpected token", res1, Date.parse("2026-12-17T03:00:00Z"));
ok(!res3.ok && /could not be read/.test(res3.why) && res3.last_ok === res1.last_ok, "an unreadable case is a failure, not a pass");

// the command: exit 0 and a file when it fires, exit 1 (the job goes red) when it does not or the case is sealed/unreadable
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "adproof-t-"));
const run = (fx, out, prev) => { try { execFileSync("node", ["tools/airdark_proof.mjs", fx, out, prev || path.join(dir, "none.json")], { stdio: "pipe" }); return 0; } catch (e) { return e.status; } };
fs.writeFileSync(path.join(dir, "good.json"), JSON.stringify(fixture()));
fs.writeFileSync(path.join(dir, "quiet.json"), JSON.stringify(fixture({ stopAt: 99 })));
fs.writeFileSync(path.join(dir, "sealed.json"), "/*osap-sealed:v1 {} */");
ok(run(path.join(dir, "good.json"), path.join(dir, "p1.json")) === 0, "command exits 0 when the case fires");
ok(run(path.join(dir, "quiet.json"), path.join(dir, "p2.json"), path.join(dir, "p1.json")) === 1, "command exits 1 when the case does not fire");
const p2 = JSON.parse(fs.readFileSync(path.join(dir, "p2.json"), "utf8"));
ok(p2.last_ok === JSON.parse(fs.readFileSync(path.join(dir, "p1.json"), "utf8")).last_ok, "the failed run's file still carries the last good date");
ok(run(path.join(dir, "sealed.json"), path.join(dir, "p3.json")) === 1, "command exits 1 when the case is still sealed (no owner key)");
const out = execFileSync("node", ["tools/airdark_proof.mjs", path.join(dir, "good.json"), path.join(dir, "p4.json")], { encoding: "utf8" });
ok(!/abc123|TST1/i.test(out), "the job log names no aircraft");
fs.writeFileSync(path.join(dir, "set.json"), JSON.stringify(setBad));
ok(run(path.join(dir, "set.json"), path.join(dir, "p5.json")) === 1, "command exits 1 when one case of a set does not fire");
fs.rmSync(dir, { recursive: true, force: true });

// the recorded case in the repository is sealed (the public repository never holds it plain)
const F = "data/locked/airdark-proof.json";
ok(fs.existsSync(F) && fs.readFileSync(F, "utf8").startsWith("/*osap-sealed:v1 "), F + " is in the repository and sealed for the owner key");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
