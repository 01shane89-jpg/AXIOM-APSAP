// Military flight patterns and emergency squawks (tools/milpat_lib.mjs, rules milpat-v2). Run from the repo root: node tests/milpat.test.mjs
import { RULES, orbitOf, roleOf, emergencies, EMERG, trailStep, TRAIL_MIN } from "../tools/milpat_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const T0 = Date.parse("2026-11-18T00:00:00Z"), MIN = 60e3;
// a circle of radius r km around (la, lo), n points every `step` minutes, `laps` laps
function circle(la, lo, r, n, step, laps, dir = 1) {
  const out = [];
  for (let i = 0; i < n; i++) { const a = dir * (i / n) * laps * 2 * Math.PI; out.push([la + (r / 111.2) * Math.cos(a), lo + (r / (111.2 * Math.cos(la * Math.PI / 180))) * Math.sin(a), T0 + i * step * MIN]); }
  return out;
}
const line = (n, step) => Array.from({ length: n }, (_, i) => [30, 50 + i * 0.1, T0 + i * step * MIN]);
const AIR = { gs: 300, alt: 30000 };

ok(RULES === "milpat-v2", "rules milpat-v2");
let o = orbitOf(circle(34.2, -95.4, 20, 28, 2, 2), AIR);
ok(o && o.k === "orbit" && o.turn > 600 && o.min === 54 && o.km <= 21, "two laps of a 20 km circle in 54 min is an orbit: " + JSON.stringify(o));
o = orbitOf(circle(34.2, -95.4, 20, 28, 2, 2, -1), AIR);
ok(o && o.turn < -600, "anticlockwise turns are negative");
ok(orbitOf(line(28, 2), AIR) === null, "a straight transit is not an orbit");
// zig-zag: alternate turns cancel
const zig = Array.from({ length: 20 }, (_, i) => [30 + (i % 2) * 0.05, 50 + i * 0.05, T0 + i * 2 * MIN]);
ok(orbitOf(zig, AIR) === null, "a zig-zag (turns cancel) is not an orbit");
ok(orbitOf(circle(34.2, -95.4, 20, 28, 2, 2), { gs: 80, alt: 2000 }) === null, "under 120 kt (a hovering helicopter) is not flagged");
ok(orbitOf(circle(34.2, -95.4, 20, 28, 2, 2), { gs: 300, alt: "ground" }) === null, "an aircraft on the ground is not flagged");
ok(orbitOf(circle(34.2, -95.4, 20, 5, 2, 1), AIR) === null, "five positions are too few");
ok(orbitOf(circle(34.2, -95.4, 20, 7, 1, 1), AIR) === null, "under 15 minutes spanned is too short");
o = orbitOf(circle(34.2, -95.4, 150, 28, 2, 1), AIR);
ok(o && o.k === "racetrack" && o.km > 90 && o.km <= 160, "v2: a 150 km wide loop that comes back is a long racetrack: " + JSON.stringify(o));
ok(orbitOf(circle(34.2, -95.4, 350, 40, 2, 1), AIR) === null, "a 350 km wide loop is wider than any racetrack (300 km)");
// a long racetrack: two straight legs 240 km long, 30 km apart, flown at 450 kt (about 14 km a minute), one fix every 2 minutes
function stadium(la, lo, len, gap, n, step) {
  const out = [], v = 14 * step, per = 2 * len + Math.PI * gap; let d = 0;
  for (let i = 0; i < n; i++, d = (d + v) % per) {
    let x, y; // x along the legs (km), y across
    if (d < len) { x = d; y = 0; }
    else if (d < len + Math.PI * gap / 2) { const a = (d - len) / (gap / 2); x = len + (gap / 2) * Math.sin(a); y = gap / 2 - (gap / 2) * Math.cos(a); }
    else if (d < 2 * len + Math.PI * gap / 2) { x = len - (d - len - Math.PI * gap / 2); y = gap; }
    else { const a = (d - 2 * len - Math.PI * gap / 2) / (gap / 2); x = -(gap / 2) * Math.sin(a); y = gap / 2 + (gap / 2) * Math.cos(a); }
    out.push([la + y / 111.2, lo + x / (111.2 * Math.cos(la * Math.PI / 180)), T0 + i * step * MIN]);
  }
  return out;
}
const rt = stadium(56.8, 20.0, 240, 30, 40, 2);
o = orbitOf(rt, AIR);
ok(o && o.k === "racetrack" && o.km > 90 && o.km <= 300, "v2: an RC-135 style racetrack, 240 km legs, one lap in 80 min, is flagged: " + JSON.stringify(o));
ok(orbitOf(rt.slice(0, 20), AIR) === null, "half a lap of that racetrack (one turn, not back) is not flagged");
// a transit with one wide U-turn: turns 180 and goes back the other way 60 km to the side, never comes back to its start
const ut = [...Array.from({ length: 12 }, (_, i) => [50, 10 + i * 0.2, T0 + i * 2 * MIN]), ...Array.from({ length: 12 }, (_, i) => [50.5, 12.2 - i * 0.2, T0 + (12 + i) * 2 * MIN])];
ok(orbitOf(ut, AIR) === null, "a long transit with one U-turn is not a racetrack");
// training (v2): trainer types and low circuits at airports stay quiet
ok(orbitOf(circle(34.2, -95.4, 20, 28, 2, 2), { ...AIR, t: "PC21" }) === null && orbitOf(circle(34.2, -95.4, 20, 28, 2, 2), { ...AIR, t: "T6" }) === null, "v2: a trainer type orbiting is not flagged (training)");
const low = (alt) => circle(34.2, -95.4, 8, 28, 2, 3).map((p, i) => [...p, i % 7 === 0 ? 300 : alt]);
const nearField = { fieldKm: () => 6 }, noField = { fieldKm: () => Infinity };
ok(orbitOf(low(2500), { gs: 140, alt: 2500, t: "C30J" }, nearField) === null, "v2: circuits at 2,500 ft with low passes over an airport are a training circuit, not flagged");
o = orbitOf(low(2500), { gs: 140, alt: 2500, t: "P8" }, noField);
ok(o && o.k === "orbit", "v2: the same low orbit 100 km from any airport (search and rescue, a low patrol) is still flagged");
ok(orbitOf(low(2500), { gs: 140, alt: 2500, t: "P8" }) === null, "v2: low with no airport list errs quiet (counts as a circuit)");
o = orbitOf(circle(34.2, -95.4, 20, 28, 2, 2).map((p) => [...p, 24000]), { ...AIR, t: "K35R" }, nearField);
ok(o && o.k === "orbit", "v2: a high orbit near an airport (a tanker over its base) is still flagged");
o = orbitOf(circle(34.2, -95.4, 20, 28, 2, 2), { gs: 300, alt: 24000, t: "K35R" }, nearField);
ok(o && o.k === "orbit", "v2: an old trail without altitudes falls back to the aircraft's altitude now (24,000 ft: flagged)");
// trailStep keeps the altitude (0 on the ground) and TRAIL_MIN minutes
let tr = trailStep(null, { lat: 1, lon: 2, alt: "ground", pos_ms: T0 }, T0);
tr = trailStep(tr, { lat: 1.1, lon: 2, alt: 9000, pos_ms: T0 + MIN }, T0 + MIN);
ok(tr.length === 2 && tr[0][3] === 0 && tr[1][3] === 9000, "trail rows carry altitude: " + JSON.stringify(tr));
tr = trailStep(tr, { lat: 1.2, lon: 2, alt: 9000, pos_ms: T0 + TRAIL_MIN * MIN + 1 }, T0 + TRAIL_MIN * MIN + 1);
ok(TRAIL_MIN === 90 && tr.length === 2 && tr[0][0] === 1.1, "positions older than " + TRAIL_MIN + " min drop off");
// position jitter: tiny movements around one point do not add up to turns
const jitter = Array.from({ length: 30 }, (_, i) => [34.2 + (i % 3) * 0.001, -95.4 + (i % 2) * 0.001, T0 + i * MIN]);
ok(orbitOf(jitter, AIR) === null, "position jitter under 1 km is not read as turning");
ok(orbitOf(null, AIR) === null && orbitOf([[1, 2]], AIR) === null && orbitOf([["x", 2, 3]], AIR) === null, "bad trails are refused, not thrown on");
ok(/reconnaissance/.test(roleOf("R135")) && /tanker/.test(roleOf("KC46")) && /trainer/.test(roleOf("pc21")) && roleOf("C17") === "" && roleOf(null) === "", "type roles: RC-135, KC-46, PC-21; none for C-17 or no type");
const em = emergencies([{ sqk: "7700", lat: 1, lon: 2, alt: 3000 }, { sqk: "7500", lat: 1, lon: 2, alt: "ground" }, { sqk: "1200", lat: 1, lon: 2 }, { sqk: "7600", lat: NaN, lon: 2 }]);
ok(em.length === 1 && em[0].emerg === EMERG["7700"], "emergency squawks: airborne 7700 kept; ground, ordinary codes and no position left out");
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
