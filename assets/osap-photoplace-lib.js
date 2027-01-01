/* AXIOM OSAP · Find the place in a photo, pure matcher (rules "photoplace-v2"). No page code here: assets/osap-photoplace.js reads the
   picture and the satellite tiles and draws the results, assets/osap-photoplace-worker.js runs this file off the page's thread, and
   tests/photoplace.test.mjs runs it under node. OWNER-ONLY (tools/locked.mjs "photoplace").

   What it does: takes an overhead photo (drone, aircraft, satellite) and a north-up grey satellite picture of the search box, and looks
   for the turn, size and position at which the lines in the two agree.
   1. Lines, not brightness. Each pixel becomes the direction of the edge through it, as a doubled angle, weighted by how strong the
      edge is against its surroundings. A dark roof on pale ground and a pale roof on dark ground give the same value, so another
      season, camera, year or a black and white photo does not matter much. Which side of the edge is brighter is kept beside it and
      counts for less (SIDE): it usually holds too, and it tells places apart that share the same directions.
   2. Coarse search. The photo is shrunk to about 110 pixels across and compared at every turn (5 degree steps), at six sizes around
      the analyst's estimate of the ground it covers, everywhere in the box (by Fourier transform).
   3. Fine search. The best places are compared again at twice the detail with small changes of turn and size.
   4. Independent check. The photo is cut into 24 pieces and each piece is allowed to look for its own best spot nearby. At the right
      place most pieces land where the whole photo says they should; at a wrong place they scatter. The grade rests on how many agree,
      on how far the whole photo's fit stands above the next best place (GAP), and on the lead over that place.
   What it cannot do: a photo taken from the ground or at a steep slant (the outlines no longer fit a flat picture), a place outside the
   box, a place that was rebuilt, open water, forest, sand or rows of identical houses. It returns "none" when the check fails; the
   thresholds (GRADE) come from tests with known answers, docs/PHOTO_PLACE.md. */
