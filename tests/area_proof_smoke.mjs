// Area change alerts planted case on the real page (tools/area_proof.mjs): every change to the page or the watch rule is checked
// to still catch a new report inside a watched area, and to leave out one outside it and one older than the watch's 7 days.
// Run from the repo root: node tests/area_proof_smoke.mjs
import fs from "node:fs";
import { readCase, plantedItems, watchesFor, judge } from "../tools/area_proof.mjs";
import { runPage } from "../tools/flash_proof.mjs";

const fx = readCase(JSON.parse(fs.readFileSync("tools/area_proof_case.json", "utf8")));
const pl = plantedItems(fx), r = judge(await runPage(fx, { pos: pl.inside.concat(pl.outside, pl.stale), neg: [] }, undefined, watchesFor(fx)), pl);
let fails = 0;
for (const c of r.checks) { console.log((c.ok ? "PASS " : "FAIL ") + c.what); if (!c.ok) fails++; }
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
