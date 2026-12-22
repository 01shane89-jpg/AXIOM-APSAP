// How hard the ground shook, rules "shake-v1", fixed and versioned so every shape on the map can be explained.
// Run by tools/refresh_shake.mjs (.github/workflows/refresh-shake.yml).
//
// Source: USGS ShakeMap (public domain) for every earthquake of magnitude 5 and up in the last 30 days, worldwide. ShakeMap is a
// model: it fills in between seismometers and "Did you feel it?" reports with expected shaking for the magnitude, depth and
// ground. It is an estimate, revised for days, not a damage report. Where few instruments exist it rests mostly on the model.
//
// What OSAP does to it: takes the published intensity grid (coverage_mmi_medium_res.covjson, about 100 x 100 points) of the
// version USGS prefers and draws the areas at or above each intensity (Modified Mercalli, MMI). Intensity IV starts at 3.5, V at
// 4.5 and so on, the way USGS rounds a value to its Roman numeral. Below 3.5 (few people notice) nothing is drawn. The numbers
// are not changed; the outlines are a derivative and carry the ShakeMap version they came from.
//
// Only events the USGS lists as earthquakes are asked for: explosions, quarry blasts and nuclear tests are left out on purpose
// (reading blasts from seismometers is an owner-only feature, docs/LOCKED_FEATURES.md).
export const RULES = "shake-v1", SCHEMA = "osap-shake/1";
export const DAYS = 30, MIN_MAG = 5, BANDS = [4, 5, 6, 7, 8, 9, 10];
export const SOURCE = { id: "usgs-shakemap", name: "USGS ShakeMap", url: "https://earthquake.usgs.gov/data/shakemap/", lic: "U.S. Government work, public domain", nc: false };
export const GRID = "download/coverage_mmi_medium_res.covjson";
export const listUrl = (now) => "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&eventtype=earthquake&producttype=shakemap&orderby=time&limit=2000&minmagnitude=" + MIN_MAG +
  "&starttime=" + new Date(now - DAYS * 864e5).toISOString().slice(0, 19);

const r3 = (x) => Math.round(x * 1000) / 1000;
const num = (x) => (x === null || x === undefined || x === "" || !isFinite(+x) ? null : +x);

/** The grid of a ShakeMap coverage file: { nx, ny, lon(i), lat(j), v(i, j), max } or an Error thrown when it is not one. */
export function readGrid(cov) {
  const ax = cov && cov.domain && cov.domain.axes, rg = cov && cov.ranges && cov.ranges.MMI;
  if (!ax || !ax.x || !ax.y || !rg || !Array.isArray(rg.values) || String(rg.axisNames) !== "y,x") throw new Error("not an MMI grid");
  const nx = ax.x.num, ny = ax.y.num, V = rg.values;
  if (!(nx > 1 && ny > 1) || nx * ny !== V.length || nx * ny > 1e6) throw new Error("grid size does not match");
  const at = (a, i) => a.start + (a.stop - a.start) * i / (a.num - 1);
  let max = -Infinity; for (const v of V) if (v !== null && v > max) max = v;
  return { nx, ny, lon: (i) => at(ax.x, i), lat: (j) => at(ax.y, j), v: (i, j) => (V[j * nx + i] === null ? 0 : V[j * nx + i]), max };
}

/** The closed outlines of the area where the grid is at or above lv, as [[lon, lat], ...] rings (first point repeated last).
 *  Fill them together with the even-odd rule: a ring inside another is a hole. The grid's edge closes an area that runs off it. */
export function rings(g, lv) {
  const val = (i, j) => (i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1e9 : g.v(i, j));
  const cl = (n, k) => Math.max(0, Math.min(n - 1, k));
  // a crossing point on the grid line between two neighbouring points; a side off the grid gives the edge point itself
  const cross = (i0, j0, i1, j1) => {
    const a = val(i0, j0), b = val(i1, j1), t = a < -1e8 ? 1 : b < -1e8 ? 0 : (lv - a) / (b - a);
    const x = g.lon(cl(g.nx, i0)) + (g.lon(cl(g.nx, i1)) - g.lon(cl(g.nx, i0))) * t, y = g.lat(cl(g.ny, j0)) + (g.lat(cl(g.ny, j1)) - g.lat(cl(g.ny, j0))) * t;
    return [x, y];
  };
  const next = new Map(), pt = new Map();
  const link = (ka, pa, kb, pb) => { pt.set(ka, pa); pt.set(kb, pb); next.set(ka, kb); };
  for (let j = -1; j < g.ny; j++) for (let i = -1; i < g.nx; i++) {
    const c = [val(i, j), val(i + 1, j), val(i + 1, j + 1), val(i, j + 1)], in_ = c.map((v) => v >= lv);
    const code = in_[0] | in_[1] << 1 | in_[2] << 2 | in_[3] << 3;
    if (code === 0 || code === 15) continue;
    // the four sides of the square; h/v keys are shared with the neighbouring square, so outlines join up exactly
    const S = { b: ["h" + i + "," + j, () => cross(i, j, i + 1, j)], r: ["v" + (i + 1) + "," + j, () => cross(i + 1, j, i + 1, j + 1)],
      t: ["h" + i + "," + (j + 1), () => cross(i, j + 1, i + 1, j + 1)], l: ["v" + i + "," + j, () => cross(i, j, i, j + 1)] };
    const go = (a, b) => link(S[a][0], S[a][1](), S[b][0], S[b][1]());
    // the inside is kept on the left of every step
    const mid = code === 5 || code === 10 ? (c[0] + c[1] + c[2] + c[3]) / 4 >= lv : false;
    switch (code) {
      case 1: go("b", "l"); break; case 2: go("r", "b"); break; case 4: go("t", "r"); break; case 8: go("l", "t"); break;
      case 3: go("r", "l"); break; case 6: go("t", "b"); break; case 12: go("l", "r"); break; case 9: go("b", "t"); break;
      case 14: go("l", "b"); break; case 13: go("b", "r"); break; case 11: go("r", "t"); break; case 7: go("t", "l"); break;
      case 5: if (mid) { go("b", "r"); go("t", "l"); } else { go("b", "l"); go("t", "r"); } break;
      case 10: if (mid) { go("l", "b"); go("r", "t"); } else { go("r", "b"); go("l", "t"); } break;
    }
  }
  const out = [];
  while (next.size) {
    const k0 = next.keys().next().value, ring = []; let k = k0;
    while (next.has(k)) { ring.push(pt.get(k)); const n = next.get(k); next.delete(k); k = n; }
    if (k !== k0) throw new Error("open outline");
    ring.push(ring[0]);
    if (ring.length > 3) out.push(ring);
  }
  return out;
}

