// Planted case for the Check this pass matcher (rules match-v1 in assets/osap-planes-lib.js; standing rule 16 Dec 2026: every
// detector proves it can fire). Replays the recorded 25 Nov 2026 Gulf Landsat pass (tests/fixtures/satplanes-match/: 13 finds and
// the broadcasts around them) through today's matcher. Red (exit 1) unless at least 10 finds match their broadcasting aircraft,
// the A380 (UAE9N) among them, and the 2 moving objects with no broadcast stay unmatched.
//   node tools/satpass_proof.mjs [out.json]
import fs from "node:fs";
import { createRequire } from "node:module";
const L = createRequire(import.meta.url)("../assets/osap-planes-lib.js");
const fx = JSON.parse(fs.readFileSync(new URL("../tests/fixtures/satplanes-match/gulf-2026-11-25.json", import.meta.url), "utf8"));
const m = L.match.pass(fx.finds, fx.pass, fx.ac), n = (g) => m.filter((r) => r.grade === g).length;
const ok = n("matched") >= 10 && m.some((r) => r.grade === "matched" && r.call === "UAE9N") && n("none") === 2;
const res = { rules: L.match.RULES, case: "Landsat 8, 25 Nov 2026, Gulf: 13 finds", at: new Date().toISOString(), ok, matched: n("matched"), possible: n("possible"), none: n("none") };
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(res));
console.log("planted case (" + res.rules + "): " + (ok ? "fired" : "DID NOT FIRE") + ", " + res.matched + " matched, " + res.possible + " possible, " + res.none + " with no broadcast");
process.exit(ok ? 0 : 1);
