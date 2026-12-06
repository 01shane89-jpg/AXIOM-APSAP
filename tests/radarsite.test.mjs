// Where would a radar sit? (assets/osap-radarsite.js): the terrain measures match the training code (tools/radar_site_prior.py)
// on a real 41 x 41 elevation crop (tests/fixtures/radarsite-fixture.json, its features worked out by the training code), and
// the probability sums behave: normalised, the 50 % area inside the 90 % area, the ellipse turned the right way, spots apart.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const M = require("../assets/osap-radarsite.js");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const fx = JSON.parse(fs.readFileSync(new URL("./fixtures/radarsite-fixture.json", import.meta.url)));
const n = 41, E = Float32Array.from(fx.E), F = M.features(E, n, fx.cell);
let worst = 0;
fx.at.forEach(([a, b], q) => { for (let k = 0; k < 7; k++) worst = Math.max(worst, Math.abs(F[k][a * n + b] - fx.f[q][k])); });
ok(worst < 2e-3, "the seven terrain measures match the training code on a real crop (largest difference " + worst.toExponential(1) + ")");
ok(M.bround(2.5) === 2 && M.bround(3.5) === 4 && M.bround(-2.5) === -2 && M.bround(1.4) === 1, "rounding half to even, as the training code does");
// a flat plain with one hill: the hill top is the likeliest cell
const m = 61, H = new Float32Array(m * m).fill(50);
for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const d = Math.hypot(i - 40, j - 20); if (d < 6) H[j * m + i] = 50 + 300 * (1 - d / 6); }
const lg = M.logit(M.features(H, m, 150));
let bi = 0; for (let p = 1; p < lg.length; p++) if (lg[p] > lg[bi]) bi = p;
ok(bi % m === 40 && Math.floor(bi / m) === 20, "on a plain with one hill the hill top scores highest (" + (bi % m) + ", " + Math.floor(bi / m) + ")");
// the ellipse: long axis north-south (az 0) spreads along j, east-west (az 90) along i
const g0 = M.ellLog(m, 150, 30, 30, { a: 6, b: 2, az: 0 }), g90 = M.ellLog(m, 150, 30, 30, { a: 6, b: 2, az: 90 });
ok(g0[(30 + 20) * m + 30] > g0[30 * m + 50] && g90[30 * m + 50] > g90[(30 + 20) * m + 30], "the 95 % ellipse is turned by its azimuth from north");
const P = M.normalise(H, [g0, lg]); let s = 0; for (const v of P) s += v;
ok(Math.abs(s - 1) < 1e-9, "probabilities sum to 1");
const NaNs = Float32Array.from(H); NaNs[5] = NaN; const Pn = M.normalise(NaNs, [g0]);
ok(Pn[5] === 0, "a cell without an elevation value gets no probability");
const h = M.hpd(P, [0.5, 0.9]);
ok(h[0.5][1] < h[0.9][1] && h[0.5][0] >= h[0.9][0], "the 50 % area is smaller than the 90 % area (" + h[0.5][1] + " vs " + h[0.9][1] + " cells)");
const sp = M.spots(P, m, 150, 5, 1500);
ok(sp.length === 5 && sp.every((a, i) => sp.every((b, j) => i === j || Math.hypot(a.i - b.i, a.j - b.j) * 150 >= 1500)) && sp[0].p >= sp[1].p, "five spots, 1.5 km apart at least, likeliest first");
ok(M.MODEL.w.length === 7 && M.MODEL.f.length === 7 && M.MODEL.n === 400, "model site-prior-v1: seven weights, learned from 400 radar sites");
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
