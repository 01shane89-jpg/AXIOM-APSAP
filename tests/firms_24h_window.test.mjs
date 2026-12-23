// SITREP gap 17 Dec 2026: NASA's "24h" files held passes up to 30 hours old (15 Dec 22:48Z at 17 Dec 04:59Z), and the heat panel
// labelled them "past 24 hours". A detection older than 24 h before the run's stamp is now left out and counted.
import assert from "node:assert/strict";
import fs from "node:fs";
import { run } from "../tools/conflict_extras/russia-ukraine.mjs";

const HDR = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight\n";
const row = (la, lo, d, t) => la + "," + lo + ",330,0.4,0.4," + d + "," + t + ",N21,VIIRS,n,2.0NRT,290,5,N\n";
const get = async (url) => {
  if (/J2_.*Russia_Asia/.test(url)) return HDR + row(51.1393, 37.9276, "2026-12-15", "2248") + row(52.5567, 39.5705, "2026-12-16", "2311") + row(51.1404, 37.9314, "2026-12-16", "0500");
  if (/firms/.test(url)) return HDR;
  throw new Error("offline in test");
};
const conflict = JSON.parse(fs.readFileSync("tools/conflicts.json", "utf8")).conflicts.find((c) => c.id === "russia-ukraine");
const out = await run({ conflict, prev: {}, get, sha256: () => "0".repeat(64), stamp: "2026-12-17 04:59Z", tgItems: () => [],
  readJs: () => null, errMsg: (e) => String(e.message || e) });
const times = out.heat.points.map((p) => p[3]).sort();
assert.deepEqual(times, ["2026-12-16 05:00Z", "2026-12-16 23:11Z"], "only the past 24 hours kept: " + JSON.stringify(times));
assert.equal(out.heat.older_left_out, 1, "the 30-hour-old pass is counted as left out");
assert.equal(out.heat.counts.ru, 2);
console.log("firms 24 h window test passed");
