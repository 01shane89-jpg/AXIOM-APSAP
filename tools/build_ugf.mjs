// Build the sealed North Korea UGF data file from the plain source list kept OUTSIDE this public repository.
//   node tools/build_ugf.mjs <path/to/ugf-sites.json>
// Checks the list (tools/ugf_lib.mjs validate), writes assets/osap-ugf-data.js, seals it for the owner key at once
// (tools/seal_owner.mjs, needs no secret) and refuses to leave a plain copy in the checkout.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validate, toAsset } from "./ugf_lib.mjs";
import { sealFiles } from "./seal_owner.mjs";
import { isSealed } from "./seal_lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "assets", "osap-ugf-data.js");
const src = process.argv[2];
if (!src) { console.error("usage: node tools/build_ugf.mjs <ugf-sites.json outside the repository>"); process.exit(2); }
if (path.resolve(src).startsWith(ROOT + path.sep)) { console.error("build_ugf: the plain list must live outside the repository"); process.exit(2); }
const d = JSON.parse(fs.readFileSync(src, "utf8"));
const err = validate(d);
if (err.length) { console.error("build_ugf: the list has problems:\n  " + err.join("\n  ")); process.exit(1); }
fs.writeFileSync(OUT, toAsset(d));
try { await sealFiles([OUT]); } catch (e) { fs.rmSync(OUT, { force: true }); throw e; }
if (!isSealed(fs.readFileSync(OUT).subarray(0, 32).toString("latin1"))) { fs.rmSync(OUT, { force: true }); console.error("build_ugf: sealing failed; plain copy removed"); process.exit(1); }
const pts = d.sites.reduce((n, s) => n + s.places.length, 0);
console.log(`build_ugf: ${d.sites.length} sites, ${pts} points, ${Object.keys(d.sources).length} sources -> assets/osap-ugf-data.js (sealed)`);
