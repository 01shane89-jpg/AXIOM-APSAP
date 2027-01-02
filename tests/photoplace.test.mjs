// Find the place in a photo, the matcher (assets/osap-photoplace-lib.js, rules photoplace-v2). Run: node tests/photoplace.test.mjs
// A made-up town seen by a satellite, and a photo of one part of it: turned, another size than the estimate, other light and
// repainted roofs, with noise. The matcher must place it; a photo of another town, and a blank one, must get "none".
import { createRequire } from "node:module";
import fs from "node:fs";
import { scene, render, renderSlant } from "./photoplace_scene.mjs";
const L = createRequire(import.meta.url)("../assets/osap-photoplace-lib.js");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
// the bright side of an edge counts: the same outlines with every dark and bright swapped fit less well, and still fit best at the right place.
// The half turn is read from the same transform as the plain turn, so both must find their photo
{
  const w = 260, h = 240, m = { d: new Float32Array(w * h), w, h }; let z = 7; const u = () => (z = (z * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 160; k++) { const x = u() * w | 0, y = u() * h | 0, bw = 3 + u() * 22 | 0, bh = 3 + u() * 22 | 0, v = u() * 220; for (let j = y; j < Math.min(h, y + bh); j++) for (let i = x; i < Math.min(w, x + bw); i++) m.d[j * w + i] = v; }
  const r = [20, 200].map((rot) => [0, 1].map((neg) => {
    const a = rot * Math.PI / 180, p = { d: new Float32Array(160 * 120), w: 160, h: 120 };
    for (let y = 0; y < 120; y++) for (let x = 0; x < 160; x++) { const X = (x - 79.5) * 0.6, Y = (y - 59.5) * 0.6, v = m.d[Math.round(110 + X * Math.sin(a) + Y * Math.cos(a)) * w + Math.round(140 + X * Math.cos(a) - Y * Math.sin(a))] || 0; p.d[y * 160 + x] = neg ? 220 - v : v; }
    return L.coarse({ map: m, photo: p, mpp: 1, width: 96, turns: [20], scales: [1] })[0];
  }));
  ok(r.every((q, i) => q.every((c) => c.rot === [20, 200][i] && Math.hypot(c.x - 140, c.y - 110) < 2) && q[1].s < q[0].s * 0.6), "bright side: both turns found, dark and bright swapped fits less: " + r.map((q) => q.map((c) => c.s.toFixed(2)).join(" and ")).join(", "));
}
// the Fourier transform undoes itself and moves a spike the right way
{
  const n = 32, re = new Float32Array(n * n), im = new Float32Array(n * n); re[3 * n + 5] = 1; re[9 * n + 20] = 2;
  const a = re.slice(); L._.fwd(re, im, n); L._.inv(re, im, n);
  ok(a.every((v, i) => Math.abs(re[i] / (n * n) - v) < 1e-4 && Math.abs(im[i]) < 1e-1), "the Fourier transform undoes itself");
}
ok(Math.abs(L._.tail(0, 24, 0.12)) < 1e-9 && L._.tail(24, 24, 0.12) > 20 && L._.tail(12, 24, 0.12) > L._.tail(8, 24, 0.12), "more pieces agreeing is less likely to be luck");
const W = 400, box = 1100, mpp = W / L.WORK, town = scene(11), other = scene(77);
const sat = (f, m) => { const n = Math.round(box / m); return render(f, 0, n, n, 0, 0, m); }, A = sat(town, mpp), B = sat(town, mpp / 2);
function find(photo, guess, hole, scales = [0.87, 0.94, 1.02, 1.1]) {
  const co = L.coarse({ map: A, photo, hole, mpp, width: guess, turns: L.turns(), scales });
  return L.rank(L.fine({ map: B, photo, hole, mpp: mpp / 2, width: guess, cands: co.slice(0, 25).map((q) => ({ x: q.x * 2, y: q.y * 2, scale: q.scale, rot: q.rot })) }), 20);
}
const where = (q) => [(q.x - (B.w - 1) / 2) * mpp / 2, (q.y - (B.h - 1) / 2) * mpp / 2], turn = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const at = [140, -95], rot = 247, photo = render(town, 1, 400, 300, at[0], at[1], W / 400, rot, 20);
{
  const r = find(photo, W * 1.07), q = r.list[0], p = where(q), e = Math.hypot(p[0] - at[0], p[1] - at[1]);
  ok(r.grade === "strong" && e < 8, `placed: ${r.grade}, ${e.toFixed(1)} m off, ${q.agree} of ${q.of} pieces`);
  ok(turn(q.rot, rot) < 2.5 && Math.abs(q.scale * 1.07 - 1) < 0.05, `turn ${q.rot.toFixed(1)} (true ${rot}) and size ${(q.scale * 1.07).toFixed(2)} of true`);
}
{
  // white label boxes over a third of the photo, covered by the analyst
  const d = photo.d.slice(), hole = new Uint8Array(d.length); for (let y = 0; y < 110; y++) for (let x = 0; x < 400; x++) { d[y * 400 + x] = (x >> 4) + (y >> 4) & 1 ? 255 : 0; hole[y * 400 + x] = 1; }
  const r = find({ d, w: 400, h: 300 }, W, hole, [0.94, 1.02]), p = where(r.list[0]);
  ok(r.grade !== "none" && Math.hypot(p[0] - at[0], p[1] - at[1]) < 10 && r.list[0].of <= 18, `covered labels are left out: ${r.grade}, ${r.list[0].agree} of ${r.list[0].of} pieces`);
}
{
  const r = find(render(other, 1, 400, 300, 50, 60, W / 400, 31, 20), W); ok(r.grade === "none", `a photo of another town: ${r.grade} (best ${r.list[0].agree} of ${r.list[0].of} pieces)`);
  const b = find({ d: new Float32Array(400 * 300).fill(120), w: 400, h: 300 }, W, null, [1.02]); ok(b.grade === "none", "a blank photo: none");
}
// a slanted photo: the horizon gives the tilt, the ground is laid flat, and a camera a few degrees out is put right before the check
{
  const R = Math.PI / 180, w = 480, h = 360, f = w / 2 / Math.tan(35 * R), cam = { H: 120, tilt: 24, roll: 4, az: 205, f, ex: 210, ey: -160 };
  const hy = (x) => (h - 1) / 2 - Math.tan(24 * R) * f / Math.cos(4 * R) + (x - (w - 1) / 2) * Math.tan(4 * R), z = L.horizon([400, hy(400)], [30, hy(30)], w, h, f);
  ok(Math.abs(z.tilt - 24) < 0.01 && Math.abs(z.roll - 4) < 0.01, `the horizon gives tilt ${z.tilt.toFixed(2)} and lean ${z.roll.toFixed(2)}`);
  const real = { f, tilt: 24, roll: 4, far: 4 }, sl = renderSlant(town, w, h, cam, 12), F = L.flatten(sl, real), a = 205 * R; let far = 0, n = 0, dif = 0;
  for (const [u, v] of [[240, 180], [20, 340], [460, 200], [100, 140]]) { const g = F.at(u, v), b = F.from(...g); far = Math.max(far, Math.hypot(b[0] - u, b[1] - v)); } ok(far < 1e-6, "photo to flat ground and back lands on the same pixel");
  for (let y = 5; y < F.h - 5; y += 3) for (let x = 5; x < F.w - 5; x += 3) if (!F.hole[y * F.w + x]) { const k = F.across * 120 / F.w, X = (x - (F.w - 1) / 2) * k - F.eye[0] * 120, Y = (F.h - 1) / 2 * k - y * k - F.eye[1] * 120; n++; if (Math.abs(F.d[y * F.w + x] - town(210 + X * Math.cos(a) + Y * Math.sin(a), -160 + X * Math.sin(a) - Y * Math.cos(a))[1]) > 25) dif++; }
  ok(n > 5000 && dif / n < 0.25 && F.used < 0.9, `the flat ground is the town seen from above (${Math.round(100 - dif / n * 100)}% of ${n} spots)`);
  ok(L.flatten(sl, { f, tilt: 2, roll: 0, far: 0.5 }) === null, "a camera that sees no ground gives nothing");
  const cover = new Uint8Array(w * h).fill(1); ok(L.flatten(sl, real, cover).used === 0, "a covered photo leaves nothing to compare");
  // typed in 2 degrees and 1 degree out, and 100 m up in place of 120
  const seek = (ph, c, H, half) => {
    const q = L.flatten(ph, c), width = q.across * H, m = width / L.WORK, side = Math.round(1000 / m), M1 = render(town, 0, side, side, 0, 0, m), M2 = render(town, 0, side * 2, side * 2, 0, 0, m / 2);
    const co = L.coarse({ map: M1, photo: q, hole: q.hole, mpp: m, width, turns: L.turns().filter((t) => !half || Math.abs(t - 25) < 12), scales: [1.02, 1.1, 1.2] });
    const r = L.rank(L.fine({ map: M2, photo: ph, cam: c, top: 6, mpp: m / 2, width, cands: co.slice(0, 20).map((o) => ({ x: o.x * 2, y: o.y * 2, scale: o.scale, rot: o.rot })) }), 20), b = r.list[0]; if (!b) return { r };
    const G = L.flatten(ph, b.cam), k = width * b.scale / G.w, x = G.eye[0] * G.w / G.across, y = -G.eye[1] * G.w / G.across, t = b.rot * R; return { r, b, e: Math.hypot((b.x - (M2.w - 1) / 2) * m / 2 + (x * Math.cos(t) - y * Math.sin(t)) * k - 210, (b.y - (M2.h - 1) / 2) * m / 2 + (x * Math.sin(t) + y * Math.cos(t)) * k + 160) };
  };
  const g = seek(sl, { f, tilt: 22, roll: 3, far: 4 }, 100, true); ok(g.r.grade === "strong" && g.e < 25 && Math.abs(g.b.height - 120) < 12 && Math.abs(g.b.cam.tilt - 24) < 1.5, `a slanted photo is placed: ${g.r.grade}, camera spot ${g.e.toFixed(1)} m off, ${g.b.height.toFixed(0)} m up, tilt ${g.b.cam.tilt.toFixed(1)}, ${g.b.agree} of ${g.b.of} pieces`);
  const o = seek(renderSlant(other, w, h, cam, 12), { f, tilt: 22, roll: 3, far: 4 }, 100, true); ok(o.r.grade === "none", `a slanted photo of another town: ${o.r.grade} (best ${o.b.agree} of ${o.b.of} pieces)`);
}
// a drawn area is cut into pieces: every photo place inside the line lies whole inside one piece, at any latitude
{
  const R = Math.PI / 180;
  for (const [name, ring, w] of [["a square at 60 N", [[60, 20], [60.08, 20], [60.08, 20.2], [60, 20.2]], 300], ["a bent strip", [[10, 100], [10.09, 100.02], [10.1, 100.1], [10.095, 100.1], [10.085, 100.025], [10, 100.005]], 150], ["across the date line", [[-17, 179.95], [-16.95, 179.95], [-16.95, 180.04], [-17, 180.04]], 600]]) {
    const z = L.pieceOf(w), l = L.cells(ring, z.step, 500), k = Math.cos(ring[0][0] * R), half = w * 1.2 / 2 * 1.25; let out = 0, n = 0, s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, la = ring.map((q) => q[0]), lo = ring.map((q) => q[1]);
    for (let i = 0; i < 20000; i++) { const y = Math.min(...la) + rnd() * (Math.max(...la) - Math.min(...la)), x = Math.min(...lo) + rnd() * (Math.max(...lo) - Math.min(...lo)); if (!L.inside(ring, y, x)) continue; n++; if (!l.some((c) => Math.abs(c.lat - y) * 111195 + half <= z.side / 2 + 1 && Math.abs(c.lng - x) * 111195 * Math.cos(y * R) + half <= z.side / 2 + 1)) out++; }
    ok(n > 300 && out === 0 && l.length > 0 && z.side * 110 / w <= 1001, `${name}: ${l.length} pieces of ${z.side} m, ${n} spots, ${out} left out`);
    ok(l.every((c) => ring.some((q) => Math.hypot((q[0] - c.lat) * 111195, (q[1] - c.lng) * 111195 * k) < 40000)) && L.cells(ring, z.step, 1).length <= 2, `${name}: counting stops early on a huge area`);
  }
  const big = L.cells([[10, 100], [10, 100.2], [10.2, 100.2], [10.2, 100]], 3000, 500).length, thin = L.cells([[10, 100], [10.2, 100.2], [10.2, 100.201], [10, 100.001]], 3000, 500).length; ok(thin * 2 < big, `a thin diagonal line needs fewer pieces than its square: ${thin} and ${big}`);
  const c = [{ x: 0, y: 0, s: 1, odds: 5 }]; ok(L.rank(c, 1).grade === "strong" && L.rank(c, 1, 1).grade === "possible" && L.rank(c, 1, 2.5).grade === "none", "the bar rises with the ground searched");
  const two = (s2) => L.rank([{ x: 0, y: 0, s: 0.3, odds: 2 }, { x: 500, y: 0, s: s2, odds: 0.5 }], 20), lone = two(0.15), close = two(0.29);
  ok(lone.grade === "strong" && close.grade === "none", `seven agreeing pieces are enough only when the whole photo fits far better than anywhere else: ${lone.grade}, ${close.grade}`);
}
// matching by eye: marks at known places on a photo turned 100 degrees, 40 m across 1000 px
{
  const A = 100 * Math.PI / 180, k = 0.04, spots = [[120, 90], [860, 140], [500, 380], [140, 640], [880, 660], [420, 120]], g = ([u, v]) => [7 + k * (u * Math.cos(A) - v * Math.sin(A)), -3 + k * (u * Math.sin(A) + v * Math.cos(A))];
  const mk = (n, f = (b) => b) => spots.slice(0, n).map((a, i) => ({ a, b: f(g(a), i) })), go = (ps) => L.eye(ps, 1000, 750);
  const wob = [[0.4, -0.3], [-0.5, 0.2], [0.3, 0.5], [-0.2, -0.4], [0.1, 0.5], [-0.4, 0.1]], t = go(mk(6, (b, i) => [b[0] + wob[i][0], b[1] + wob[i][1]])), c = g([500, 375]);
  ok(t.grade === "good" && Math.hypot(t.centre[0] - c[0], t.centre[1] - c[1]) < 0.4 && Math.abs(t.rot - 100) < 2 && Math.abs(t.width - 40) < 1.5, `by eye: six marks half a meter off give the place (${t.width.toFixed(1)} m, ${t.rot.toFixed(1)} deg)`);
  ok(go(mk(5)).grade === "possible" && go(mk(3)).grade === "none" && go(mk(1)).grade === "none" && go([]).grade === "none", "by eye: five is only possible, three or fewer is no answer");
  ok(go(mk(6, (b) => [-b[0], b[1]])).why === "miss", "by eye: a mirror image does not fit");
  ok(go(mk(6).map((q, i, l) => ({ a: q.a, b: l[i < 2 ? 1 - i : i].b }))).why === "miss", "by eye: two marks swapped do not fit");
  ok(go(mk(6, (b, i) => (i === 4 ? [b[0] + 6, b[1]] : b))).why === "miss", "by eye: one mark 6 m off does not fit");
  ok(L.eye(spots.map((a) => { const q = [a[0] / 6, a[1] / 6]; return { a: q, b: g(q) }; }), 1000, 750).why === "narrow", "by eye: marks bunched in one corner are not enough");
  let s = 7, bad = 0; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 20000; i++) if (go(spots.map(() => ({ a: [rnd() * 1000, rnd() * 750], b: [rnd() * 40, rnd() * 30] }))).grade !== "none") bad++;
  ok(bad === 0, `by eye: 20,000 sets of six random marks, ${bad} accepted`);
}
// where a ground photo was taken: upright edges seen by a level camera at a known spot, 40 m east and 25 m south of the fixed point
{
  const R = Math.PI / 180, W = 1600, H = 1200, f = 1300, cam = [40, 25], hd = 200, dirs = [[-24, 30], [-17, 62], [-9, 25], [0, 80], [8, 38], [17, 21], [26, 55]];
  const mk = (n, g = (b) => b) => dirs.slice(0, n).map(([a, d], i) => ({ a: [W / 2 + f * Math.tan(a * R), 300 + 90 * i], b: g([cam[0] + Math.sin((hd + a) * R) * d, cam[1] - Math.cos((hd + a) * R) * d], i) })), off = (r) => Math.hypot(r.at[0] - cam[0], r.at[1] - cam[1]);
  const wob = [[0.5, -0.4], [-0.6, 0.3], [0.3, 0.5], [-0.2, -0.6], [0.4, 0.5], [-0.5, 0.1], [0.2, 0.4]], w = (b, i) => [b[0] + wob[i][0], b[1] + wob[i][1]], t = L.stand(mk(7, w), W, H, f), u = L.stand(mk(7, w), W, H, 0);
  ok(t.grade === "good" && off(t) < 4 && Math.abs(t.rot - hd) < 3, `ground photo: seven edges half a meter off, lens known: ${off(t).toFixed(1)} m from the camera, looking ${t.rot.toFixed(0)}`);
  ok(u.at && off(u) < 12, `and with the lens not known: ${u.why}, ${off(u).toFixed(1)} m`);
  // two rows of houses along a straight street: the spot is right, but other streets would fit too, so it is never a good lead
  const row = [[-5, 7], [-5.3, 14], [-4.8, 24], [-5.1, 33], [5.5, 8], [5.2, 17], [5.6, 28], [5.4, 40]], st = L.stand(row.map(([x, y]) => ({ a: [W / 2 + f * x / y, 500], b: [x, -y] })), W, H, f);
  ok(st.why === "alike" && st.grade === "possible" && st.alike > L.STAND.alike && Math.hypot(...st.at) < 2, `ground photo: on a straight street ${Math.round(st.alike * 100)} percent of made-up streets fit as well, so only possible`);
  ok(L.stand(mk(5), W, H, f).grade === "possible" && L.stand(mk(4), W, H, f).grade === "none" && L.stand([], W, H, f).grade === "none", "ground photo: five edges are only possible, four are no answer");
  ok(L.stand(mk(7, (b) => [-b[0], b[1]]), W, H, f).grade === "none", "ground photo: a mirror image does not fit");
  ok(L.stand(mk(7, (b, i) => (i === 3 ? [b[0] + 25, b[1]] : b)), W, H, f).grade === "none", "ground photo: one edge 25 m off does not fit");
  let s = 11, bad = 0; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 120; i++) if (L.stand(dirs.map(() => ({ a: [rnd() * W, rnd() * H], b: [rnd() * 100, rnd() * 100] })), W, H, i % 2 ? f : 0).grade !== "none") bad++;
  ok(bad === 0, `ground photo: 120 sets of seven random edges, ${bad} accepted`);
}
// suggestions from Claude or Sam are data, checked field by field
{
  const sha = "ab".repeat(32), good = () => ({ format: "photoplace-suggest-v1", by: "Claude, through Sam", photo_sha256: sha, view: "ground", clues: ["a tower"], places: [{ name: "Old <b>yard", why: "the tower", lat: 15, lon: 101, within_m: 200, sure: "high", marks: [{ what: "corner", x: 0.2, y: 0.5, lat: 15.0002, lon: 101.0001 }, { what: "pole", x: 0.3, y: 0.5, sx: 0.1, sy: 0.2 }] }] }), go = (f, h = sha) => { const g = good(); if (f) f(g); return L.suggest(JSON.stringify(g), h); };
  const g = go(); ok(!g.err && g.places[0].marks.length === 1 && g.places[0].left === 1 && g.places[0].within === 200, "suggestions: read, and a mark with no position is left out and counted");
  ok(!L.suggest("```json\n" + JSON.stringify(good()) + "\n```", sha).err, "suggestions: copied with the code fence still on, they still read");
  ok(/different file/.test(go(null, "cd".repeat(32)).err) && /hash/.test(go(null, "").err), "suggestions for another photo are refused");
  const no = [(q) => { q.format = "x"; }, (q) => { q.view = "up"; }, (q) => { q.places[0].lat = 91; }, (q) => { q.places[0].lat = "15"; }, (q) => { q.places[0].lat = q.places[0].lon = 0; }, (q) => { delete q.places[0].within_m; }, (q) => { q.places[0].marks[0].x = 1.2; }, (q) => { q.places[0].marks[0].lat = 16; }, (q) => { q.places = Array(6).fill(q.places[0]); }, (q) => { q.places[0].marks = Array(21).fill(q.places[0].marks[0]); }, (q) => { q.places = null; }];
  ok(no.every((f) => go(f).err) && L.suggest("{", sha).err && L.suggest("", sha).err && L.suggest("null", sha).err && L.suggest("x".repeat(70000), sha).err, `suggestions: ${no.length + 4} broken ones are all refused`);
  ok(go((q) => { q.places[0].sure = "certain"; }).places[0].sure === "low" && go((q) => { q.by = "a\u202eb" + "x".repeat(200); }).by.length === 80, "suggestions: an unknown confidence counts as low, long names are cut");
}
// owner-only, and the page keeps its promises
const ui = fs.readFileSync("assets/osap-photoplace.js", "utf8");
ok(!/method:\s*"POST"|XMLHttpRequest|sendBeacon|FormData/.test(ui), "nothing in the page code sends the photo anywhere");
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
