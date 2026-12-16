// Planted case for aircraft gone quiet (tools/airdark_lib.mjs, locked feature "airdark"): proves, every run of the live air
// job, that today's rule can still fire. A recorded flight whose broadcasts really stopped in covered airspace is replayed,
// sweep by sweep, through the same airdark.step() and air_tracks.step() the live sweep uses, with the hot-spot circles the
// live sweep asks first. If the rule does not flag it, the job goes red: a quiet day cannot be told from a broken rule
// otherwise (airdark-v1's timing bug kept the live rule silent for days with a full feed).
//
// OWNER-ONLY: the recorded case is sealed for the owner key in the repository (data/locked/airdark-proof.json) and opened only
// inside the job; the result (dark-proof.json) is sealed with the job's other files on live-air and served by
// /locked/live-air/dark-proof.json to the owner and the airdark grant only (tools/locked.mjs). The result carries no
// identity of the recorded aircraft.
//
//   node tools/airdark_proof.mjs <fixture.json> <out dark-proof.json> [previous dark-proof.json]
//     writes the result, then exits 1 when the case did not fire (or the fixture could not be read), 0 when it did.
//
// Fixture (osap-airdark-proof-case/1): { id, hex, box, recorded, note, airfields_csv, sweeps: [{ t, rows: [FIELDS rows] }] }.
// rows are what a sweep's own replies held at time t (tools/air_rows.mjs FIELDS, src 0 = a sweep source); airfields_csv is the
// OurAirports subset around the case, so the airfield test runs as live.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as airdark from "./airdark_lib.mjs";
import * as tracks from "./air_tracks.mjs";
import { circles } from "./refresh_air.mjs";

export const SCHEMA = "osap-airdark-proof/1", CASE_SCHEMA = "osap-airdark-proof-case/1";

/** The hot-spot circles: centred in a box, asked first in every live sweep (tools/refresh_air.mjs). */
export function hotCircles(lib = airdark) { return circles().filter((c) => lib.boxOf(c[0], c[1])); }

/** Replay one fixture through the rule. lib: the airdark rule module (the live one unless a test passes another). Returns
    { fired, sweeps, ev } where ev is the rule's own event for the recorded aircraft, or null. */
export function replay(fx, lib = airdark) {
  if (!fx || fx.schema !== CASE_SCHEMA || !Array.isArray(fx.sweeps) || !fx.sweeps.length || !/^[0-9a-f]{6}$/.test(String(fx.hex)))
    throw new Error("not a planted case file");
  let fields = null;
  if (fx.airfields_csv) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "adproof-")), f = path.join(dir, "airports.csv");
    try { fs.writeFileSync(f, fx.airfields_csv); fields = tracks.loadAirfields(f); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  const C = hotCircles(lib), fieldNm = fields ? (la, lo) => tracks.airfieldNm(fields, la, lo) : null, sweepSrc = (i) => i === 0 || i === 1;
  let st = null, prev = new Map(), TP = { tr: new Map(), dep: new Map() };
  const sw = fx.sweeps.slice().sort((a, b) => a.t - b.t);
  for (const s of sw) {
    const rows = (s.rows || []).filter((x) => Array.isArray(x) && x[0]), now = new Map(rows.map((x) => [x[0], x]));
    // the live order: the rule reads the paths kept up to the previous sweep, then this sweep's positions are added
    st = lib.step(st, prev, now, C, TP.tr, s.t, fieldNm, sweepSrc, { heard: new Set(now.keys()), dep: TP.dep });
    TP = tracks.step(TP, rows, s.t, fields);
    prev = now;
  }
  const ev = ((st && st.events) || []).find((e) => e.k === "quiet" && e.hex === fx.hex) || null;
  return { fired: !!ev, sweeps: sw.length, ev };
}

/** The result file: the date of the last replay that fired is carried from the previous file when this one did not. */
export function result(fx, rep, err, prevOut, nowMs = Date.now(), lib = airdark) {
  const ran = new Date(nowMs).toISOString(), ok = !err && !!(rep && rep.fired);
  const last = ok ? ran : prevOut && prevOut.schema === SCHEMA && typeof prevOut.last_ok === "string" ? prevOut.last_ok : null;
  const out = { schema: SCHEMA, rules: lib.RULES, ran, ok, last_ok: last };
  if (err) out.why = "the planted case could not be read (" + String(err).slice(0, 80) + ")";
  else if (!ok) out.why = "the rule did not flag the recorded flight";
  if (fx && fx.schema === CASE_SCHEMA) {
    out.case = { id: String(fx.id || ""), box: fx.box || null, recorded: fx.recorded || null, sweeps: rep ? rep.sweeps : 0 };
    if (rep && rep.ev) Object.assign(out.case, { quiet_min: Math.round((rep.ev.t - rep.ev.last_t) / 60), misses: rep.ev.misses });
  }
  return out;
}

export function runFiles(fixFile, outFile, prevFile, nowMs = Date.now()) {
  let fx = null, rep = null, err = null, prevOut = null;
  try { prevOut = JSON.parse(fs.readFileSync(prevFile, "utf8")); } catch (e) { prevOut = null; }
  try { fx = JSON.parse(fs.readFileSync(fixFile, "utf8")); rep = replay(fx); } catch (e) { err = e.message || String(e); }
  const out = result(fx, rep, err, prevOut, nowMs);
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(out));
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [fix, out, prev] = process.argv.slice(2);
  if (!fix || !out) { console.error("usage: node tools/airdark_proof.mjs <fixture.json> <out dark-proof.json> [previous dark-proof.json]"); process.exit(2); }
  const r = runFiles(fix, out, prev);
  // the log names no aircraft: only whether the rule fired
  console.log("planted case (" + r.rules + "): " + (r.ok ? "fired" + (r.case ? " after " + r.case.quiet_min + " min quiet, " + r.case.misses + " sweeps missed" : "") : "DID NOT FIRE: " + r.why) +
    "; last proved able to fire " + (r.last_ok || "never"));
  process.exit(r.ok ? 0 : 1);
}
