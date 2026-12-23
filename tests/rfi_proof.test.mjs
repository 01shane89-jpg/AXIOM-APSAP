// Planted case for possible radar emitters (tools/rfi_proof.mjs, proof-v1). Run from the repo root: node tests/rfi_proof.test.mjs
import { PROOF, PROOF_KM, proofRef, capture, replay, proofStep, proofLine } from "../tools/rfi_proof.mjs";
import { findSites, fixSites } from "../tools/rfi_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const NOW = Date.parse("2026-11-30T12:00:00Z"), DAY = 864e5, E = [103.6, 10.5];
// the same synthetic passes as tests/rfi_score.test.mjs: one emitter heard from two orbits
function scene(t, dir, rel, w, flag, sat) {
  const s0 = dir === "A" ? 9 : 11, s1 = dir === "A" ? 11 : 9, f = dir === "A" ? 1 : -1;
  const c = [[w, s1], [w, s0], [w + 2.3 * f, s0], [w + 2.3 * f, s1]];
  const v = Math.abs(E[0] - w) / 2.3, sw = v < 0.335 ? 0 : v < 0.69 ? 1 : 2, u = (E[1] - s0) / (s1 - s0), n = [];
  for (let k = 0; k < 3; k++) for (let ds = 5; ds < 300; ds += 55) n.push([k, ds, 0]);
  n.push([sw, Math.round(u * 300), flag ? 50 : 0]);
  return { id: "S" + t + dir + rel, path: "", t: new Date(t).toISOString().slice(0, 19) + "Z", d: 30000, sat, dir, rel, c, n };
}
const mk = (flag) => {
  const sc = [];
  for (let i = 0; i < 12; i++) sc.push(scene(NOW - (2 + i * 7) * DAY, "A", 99, 102.5, flag, i % 2 ? "S1D" : "S1C"));
  for (let i = 0; i < 12; i++) sc.push(scene(NOW - (5 + i * 7) * DAY, "D", 91, 104.4, flag, i % 2 ? "S1D" : "S1C"));
  // a scene far away that does not cover the radar: never frozen
  sc.push(scene(NOW - 3 * DAY, "A", 7, 40, true, "S1C"));
  return sc;
};
const refs = { radars: [
  { n: "Somewhere Else", la: 0, lo: 0, st: "op", h: "in" },
  { n: "Weissfluhgipfel", la: 10.52, lo: 103.61, st: "op", h: "in" },
  { n: "La Dôle", la: 10.5, lo: 103.6, st: "closed", h: "in" }] };
const scenes = mk(true), sites = findSites(scenes, NOW); fixSites(sites, scenes);
const ref = proofRef(refs);
ok(PROOF === "proof-v1" && ref && ref.n === "Weissfluhgipfel", "the proof uses the first PROOF_REFS radar that is in band and operational (a closed one is skipped)");
ok(proofRef({ radars: [{ n: "La Dôle", la: 1, lo: 1, st: "op", h: "out" }] }) === null && proofRef(null) === null, "no in-band operational reference radar: no proof radar");

const fx = capture(scenes, [{ la: 10.6, lo: 103.5, hd: 10, half: 80, e: 1, pk: "x", geo: "A99", t: "2026-11-20T00:00:00Z" }, { la: 40, lo: 10, hd: 10, half: 80, e: 1, pk: "y", geo: "A1", t: "2026-11-20T00:00:00Z" }], ref, NOW);
ok(fx.scenes.length === 24 && fx.lines.length === 1 && fx.now === NOW && fx.frozen === "2026-11-30T12:00:00.000Z" && fx.scenes.every((s) => !s._m), "capture keeps only the scenes covering the radar and the lines near it, without cached mappers");
const r = replay(fx);
ok(r.ok && r.km != null && r.km <= PROOF_KM && r.sites >= 1, "the frozen fixture fires under the live rules (" + JSON.stringify(r) + ")");
const quiet = { ...fx, scenes: capture(mk(false), [], ref, NOW).scenes };
ok(!replay(quiet).ok, "a fixture with no flagged packet does not fire");

// proofStep: waiting until the live rules flag the radar, then frozen once and replayed every run
const live = { sites, scenes, kept: [], refs, now: NOW };
const w = proofStep(undefined, { ...live, sites: [] });
ok(w.out.st === "waiting" && !w.red && w.proof === undefined, "nothing near the radar yet: waiting, not red, nothing frozen");
ok(proofStep(undefined, { ...live, refs: { radars: [] } }).out.st === "no-ref", "no reference radar: no-ref, not red");
const a = proofStep(undefined, live);
ok(a.out.st === "fired" && !a.red && a.proof.v === PROOF && a.proof.runs === 1 && a.proof.last === "2026-11-30T12:00:00.000Z", "first flag near the radar: frozen and fired " + JSON.stringify(a.out));
const later = NOW + 5 * DAY;
const b = proofStep(a.proof, { ...live, sites: [], scenes: [], now: later });
ok(b.out.st === "fired" && b.proof.scenes === a.proof.scenes && b.proof.frozen === a.proof.frozen && b.proof.last === new Date(later).toISOString() && b.proof.runs === 2, "later runs replay the same frozen fixture whatever the live window holds");
const broken = { ...a.proof, scenes: a.proof.scenes.map((s) => ({ ...s, n: s.n.map((x) => [x[0], x[1], 0]) })) };
const c = proofStep(broken, { ...live, now: later });
ok(c.red && c.out.st === "FAILED" && c.proof.fails === 1 && c.proof.last === a.proof.last && c.out.last === a.proof.last, "a fixture that no longer fires turns the run red and keeps the date it last fired");
const line = proofLine(a.out), lineF = proofLine(c.out);
ok(/^proof proof-v1: fired, nearest site [\d.]+ km \(limit 35 km\), fixture of 24 scenes frozen 2026-11-30, last fired 2026-11-30$/.test(line) && /FAILED/.test(lineF) && !/10\.5|103\.6|Weiss/.test(line + lineF), "the log line carries numbers and dates only, no position or radar name: " + line);
ok(!JSON.stringify(a.out).match(/10\.5|103\.6|Weiss|scenes":\[/), "the rfi.json part carries no position, name or fixture");
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
