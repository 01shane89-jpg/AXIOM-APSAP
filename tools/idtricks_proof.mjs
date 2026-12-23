// Planted case for identity tricks (tools/idtricks_lib.mjs, rules idtrick-v1): a made-up aircraft and ship (stand-in ids) do each
// trick once, and must each be flagged; the same traffic without the tricks must flag nothing. Run by the air and ship jobs; a
// failure turns their last step red (a quiet day cannot be told from a broken rule otherwise).
//   node tools/idtricks_proof.mjs   prints the result, exits 1 when the case did not fire
import { proof } from "./idtricks_lib.mjs";
const p = proof();
console.log("identity tricks planted case (" + p.v + "): " + (p.ok ? "fired" : "DID NOT FIRE") + " " + JSON.stringify(p.fired) + ", control flags " + p.control_flags + ", extra " + p.extra);
process.exit(p.ok ? 0 : 1);
