// Planted case replay for the orbit and racetrack finder (tools/milpat_proof.mjs). Made-up flights (not the sealed recorded
// ones, which stay owner-only) prove the replay flags an orbit and a long racetrack through the live trail builder and rule,
// keeps a straight flight and a training circuit quiet, fails when any goes wrong, and marks the job red when a case cannot
// be read.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as proof from "../tools/milpat_proof.mjs";
import * as milpat from "../tools/milpat_lib.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

const T0 = Date.parse("2026-12-14T08:00:00Z"), MIN = 60e3;
// one tanker-like orbit (25 km radius, one lap in 24 min) and one straight transit, polled every 2 min for 60 min
function fixture({ orbitLaps = 2.5, straightTurns = false } = {}) {
  const polls = [];
  for (let m = 0; m <= 60; m += 2) {
    const t = T0 + m * MIN, a = (m / 60) * orbitLaps * 2 * Math.PI;
    const o = { hex: "ae0001", lat: 33 + (25 / 111.2) * Math.cos(a), lon: 44 + (25 / (111.2 * Math.cos(33 * Math.PI / 180))) * Math.sin(a), alt: 26000, gs: 300, t: "K35R", pos_ms: t - 5000 };
    const s = straightTurns ? o : { hex: "ae0002", lat: 34, lon: 40 + m * 0.08, alt: 30000, gs: 420, t: "C17", pos_ms: t - 5000 };
    polls.push({ t, ac: [o, { ...s, hex: "ae0002" }] });
  }
  return { schema: proof.CASE_SCHEMA, id: "test-1", region: "test region", recorded: "made up for the test", polls, expect: { ae0001: true, ae0002: false } };
}

const r1 = proof.replay(fixture());
ok(r1.polls === 31 && r1.results.find((x) => x.hex === "ae0001").fired, "a recorded orbit replayed poll by poll is flagged by the live trail builder and rule");
ok(!r1.results.find((x) => x.hex === "ae0002").fired, "a straight transit is never flagged");
const first = r1.results.find((x) => x.hex === "ae0001").first_min;
ok(first >= milpat.MIN_MIN && first <= 30, "flagged once its trail spans " + milpat.MIN_MIN + " min or more (after " + first + " min)");

const res1 = proof.result(fixture(), [r1], null, null, Date.parse("2026-12-16T13:00:00Z"));
ok(res1.ok && res1.last_ok === "2026-12-16T13:00:00.000Z" && res1.rules === milpat.RULES && res1.cases[0].orbits_fired === 1 && res1.cases[0].controls_quiet === 1, "a passing run records itself as the last proof");
ok(!/ae000|K35R|C17/.test(JSON.stringify(res1)), "the result names no aircraft");

const quiet = fixture({ orbitLaps: 0.3 });
const res2 = proof.result(quiet, proof.replayAll(quiet), null, res1, Date.parse("2026-12-17T13:00:00Z"));
ok(!res2.ok && /did not flag the recorded orbit/.test(res2.why) && res2.last_ok === res1.last_ok, "an orbit not flagged fails and keeps the last good date");
const loud = fixture({ straightTurns: true });
const res3 = proof.result(loud, proof.replayAll(loud), null, res1, Date.parse("2026-12-17T13:00:00Z"));
ok(!res3.ok && /flagged the recorded straight flight/.test(res3.why), "a straight flight flagged (the rule firing on everything) fails too");

