// Flash alerts planted case on the real page (tools/flash_proof.mjs): every change to the page or the flash rule is checked to
// still raise a FLASH for two outlets' reports of a recorded bombing, and none for the word-trap headlines.
// Run from the repo root: node tests/flash_proof_smoke.mjs
import fs from "node:fs";
import { readCase, plantedItems, runPage, judge } from "../tools/flash_proof.mjs";

const fx = readCase(JSON.parse(fs.readFileSync("tools/flash_proof_case.json", "utf8")));
const pl = plantedItems(fx), r = judge(await runPage(fx, pl), pl);
let fails = 0;
for (const c of r.checks) { console.log((c.ok ? "PASS " : "FAIL ") + c.what); if (!c.ok) fails++; }
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
