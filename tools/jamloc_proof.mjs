// Planted case for the GPS jammer locator (tools/jamloc_lib.mjs, rules jamloc-v1): a made-up jammer and made-up aircraft,
// built here every run. Exits 1 when any case fails, so the refresh-air workflow's last step goes red. Counts only in the log.
import { proof, RULES } from "./jamloc_lib.mjs";
const p = proof();
for (const c of p.cases) console.log((c.ok ? "ok   " : "FAIL ") + c.case);
console.log("GPS jammer locator (" + RULES + ") planted case " + (p.ok ? "fired" : "DID NOT FIRE"));
process.exit(p.ok ? 0 : 1);
