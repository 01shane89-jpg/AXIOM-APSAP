// Find the place in a photo, the matcher (assets/osap-photoplace-lib.js, rules photoplace-v1). Run: node tests/photoplace.test.mjs
// A made-up town seen by a satellite, and a photo of one part of it: turned, another size than the estimate, other light and
// repainted roofs, with noise. The matcher must place it; a photo of another town, and a blank one, must get "none".
import { createRequire } from "node:module";
import fs from "node:fs";
import { scene, render } from "./photoplace_scene.mjs";
const L = createRequire(import.meta.url)("../assets/osap-photoplace-lib.js");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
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
// owner-only, and the page keeps its promises
const ui = fs.readFileSync("assets/osap-photoplace.js", "utf8");
ok(/warZoneAt/.test(ui) && ui.indexOf("zoneMsg(c, P.box)") < ui.indexOf("S.busy = true"), "the war zone check runs before any search");
ok(!/method:\s*"POST"|XMLHttpRequest|sendBeacon|FormData/.test(ui), "nothing in the page code sends the photo anywhere");
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
