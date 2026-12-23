// A day of military aircraft tracks (tools/trackday_lib.mjs, trackday-v1, owner only).
import assert from "node:assert/strict";
import { step, KEEP_S, AREAS, VERSION, EV_GAP_S, ORB_FRESH_S } from "../tools/trackday_lib.mjs";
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
// orbit finder flags become events on the kept tracks (milpat-v2 via live-drones orbits.json)
const O = (t, pat) => ({ schema: "osap-orbits/1", rules: "milpat-v2", built: new Date(t * 1000).toISOString(), pat });
const P = (k = "orbit", km = 22) => ({ k, rules: "milpat-v2", turn: 700, min: 40, km, c: [24.1, 120.2] });
let g = step(null, [R("ae0001", 24.0, 120.0), R("ae0002", 26.5, 56.4)], T0, O(T0 - 60, { ae0001: P(), ae0bad: P() }));
assert.ok(g.orbits.used && g.orbits.flagged === 1, "only aircraft kept here get events: " + JSON.stringify(g.orbits));
assert.deepEqual(g.ac.ae0001.ev, [{ k: "orbit", t0: T0, t1: T0, lat: 24.1, lon: 120.2, r_km: 22, src: "milpat-v2" }]);
assert.equal(g.ac.ae0002.ev, undefined, "no flag, no events");
assert.ok(!JSON.stringify(g.orbits).includes("ae0"), "the summary names no aircraft");
g = step(g, [R("ae0001", 24.1, 120.1)], T0 + 300, O(T0 + 280, { ae0001: P("orbit", 25) }));
assert.ok(g.ac.ae0001.ev.length === 1 && g.ac.ae0001.ev[0].t1 === T0 + 300 && g.ac.ae0001.ev[0].r_km === 25, "the same shape seen again within the gap stretches the event");
g = step(g, [R("ae0001", 24.2, 120.1)], T0 + 600, O(T0 + 590, { ae0001: P("racetrack", 140) }));
assert.ok(g.ac.ae0001.ev.length === 2 && g.ac.ae0001.ev[1].k === "racetrack", "a different shape starts a new event");
g = step(g, [R("ae0001", 24.2, 120.2)], T0 + 600 + EV_GAP_S + 300, O(T0 + 600 + EV_GAP_S + 290, { ae0001: P("racetrack", 140) }));
assert.equal(g.ac.ae0001.ev.length, 3, "the same shape after a gap longer than " + EV_GAP_S + " s is a new event");
const stale = step(g, [R("ae0001", 24.3, 120.2)], T0 + 5000, O(T0 + 5000 - ORB_FRESH_S - 60, { ae0001: P() }));
assert.ok(!stale.orbits.used && /too old/.test(stale.orbits.why) && stale.ac.ae0001.ev.length === 3, "a stale finder result adds nothing");
const none = step(g, [R("ae0001", 24.3, 120.2)], T0 + 5000, null);
assert.ok(!none.orbits.used && none.ac.ae0001.ev.length === 3, "without the finder's file, tracks and earlier events stay");
const junk = step(null, [R("ae0001", 24.0, 120.0)], T0, O(T0, { ae0001: { k: "zigzag", c: [24, 120] }, ae0002: null }));
assert.equal(junk.ac.ae0001.ev, undefined, "unknown shapes are ignored");
// events roll off at the 24-hour cut with the points: an aircraft still heard keeps only events that ended inside the day
let h = step(null, [R("ae0007", 24.0, 120.0)], T0, O(T0, { ae0007: P() }));
h = step(h, [R("ae0007", 24.0, 120.1)], T0 + KEEP_S - 100);
assert.equal(h.ac.ae0007.ev.length, 1);
h = step(h, [R("ae0007", 24.0, 120.2)], T0 + KEEP_S + 100);
assert.ok(h.ac.ae0007 && h.ac.ae0007.ev === undefined, "an event that ended before the 24-hour cut drops out");
// locked: owner only, not grantable, data and asset behind the lock
const L = LOCKED.find((x) => x.id === "trackday");
assert.ok(L && L.groups.length === 0, "trackday is locked with no group");
assert.ok(!GRANTABLE.includes("trackday"), "not grantable by name");
assert.ok(lockedLive("live-air", "trackday.json") && lockedAsset("assets/osap-trackday.js"));
console.log("trackday tests passed");