/** Fewer points for the same outline (Douglas-Peucker, tolerance in degrees); a closed ring keeps its shape by its two farthest ends. */
export function thin(p, tol) {
  if (p.length < 5) return p;
  const closed = p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1];
  const run = (a) => {
    const keep = new Uint8Array(a.length); keep[0] = keep[a.length - 1] = 1; const st = [[0, a.length - 1]];
    while (st.length) {
      const [s, e] = st.pop(), [x0, y0] = a[s], dx = a[e][0] - x0, dy = a[e][1] - y0, L = dx * dx + dy * dy; let m = 0, mi = -1;
      for (let i = s + 1; i < e; i++) {
        const t = L ? Math.max(0, Math.min(1, ((a[i][0] - x0) * dx + (a[i][1] - y0) * dy) / L)) : 0, d = Math.hypot(a[i][0] - x0 - t * dx, a[i][1] - y0 - t * dy);
        if (d > m) { m = d; mi = i; }
      }
      if (m > tol) { keep[mi] = 1; st.push([s, mi], [mi, e]); }
    }
    return a.filter((_, i) => keep[i]);
  };
  if (!closed) return run(p);
  let far = 0, d = -1; p.forEach((q, i) => { const h = Math.hypot(q[0] - p[0][0], q[1] - p[0][1]); if (h > d) { d = h; far = i; } });
  return run(p.slice(0, far + 1)).concat(run(p.slice(far)).slice(1));
}

/** Every intensity area of a grid: [{ m: 4..10, r: [ring, ...] }], none for an intensity nowhere reached. */
export function bands(cov) {
  const g = readGrid(cov), tol = Math.abs(g.lon(1) - g.lon(0)) * 0.08, out = [];
  for (const m of BANDS) {
    if (g.max < m - 0.5) break;
    const r = rings(g, m - 0.5).map((x) => thin(x, tol).map((q) => [r3(q[0]), r3(q[1])])).filter((x) => x.length > 3);
    if (r.length) out.push({ m, r });
  }
  return out;
}

/** The ShakeMap USGS prefers, from an event's detail file, or null: { v, code, at, review, land, max, grid }. */
export function pickShake(detail) {
  const s = (((detail || {}).properties || {}).products || {}).shakemap, p = s && s[0];
  if (!p || p.status === "DELETE" || !p.contents || !p.contents[GRID]) return null;
  const q = p.properties || {};
  if (q["event-type"] && q["event-type"] !== "ACTUAL") return null; // a practice scenario is not an earthquake
  return { v: num(q.version), code: p.source + ":" + p.code + ":" + p.updateTime, at: new Date(p.updateTime).toISOString(), review: q["review-status"] || q["map-status"] || "",
    land: num(q.maxmmi), max: num(q["maxmmi-grid"]) ?? num(q.maxmmi), grid: p.contents[GRID].url };
}

/** One line of the USGS list to OSAP's event, without its shaking; null when it is not an earthquake of the size kept. */
export function eventOf(f) {
  const p = (f && f.properties) || {}, c = ((f && f.geometry) || {}).coordinates || [];
  if (!f || !f.id || (p.type && p.type !== "earthquake") || !(p.mag >= MIN_MAG) || !isFinite(c[0]) || !isFinite(c[1]) || !isFinite(p.time)) return null;
  return { id: f.id, mag: Math.round(p.mag * 10) / 10, place: String(p.place || "").slice(0, 160), t: new Date(p.time).toISOString(), dep: num(c[2]) === null ? null : Math.round(c[2]),
    la: r3(c[1]), lo: r3(c[0]), url: "https://earthquake.usgs.gov/earthquakes/eventpage/" + encodeURIComponent(f.id), alert: /^(green|yellow|orange|red)$/.test(p.alert || "") ? p.alert : null,
    tsu: p.tsunami ? 1 : 0, rev: p.status || "", upd: p.updated || 0 };
}
