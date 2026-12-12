// Copies the war zones (tools/warzones.json, rules wz-v1) into assets/osap-radarsite.js between its /*@warzones*/ markers, so the
// best-spots and narrow-the-search tools stay off inside them on the page without a separate file. The radar jobs read the JSON.
//   node tools/sync_warzones.mjs          rewrite the block
//   node tools/sync_warzones.mjs --check  exit 1 when the asset's copy differs (tests/rfi_warzone.test.mjs runs it)
import fs from "node:fs";
const F = "assets/osap-radarsite.js", J = JSON.parse(fs.readFileSync("tools/warzones.json", "utf8"));
const keep = { v: J.v, delayDays: J.delayDays, ringKm: J.ringKm, nearKm: J.nearKm, edgeKm: J.edgeKm, zones: J.zones };
const block = "/*@warzones*/" + JSON.stringify(keep) + "/*@end*/";
const src = fs.readFileSync(F, "utf8"), re = /\/\*@warzones\*\/[\s\S]*?\/\*@end\*\//;
if (!re.test(src)) { console.error(F + ": no /*@warzones*/ block"); process.exit(1); }
const out = src.replace(re, block);
if (process.argv.includes("--check")) { if (out !== src) { console.error(F + ": war zones out of date, run node tools/sync_warzones.mjs"); process.exit(1); } console.log("war zones in step"); }
else { fs.writeFileSync(F, out); console.log("wrote " + F); }
