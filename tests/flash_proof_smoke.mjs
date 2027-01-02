// Flash alerts planted case on the real page (tools/flash_proof.mjs): every change to the page or the flash rule is checked to
// still raise a FLASH for two outlets' reports of a recorded bombing, and none for the word-trap headlines.
// Run from the repo root: node tests/flash_proof_smoke.mjs
import fs from "node:fs";
import { readCase, plantedItems, runPage, judge } from "../tools/flash_proof.mjs";
import { isFlash } from "../tools/flash_lib.mjs";

const fx = readCase(JSON.parse(fs.readFileSync("tools/flash_proof_case.json", "utf8")));
const pl = plantedItems(fx), r = judge(await runPage(fx, pl), pl);
let fails = 0;
// the same bombing reported only by two outlets of one state: one event, one source, never a FLASH
{
  const two = ["Xinhua", "CGTN"], fx2 = { ...fx, positive: fx.positive.slice(0, 2).map((p, i) => ({ ...p, outlet: two[i] })), negative: [], followup: [] };
  const pl2 = plantedItems(fx2), ms = (await runPage(fx2, pl2)).filter((m) => pl2.pos.some((i) => i.link === m.url));
  r.checks.push({ ok: ms.length === 2 && new Set(ms.map((m) => m.gk)).size === 1, what: `two outlets of one state: matched as one event (${ms.length} rows)` },
    { ok: ms.length > 0 && ms.every((m) => m.ns === 1 && !isFlash(m)), what: `two outlets of one state count as one source and are not a flash (${ms.map((m) => m.ns).join(", ")})` });
}
for (const c of r.checks) { console.log((c.ok ? "PASS " : "FAIL ") + c.what); if (!c.ok) fails++; }
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