(function (root) {
  "use strict";
  var RULES = "photoplace-v2", R = Math.PI / 180, WORK = 110, STEP = 5, SCALES = [0.8, 0.87, 0.94, 1.02, 1.1, 1.2], MAXN = 2048;
  var GRADE = { strong: 5, lead: 1.5, possible: 3.7 };
  /* how far the best place stands above the next one, as GAP x log10 of the ratio, added to what the pieces say */
  var GAP = 15;

  /* ---- Fourier transform: in place, radix 2, on Float32 real and imaginary parts ---- */
  var tw = {};
  function twiddle(n) {
    if (tw[n]) return tw[n];
    var c = new Float32Array(n / 2), s = new Float32Array(n / 2), rev = new Uint32Array(n), bits = Math.round(Math.log2(n)), i, j, r;
    for (i = 0; i < n / 2; i++) { c[i] = Math.cos(2 * Math.PI * i / n); s[i] = Math.sin(2 * Math.PI * i / n); }
    for (i = 0; i < n; i++) { for (r = 0, j = 0; j < bits; j++) r |= ((i >> j) & 1) << (bits - 1 - j); rev[i] = r; }
    return (tw[n] = { c: c, s: s, rev: rev });
  }
  /* radix 4 with one radix 2 pass first when the length is not a power of 4. The digits are still taken in bit-reversed order, so
     the middle two quarters are swapped in the butterfly */
  function fft1(re, im, o, n, inv) {
    var t = twiddle(n), rev = t.rev, C = t.c, S = t.s, sg = inv ? 1 : -1, i, j, k, x, len, q, step, a, b, c, d, w1, v1, w2, v2, w3, v3, ar, ai, br, bi, cr, ci, dr, di, h = n >> 1;
    for (i = 0; i < n; i++) { j = rev[i]; if (j > i) { x = re[o + i]; re[o + i] = re[o + j]; re[o + j] = x; x = im[o + i]; im[o + i] = im[o + j]; im[o + j] = x; } }
    len = 1;
    if (Math.round(Math.log2(n)) & 1) { for (i = o; i < o + n; i += 2) { ar = re[i + 1]; ai = im[i + 1]; re[i + 1] = re[i] - ar; im[i + 1] = im[i] - ai; re[i] += ar; im[i] += ai; } len = 2; }
    for (len *= 4; len <= n; len *= 4) {
      q = len >> 2; step = n / len;
      for (j = 0; j < q; j++) {
        k = j * step; w1 = C[k]; v1 = sg * S[k]; w2 = C[2 * k]; v2 = sg * S[2 * k]; x = 3 * k; if (x >= h) { w3 = -C[x - h]; v3 = -sg * S[x - h]; } else { w3 = C[x]; v3 = sg * S[x]; }
        for (i = o + j; i < o + n; i += len) {
          a = i; b = i + q; c = b + q; d = c + q;
          br = re[b] * w2 - im[b] * v2; bi = re[b] * v2 + im[b] * w2; cr = re[c] * w1 - im[c] * v1; ci = re[c] * v1 + im[c] * w1; dr = re[d] * w3 - im[d] * v3; di = re[d] * v3 + im[d] * w3;
          ar = re[a] + br; ai = im[a] + bi; br = re[a] - br; bi = im[a] - bi; x = cr + dr; dr = cr - dr; cr = x; x = ci + di; di = ci - di; ci = x;
          re[a] = ar + cr; im[a] = ai + ci; re[c] = ar - cr; im[c] = ai - ci;
          re[b] = br - sg * di; im[b] = bi + sg * dr; re[d] = br + sg * di; im[d] = bi - sg * dr;
        }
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
    var g = blur(p, sm), w = p.w, h = p.h, n = w * h, gx = new Float32Array(n), gy = new Float32Array(n), m2 = new Float32Array(n), re = new Float32Array(n), im = new Float32Array(n), bx = new Float32Array(n), by = new Float32Array(n), d = g.d, x, y, i;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x;
      var a = d[i - w - 1], b = d[i - w], c = d[i - w + 1], e = d[i - 1], f = d[i + 1], q = d[i + w - 1], s = d[i + w], t = d[i + w + 1];
      gx[i] = c + 2 * f + t - a - 2 * e - q; gy[i] = q + 2 * s + t - a - 2 * b - c; m2[i] = gx[i] * gx[i] + gy[i] * gy[i];
    }
    var loc = box(m2, w, h, r);
    for (i = 0; i < n; i++) if (m2[i] > 0) { var m = Math.sqrt(m2[i]), wt = Math.min(2, m / (Math.sqrt(loc[i]) + 4)) / m2[i]; re[i] = wt * (gx[i] * gx[i] - gy[i] * gy[i]); im[i] = wt * 2 * gx[i] * gy[i]; bx[i] = SIDE * wt * m * gx[i]; by[i] = SIDE * wt * m * gy[i]; }
    return { re: re, im: im, bx: bx, by: by, w: w, h: h };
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
    for (x = 0; x < n * n; x++) if (!ok[x]) L.re[x] = L.im[x] = L.bx[x] = L.by[x] = 0; else { cnt++; e += power(L, x); }
    L.e = e; L.cnt = cnt; L.ok = ok; return L;
  }
  var SM = 1.2, NEAR = 14;
  /* how much the bright side of an edge counts beside the edge's direction. The direction alone holds when a roof is dark in one picture and
     bright in the other; the bright side tells two edges of a road or a roof apart */
  var SIDE = 0.7;
  function power(L, i) { return L.re[i] * L.re[i] + L.im[i] * L.im[i] + L.bx[i] * L.bx[i] + L.by[i] * L.by[i]; }

  function pow2(n) { var p = 32; while (p < n) p <<= 1; return p; }

  /* one share of the coarse search. job { map, photo, mpp, width, hole, turns: [deg, 0..175], scales } -> best places.
     map: grey picture at mpp metres a pixel, north up. Returns [{ s, x, y, scale, rot }] with x, y in map pixels. */
  function prep(map) {
    var n = pow2(Math.max(map.w, map.h)), L = lines(map, SM, NEAR), F = { re: new Float32Array(n * n), im: new Float32Array(n * n), bx: new Float32Array(n * n), by: new Float32Array(n * n) }, e = new Float32Array(map.w * map.h), y, i;
    for (y = 0; y < map.h; y++) for (var c in F) F[c].set(L[c].subarray(y * map.w, (y + 1) * map.w), y * n);
    for (i = 0; i < e.length; i++) e[i] = power(L, i);
    fwd(F.re, F.im, n, map.h); fwd(F.bx, F.by, n, map.h);
    return { n: n, F: F, e: e, L: L };
  }
  function coarse(job, tick) {
    var map = job.map, P = prep(map), n = P.n, F = P.F, N2 = n * n, out = [], done = 0, tr = new Float32Array(N2), ti = new Float32Array(N2), ur = new Float32Array(N2), ui = new Float32Array(N2), cr = new Float32Array(N2), ci = new Float32Array(N2);
    var ph = job.photo, k0 = Math.min(1, WORK * 1.6 / ph.w), small = resize(ph, k0), hole = job.hole ? shrinkHole(job.hole, ph, small) : null;
    job.scales.forEach(function (sc) {
      var k = job.width * sc / job.mpp / small.w, half = Math.round(Math.sqrt(small.w * small.h) * k / 2), E = box(P.e, map.w, map.h, half);
      job.turns.forEach(function (rot) {
        var T = template(small, k, rot, hole), m = T.w, c = (m - 1) / 2, x, y, i, j;
        if (m < Math.min(n, map.w, map.h) && T.cnt > 200) {
          tr.fill(0); ti.fill(0); ur.fill(0); ui.fill(0);
          for (y = 0; y < m; y++) { tr.set(T.re.subarray(y * m, (y + 1) * m), y * n); ti.set(T.im.subarray(y * m, (y + 1) * m), y * n); ur.set(T.bx.subarray(y * m, (y + 1) * m), y * n); ui.set(T.by.subarray(y * m, (y + 1) * m), y * n); }
          fwd(tr, ti, n, m); fwd(ur, ui, n, m);
          /* a half turn leaves edge directions as they are and mirrors the positions, so its transform is this one read backwards. Only the
             real part of each comparison is used, so both are worked out in one transform: this turn in cr, the half turn in ci */
          for (y = 0; y < n; y++) { var y1 = (n - y) & (n - 1); for (x = 0; x < n; x++) {
            i = y * n + x; j = y1 * n + ((n - x) & (n - 1));
            var fr = F.re[i], fi = F.im[i], gr = F.re[j], gi = F.im[j], pr = tr[i], pi = ti[i], qr = tr[j], qi = ti[j];
            var ar = fr * pr + fi * pi + gr * qr + gi * qi, ai = fi * pr - fr * pi - gi * qr + gr * qi, br = fr * qr + fi * qi + gr * pr + gi * pi, bi = fi * qr - fr * qi - gi * pr + gr * pi;
            /* the bright side: a half turn swaps it, so there it counts with the other sign */
            fr = F.bx[i]; fi = F.by[i]; gr = F.bx[j]; gi = F.by[j]; pr = ur[i]; pi = ui[i]; qr = ur[j]; qi = ui[j];
            ar += fr * pr + fi * pi + gr * qr + gi * qi; ai += fi * pr - fr * pi - gi * qr + gr * qi; br -= fr * qr + fi * qi + gr * pr + gi * pi; bi -= fi * qr - fr * qi - gi * pr + gr * pi;
            cr[i] = (ar - bi) / 2; ci[i] = (ai + br) / 2;
          } }
          inv(cr, ci, n);
          for (var hf = 0; hf < 2; hf++) {
            var cs = hf ? ci : cr;
            /* centre of the photo at (x + c): shift differs for the mirrored one */
            var top = [];
            for (y = Math.ceil(half); y < map.h - half; y++) for (x = Math.ceil(half); x < map.w - half; x++) {
              var ox = hf ? x + c : x - c, oy = hf ? y + c : y - c; ox = (ox + n) & (n - 1); oy = (oy + n) & (n - 1);
              var v = cs[oy * n + ox] / N2 / Math.sqrt(Math.max(E[y * map.w + x], 0.25) * T.cnt * T.e);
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
    if (job.cam) return fineCam(job, tick);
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
  /* the same for a slanted photo. job.photo is the photo itself, job.cam the camera (flatten), job.width the ground across the flattened
     picture. A tilt read off a photo is a few degrees out, which bends the flattened picture, so for the best places the tilt, the lean and
     the lens are adjusted too, within CAM, before the pieces are checked. */
  var CAM = { rules: "photoplace-slant-v1", possible: 4.2, strong: 6, tilt: 5, roll: 3, f: 0.15, top: 14 };
  /* one step of each: tilt, lens (share), lean, turn, height (share). Some go together, because a wrong tilt also looks like a wrong height */
  var MOVES = [[2.5, 0, 0, 0, 0], [0, 0.06, 0, 0, 0], [0, 0, 1.5, 0, 0], [0, 0, 0, 2, 0], [0, 0, 0, 0, 0.04], [2.5, 0, 0, 0, 0.05], [2.5, 0, 0, 0, -0.05], [0, 0, 1.5, 2, 0], [0, 0, 1.5, -2, 0]];
  function fineCam(job, tick) {
    var map = job.map, small = resize(job.photo, Math.min(1, 480 / job.photo.w)), c0 = { f: job.cam.f * small.w / job.photo.w, tilt: job.cam.tilt, roll: job.cam.roll, far: job.cam.far, size: Math.round(Math.min(480, job.width * 1.5 / job.mpp)) }, mask = job.hole ? shrinkHole(job.hole, job.photo, small) : null, memo = {}, top = job.top || CAM.top, total = job.cands.length + top;
    /* the point of the photo that stays put on the ground while the camera is adjusted */
    var U = (small.w - 1) / 2, V = (small.h - 1) * 0.6;
    function flat(c) {
      var k = [c.f.toFixed(1), c.tilt.toFixed(2), c.roll.toFixed(2)].join(); if (memo[k] !== undefined) return memo[k];
      var q = flatten(small, c, mask), a = q && q.at(U, V); if (!a) return memo[k] = null;
      q.ax = a[0] - (q.w - 1) / 2; q.ay = a[1] - (q.h - 1) / 2; q.unit = Math.hypot((U - (small.w - 1) / 2) / c.f, (V - (small.h - 1) / 2) / c.f, 1);
      /* distance to that point in camera heights; metres a photo pixel there go with distance / f */
      var t = c.tilt * R, v = (V - (small.h - 1) / 2) / c.f * Math.cos(c.roll * R); q.dist = q.unit / (Math.sin(t) + v * Math.cos(t)); q.cam = c; return memo[k] = q;
    }
    var q0 = flat(c0), res = []; if (!q0) return res;
    function look(b, q, H, rot, ax, ay, r) { /* H: camera height in metres; ax, ay: the fixed point on the map */
      var k = q.across * H / job.mpp / q.w, T = q.T && q.T.k === k && q.T.rot === rot ? q.T : template(q, k, rot, q.hole); T.k = k; T.rot = rot; q.T = T;
      var cs = Math.cos(rot * R) * k, sn = Math.sin(rot * R) * k, ox = q.ax * cs - q.ay * sn, oy = q.ax * sn + q.ay * cs, x0 = Math.round(ax - ox), y0 = Math.round(ay - oy), g = around(map, x0, y0, (T.w - 1) / 2 + r), z = corr(g, T, r);
      return z && (!b || z.s > b.s) ? { s: z.s, x: x0 + z.dx, y: y0 + z.dy, ax: x0 + z.dx + ox, ay: y0 + z.dy + oy, rot: rot, H: H, q: q } : b;
    }
    job.cands.forEach(function (c, i) {
      var H = job.width * c.scale / q0.across, k = q0.across * H / job.mpp / q0.w, cs = Math.cos(c.rot * R) * k, sn = Math.sin(c.rot * R) * k, ax = c.x + q0.ax * cs - q0.ay * sn, ay = c.y + q0.ax * sn + q0.ay * cs, b = null;
      [-2.5, 0, 2.5].forEach(function (dr) { [0.96, 1, 1.04].forEach(function (f) { b = look(b, q0, H * f, c.rot + dr, ax, ay, 12); }); });
      if (b) res.push(b); if (tick) tick((i + 1) / total);
    });
    res.sort(function (a, b) { return b.s - a.s; });
    var hi = 0; /* the best fit so far: a place far under it after the first round is not worked on further */
    return res.map(function (b, i) {
      if (i < top) {
        [1, 0.5, 0.25].forEach(function (st) {
          if (st < 1 && b.s < 0.6 * hi) return;
          for (var go = 0; go < 5; go++) {
            var was = b.s;
            MOVES.forEach(function (d) { [-st, st].forEach(function (sg) {
              var o = b.q.cam, c = { f: o.f * (1 + sg * d[1]), tilt: o.tilt + sg * d[0], roll: o.roll + sg * d[2], far: c0.far, size: c0.size };
              if (Math.abs(c.tilt - c0.tilt) > CAM.tilt || c.tilt > 90 || c.tilt < 3 || Math.abs(c.roll - c0.roll) > CAM.roll || Math.abs(c.f / c0.f - 1) > CAM.f) return;
              var q = flat(c); if (q) b = look(b, q, b.H * (c.f / o.f) * b.q.dist / q.dist * (1 + sg * d[4]), b.rot + sg * d[3], b.ax, b.ay, 4);
            }); });
            if (b.s - was < 0.004) break;
          }
        });
        hi = Math.max(hi, b.s);
        if (tick) tick((job.cands.length + i + 1) / total);
      }
      var q = b.q, w = q.across * b.H, ck = pieces(map, q, w / job.mpp / q.w, b, q.hole);
      return { s: b.s, x: b.x, y: b.y, rot: ((b.rot % 360) + 360) % 360, scale: w / job.width, agree: ck.agree, of: ck.of, odds: ck.odds, pieces: ck.pieces,
        cam: { f: q.cam.f * job.photo.w / small.w, tilt: q.cam.tilt, roll: q.cam.roll, far: c0.far, size: c0.size }, height: b.H, w: q.w, h: q.h };
    });
  }
  /* the lines of the map around a point, on a square of side 2h+1 */
  function around(map, x, y, h) {
    h = Math.ceil(h); var cx = Math.round(x), cy = Math.round(y), pad = NEAR + 4, n = 2 * (h + pad) + 1, q = { d: new Float32Array(n * n), w: n, h: n };
    for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) { var u = cx - h - pad + i, v = cy - h - pad + j; q.d[j * n + i] = map.d[(v < 0 ? 0 : v >= map.h ? map.h - 1 : v) * map.w + (u < 0 ? 0 : u >= map.w ? map.w - 1 : u)]; }
    var L = lines(q, SM, NEAR), m = 2 * h + 1, o = { re: new Float32Array(m * m), im: new Float32Array(m * m), bx: new Float32Array(m * m), by: new Float32Array(m * m), w: m, h: m };
    for (j = 0; j < m; j++) { var a = (j + pad) * n + pad; ["re", "im", "bx", "by"].forEach(function (c) { o[c].set(L[c].subarray(a, a + m), j * m); }); }
    return o;
  }
  /* direct comparison of template T with the square g for shifts within r (g is 2r larger than T) */
  function corr(g, T, r) {
    var pts = T.pts || (T.pts = strongest(T, 2500)), n = T.w, off = (g.w - n) / 2 | 0, best = null;
    function sc(dx, dy) {
      var s = 0, e = 0;
      for (var i = 0; i < pts.length; i++) { var p = pts[i], x = p % n, y = (p / n) | 0, o = (y + off + dy) * g.w + x + off + dx, a = g.re[o], b = g.im[o], a1 = g.bx[o], b1 = g.by[o]; s += T.re[p] * a + T.im[p] * b + T.bx[p] * a1 + T.by[p] * b1; e += a * a + b * b + a1 * a1 + b1 * b1; }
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
    for (var i = 0; i < n; i++) if (T.ok[i] && (c++ % st) === 0) { p.push(i); T.pe += power(T, i); }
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
      var e = 0; p.forEach(function (o) { e += power(T, o); });
      if (p.length < 120 || e / p.length < 0.12 * (1 + SIDE * SIDE)) { out.push(null); return; }
      var b = null;
      for (var dy = -RP; dy <= RP; dy++) for (var dx = -RP; dx <= RP; dx++) {
        var s = 0, m = 0; for (i = 0; i < p.length; i++) { var X = p[i] % n, Y = p[i] / n | 0, o = (Y + off + dy) * g.w + X + off + dx, a = g.re[o], q = g.im[o], a1 = g.bx[o], q1 = g.by[o], z = p[i]; s += T.re[z] * a + T.im[z] * q + T.bx[z] * a1 + T.by[z] * q1; m += a * a + q * q + a1 * a1 + q1 * q1; }
        s = m > 0 ? s / Math.sqrt(m * e) : 0; if (!b || s > b.s) b = { s: s, dx: dx, dy: dy };
      }
      of++; var ok = Math.hypot(b.dx, b.dy) <= TOL + 0.3; if (ok) agree++;
      out.push({ i: ix, ok: ok, dx: b.dx, dy: b.dy, s: +b.s.toFixed(2) });
    });
    return { agree: agree, of: of, odds: tail(agree, of, CHANCE), pieces: out };
  }
  var CHANCE = 0.12; /* how often a piece agrees at a wrong place that already won the fine search */
  /* -log10 of the chance of at least k of n by luck */
  function tail(k, n, p) { if (!n || k <= 0) return 0; var s = 0, c = 1, i; for (i = 0; i <= n; i++) { if (i >= k) s += c * Math.pow(p, i) * Math.pow(1 - p, n - i); c = c * (n - i) / (i + 1); } return s > 0 ? -Math.log(s) / Math.LN10 : 99; }

  /* sort fine results and grade the best one */
  /* extra: how much higher the bars stand when the area searched is bigger than the boxes the grades were tested on */
  /* A slanted photo has more ways to bend into place, so the pieces alone are not enough: how far the whole photo's fit stands above the next
     best place counts too, as 10 x log10 of the ratio, and the bars are CAM.possible and CAM.strong on the sum. */
  function rank(list, far, extra) {
    extra = extra || 0; var cam = list.some(function (c) { return c.cam; }), top = list.slice().sort(function (a, b) { return b.s - a.s; });
    list.forEach(function (c) {
      var o = top.filter(function (t) { return t !== c && Math.hypot(t.x - c.x, t.y - c.y) > far; })[0], g = o && o.s > 0 && c.s > 0 ? Math.log(c.s / o.s) / Math.LN10 : 0;
      c.gap = c.gap == null ? g : Math.min(c.gap, g); });
    function score(c) { return c.odds + (c.cam ? 10 : GAP) * c.gap; }
    var l = list.slice().sort(function (a, b) { return score(b) - score(a) || b.s - a.s; }), out = [];
    l.forEach(function (c) { if (!out.some(function (o) { return Math.hypot(o.x - c.x, o.y - c.y) <= far; })) out.push(c); });
    out.forEach(function (c) { c.score = score(c); });
    var a = out[0], b = out[1], lead = a ? a.score - (b ? b.score : 0) : 0, G = cam ? CAM : GRADE;
    var g = !a || a.score < G.possible + extra ? "none" : a.score >= G.strong + extra && lead >= GRADE.lead ? "strong" : "possible";
    return { rules: cam ? CAM.rules : RULES, grade: g, lead: lead, list: out };
  }
  function turns() { var t = []; for (var a = 0; a < 180; a += STEP) t.push(a); return t; }

  /* ---- a slanted photo ----
     On flat ground the horizon gives the camera's tilt: it lies tan(tilt) x focal length above the middle of the photo. With the tilt, the
     lens and the height, each photo pixel is one spot on the ground, so the ground part can be laid out as seen from straight above.
     cam { f: focal length in photo pixels, tilt: degrees the camera looks below level (90 = straight down), roll: degrees the horizon
     leans clockwise, far: how many camera heights away the ground is still used }. Lengths come out in camera heights.
     Returns { d, w, h, hole (1 = no ground here), across: ground across the picture, eye: [right, up] from its middle to the spot under the
     camera, at(u, v): photo pixel -> picture pixel or null }. Hills and tall buildings do not lie flat: they smear away from the camera. */
  function flatten(ph, cam, mask) {
    var t = cam.tilt * R, ro = cam.roll * R, st = Math.sin(t), ct = Math.cos(t), cr = Math.cos(ro), sr = Math.sin(ro), f = cam.f, far = cam.far || 4, cx = (ph.w - 1) / 2, cy = (ph.h - 1) / 2, i;
    function ground(u, v) { var a = (u - cx) / f, b = (v - cy) / f, x = a * cr + b * sr, y = -a * sr + b * cr, dn = st + y * ct; if (dn <= 1e-3) return null; return [x / dn, (ct - y * st) / dn]; }
    var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (var gy = 0; gy <= 60; gy++) for (var gx = 0; gx <= 60; gx++) { var g = ground(gx / 60 * (ph.w - 1), gy / 60 * (ph.h - 1)); if (!g || Math.hypot(g[0], g[1]) > far) continue; x0 = Math.min(x0, g[0]); x1 = Math.max(x1, g[0]); y0 = Math.min(y0, g[1]); y1 = Math.max(y1, g[1]); }
    if (x1 <= x0 || y1 <= y0) return null;
    var k = (cam.size || 480) / Math.max(x1 - x0, y1 - y0), w = Math.max(8, Math.round((x1 - x0) * k)), h = Math.max(8, Math.round((y1 - y0) * k)), o = new Float32Array(w * h), hole = new Uint8Array(w * h), n = 0;
    /* far ground is stretched and near ground shrunk: near parts are read from smaller copies of the photo, so they do not flicker */
    var half = [ph]; for (i = 1; i < 5 && half[i - 1].w > 60; i++) half.push(resize(half[i - 1], 0.5));
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var X = x0 + (x + 0.5) / k, F = y1 - (y + 0.5) / k, z = F * ct + st, a = X / z, b = (ct - F * st) / z;
      var q = y * w + x; if (z <= 0 || Math.hypot(X, F) > far) { hole[q] = 1; continue; }
      var u = (a * cr - b * sr) * f + cx, v = (a * sr + b * cr) * f + cy;
      if (u < 1 || v < 1 || u > ph.w - 2 || v > ph.h - 2 || (mask && mask[(v | 0) * ph.w + (u | 0)])) { hole[q] = 1; continue; }
      var den = f / z / k, l = Math.min(half.length - 1, Math.log2(Math.max(1, den))), l0 = l | 0, l1 = Math.min(half.length - 1, l0 + 1), H = half[l0], J = half[l1]; l -= l0; n++;
      o[q] = at(H, (u + 0.5) * H.w / ph.w - 0.5, (v + 0.5) * H.h / ph.h - 0.5) * (1 - l) + (l ? at(J, (u + 0.5) * J.w / ph.w - 0.5, (v + 0.5) * J.h / ph.h - 0.5) * l : 0);
    }
    /* outside: the mean, so no false edge of its own */
    var s = 0; for (i = 0; i < o.length; i++) if (!hole[i]) s += o[i]; s /= Math.max(1, n); for (i = 0; i < o.length; i++) if (hole[i]) o[i] = s;
    return { d: o, w: w, h: h, hole: hole, across: w / k, eye: [-(x0 + x1) / 2, -(y0 + y1) / 2], used: n / (w * h),
      from: function (px, py) { var X = x0 + (px + 0.5) / k, F = y1 - (py + 0.5) / k, z = F * ct + st, a = X / z, b = (ct - F * st) / z; return [(a * cr - b * sr) * f + cx, (a * sr + b * cr) * f + cy]; },
      at: function (u, v) { var g = ground(u, v); return g && Math.hypot(g[0], g[1]) <= far ? [(g[0] - x0) * k - 0.5, (y1 - g[1]) * k - 0.5] : null; } };
  }
  /* how far out, in camera heights, the ground is still used: 4, or for a zoomed-in photo of far ground three times its nearest ground */
  function reach(tilt, f, h) { return Math.max(4, 3 / Math.tan(Math.min(89, tilt + Math.atan(h / 2 / f) / R) * R)); }
  /* the horizon drawn on the photo as two points (they may lie outside it) -> { tilt, roll } */
  function horizon(a, b, w, h, f) { if (b[0] < a[0]) { var c = a; a = b; b = c; } var ro = Math.atan2(b[1] - a[1], b[0] - a[0]), cx = (w - 1) / 2, cy = (h - 1) / 2, d = (cx - a[0]) * -Math.sin(ro) + (cy - a[1]) * Math.cos(ro); return { tilt: Math.atan(d / f) / R, roll: ro / R }; }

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

  /* ---------- where a ground photo was taken (photoplace-stand-v1) ----------
     pairs [{ a: [u, v] photo pixels, b: [e, s] metres east and south of any fixed point }] of upright edges: building corners, poles. lens: the
     lens's focal length in photo pixels from the file, or 0. For a camera held about level, an upright edge's column in the photo gives its
     direction from the camera, whatever its height. The spot, the way it looked and the lens (kept near the file's, or near a phone's) are
     set so the directions fit. Each edge is then tested against the spot the OTHER edges give, as in eye(), in metres sideways. The spread of
     those spots says how exact the answer is.
     A fit is not proof of the place: along a straight street the house corners line up, and another street's corners can fit as well. So
     the marks on the map are moved at random along the way the camera looked, by up to 30 percent of their distance, as if the houses had
     other widths, and fitted again. When more than 10 percent of those made-up layouts fit too, the answer is at most "possible" (why: "alike"). */
  var STAND = { rules: "photoplace-stand-v1", few: 5, many: 7, floor: 3, share: 0.06, loose: 0.25, wide: 0.2, tries: 24, move: 0.3, near: 0.8, alike: 0.1 };
  function gauss(A, b) {
    var n = b.length, M = A.map(function (r, i) { return r.concat(b[i]); });
    for (var i = 0; i < n; i++) {
      var p = i, j, c; for (j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j; if (!(Math.abs(M[p][i]) > 1e-16)) return null;
      var t = M[i]; M[i] = M[p]; M[p] = t; for (j = 0; j < n; j++) if (j !== i) { var k = M[j][i] / M[i][i]; for (c = i; c <= n; c++) M[j][c] -= k * M[i][c]; }
    }
    return M.map(function (r, i) { return r[n] / r[i]; });
  }
  /* q: [east, south, heading, log of the lens in photo widths]; the answer is [share of the width right of the middle, metres ahead] */
  function sight(q, b) { var x = b[0] - q[0], n = q[1] - b[1], s = Math.sin(q[2]), c = Math.cos(q[2]), z = x * s + n * c; return [Math.exp(q[3]) * (x * c - n * s) / z, z]; }
  function stand1(ps, lens) {
    function miss(q) { var r = []; for (var i = 0; i < ps.length; i++) { var t = sight(q, ps[i].b); if (!(t[1] > 0.5)) return null; r.push(t[0] - ps[i].u); } r.push((q[3] - lens[0]) / lens[1] * 0.004); return r; }
    function sq(r) { return r.reduce(function (a, v) { return a + v * v; }, 0); }
    var n = ps.length, mx = 0, my = 0, far = 5, best = [], d, a; ps.forEach(function (p) { mx += p.b[0] / n; my += p.b[1] / n; }); ps.forEach(function (p) { far = Math.max(far, Math.hypot(p.b[0] - mx, p.b[1] - my)); });
    for (d = 0.3; d < 7; d *= 2) for (a = 0; a < 360; a += 20) {
      var q = [mx + Math.sin(a * R) * far * d, my + Math.cos(a * R) * far * d, 0, lens[0]]; q[2] = Math.atan2(mx - q[0], q[1] - my); var r = miss(q); if (!r) continue;
      for (var it = 0, L = 1e-3, c = sq(r), ok = 1; it < 40 && ok; it++) {
        var J = [0.01, 0.01, 1e-5, 1e-5].map(function (e, k) { var t = q.slice(); t[k] += e; t = miss(t); return t && t.map(function (v, i) { return (v - r[i]) / e; }); }); if (J.some(function (j) { return !j; })) break;
        var A = J.map(function (u) { return J.map(function (v) { return u.reduce(function (t, w, k) { return t + w * v[k]; }, 0); }); }), g = J.map(function (u) { return -u.reduce(function (t, w, k) { return t + w * r[k]; }, 0); }); ok = 0;
        for (var tr = 0; tr < 6; tr++) {
          var st = gauss(A.map(function (u, i) { return u.map(function (v, j) { return i === j ? v * (1 + L) + 1e-15 : v; }); }), g), nq = st && q.map(function (v, i) { return v + st[i]; }), nr = nq && miss(nq), nc = nr ? sq(nr) : Infinity;
          if (nc < c) { ok = c - nc > 1e-12; q = nq; r = nr; c = nc; L = Math.max(1e-9, L / 8); break; } L *= 8;
        }
      }
      best.push({ q: q, c: c });
    }
    return best.sort(function (x, y) { return x.c - y.c; });
  }
  /* the share of made-up layouts, moved along the look direction, that fit about as well as these marks do */
  function alike(ps, pr, q, known) {
    function rms(qs, v) { var k = Math.max(1, qs.length - (known ? 3 : 4)); return Math.sqrt(qs.reduce(function (a, p) { var t = sight(v, p.b), d = (t[0] - p.u) * t[1] / Math.exp(v[3]); return a + d * d; }, 0) / k); }
    var lim = Math.max(STAND.near, rms(ps, q)), y = 9, hit = 0; function rnd() { y = y * 16807 % 2147483647; return y / 2147483647; }
    for (var i = 0; i < STAND.tries; i++) {
      var qs = ps.map(function (p) { var d = STAND.move * Math.max(8, sight(q, p.b)[1]) * (2 * rnd() - 1); return { u: p.u, b: [p.b[0] + d * Math.sin(q[2]), p.b[1] - d * Math.cos(q[2])] }; }), g = stand1(qs, pr)[0];
      if (g && rms(qs, g.q) <= lim) hit++;
    }
    return hit / STAND.tries;
  }
  function stand(pairs, w, h, lens) {
    var n = pairs.length, ps = pairs.map(function (p) { return { u: p.a[0] / w - 0.5, b: p.b }; }), pr = lens > 0 ? [Math.log(lens / w), 0.05] : [Math.log(0.85 * Math.max(w, h) / w), 0.3];
    if (n < 4) return { rules: STAND.rules, grade: "none", why: "few", n: n, miss: ps.map(function () { return null; }) };
    var all = stand1(ps, pr), f = all[0]; if (!f) return { rules: STAND.rules, grade: "none", why: "miss", n: n, miss: ps.map(function () { return null; }), worst: null, limit: STAND.floor };
    var q = f.q, dist = ps.reduce(function (a, p) { return a + sight(q, p.b)[1]; }, 0) / n, lim = Math.max(STAND.floor, STAND.share * dist), off = 0;
    var miss = ps.map(function (p, i) {
      var g = stand1(ps.filter(function (_, j) { return j !== i; }), pr)[0]; if (!g) return Infinity; off = Math.max(off, Math.hypot(g.q[0] - q[0], g.q[1] - q[1]));
      var t = sight(g.q, p.b); return t[1] > 0 ? Math.abs(t[0] - p.u) * t[1] / Math.exp(g.q[3]) : Infinity;
    });
    /* a second spot, well away from the first, that fits about as well */
    var rms = Math.sqrt(f.c / n), two = all.some(function (o) { return Math.sqrt(o.c / n) < Math.max(0.006, rms * 1.5) && Math.hypot(o.q[0] - q[0], o.q[1] - q[1]) > Math.max(15, 2 * off); });
    var us = ps.map(function (p) { return p.u; }), sp = Math.max.apply(null, us) - Math.min.apply(null, us), worst = Math.max.apply(null, miss);
    var why = n < STAND.few ? "few" : worst > lim ? "miss" : sp < STAND.wide ? "narrow" : two ? "two" : off > Math.max(10, STAND.loose * dist) ? "loose" : n < STAND.many ? "some" : "good", like = why === "good" ? alike(ps, pr, q, lens > 0) : null, hd = (q[2] / R % 360 + 360) % 360, view = 2 * Math.atan(0.5 / Math.exp(q[3])) / R;
    if (like > STAND.alike) why = "alike";
    return { rules: STAND.rules, grade: why === "good" ? "good" : why === "some" || why === "alike" ? "possible" : "none", why: why, n: n, at: [q[0], q[1]], rot: hd, view: view, far: dist, off: off, miss: miss, worst: worst, limit: lim, alike: like };
  }

  /* ---------- suggestions from Claude or Sam (photoplace-suggest-v1) ----------
     Text the analyst pastes in. It is data: read field by field, checked, never run, never an answer. Returns { err } or { by, view, clues, places }. */
  var SUGGEST = { format: "photoplace-suggest-v1", bytes: 65536, places: 5, marks: 20, clues: 20, wide: 2000 };
  function suggest(text, sha) {
    function bad(m) { return { err: m }; } function str(v, n) { return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069]+/g, " ").trim().slice(0, n) : ""; } function num(v, a, b) { return typeof v === "number" && v >= a && v <= b; }
    text = String(text || "").trim().replace(/^```[a-z]*\s*|\s*```$/g, ""); if (!text) return bad("Paste the suggestions first."); if (text.length > SUGGEST.bytes) return bad("That text is too long to be suggestions for one photo.");
    var j; try { j = JSON.parse(text); } catch (e) { return bad("That is not a set of suggestions. Copy the whole text again, from the first { to the last }."); }
    if (!j || typeof j !== "object" || j.format !== SUGGEST.format) return bad("That is not in the form this tool reads (" + SUGGEST.format + ").");
    if (!/^[0-9a-f]{64}$/i.test(j.photo_sha256 || "")) return bad("The suggestions do not say which photo they are for."); if (!sha) return bad("This browser could not work out the photo's hash, so OSAP cannot tell if the suggestions are for it."); if (j.photo_sha256.toLowerCase() !== sha) return bad("These suggestions are for a different file. Drop the same original file here and there.");
    if (["above", "slant", "ground"].indexOf(j.view) < 0) return bad("The suggestions do not say how the photo was taken."); if (!Array.isArray(j.places) || j.places.length > SUGGEST.places) return bad("The suggestions must list up to " + SUGGEST.places + " places.");
    var out = { by: str(j.by, 80) || "not said", made: str(j.made, 40), view: j.view, clues: (Array.isArray(j.clues) ? j.clues : []).slice(0, SUGGEST.clues).map(function (c) { return str(c, 200); }).filter(Boolean), places: [] };
    for (var i = 0; i < j.places.length; i++) {
      var p = j.places[i] || {}, at = "Place " + (i + 1), m = p.marks == null ? [] : p.marks, left = 0;
      if (!num(p.lat, -85, 85) || !num(p.lon, -180, 180) || (p.lat === 0 && p.lon === 0)) return bad(at + " has no usable position."); if (!num(p.within_m, 1, 1e6)) return bad(at + " does not say how near the spot should be."); if (!Array.isArray(m) || m.length > SUGGEST.marks) return bad(at + " has too many marks.");
      var q = { name: str(p.name, 120) || at, why: str(p.why, 400), lat: p.lat, lon: p.lon, within: Math.round(p.within_m), sure: ["low", "medium", "high"].indexOf(p.sure) >= 0 ? p.sure : "low", marks: [] };
      for (var k = 0; k < m.length; k++) {
        var t = m[k] || {}; if (!num(t.x, 0, 1) || !num(t.y, 0, 1)) return bad(at + ", mark " + (k + 1) + " is outside the photo."); if (t.lat == null && t.lon == null) { left++; continue; }
        if (!num(t.lat, -85, 85) || !num(t.lon, -180, 180)) return bad(at + ", mark " + (k + 1) + " has no usable position."); if (Math.hypot((t.lat - p.lat) * 111195, (((t.lon - p.lon + 540) % 360 + 360) % 360 - 180) * 111195 * Math.cos(p.lat * R)) > Math.max(5000, 2 * q.within)) return bad(at + ", mark " + (k + 1) + " is far away from the place itself.");
        q.marks.push({ x: t.x, y: t.y, lat: t.lat, lon: t.lon, what: str(t.what, 60) });
      }
      q.left = left; out.places.push(q);
    }
    return out;
  }

  var api = { STAND: STAND, stand: stand, SUGGEST: SUGGEST, suggest: suggest, CAM: CAM, reach: reach, flatten: flatten, horizon: horizon, pieceOf: pieceOf, cells: cells, inside: inside, EYE: EYE, eye: eye, RULES: RULES, GRADE: GRADE, WORK: WORK, SCALES: SCALES, MAXN: MAXN, turns: turns, coarse: coarse, fine: fine, rank: rank, merge: merge, resize: resize, template: template, _: { fwd: fwd, inv: inv, tail: tail, lines: lines } };
  root.OSAP_PHOTOPLACE_LIB = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
