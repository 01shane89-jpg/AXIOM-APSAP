/* AXIOM OSAP · Find the place in a photo, pure matcher (rules "photoplace-v1"). No page code here: assets/osap-photoplace.js reads the
   picture and the satellite tiles and draws the results, assets/osap-photoplace-worker.js runs this file off the page's thread, and
   tests/photoplace.test.mjs runs it under node. OWNER-ONLY (tools/locked.mjs "photoplace").

   What it does: takes an overhead photo (drone, aircraft, satellite) and a north-up grey satellite picture of the search box, and looks
   for the turn, size and position at which the lines in the two agree.
   1. Lines, not brightness. Each pixel becomes the direction of the edge through it, as a doubled angle, weighted by how strong the
      edge is against its surroundings. A dark roof on pale ground and a pale roof on dark ground give the same value, so another
      season, camera, year or a black and white photo does not matter much.
   2. Coarse search. The photo is shrunk to about 110 pixels across and compared at every turn (5 degree steps), at six sizes around
      the analyst's estimate of the ground it covers, everywhere in the box (by Fourier transform).
   3. Fine search. The best places are compared again at twice the detail with small changes of turn and size.
   4. Independent check. The photo is cut into 24 pieces and each piece is allowed to look for its own best spot nearby. At the right
      place most pieces land where the whole photo says they should; at a wrong place they scatter. The grade rests on how many agree
      and on the lead over the next best place.
   What it cannot do: a photo taken from the ground or at a steep slant (the outlines no longer fit a flat picture), a place outside the
   box, a place that was rebuilt, open water, forest, sand or rows of identical houses. It returns "none" when the check fails; the
   thresholds (GRADE) come from tests with known answers, docs/PHOTO_PLACE.md. */
