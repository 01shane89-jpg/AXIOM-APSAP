// Range survey and range card maths (assets/osap-range.js) and the SDZ table (data/range/sdz-small-arms.json): azimuths in
// degrees and mils, true and magnetic both ways, the cone SDZ sketch (dispersion outside each limit out to Distance X, Area A
// round it, the firing line square to the sector), point in polygon, angle of sight; the table's rows are the values read from
// the published guide and nothing else.
// Run: node tests/range.test.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const req = createRequire(import.meta.url);
const C = req("../assets/osap-range.js");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const near = (a, b, t) => Math.abs(a - b) <= t;

ok(near(C.mils(90), 1600, 1e-9) && near(C.mils(-90), 4800, 1e-9) && near(C.mils(360), 0, 1e-9), "NATO mils: 090 = 1600, 270 = 4800, 360 = 0");
ok(near(C.fromTrue(10, "mag", 2), 8, 1e-9) && near(C.toTrue(8, "mag", 2), 10, 1e-9), "2° east declination: 010 true = 008 magnetic and back");
ok(near(C.fromTrue(1, "mag", 3), 358, 1e-9) && near(C.toTrue(358, "mag", 3), 1, 1e-9), "magnetic wraps through north");
ok(near(C.fromTrue(100, "mils", -1), C.mils(101), 1e-9) && near(C.toTrue(C.mils(101), "mils", -1), 100, 1e-9), "mils magnetic with a west declination");
ok(near(C.fromTrue(45, "true", 7), 45, 1e-9) && C.toTrue("x", "mag", 0) === null, "true stays true; nonsense is refused");
ok(C.sector(330, 30) === 60 && C.sector(30, 330) === 300 && C.sector(10, 10) === 0, "sector runs clockwise from left to right");

const fp = [31.0, 35.0];
const pE = C.dest(fp, 90, 1000);
ok(near(C.dist(fp, pE), 1000, 0.5) && near(C.bearing(fp, pE), 90, 0.01), "dest / dist / bearing agree");
ok(near(C.sightMils(10, 1000), 10.19, 0.01), "angle of sight: 10 m up over 1000 m is about 10 mils");

// an M855 range: limits 350 to 010 true, 100 m firing line, Distance X 3437, Area A 100, 5° dispersion
const z = C.sdz({ fp, flw: 100, left: 350, right: 10, x: 3437, a: 100, disp: 5 });
ok(!!z && near(z.mid, 0, 1e-9), "SDZ built, centre line due north");
ok(near(C.local(fp, z.fl[0])[0], -50, 0.5) && near(C.local(fp, z.fl[1])[0], 50, 0.5), "firing line ends 50 m left and right, square to the sector");
ok(near(C.dist(z.fl[0], z.impact[1]), 3437, 1) && near(C.bearing(z.fl[0], z.impact[1]), 345, 0.05), "impact area's left edge: from the left end along left - 5° out to Distance X");
ok(near(C.dist(z.fl[1], z.impact[z.impact.length - 2]), 3437, 1) && near(C.bearing(z.fl[1], z.impact[z.impact.length - 2]), 15, 0.05), "right edge: from the right end along right + 5° out to Distance X");
ok(C.inPoly(C.dest(fp, 0, 3000), z.impact) && !C.inPoly(C.dest(fp, 0, 3500), z.impact) && C.inPoly(C.dest(fp, 0, 3500), z.outer), "3000 m out on the centre line is in the impact area; 3500 m is past X but inside Area A");
ok(!C.inPoly(C.dest(fp, 0, 3600), z.outer), "3600 m out is outside the SDZ (X 3437 + A 100)");
ok(!C.inPoly(C.dest(fp, 180, 50), z.outer), "behind the firing line is outside the SDZ");
const side = C.dest(z.fl[0], 345 - 90, 60), sideOut = C.dest(z.fl[0], 345 - 90, 140);
const mid1 = C.dest(side, 345, 1500), mid2 = C.dest(sideOut, 345, 1500);
ok(C.inPoly(mid1, z.outer) && !C.inPoly(mid1, z.impact) && !C.inPoly(mid2, z.outer), "Area A is a 100 m band outside the left dispersion line");
ok(C.sdz({ fp, flw: 0, left: 10, right: 350, x: 3437, a: 100, disp: 5 }) === null, "a sector wider than 180° gives no SDZ");
ok(C.sdz({ fp, flw: 0, left: 350, right: 10, x: 0, a: 100, disp: 5 }) === null, "no Distance X gives no SDZ");
const z0 = C.sdz({ fp, flw: 0, left: 0, right: 0.0001, x: 275, a: 0, disp: 5 });
ok(!!z0 && z0.outer.length === z0.impact.length, "no Area A: the SDZ is the impact area alone");

// the table: every row has the figures the guide prints, and the guide's M855 row is the one OSAP draws
const T = JSON.parse(readFileSync(new URL("../data/range/sdz-small-arms.json", import.meta.url)));
ok(T.schema === "osap-sdz/1" && /DA PAM 385-63/.test(T.source.doctrine) && /range control/i.test(T.source.authority), "table names its source and that range control approves the SDZ");
const ids = new Set(T.weapons.map((w) => w.id));
ok(ids.size === T.weapons.length && T.weapons.every((w) => /^[a-z0-9-]{1,24}$/.test(w.id) && w.x > 0 && w.table && w.media === "earth/water"), "ids unique and well formed; every row has Distance X, its table and earth/water media");
const m855 = T.weapons.find((w) => w.id === "556-m855");
ok(m855 && m855.x === 3437 && m855.a === 100 && m855.vh === 325 && m855.table === "4-7", "M855: X 3437, Area A 100, vertical hazard 325, table 4-7");
const m80 = T.weapons.find((w) => w.id === "762-m80"), m33 = T.weapons.find((w) => w.id === "50-m33");
ok(m80.x === 4100 && m33.x === 6500 && m33.vh === 901, "M80 X 4100; M33 X 6500, vertical hazard 901");
ok(T.weapons.every((w) => w.a == null || w.a === 100), "every small arms row read has Area A 100 m or not required");
if (fails) { console.log(fails + " failed"); process.exit(1); } else console.log("all passed");
