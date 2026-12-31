// A made-up town for the photo place tests: roads, roofs, yards and trees at world coordinates in metres, always the same.
// scene(seed) -> f(x, y) = [grey as the satellite sees it, grey as the photo sees it (other light, roofs repainted)].
export function scene(seed) {
  let s = seed >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const B = [], CELL = 60, N = 60, G = new Map();
  const add = (o) => { const r = Math.hypot(o.w, o.h) / 2; for (let i = Math.floor((o.x - r) / CELL); i <= Math.floor((o.x + r) / CELL); i++) for (let j = Math.floor((o.y - r) / CELL); j <= Math.floor((o.y + r) / CELL); j++) { const k = i * 1000 + j; if (!G.has(k)) G.set(k, []); G.get(k).push(o); } B.push(o); };
  for (let i = -N; i < N; i++) for (let j = -N; j < N; j++) {
    const n = rnd() < 0.2 ? 0 : 1 + (rnd() * 2 | 0);
    for (let k = 0; k < n; k++) add({ x: (i + 0.2 + rnd() * 0.6) * CELL, y: (j + 0.2 + rnd() * 0.6) * CELL, w: 8 + rnd() * 34, h: 8 + rnd() * 24, a: (rnd() < 0.7 ? 0.2 : 1.1) + rnd() * 0.1, m: 60 + rnd() * 180, p: 40 + rnd() * 190 });
  }
  const roads = Array.from({ length: 26 }, () => { const a = rnd() * Math.PI; return { c: Math.cos(a), s: Math.sin(a), d: (rnd() - 0.5) * 3200, w: 3 + rnd() * 6 }; });
  return (x, y) => {
    let m = 110, p = 95; for (const r of roads) if (Math.abs(x * r.c + y * r.s - r.d) < r.w) { m = 165; p = 60; }
    for (const o of G.get(Math.floor(x / CELL) * 1000 + Math.floor(y / CELL)) || []) { const dx = x - o.x, dy = y - o.y, c = Math.cos(o.a), t = Math.sin(o.a); if (Math.abs(dx * c + dy * t) < o.w / 2 && Math.abs(-dx * t + dy * c) < o.h / 2) { m = o.m; p = o.p; } }
    return [m, p];
  };
}
/** The scene as a grey picture. pick 0 = satellite, 1 = photo. The photo's centre (cx, cy), metres a pixel, and how far it is turned clockwise to lie north up. */
export function render(f, pick, w, h, cx, cy, mpp, rot = 0, noise = 0) {
  const d = new Float32Array(w * h), c = Math.cos(rot * Math.PI / 180), t = Math.sin(rot * Math.PI / 180); let s = 7;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = (x - (w - 1) / 2) * mpp, v = (y - (h - 1) / 2) * mpp; s = (s * 1664525 + 1013904223) >>> 0; d[y * w + x] = f(cx + u * c - v * t, cy + u * t + v * c)[pick] + (s / 4294967296 - 0.5) * noise; }
  return { d, w, h };
}
/** The scene through a camera `H` metres above (ex, ey), looking `tilt` degrees below level toward `az` (0 = north), leaning `roll`, `f` = focal length in pixels. Sky is pale. */
export function renderSlant(f, w, h, cam, noise = 0) {
  const R = Math.PI / 180, d = new Float32Array(w * h), st = Math.sin(cam.tilt * R), ct = Math.cos(cam.tilt * R), ca = Math.cos(cam.az * R), sa = Math.sin(cam.az * R), cr = Math.cos((cam.roll || 0) * R), sr = Math.sin((cam.roll || 0) * R); let s = 7;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0; for (const [i, j] of [[-0.25, -0.25], [0.25, 0.25]]) {
      const a = (x + i - (w - 1) / 2) / cam.f, b = (y + j - (h - 1) / 2) / cam.f, r = a * cr + b * sr, q = -a * sr + b * cr, dn = st + q * ct; if (dn < 0.02) { v += 105; continue; }
      const X = r / dn * cam.H, F = (ct - q * st) / dn * cam.H; v += f(cam.ex + X * ca + F * sa, cam.ey + X * sa - F * ca)[1] / 2;
    }
    s = (s * 1664525 + 1013904223) >>> 0; d[y * w + x] = v + (s / 4294967296 - 0.5) * noise;
  }
  return { d, w, h };
}
