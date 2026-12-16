// A day of military aircraft tracks (tools/trackday_lib.mjs, trackday-v1, owner only).
import assert from "node:assert/strict";
import { step, KEEP_S, AREAS, VERSION } from "../tools/trackday_lib.mjs";
import { LOCKED, GRANTABLE, lockedLive, lockedAsset } from "../tools/locked.mjs";

// row: hex, cs, reg, t, desc, lat, lon, alt, gs, trk, pos, src, sqk, cat, fl
const R = (hex, lat, lon, fl = 1, cs = "RCH123", t = "C17") => [hex, cs, "05-5140", t, "Boeing C-17", lat, lon, 28000, 420, 90, 0, 0, null, "A5", fl];
const T0 = 1_797_000_000;
let f = step(null, [R("ae0001", 24.0, 120.0), R("ae0002", 26.5, 56.4), R("ae0003", 24.0, 120.0, 0), R("ae0004", 10, 10), R("ae0005", 24.1, 120.1, 1 | 4)], T0);
assert.equal(f.schema, "osap-trackday/1"); assert.equal(f.v, VERSION);
assert.deepEqual(Object.keys(f.ac).sort(), ["ae0001", "ae0002"], "military, airborne, inside an area only");
assert.equal(f.ac.ae0001.area, "taiwan"); assert.equal(f.ac.ae0002.area, "gulf");
assert.deepEqual(f.ac.ae0001.p[0], [T0, 24, 120, 28000]);
f = step(f, [R("ae0001", 24.2, 120.3)], T0 + 300);
assert.equal(f.ac.ae0001.p.length, 2, "next sweep adds a point");
assert.equal(f.ac.ae0002.p.length, 1, "an aircraft not heard keeps its earlier points");
f = step(f, [], T0 + KEEP_S + 600);
assert.equal(f.ac.ae0001, undefined, "points older than 24 h drop out");
assert.ok(f.sweeps.length === 1 && f.sweeps[0][1] === 0, "sweep lines older than 24 h drop out too");
// tools, not targets: nothing kept inside an active war zone, and no area overlaps one
const ua = step(null, [R("ae0009", 48.5, 35.0)], T0);
assert.equal(Object.keys(ua.ac).length, 0, "a point in Ukraine is not kept");
for (const a of AREAS) assert.ok(!(a.box[0] < 41.6 && a.box[2] > 21.5 && a.box[1] < 53.8 && a.box[3] > 43), a.id + " does not reach the Ukraine war-zone box");
// locked: owner only, not grantable, data and asset behind the lock
const L = LOCKED.find((x) => x.id === "trackday");
assert.ok(L && L.groups.length === 0, "trackday is locked with no group");
assert.ok(!GRANTABLE.includes("trackday"), "not grantable by name");
assert.ok(lockedLive("live-air", "trackday.json") && lockedAsset("assets/osap-trackday.js"));
console.log("trackday tests passed");
