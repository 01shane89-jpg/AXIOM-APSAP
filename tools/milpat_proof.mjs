// Planted case for the orbit and racetrack finder (tools/milpat_lib.mjs, locked feature "orbits"): proves, every run of the live
// drones job, that today's rule can still fire, and that it stays quiet on a straight flight. Recorded military flights are
// replayed poll by poll (two minutes apart, as the live job polls) through the same trailStep() and orbitOf() the live job uses.
// If the recorded orbit is not flagged, or the recorded straight transit is, the job goes red: a map with no orbits cannot be
// told from a broken rule otherwise.
//
// OWNER-ONLY: the recorded cases are sealed for the owner key in the repository (data/locked/milpat-proof.json) and opened only
// inside the job; the result (orbits-proof.json) is sealed with orbits.json on live-drones and served by
// /locked/live-drones/orbits-proof.json to the owner only (tools/locked.mjs). The result and the log name no aircraft.
//
//   node tools/milpat_proof.mjs <fixture.json> <out orbits-proof.json> [previous orbits-proof.json]
//     writes the result, then exits 1 when a case failed (or the fixture could not be read), 0 when every case passed.
//
// Fixture: a set (osap-milpat-proof-set/1) { cases: [case, ...] } or one case (osap-milpat-proof-case/1):
//   { id, region, recorded, note, polls: [{ t: ms, ac: [{ hex, lat, lon, alt, gs, t, pos_ms }] }], expect: { hex: true | false } }
//   expect true: this aircraft must be flagged at least once; false: it must never be flagged.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as milpat from "./milpat_lib.mjs";

export const SCHEMA = "osap-milpat-proof/1", CASE_SCHEMA = "osap-milpat-proof-case/1", SET_SCHEMA = "osap-milpat-proof-set/1";

export function casesOf(fx) {
  if (fx && fx.schema === SET_SCHEMA && Array.isArray(fx.cases) && fx.cases.length) return fx.cases;
  if (fx && fx.schema === CASE_SCHEMA) return [fx];
  throw new Error("not a planted case file");
}

/** Replay one case. -> { polls, results: [{ hex, want, fired, first_min }] } in expect order. */
export function replay(c, lib = milpat) {
  if (!c || c.schema !== CASE_SCHEMA || !Array.isArray(c.polls) || !c.polls.length || !c.expect || !Object.keys(c.expect).length) throw new Error("not a planted case");
  const polls = c.polls.slice().sort((a, b) => a.t - b.t), t0 = polls[0].t, tr = new Map(), hit = new Map();
  for (const p of polls) {
    for (const a of p.ac || []) {
      if (!a || !a.hex || typeof a.lat !== "number" || typeof a.lon !== "number") continue;
      const t = lib.trailStep(tr.get(a.hex), a, p.t); tr.set(a.hex, t);
      if (!hit.has(a.hex) && lib.orbitOf(t, a)) hit.set(a.hex, Math.round((p.t - t0) / 60e3));
    }
  }
  const results = Object.entries(c.expect).map(([hex, want]) => ({ hex, want: !!want, fired: hit.has(hex), first_min: hit.has(hex) ? hit.get(hex) : null }));
  return { polls: polls.length, results };
}
export function replayAll(fx, lib = milpat) { return casesOf(fx).map((c) => replay(c, lib)); }

/** The result file; names no aircraft. The date of the last passing run is carried over when this one failed. */
export function result(fx, reps, err, prevOut, nowMs = Date.now(), lib = milpat) {
  const ran = new Date(nowMs).toISOString();
  let list = null; try { list = fx ? casesOf(fx) : null; } catch (e) { list = null; }
  const R = Array.isArray(reps) ? reps : [];
  const cases = (list || []).map((c, i) => {
    const r = R[i], res = r ? r.results : [];
    const orb = res.filter((x) => x.want), ctl = res.filter((x) => !x.want);
    return { id: String(c.id || ""), region: c.region || null, recorded: c.recorded || null, polls: r ? r.polls : 0,
      orbits: orb.length, orbits_fired: orb.filter((x) => x.fired).length, first_min: orb.filter((x) => x.fired).map((x) => x.first_min)[0] ?? null,
      controls: ctl.length, controls_quiet: ctl.filter((x) => !x.fired).length };
  });
  const ok = !err && !!list && cases.length === list.length && cases.every((c) => c.orbits_fired === c.orbits && c.controls_quiet === c.controls);
  const last = ok ? ran : prevOut && prevOut.schema === SCHEMA && typeof prevOut.last_ok === "string" ? prevOut.last_ok : null;
  const out = { schema: SCHEMA, rules: lib.RULES, ran, ok, last_ok: last, cases };
  if (err) out.why = "the planted case could not be read (" + String(err).slice(0, 80) + ")";
  else if (!ok) {
    const w = [];
    for (const c of cases) {
      if (c.orbits_fired < c.orbits) w.push("did not flag the recorded orbit" + (c.region ? " (" + c.region + ")" : ""));
      if (c.controls_quiet < c.controls) w.push("flagged the recorded straight flight" + (c.region ? " (" + c.region + ")" : ""));
    }
    out.why = "the rule " + (w.join("; ") || "could not be checked");
  }
  return out;
}

export function runFiles(fixFile, outFile, prevFile, nowMs = Date.now()) {
  let fx = null, reps = null, err = null, prevOut = null;
  try { prevOut = JSON.parse(fs.readFileSync(prevFile, "utf8")); } catch (e) { prevOut = null; }
  try { fx = JSON.parse(fs.readFileSync(fixFile, "utf8")); reps = replayAll(fx); } catch (e) { err = e.message || String(e); }
  const out = result(fx, reps, err, prevOut, nowMs);
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(out));
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [fix, out, prev] = process.argv.slice(2);
  if (!fix || !out) { console.error("usage: node tools/milpat_proof.mjs <fixture.json> <out orbits-proof.json> [previous orbits-proof.json]"); process.exit(2); }
  const r = runFiles(fix, out, prev);
  const each = r.cases.map((c) => (c.region || c.id) + ": orbit " + c.orbits_fired + "/" + c.orbits + " flagged" + (c.first_min != null ? " after " + c.first_min + " min" : "") + ", straight flight " + c.controls_quiet + "/" + c.controls + " quiet").join("; ");
  console.log("planted cases (" + r.rules + "): " + (r.ok ? "passed" : "FAILED: " + r.why) + (each ? " (" + each + ")" : "") + "; last proved able to fire " + (r.last_ok || "never"));
  process.exit(r.ok ? 0 : 1);
}
