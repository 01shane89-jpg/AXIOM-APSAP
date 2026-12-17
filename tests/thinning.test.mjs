// Unit tests for traffic thinning (tools/thinning_lib.mjs, rules thinning-v1). Run: node tests/thinning.test.mjs
import * as TH from "../tools/thinning_lib.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const H = 3600, T0 = 1765843200; // Monday 00Z
const S = (id, n, looked = true, sig = "a+b", kind = "air") => ({ kind, id, name: "area " + id, bbox: [0, 0, 1, 1], sig, n, looked });
function history(st, days, samples, perHour = 3) {
  for (let h = -days * 24; h < 0; h++) for (let j = 0; j < perHour; j++) st = TH.step(st, samples(h), T0 + h * H + j * 600).state;
  return st;
}
function hour(st, samples, perHour = 3, at = T0) { let r = null; for (let j = 0; j < perHour; j++) { r = TH.step(st, samples, at + j * 600); st = r.state; } return r; }

/* ---------- the planted case ---------- */
const p = TH.proof();
ok(p.ok && p.cases.length === 5, "the planted case fires: thinning, others usual, learning, network dip, not looked");

/* ---------- learning ---------- */
let st = history(TH.emptyState(), 4, () => [S("a", 40), S("b", 40)]);
let r = hour(st, [S("a", 5), S("b", 40)]);
ok(r.rows.every((x) => x.state === "learning") && !r.state.events.length, "four days of history is still learning: no thinning");
st = history(TH.emptyState(), 6, () => [S("a", 40), S("b", 40)]);
r = hour(st, [S("a", 5), S("b", 40)]);
ok(r.rows[0].state === "thinning" && /same hour of the day, 6 days/.test(r.rows[0].basis), "six days of the same hour is enough (hour of the day)");

/* ---------- hour of the week wins once there are 3 weeks ---------- */
st = history(TH.emptyState(), 21, (h) => [S("a", ((h % 168) + 168) % 168 === 0 ? 20 : 60), S("b", 40)]); // Monday 00Z is always quiet
r = hour(st, [S("a", 20), S("b", 40)]);
ok(r.rows[0].state === "usual" && /same hour of the week, 3 weeks/.test(r.rows[0].basis), "a usually quiet hour of the week is not thinning");

/* ---------- not enough sweeps, too little traffic, source mix ---------- */
st = history(TH.emptyState(), 14, () => [S("a", 40), S("b", 40), S("c", 6)]);
r = TH.step(st, [S("a", 5), S("b", 40), S("c", 0)], T0);
ok(r.rows[0].state === "settling", "one sweep into the hour is settling, never thinning");
r = hour(st, [S("a", 40), S("b", 40), S("c", 0)]);
ok(r.rows[2].state === "too_little_traffic", "an area with a usual of 6 is too little traffic to judge");
r = hour(history(TH.emptyState(), 14, () => [S("a", 40), S("b", 40)]), [S("a", 5, true, "a"), S("b", 40)]);
ok(r.rows[0].state === "learning", "a new mix of sources starts learning again, not compared with the old one");

/* ---------- spells ---------- */
st = history(TH.emptyState(), 14, () => [S("a", 40), S("b", 40), S("c", 40)]);
r = hour(st, [S("a", 8), S("b", 40), S("c", 40)]);
ok(r.state.events.length === 1 && !r.state.events[0].end && r.state.events[0].low === 8 && r.state.events[0].ratio === 0.2, "one spell opens with the low and the ratio");
r = hour(r.state, [S("a", 9), S("b", 40), S("c", 40)], 3, T0 + H);
ok(r.state.events.length === 1 && r.state.events[0].last === T0 + H + 1200, "the next thinning hour extends the same spell");
r = hour(r.state, [S("a", 40), S("b", 40), S("c", 40)], 3, T0 + 2 * H);
ok(r.state.events[0].end != null && r.rows[0].state === "usual", "back to usual ends the spell");
r = hour(r.state, [S("a", 40), S("b", 40), S("c", 40)], 3, T0 + 9 * 24 * H);
ok(r.state.events.length === 0, "spells are kept 7 days");

/* ---------- the same names on air and sea do not mix ---------- */
st = history(TH.emptyState(), 14, () => [S("x", 40), S("y", 40), S("x", 40, true, "s", "sea"), S("z", 40, true, "s", "sea")]);
r = hour(st, [S("x", 40), S("y", 40), S("x", 5, true, "s", "sea"), S("z", 40, true, "s", "sea")]);
ok(r.rows[0].state === "usual" && r.rows[2].state === "thinning", "aircraft and ship areas with one id are kept apart");

/* ---------- publish ---------- */
const pub = TH.publish(r.rows, r.state, "t", { ok: false }, []);
ok(pub.events.length === 0 && pub.areas.length === 4 && pub.counts.thinning === 1, "a failed planted case publishes no spells; the areas and counts stay");
ok(JSON.stringify(TH.step(null, [S("a", 1)], T0).state).length < 2000, "a missing state starts empty");

/* ---------- the jobs seal it and go red on a failed planted case ---------- */
import fs from "node:fs";
const wf = fs.readFileSync(".github/workflows/refresh-air.yml", "utf8"), wd = fs.readFileSync(".github/workflows/refresh-darkships.yml", "utf8");
ok(/seal_owner\.mjs" \$\(ls [^)]*thinning\.json[^)]*\)/.test(wf) && /seal_owner\.mjs" darkships\.json state\.json ids\.json thinning\.json/.test(wd) && /--check darkships\.json state\.json ids\.json thinning\.json/.test(wd), "both jobs seal thinning.json before it is pushed");
ok(/thinning_proof\.mjs \|\| touch \/tmp\/la\/thinning-red/.test(wf) && /thinning_proof\.mjs \|\| touch \/tmp\/ds\/thinning-red/.test(wd) && /thinning-red \]; then echo "::error::/.test(wf) && /thinning-red \]; then echo "::error::/.test(wd), "both jobs run the planted case and go red when it fails");
ok(/--drop[^\n]*\/tmp\/la\/prev\/thinning\.json/.test(wf), "the air job opens the last thinning.json to carry the baseline on");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
