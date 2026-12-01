// Radar coverage sums (assets/osap-radarcov.js) and the terrain engine's "lowest height seen" (minH,
// assets/terrain/viewshed-engine.js), on made-up ground with answers worked out by hand.
// Run from the repo root: node tests/radarcov.test.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const VS = require("../assets/terrain/viewshed-engine.js");
const M = require("../assets/osap-radarcov.js");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const near = (a, b, t) => Math.abs(a - b) <= t;
function grid(half, cell, f) {
  const n = half * 2 + 1, E = new Float32Array(n * n), rowM = new Float32Array(n).fill(cell);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) E[j * n + i] = f((i - half) * cell, (half - j) * cell);
  return { E, n, rowM, cell, half };
}
const idx = (g, eM, nM) => (g.half - Math.round(nM / g.cell)) * g.n + g.half + Math.round(eM / g.cell);

/* 1. the radar horizon: the usual 4/3 Earth rule of thumb d_km = 4.12 (sqrt h1 + sqrt h2) */
{
  const d = M.horizon(10, 10, 0.25) / 1000, rule = 4.12 * (Math.sqrt(10) + Math.sqrt(10));
  ok(near(d, rule, 0.3), "horizon 10 m to 10 m at k = 0.25: " + d.toFixed(1) + " km (rule of thumb " + rule.toFixed(1) + ")");
  ok(near(M.horizon(10, 10000, 0.25) / 1000, 425, 3), "horizon 10 m radar, 10 km target: about 425 km (Ream brief)");
  ok(near(M.horizon(275, 10, 0.25) / 1000, 82, 2), "horizon 275 m hilltop, 10 m target: about 82 km (Ream brief)");
  ok(M.horizon(10, 10, 0) < M.horizon(10, 10, 0.25), "no refraction gives a shorter horizon");
}

/* 2. flat ground, no curve: seen at ground level everywhere (minH 0), outside the range NaN */
{
  const g = grid(100, 30, () => 50);
  const r = VS.viewshed(g, { obsH: 10, tgtH: 0, radius_m: 2500 });
  ok(r.minH && r.minH.length === g.n * g.n, "engine returns minH per cell");
  ok(r.minH[idx(g, 2000, 0)] === 0 && r.minH[idx(g, 0, -2400)] === 0, "flat: lowest height seen is ground level");
  ok(!(r.minH[idx(g, 2900, 0)] === r.minH[idx(g, 2900, 0)]), "flat: outside the range has no answer (NaN)");
  const t = M.tally(r.cls, r.minH, 30);
  ok(t.blind === 0 && t.unknown === 0 && t.seen === t.cells && t.cells === r.stats.cells, "tally: all seen at 30 m");
}

/* 3. a 50 m wall 1 km east: behind it the lowest height seen follows the line over the wall top
      (radar 60 m, wall top 100 m at ~990-1005 m: at 2,520 m the line is 60 + 40 x 2520 / 990 = 162 m, so about 112 m above 50 m ground) */
{
  const g = grid(100, 30, (e) => (e >= 990 && e <= 1020 ? 100 : 50));
  const r = VS.viewshed(g, { obsH: 10, tgtH: 0, radius_m: 2900 });
  const m = r.minH[idx(g, 2520, 0)];
  ok(near(m, 112, 6), "wall: lowest height seen 2.5 km behind it about 112 m (" + m.toFixed(1) + ")");
  ok(r.minH[idx(g, 600, 0)] === 0, "wall: in front of it, ground level");
  const lo = M.tally(r.cls, r.minH, 30), hi = M.tally(r.cls, r.minH, 300);
  ok(lo.blind > 0 && hi.blind === 0, "wall: blind ground at 30 m, none at 300 m (" + lo.blind + " cells)");
  /* minH agrees with the viewshed at that height: seen exactly where the viewshed says visible */
  const v = VS.viewshed(g, { obsH: 10, tgtH: 80, radius_m: 2900 });
  let agree = 0, all = 0;
  for (let p = 0; p < v.cls.length; p++) { if (v.cls[p] !== VS.VIS && v.cls[p] !== VS.MASK) continue; all++; if ((r.minH[p] <= 80) === (v.cls[p] === VS.VIS)) agree++; }
  ok(agree === all, "minH <= 80 m matches the 80 m viewshed on every cell (" + agree + "/" + all + ")");
}

/* 4. sea (flat 0 m) with the Earth's curve at k = 0.25: past the antenna's own horizon the lowest height seen grows as
      (d - sqrt(2 Re h1))^2 / (2 Re); 20 m antenna, 60 km out: about 102 m */
{
  const half = 400, cell = 200, g = grid(half, cell, () => 0);
  const r = VS.viewshed(g, { obsH: 20, tgtH: 0, radius_m: 79000, curvature: true, k: 0.25 });
  const Re = VS.R_EARTH / 0.75, d1 = Math.sqrt(2 * Re * 20), d = 60000, want = (d - d1) ** 2 / (2 * Re);
  const m = r.minH[idx(g, 60000, 0)];
  ok(near(m, want, want * 0.03 + 1), "sea: 60 km out the lowest height seen is " + m.toFixed(1) + " m (curve gives " + want.toFixed(1) + ")");
  ok(r.minH[idx(g, 10000, 0)] < 0.5, "sea: inside the antenna's horizon, sea level");
  /* and the horizon sum agrees: a target at that height is right on the horizon */
  ok(near(M.horizon(20, want, 0.25), d, 400), "horizon(20 m, " + want.toFixed(0) + " m) is about 60 km");
}

/* 5. no elevation on the way: unknown, never seen or blind */
{
  const g = grid(60, 30, (e) => (e > 500 && e < 600 ? NaN : 10));
  const r = VS.viewshed(g, { obsH: 10, tgtH: 0, radius_m: 1700 });
  ok(!(r.minH[idx(g, 1200, 0)] === r.minH[idx(g, 1200, 0)]), "no data on the way: minH unknown behind it");
  const t = M.tally(r.cls, r.minH, 100);
  ok(t.unknown > 0 && t.seen + t.blind + t.unknown === t.cells, "tally counts unknown apart");
}

/* 6. cellOf: a point to its cell in a Mercator grid */
{
  const b = [[10, 100], [11, 101]];
  ok(JSON.stringify(M.cellOf(b, 100, 10.999, 100.001)) === "[0,0]" && JSON.stringify(M.cellOf(b, 100, 10.001, 100.999)) === "[99,99]", "cellOf: corners");
  ok(M.cellOf(b, 100, 12, 100.5) === null, "cellOf: outside is null");
  ok(M.band(10) === 0 && M.band(150) === 2 && M.band(20000) === M.BANDS.length - 1, "bands");
}
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
