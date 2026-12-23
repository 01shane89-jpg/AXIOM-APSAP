// Nightly run 16 Dec 2026: the world outlines put Crimea in "ru", so heat inside the occupied area was counted as Russia and
// "Ukraine (occupied)" read 0 for 13-15 Dec. The occupied-area polygon is now asked first; points outside it keep their country.
import assert from "node:assert/strict";
import fs from "node:fs";
import { run } from "../tools/conflict_extras/russia-ukraine.mjs";

const HDR = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight\n";
const row = (la, lo, frp) => la + "," + lo + ",330,0.4,0.4,2026-12-16,0100,N20,VIIRS,n,2.0NRT,290," + frp + ",N\n";
const get = async (url) => {
  if (/J1_.*Russia_Asia/.test(url)) return HDR + row(44.7721, 33.859, 9.1) + row(51.14, 37.93, 8.1) + row(45.43, 36.87, 7.1) + row(48.5, 32.26, 6.1);
  if (/firms/.test(url)) return HDR;
  throw new Error("offline in test");
};
// a rough occupied area: Crimea plus the land bridge (MultiPolygon, [lon, lat]); Belgorod, Taman and Kropyvnytskyi lie outside it
const areas = { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "MultiPolygon", coordinates: [[[[32.4, 44.3], [36.7, 44.3], [36.7, 47.8], [32.4, 47.8], [32.4, 44.3]]]] } }] };
const front = { current: { kind: "areas", areas } };
const conflict = JSON.parse(fs.readFileSync("tools/conflicts.json", "utf8")).conflicts.find((c) => c.id === "russia-ukraine");
const out = await run({ conflict, prev: {}, get, sha256: () => "0".repeat(64), stamp: "2026-12-16 05:00Z", tgItems: () => [],
  readJs: (p) => (/front\/russia-ukraine/.test(p) ? front : null), errMsg: (e) => String(e.message || e) });
const at = (la, lo) => out.heat.points.find((p) => p[0] === la && p[1] === lo);
const crimea = at(44.7721, 33.859), belgorod = at(51.14, 37.93), taman = at(45.43, 36.87), central = at(48.5, 32.26);
assert.ok(crimea && crimea[6] === "ua" && crimea[7] === 1, "Crimea point counts as Ukraine (occupied): " + JSON.stringify(crimea));
assert.ok(belgorod && belgorod[6] === "ru" && belgorod[7] === 0, "Belgorod point stays Russia: " + JSON.stringify(belgorod));
// Taman sits outside the occupied area; the coarse outlines miss it, so the old shore rule applies (left out, as before the fix)
assert.ok(!taman || (taman[6] === "ru" && taman[7] === 0), "Taman point is never counted as Ukraine: " + JSON.stringify(taman));
assert.ok(central && central[6] === "ua" && central[7] === 0, "central Ukraine point is Ukraine, not occupied: " + JSON.stringify(central));
assert.equal(out.heat.counts.occ, 1, "occupied count is 1, not 0");
console.log("firms Crimea occupied test passed");
