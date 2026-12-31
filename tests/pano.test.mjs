// The sums behind the 360° street picture (assets/osap-pano.js): which part of the picture is shown for a direction, with and without
// the camera's tilt, and which pictures are a full turn. Run from the repo root: node tests/pano.test.mjs
import { createRequire } from "node:module";
const P = createRequire(import.meta.url)("../assets/osap-pano.js");
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "ok   " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
const near = (a, b, t = 0.002) => a.every((v, i) => Math.abs(v - b[i]) < t);
const at = (M, yaw, pitch = 0, px = 0, py = 0) => P.uv(M, P.ray(yaw, pitch, 80, 1.6, px, py));
const E90 = P.camera(90, null);
ok(near(at(E90, 90), [0.5, 0.5]), "looking the way the camera faced shows the middle of the picture", at(E90, 90));
ok(near(at(E90, 180), [0.75, 0.5]) && near(at(E90, 0), [0.25, 0.5]), "a quarter turn right is a quarter of the picture right, left is left");
ok(near(at(E90, 90, 45), [0.5, 0.25]) && near(at(E90, 90, -45), [0.5, 0.75]), "up is up, down is down");
ok(at(E90, 90, 0, 1, 0)[0] > 0.5 && at(E90, 90, 0, 0, 1)[1] < 0.5, "the right and top edges of the screen show what is right and above");
ok(near(at(E90, 90, 0, 1, 0), [0.5 + 40 / 360, 0.5]), "the screen is as wide as the zoom says (80°)");
// a real Mapillary picture (707376637786743): its own direction is 349.113°, its rotation tilts the camera
const M = P.camera(0, [1.4513682776831, 0.17499725494104, -0.11418350123389]), f = M.slice(6);
ok(Math.abs(P.wrap(Math.atan2(f[0], f[1]) * 180 / Math.PI) - 349.1130738113) < 1e-6, "Mapillary's rotation gives the direction Mapillary publishes");
ok(near(P.uv(M, f), [0.5, 0.5]) && Math.abs(at(M, 349.113)[0] - 0.5) < 0.01 && Math.abs(at(M, 349.113)[1] - 0.5) > 0.003, "a tilted camera's picture is leveled, not shown as it was taken", at(M, 349.113));
ok(near(P.camera(45, [0, 0, 0]), P.camera(45, null)) && near(P.camera(45, [NaN, 1, 1]), P.camera(45, null)), "an empty or broken rotation falls back to the direction alone");
ok(P.tallOf(13000, 6500) === 1 && P.tallOf(4096, 2048) === 1, "twice as wide as high is a full turn");
ok(Math.abs(P.tallOf(6000, 2000) - 2 / 3) < 1e-9 && near(P.uv(E90, P.ray(90, 45, 80, 1.6, 0, 0), 2 / 3), [0.5, 0.125]), "with the sky and ground cut off, what is left keeps its place");
ok(P.tallOf(1280, 720) === 0 && P.tallOf(1, 1) === 0 && P.tallOf(0, 0) === 0, "KartaView's cut-out piece and an empty picture are not a full turn");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