const broken = { ...milpat, orbitOf: () => null };
ok(!proof.result(fixture(), proof.replayAll(fixture(), broken), null, null).ok, "a rule that never flags fails the planted case");
const set = { schema: proof.SET_SCHEMA, cases: [fixture(), { ...fixture(), id: "test-2", region: "second" }] };
const resS = proof.result(set, proof.replayAll(set), null, null);
ok(resS.ok && resS.cases.length === 2, "a set passes when every case passes");
// milpat-v2 shapes: a long racetrack must be flagged as one; a training circuit at an airport must stay quiet
function racetrack() {
  const polls = [], len = 240, gap = 30, per = 2 * len + Math.PI * gap;
  for (let m = 0; m <= 100; m += 2) {
    const d = (m * 14) % per; let x, y;
    if (d < len) { x = d; y = 0; } else if (d < len + Math.PI * gap / 2) { const a = (d - len) / (gap / 2); x = len + 15 * Math.sin(a); y = 15 - 15 * Math.cos(a); }
    else if (d < 2 * len + Math.PI * gap / 2) { x = len - (d - len - Math.PI * gap / 2); y = gap; } else { const a = (d - 2 * len - Math.PI * gap / 2) / (gap / 2); x = -15 * Math.sin(a); y = 15 + 15 * Math.cos(a); }
    const t = T0 + m * MIN;
    polls.push({ t, ac: [{ hex: "ae0003", lat: 56.8 + y / 111.2, lon: 20 + x / (111.2 * Math.cos(56.8 * Math.PI / 180)), alt: 35000, gs: 450, t: "R135", pos_ms: t - 5000 }] });
  }
  return { schema: proof.CASE_SCHEMA, id: "test-rt", region: "racetrack sea", recorded: "made up", flag_label: "racetrack", polls, expect: { ae0003: "racetrack" } };
}
function circuit(fields) {
  const polls = [];
  for (let m = 0; m <= 90; m += 2) {
    const t = T0 + m * MIN, a = (m / 8) * 2 * Math.PI, low = m % 8 === 0;
    polls.push({ t, ac: [{ hex: "ae0004", lat: 50.95 + (6 / 111.2) * Math.cos(a), lon: 6 + (6 / 70) * Math.sin(a), alt: low ? 300 : 2500, gs: 150, t: "E3TF", pos_ms: t - 5000 }] });
  }
  return { schema: proof.CASE_SCHEMA, id: "test-circ", region: "circuit field", recorded: "made up", quiet_label: "training circuit", fields, polls, expect: { ae0004: false } };
}
const rtr = proof.replay(racetrack()).results[0];
ok(rtr.fired && rtr.k === "racetrack", "a 240 km racetrack replayed poll by poll is flagged as a racetrack (after " + rtr.first_min + " min)");
const asOrbit = { ...racetrack(), expect: { ae0003: "orbit" } };
ok(!proof.replay(asOrbit).results[0].fired, "a case that expects an orbit is not satisfied by a racetrack flag (the shape is checked)");
const circ = circuit([[50.95, 6.0]]);
ok(!proof.replay(circ).results[0].fired, "circuits with low passes over the case's airport stay quiet");
const v1like = { ...milpat, orbitOf: (t, a) => milpat.orbitOf(t.map((p) => [p[0], p[1], p[2], 30000]), { ...a, alt: 30000 }) };
const resC = proof.result(circ, proof.replayAll(circ, v1like), null, null, Date.now(), v1like);
ok(!resC.ok && /flagged the recorded training circuit \(circuit field\)/.test(resC.why), "a rule without the training test (as v1) fails the circuit case: " + resC.why);
const full = { schema: proof.SET_SCHEMA, cases: [fixture(), racetrack(), circ] };
const resF = proof.result(full, proof.replayAll(full), null, null);
ok(resF.ok && resF.cases[1].flag_label === "racetrack" && resF.cases[2].quiet_label === "training circuit" && resF.cases[2].orbits === 0, "a set of orbit, racetrack and circuit passes, with each case's labels");
let threw = false; try { proof.replay({ schema: "x" }); } catch (e) { threw = true; }
ok(threw, "a file that is not a planted case is refused");
const res4 = proof.result(null, null, "Unexpected token", res1);
ok(!res4.ok && /could not be read/.test(res4.why), "an unreadable case is a failure, not a pass");

// the command: exit 0 on a pass, 1 (the job goes red) on a fail or a still-sealed case; the log names no aircraft
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mpproof-t-"));
const run = (fx, out) => { try { execFileSync("node", ["tools/milpat_proof.mjs", fx, out, path.join(dir, "none.json")], { stdio: "pipe" }); return 0; } catch (e) { return e.status; } };
fs.writeFileSync(path.join(dir, "good.json"), JSON.stringify(fixture()));
fs.writeFileSync(path.join(dir, "bad.json"), JSON.stringify(quiet));
fs.writeFileSync(path.join(dir, "sealed.json"), "/*osap-sealed:v1 {} */");
ok(run(path.join(dir, "good.json"), path.join(dir, "p1.json")) === 0, "command exits 0 when the case passes");
ok(run(path.join(dir, "bad.json"), path.join(dir, "p2.json")) === 1, "command exits 1 when the orbit is not flagged");
ok(run(path.join(dir, "sealed.json"), path.join(dir, "p3.json")) === 1, "command exits 1 when the case is still sealed (no owner key)");
const out = execFileSync("node", ["tools/milpat_proof.mjs", path.join(dir, "good.json"), path.join(dir, "p4.json")], { encoding: "utf8" });
ok(/passed/.test(out) && !/ae000|K35R/i.test(out), "the job log says it passed and names no aircraft");
fs.writeFileSync(path.join(dir, "full.json"), JSON.stringify(full));
const outF = execFileSync("node", ["tools/milpat_proof.mjs", path.join(dir, "full.json"), path.join(dir, "p5.json")], { encoding: "utf8" });
ok(/racetrack sea: racetrack 1\/1 flagged/.test(outF) && /circuit field: training circuit 1\/1 quiet/.test(outF) && !/ae000|R135|E3TF/.test(outF), "the log names each shape and no aircraft: " + outF.trim().slice(0, 200));
fs.rmSync(dir, { recursive: true, force: true });

// the recorded cases in the repository are sealed (the public repository never holds them plain)
const F = "data/locked/milpat-proof.json";
ok(fs.existsSync(F) && fs.readFileSync(F, "utf8").startsWith("/*osap-sealed:v1 "), F + " is in the repository and sealed for the owner key");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
