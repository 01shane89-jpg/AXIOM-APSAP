// Planted case for traffic baselines (tools/thinning_lib.mjs, rules thinning-v1): stand-in areas with two weeks of history; one
// falls to a quarter while the others hold (must be thinning), all fall together (must be a network dip), one not looked at
// (never thinning), one with two days of history (learning). Run by the air and ship jobs; a failure turns their last step red.
//   node tools/thinning_proof.mjs   prints the result, exits 1 when the case did not fire
import { proof } from "./thinning_lib.mjs";
const p = proof();
console.log("traffic baselines planted case (" + p.rules + "): " + (p.ok ? "fired" : "DID NOT FIRE") + " " + JSON.stringify(p.cases.map((c) => c.ok)));
process.exit(p.ok ? 0 : 1);
