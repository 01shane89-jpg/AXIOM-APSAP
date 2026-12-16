// SITREP gap 16 Dec 2026: NASA's Suomi NPP 24 h files came back with a header and no rows. The conflict tab's heat block must
// say so (empty at source) and leave that satellite out of its source line, not list it as a satellite that saw nothing.
import assert from "node:assert/strict";
import fs from "node:fs";
import { run } from "../tools/conflict_extras/russia-ukraine.mjs";

const HDR = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight\n";
const get = async (url) => {
  if (/firms/.test(url)) {
    if (/SUOMI_/.test(url)) return HDR;                                                    // header only
    if (/J1_.*Europe/.test(url)) return HDR + "48.5000,32.2600,330,0.4,0.4,2026-12-16,0100,N20,VIIRS,n,2.0NRT,290,5.1,N\n";   // central Ukraine
    return HDR;
  }
  throw new Error("offline in test");
};
const conflict = JSON.parse(fs.readFileSync("tools/conflicts.json", "utf8")).conflicts.find((c) => c.id === "russia-ukraine");
const out = await run({ conflict, prev: {}, get, sha256: () => "0".repeat(64), stamp: "2026-12-16 05:00Z", tgItems: () => [], readJs: () => null,
  errMsg: (e) => String(e.message || e) });
const suomi = out.sources.find((s) => s.id === "firms-Suomi NPP");
assert.ok(suomi && suomi.ok === false && /empty at source/.test(suomi.error), "Suomi NPP reported empty at source");
assert.ok(out.heat, "heat block still written from the satellites that had rows");
assert.ok(!/Suomi/.test(out.heat.source), "empty satellite left out of the source line: " + out.heat.source);
assert.match(out.heat.source, /NOAA-20/);
console.log("firms empty-source test passed");