(function (root) {
  "use strict";
  var RULES = "photoplace-v1", R = Math.PI / 180, WORK = 110, STEP = 5, SCALES = [0.8, 0.87, 0.94, 1.02, 1.1, 1.2], MAXN = 2048;
  var GRADE = { strong: 4.5, lead: 1.5, possible: 3 };

  /* ---- Fourier transform: in place, radix 2, on Float32 real and imaginary parts ---- */
  var tw = {};
  function twiddle(n) {
    if (tw[n]) return tw[n];
    var c = new Float32Array(n / 2), s = new Float32Array(n / 2), rev = new Uint32Array(n), bits = Math.round(Math.log2(n)), i, j, r;
    for (i = 0; i < n / 2; i++) { c[i] = Math.cos(2 * Math.PI * i / n); s[i] = Math.sin(2 * Math.PI * i / n); }
    for (i = 0; i < n; i++) { for (r = 0, j = 0; j < bits; j++) r |= ((i >> j) & 1) << (bits - 1 - j); rev[i] = r; }
    return (tw[n] = { c: c, s: s, rev: rev });
  }
  function fft1(re, im, o, n, inv) {
    var t = twiddle(n), rev = t.rev, C = t.c, S = t.s, i, j, k, x, len, half, step, wr, wi, ar, ai, a, b;
    for (i = 0; i < n; i++) { j = rev[i]; if (j > i) { x = re[o + i]; re[o + i] = re[o + j]; re[o + j] = x; x = im[o + i]; im[o + i] = im[o + j]; im[o + j] = x; } }
    for (len = 2; len <= n; len <<= 1) {
      half = len >> 1; step = n / len;
      for (i = 0; i < n; i += len) for (j = 0, k = 0; j < half; j++, k += step) {
        wr = C[k]; wi = inv ? S[k] : -S[k]; a = o + i + j; b = a + half;
        ar = re[b] * wr - im[b] * wi; ai = re[b] * wi + im[b] * wr;
        re[b] = re[a] - ar; im[b] = im[a] - ai; re[a] += ar; im[a] += ai;
      }
    }
  }
  function flip(a, n) { for (var B = 32, y0 = 0; y0 < n; y0 += B) for (var x0 = y0; x0 < n; x0 += B) for (var y = y0; y < Math.min(n, y0 + B); y++) for (var x = Math.max(x0, y + 1); x < Math.min(n, x0 + B); x++) { var t = a[y * n + x]; a[y * n + x] = a[x * n + y]; a[x * n + y] = t; } }
  /* 2D, left transposed: forward gives the transposed spectrum and inverse takes it back, so one transpose is saved each way.
     rows: only the first `rows` rows hold data (the rest are zero) */
  function fwd(re, im, n, rows) { for (var y = 0; y < (rows || n); y++) fft1(re, im, y * n, n, false); flip(re, n); flip(im, n); for (y = 0; y < n; y++) fft1(re, im, y * n, n, false); }
  function inv(re, im, n) { for (var y = 0; y < n; y++) fft1(re, im, y * n, n, true); flip(re, n); flip(im, n); for (y = 0; y < n; y++) fft1(re, im, y * n, n, true); }

  /* ---- pictures: { d: Float32Array grey 0..255, w, h } ---- */
  function blur(p, sig) {
    var r = Math.max(1, Math.ceil(sig * 2.6)), k = [], s = 0, i, x, y, v, w = p.w, h = p.h, a = new Float32Array(w * h), b = new Float32Array(w * h);
    for (i = -r; i <= r; i++) { v = Math.exp(-i * i / (2 * sig * sig)); k.push(v); s += v; }
    for (i = 0; i < k.length; i++) k[i] /= s;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { for (v = 0, i = -r; i <= r; i++) v += k[i + r] * p.d[y * w + (x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i)]; a[y * w + x] = v; }
    for (y = 0; y < h; y++) for (i = -r; i <= r; i++) { var yy = (y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i) * w, kk = k[i + r], o = y * w; for (x = 0; x < w; x++) b[o + x] += kk * a[yy + x]; }
    return { d: b, w: w, h: h };
  }
  /* mean over a (2r+1) square, edges by the pixels that exist */
  function box(d, w, h, r) {
    var I = new Float64Array((w + 1) * (h + 1)), o = new Float32Array(w * h), x, y, s;
    for (y = 0; y < h; y++) for (s = 0, x = 0; x < w; x++) { s += d[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      o[y * w + x] = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    }
    return o;
  }
  /* shrink by averaging (or stretch, linear): the picture at `k` times its size */
  function resize(p, k) {
    var w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k)), q = k < 0.7 ? blur(p, 0.45 / k) : p, o = new Float32Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) o[y * w + x] = at(q, (x + 0.5) * p.w / w - 0.5, (y + 0.5) * p.h / h - 0.5);
    return { d: o, w: w, h: h };
  }
  function at(p, x, y) {
    x = x < 0 ? 0 : x > p.w - 1.001 ? p.w - 1.001 : x; y = y < 0 ? 0 : y > p.h - 1.001 ? p.h - 1.001 : y;
    var i = x | 0, j = y | 0, a = x - i, b = y - j, o = j * p.w + i, i1 = p.w > 1 ? 1 : 0, j1 = p.h > 1 ? p.w : 0;
    return (p.d[o] * (1 - a) + p.d[o + i1] * a) * (1 - b) + (p.d[o + j1] * (1 - a) + p.d[o + i1 + j1] * a) * b;
  }
  /* edge directions: { re, im } = weight x (cos 2a, sin 2a), weight = the edge against its surroundings, at most 2 */
  function lines(p, sm, r) {
    var g = blur(p, sm), w = p.w, h = p.h, n = w * h, gx = new Float32Array(n), gy = new Float32Array(n), m2 = new Float32Array(n), re = new Float32Array(n), im = new Float32Array(n), d = g.d, x, y, i;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x;
      var a = d[i - w - 1], b = d[i - w], c = d[i - w + 1], e = d[i - 1], f = d[i + 1], q = d[i + w - 1], s = d[i + w], t = d[i + w + 1];
      gx[i] = c + 2 * f + t - a - 2 * e - q; gy[i] = q + 2 * s + t - a - 2 * b - c; m2[i] = gx[i] * gx[i] + gy[i] * gy[i];
    }
    var loc = box(m2, w, h, r);
    for (i = 0; i < n; i++) if (m2[i] > 0) { var m = Math.sqrt(m2[i]), wt = Math.min(2, m / (Math.sqrt(loc[i]) + 4)) / m2[i]; re[i] = wt * (gx[i] * gx[i] - gy[i] * gy[i]); im[i] = wt * 2 * gx[i] * gy[i]; }
    return { re: re, im: im, w: w, h: h };
  }
  /* the photo turned and sized on a square of n pixels (n odd, photo centre in the middle), as lines, zero outside the photo.
     k: square pixels per photo pixel; rot: degrees the photo is turned clockwise to lie north up; hole: optional mask on the photo (1 = ignore) */
  function template(ph, k, rot, hole) {
    var n = Math.ceil(Math.hypot(ph.w, ph.h) * k) + 4; if (!(n & 1)) n++;
    var c = (n - 1) / 2, cs = Math.cos(rot * R) / k, sn = Math.sin(rot * R) / k, q = { d: new Float32Array(n * n), w: n, h: n }, ok = new Uint8Array(n * n), pad = 4 / k, x, y, e = 0, cnt = 0;
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) {
      var u = (x - c) * cs + (y - c) * sn + (ph.w - 1) / 2, v = -(x - c) * sn + (y - c) * cs + (ph.h - 1) / 2;
      q.d[y * n + x] = at(ph, u, v);
      if (u > pad && v > pad && u < ph.w - 1 - pad && v < ph.h - 1 - pad && !(hole && hole[(v | 0) * ph.w + (u | 0)])) ok[y * n + x] = 1;
    }
    var L = lines(q, SM, NEAR);
    for (x = 0; x < n * n; x++) if (!ok[x]) { L.re[x] = 0; L.im[x] = 0; } else { cnt++; e += L.re[x] * L.re[x] + L.im[x] * L.im[x]; }
    L.e = e; L.cnt = cnt; L.ok = ok; return L;
  }
  var SM = 1.2, NEAR = 14;

  function pow2(n) { var p = 32; while (p < n) p <<= 1; return p; }

  /* one share of the coarse search. job { map, photo, mpp, width, hole, turns: [deg, 0..175], scales } -> best places.
     map: grey picture at mpp metres a pixel, north up. Returns [{ s, x, y, scale, rot }] with x, y in map pixels. */
  function prep(map) {
    var n = pow2(Math.max(map.w, map.h)), L = lines(map, SM, NEAR), F = { re: new Float32Array(n * n), im: new Float32Array(n * n) }, e = new Float32Array(map.w * map.h), y, i;
    for (y = 0; y < map.h; y++) { F.re.set(L.re.subarray(y * map.w, (y + 1) * map.w), y * n); F.im.set(L.im.subarray(y * map.w, (y + 1) * map.w), y * n); }
    for (i = 0; i < e.length; i++) e[i] = L.re[i] * L.re[i] + L.im[i] * L.im[i];
    fwd(F.re, F.im, n, map.h);
    return { n: n, F: F, e: e, L: L };
  }
  function coarse(job, tick) {
    var map = job.map, P = prep(map), n = P.n, F = P.F, N2 = n * n, out = [], done = 0, tr = new Float32Array(N2), ti = new Float32Array(N2), cr = new Float32Array(N2), ci = new Float32Array(N2);
    var ph = job.photo, k0 = Math.min(1, WORK * 1.6 / ph.w), small = resize(ph, k0), hole = job.hole ? shrinkHole(job.hole, ph, small) : null;
    job.scales.forEach(function (sc) {
      var k = job.width * sc / job.mpp / small.w, half = Math.round(Math.sqrt(small.w * small.h) * k / 2), E = box(P.e, map.w, map.h, half);
      job.turns.forEach(function (rot) {
        var T = template(small, k, rot, hole), m = T.w, c = (m - 1) / 2, x, y, i, j;
        if (m < Math.min(n, map.w, map.h) && T.cnt > 200) {
          tr.fill(0); ti.fill(0);
          for (y = 0; y < m; y++) { tr.set(T.re.subarray(y * m, (y + 1) * m), y * n); ti.set(T.im.subarray(y * m, (y + 1) * m), y * n); }
          fwd(tr, ti, n, m);
          /* a half turn leaves edge directions as they are and mirrors the positions, so its transform is this one read backwards */
          for (var hf = 0; hf < 2; hf++) {
            for (y = 0; y < n; y++) for (x = 0; x < n; x++) {
              i = y * n + x; j = hf ? ((n - y) & (n - 1)) * n + ((n - x) & (n - 1)) : i;
              cr[i] = F.re[i] * tr[j] + F.im[i] * ti[j]; ci[i] = F.im[i] * tr[j] - F.re[i] * ti[j];
            }
            inv(cr, ci, n);
            /* centre of the photo at (x + c): shift differs for the mirrored one */
            var top = [];
            for (y = Math.ceil(half); y < map.h - half; y++) for (x = Math.ceil(half); x < map.w - half; x++) {
              var ox = hf ? x + c : x - c, oy = hf ? y + c : y - c; ox = (ox + n) & (n - 1); oy = (oy + n) & (n - 1);
              var v = cr[oy * n + ox] / N2 / Math.sqrt(Math.max(E[y * map.w + x], 0.25) * T.cnt * T.e);
              if (top.length < 3 || v > top[top.length - 1].s) { push(top, { s: v, x: x, y: y, scale: sc, rot: (rot + 180 * hf) % 360 }, 8, 3); }
            }
            top.forEach(function (t) { out.push(t); });
          }
        }
        done++; if (tick) tick(done / (job.turns.length * job.scales.length));
      });
    });
    return merge(out, 10, 60);
  }
  /* keep the best `max` entries that lie more than `far` pixels apart */
  function push(top, c, far, max) {
    for (var i = 0; i < top.length; i++) if (Math.abs(top[i].x - c.x) <= far && Math.abs(top[i].y - c.y) <= far) { if (top[i].s >= c.s) return; top.splice(i, 1); i--; }
    for (i = top.length; i > 0 && top[i - 1].s < c.s; i--); top.splice(i, 0, c); if (top.length > max) top.pop();
  }
  function merge(list, far, max) {
    var out = []; list.slice().sort(function (a, b) { return b.s - a.s; }).some(function (c) {
      if (!out.some(function (o) { return Math.hypot(o.x - c.x, o.y - c.y) <= far; })) out.push(c); return out.length >= max;
    }); return out;
  }
  function shrinkHole(hole, ph, sm) { var o = new Uint8Array(sm.w * sm.h); for (var y = 0; y < ph.h; y++) for (var x = 0; x < ph.w; x++) if (hole[y * ph.w + x]) o[Math.min(sm.h - 1, y * sm.h / ph.h | 0) * sm.w + Math.min(sm.w - 1, x * sm.w / ph.w | 0)] = 1; return o; }

  /* fine search and the independent check for some coarse places. job { map (finer picture, mpp), photo, width, hole, cands: [{ x, y (map pixels of THIS map), scale, rot }] } */
  function fine(job, tick) {
    var map = job.map, k1 = Math.min(1, job.width / job.mpp / job.photo.w * 1.5), small = resize(job.photo, k1), hole = job.hole ? shrinkHole(job.hole, job.photo, small) : null, res = [], reach = job.reach || 14;
    job.cands.forEach(function (c, ci) {
      var best = null;
      function look(rot, sc, x0, y0, r) {
        var T = template(small, job.width * sc / job.mpp / small.w, rot, hole), g = around(map, x0, y0, (T.w - 1) / 2 + r), q = corr(g, T, r);
        if (q && (!best || q.s > best.s)) best = { s: q.s, x: Math.round(x0) + q.dx, y: Math.round(y0) + q.dy, rot: rot, scale: sc };
      }
      [-2.5, 0, 2.5].forEach(function (dr) { [0.96, 1, 1.04].forEach(function (f) { look(c.rot + dr, c.scale * f, c.x, c.y, reach); }); });
      if (best) { var b = best; [-1.25, 0, 1.25].forEach(function (dr) { [0.98, 1, 1.02].forEach(function (f) { if (dr || f !== 1) look(b.rot + dr, b.scale * f, b.x, b.y, 3); }); }); }
      if (best) {
        var ck = pieces(map, small, job.width * best.scale / job.mpp / small.w, best, hole);
        res.push({ s: best.s, x: best.x, y: best.y, rot: ((best.rot % 360) + 360) % 360, scale: best.scale, agree: ck.agree, of: ck.of, odds: ck.odds, pieces: ck.pieces });
      }
      if (tick) tick((ci + 1) / job.cands.length);
    });
    return res;
  }
  /* the lines of the map around a point, on a square of side 2h+1 */
  function around(map, x, y, h) {
    h = Math.ceil(h); var cx = Math.round(x), cy = Math.round(y), pad = NEAR + 4, n = 2 * (h + pad) + 1, q = { d: new Float32Array(n * n), w: n, h: n };
    for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) { var u = cx - h - pad + i, v = cy - h - pad + j; q.d[j * n + i] = map.d[(v < 0 ? 0 : v >= map.h ? map.h - 1 : v) * map.w + (u < 0 ? 0 : u >= map.w ? map.w - 1 : u)]; }
    var L = lines(q, SM, NEAR), m = 2 * h + 1, o = { re: new Float32Array(m * m), im: new Float32Array(m * m), w: m, h: m };
    for (j = 0; j < m; j++) { var a = (j + pad) * n + pad; o.re.set(L.re.subarray(a, a + m), j * m); o.im.set(L.im.subarray(a, a + m), j * m); }
    return o;
  }
  /* direct comparison of template T with the square g for shifts within r (g is 2r larger than T) */
  function corr(g, T, r) {
    var pts = T.pts || (T.pts = strongest(T, 2500)), n = T.w, off = (g.w - n) / 2 | 0, best = null;
    function sc(dx, dy) {
      var s = 0, e = 0;
      for (var i = 0; i < pts.length; i++) { var p = pts[i], x = p % n, y = (p / n) | 0, o = (y + off + dy) * g.w + x + off + dx, a = g.re[o], b = g.im[o]; s += T.re[p] * a + T.im[p] * b; e += a * a + b * b; }
      return e > 0 ? s / Math.sqrt(e * T.pe) : 0;
    }
    if (!pts.length) return null;
    for (var st = r > 4 ? 2 : 1, dy = -r; dy <= r; dy += st) for (var dx = -r; dx <= r; dx += st) { var v = sc(dx, dy); if (!best || v > best.s) best = { s: v, dx: dx, dy: dy }; }
    if (st > 1) { var b0 = best; for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) if ((dx || dy) && Math.abs(b0.dx + dx) <= r && Math.abs(b0.dy + dy) <= r) { v = sc(b0.dx + dx, b0.dy + dy); if (v > best.s) best = { s: v, dx: b0.dx + dx, dy: b0.dy + dy }; } }
    return best;
  }
  /* an even sample of the template's pixels (every k-th inside the photo), and their energy */
  function strongest(T, max) {
    var p = [], n = T.w * T.h, st = Math.max(1, Math.floor(T.cnt / max)), c = 0; T.pe = 0;
    for (var i = 0; i < n; i++) if (T.ok[i] && (c++ % st) === 0) { p.push(i); T.pe += T.re[i] * T.re[i] + T.im[i] * T.im[i]; }
    return p;
  }
  /* the independent check: 6 x 4 pieces of the photo, each free to move up to RP pixels; a piece agrees when its best spot is within TOL */
  var RP = 9, TOL = 2;
  function pieces(map, ph, k, pose, hole) {
    var T = template(ph, k, pose.rot, hole), n = T.w, c = (n - 1) / 2, g = around(map, pose.x, pose.y, c + RP), cs = Math.cos(pose.rot * R), sn = Math.sin(pose.rot * R), nx = 6, ny = 4, cell = [], out = [], i, x, y;
    for (i = 0; i < nx * ny; i++) cell.push([]);
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) if (T.ok[y * n + x]) {
      var u = ((x - c) * cs + (y - c) * sn) / k / ph.w + 0.5, v = (-(x - c) * sn + (y - c) * cs) / k / ph.h + 0.5;
      cell[Math.min(ny - 1, Math.max(0, v * ny | 0)) * nx + Math.min(nx - 1, Math.max(0, u * nx | 0))].push(y * n + x);
    }
    var agree = 0, of = 0, off = (g.w - n) / 2 | 0;
    cell.forEach(function (p, ix) {
      var e = 0; p.forEach(function (o) { e += T.re[o] * T.re[o] + T.im[o] * T.im[o]; });
      if (p.length < 120 || e / p.length < 0.12) { out.push(null); return; }
      var b = null;
      for (var dy = -RP; dy <= RP; dy++) for (var dx = -RP; dx <= RP; dx++) {
        var s = 0, m = 0; for (i = 0; i < p.length; i++) { var X = p[i] % n, Y = p[i] / n | 0, o = (Y + off + dy) * g.w + X + off + dx, a = g.re[o], q = g.im[o]; s += T.re[p[i]] * a + T.im[p[i]] * q; m += a * a + q * q; }
        s = m > 0 ? s / Math.sqrt(m * e) : 0; if (!b || s > b.s) b = { s: s, dx: dx, dy: dy };
      }
      of++; var ok = Math.hypot(b.dx, b.dy) <= TOL + 0.3; if (ok) agree++;
      out.push({ i: ix, ok: ok, s: +b.s.toFixed(2) });
    });
    return { agree: agree, of: of, odds: tail(agree, of, CHANCE), pieces: out };
  }
  var CHANCE = 0.12; /* how often a piece agrees at a wrong place that already won the fine search */
  /* -log10 of the chance of at least k of n by luck */
  function tail(k, n, p) { if (!n || k <= 0) return 0; var s = 0, c = 1, i; for (i = 0; i <= n; i++) { if (i >= k) s += c * Math.pow(p, i) * Math.pow(1 - p, n - i); c = c * (n - i) / (i + 1); } return s > 0 ? -Math.log(s) / Math.LN10 : 99; }

  /* sort fine results and grade the best one */
  /* extra: how much higher the bars stand when the area searched is bigger than the boxes the grades were tested on */
  function rank(list, far, extra) {
    extra = extra || 0;
    var l = list.slice().sort(function (a, b) { return b.odds - a.odds || b.s - a.s; }), out = [];
    l.forEach(function (c) { if (!out.some(function (o) { return Math.hypot(o.x - c.x, o.y - c.y) <= far; })) out.push(c); });
    var a = out[0], b = out[1], lead = a ? a.odds - (b ? b.odds : 0) : 0;
    var g = !a || a.odds < GRADE.possible + extra ? "none" : a.odds >= GRADE.strong + extra && lead >= GRADE.lead ? "strong" : "possible";
    return { rules: RULES, grade: g, lead: lead, list: out };
  }
  function turns() { var t = []; for (var a = 0; a < 180; a += STEP) t.push(a); return t; }

  /* ---- a drawn area ----
     Each piece is a square small enough for one search. side: metres of one piece for a photo `width` metres across; step: how far apart
     the pieces stand, so a photo on a seam still lies whole inside one of them. */
  function pieceOf(width) { var side = Math.min(4000, Math.floor(width / WORK * 1000)); return { side: side, step: side - Math.ceil(width * 1.5) }; }
  /* the pieces that touch ring ([[lat, lng]...]), nearest its middle first; stops counting past max */
  function cells(ring, step, max) {
    var la = ring.map(function (p) { return p[0]; }), lo = ring.map(function (p) { return p[1]; }), s = Math.min.apply(null, la), n = Math.max.apply(null, la), w = Math.min.apply(null, lo), e = Math.max.apply(null, lo), dy = step / 111195, out = [], my = (s + n) / 2, mx = (w + e) / 2;
    var rows = Math.max(1, Math.ceil((n - s) / dy)), y0 = my - rows * dy / 2;
    for (var r = 0; r < rows; r++) {
      var a = y0 + r * dy, b = a + dy, k = Math.cos(Math.max(Math.abs(a), Math.abs(b)) * R), dx = dy / Math.max(0.02, k), cols = Math.max(1, Math.ceil((e - w) / dx)), x0 = mx - cols * dx / 2;
      for (var c = 0; c < cols; c++) { var x = x0 + c * dx; if (touches(ring, a, x, b, x + dx)) { out.push({ lat: a + dy / 2, lng: x + dx / 2 }); if (max && out.length > max) return out; } }
    }
    return out.sort(function (p, q) { return d2(p) - d2(q); });
    function d2(p) { var u = (p.lng - mx) * Math.cos(my * R), v = p.lat - my; return u * u + v * v; }
  }
  function inside(ring, y, x) { var c = false; for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][0] > y) !== (ring[j][0] > y) && x < (ring[j][1] - ring[i][1]) * (y - ring[i][0]) / (ring[j][0] - ring[i][0]) + ring[i][1]) c = !c; return c; }
  /* an edge of the ring crosses the square, or the square lies wholly inside the ring */
  function touches(ring, s, w, n, e) {
    if (inside(ring, (s + n) / 2, (w + e) / 2)) return true;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var t0 = 0, t1 = 1, y = ring[j][0], x = ring[j][1], dy = ring[i][0] - y, dx = ring[i][1] - x, ok = [[-dy, y - s], [dy, n - y], [-dx, x - w], [dx, e - x]].every(function (q) { if (q[0] === 0) return q[1] >= 0; var t = q[1] / q[0]; if (q[0] < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); return t0 <= t1; });
      if (ok) return true;
    }
    return false;
  }

  /* ---- matching by eye: the analyst marks the same feature on the photo and on the satellite picture ("photoplace-eye-v1") ----
     pairs [{ a: [u, v] photo pixels, b: [e, s] metres east and south of any fixed point }], w, h: the photo's size.
     One turn, one size and one shift must carry every photo mark onto its satellite mark. The test for each pair is where the OTHER pairs
     say it should be, so a pair cannot vouch for itself. A flat overhead photo of the right place passes; a mirror image, a mixed-up pair or
     another place does not. It cannot tell two places with the same layout apart (rows of identical roofs): the panel says so. */
  var EYE = { rules: "photoplace-eye-v1", few: 4, many: 6, share: 0.08, floor: 1.5, spread: 0.12 };
  function sim(ps) {
    var n = ps.length, u = 0, v = 0, e = 0, s = 0, a = 0, b = 0, d = 0;
    ps.forEach(function (p) { u += p.a[0] / n; v += p.a[1] / n; e += p.b[0] / n; s += p.b[1] / n; });
    ps.forEach(function (p) { var x = p.a[0] - u, y = p.a[1] - v, X = p.b[0] - e, Y = p.b[1] - s; a += x * X + y * Y; b += x * Y - y * X; d += x * x + y * y; });
    if (n < 2 || !(d > 1) || !(Math.hypot(a, b) > 0)) return null;
    a /= d; b /= d; return { a: a, b: b, at: function (q) { var x = q[0] - u, y = q[1] - v; return [e + a * x - b * y, s + b * x + a * y]; } };
  }
  /* the area the marks span, as a share of the photo */
  function span(ps, w, h) {
    var q = ps.map(function (p) { return p.a; }).sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), A = 0;
    function half(l) { var o = []; l.forEach(function (c) { while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (c[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (c[0] - o[o.length - 2][0]) <= 0) o.pop(); o.push(c); }); o.pop(); return o; }
    var H = half(q).concat(half(q.slice().reverse())); H.forEach(function (c, i) { var d = H[(i + 1) % H.length]; A += c[0] * d[1] - d[0] * c[1]; });
    return Math.abs(A) / 2 / (w * h);
  }
  function eye(ps, w, h) {
    var f = sim(ps), n = ps.length; if (!f) return { rules: EYE.rules, grade: "none", why: "few", n: n };
    var width = Math.hypot(f.a, f.b) * w, lim = Math.max(EYE.floor, EYE.share * width);
    var miss = ps.map(function (p, i) { if (n < 3) return null; var g = sim(ps.filter(function (_, j) { return j !== i; })); if (!g) return null; var q = g.at(p.a); return Math.hypot(q[0] - p.b[0], q[1] - p.b[1]); });
    var known = miss.filter(function (m) { return m != null; }), worst = known.length ? Math.max.apply(null, known) : null, sp = span(ps, w, h);
    var fits = known.length === n && worst <= lim, why = n < EYE.few ? "few" : !fits ? "miss" : sp < EYE.spread ? "narrow" : n < EYE.many ? "some" : "good";
    return { rules: EYE.rules, grade: why === "good" ? "good" : why === "some" ? "possible" : "none", why: why, n: n, rot: ((Math.atan2(f.b, f.a) / R) % 360 + 360) % 360, width: width, centre: f.at([w / 2, h / 2]), at: f.at, miss: miss, worst: worst, limit: lim, spread: sp };
  }

  var api = { pieceOf: pieceOf, cells: cells, inside: inside, EYE: EYE, eye: eye, RULES: RULES, GRADE: GRADE, WORK: WORK, SCALES: SCALES, MAXN: MAXN, turns: turns, coarse: coarse, fine: fine, rank: rank, merge: merge, resize: resize, template: template, _: { fwd: fwd, inv: inv, tail: tail, lines: lines } };
  root.OSAP_PHOTOPLACE_LIB = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
