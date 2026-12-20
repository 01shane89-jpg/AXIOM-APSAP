// kept-lines probe (test branch tool, numbers only, never positions): placed sites fell 244 -> 214 in 9 days (11-20 Dec) while
// the kept burst lines filled towards a year. Do older lines cost fixes or accuracy? Fits the live window with the kept lines cut
// to the last D days, and reports placed, ellipse size, why-not counts, the two in-band reference radars and odd/even agreement.
// Usage: node tools/probe_lines.mjs STATE
import fs from "node:fs"; import zlib from "node:zlib"; import path from "node:path";
import * as L from "./rfi_lib.mjs"; import { loadRefs } from "./rfi_refs.mjs";
const here = path.dirname(new URL(import.meta.url).pathname);
const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[2])).toString());
const now = Math.max(...st.scenes.map((s) => Date.parse(s.t))) + 864e5, all = L.expandLines((st.lines && st.lines.l) || []);
const cwd = process.cwd(); process.chdir(path.join(here, "..")); const refs = loadRefs(); process.chdir(cwd);
const keyR = refs.radars.filter((r) => r.h === "in" && r.st === "op");
const day = (t) => Math.floor(Date.parse(t) / 864e5), q = (a, f) => { a = a.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(f * (a.length - 1))] : NaN; };
const inEll = (f, la, lo) => { const kx = 111.32 * Math.cos((f.la * Math.PI) / 180), X = (lo - f.lo) * kx, Y = (la - f.la) * 110.57, t = (f.az * Math.PI) / 180, u = X * Math.sin(t) + Y * Math.cos(t), v = X * Math.cos(t) - Y * Math.sin(t); return (u / f.a) ** 2 + (v / f.b) ** 2 <= 1; };
console.log(`lines probe: ${st.scenes.length} scenes, ${all.length} kept lines, oldest ${all.reduce((m, l) => (l.t < m ? l.t : m), "9").slice(0, 10)}`);
for (const D of [0, 120, 180, 270, 400]) {
  const kl = all.filter((l) => now - Date.parse(l.t) <= D * 864e5);
  const fit = (sc, k) => { const x = L.findSites(sc, now); L.fixSites(x, sc, k); return x; };
  const S = fit(st.scenes, kl), P = S.filter((s) => s.fix), why = {};
  for (const s of S) { const w = (s.fd && s.fd.why) || "none"; why[w] = (why[w] || 0) + 1; }
  const ref = keyR.map((r) => { let b = null; for (const s of P) { const d = L.km(s.fix.la, s.fix.lo, r.la, r.lo); if (b == null || d < b) b = d; } return r.n + " " + (b == null ? "-" : b.toFixed(1)); }).join(", ");
  const H = [0, 1].map((p) => fit(st.scenes.filter((s) => day(s.t) % 2 === p), kl.filter((l) => day(l.t) % 2 === p)).filter((s) => s.fix));
  const pr = []; for (const a of H[0]) { let bd = 1e9, bb = null; for (const b of H[1]) { const d = L.km(a.fix.la, a.fix.lo, b.fix.la, b.fix.lo); if (d < bd) { bd = d; bb = b; } } if (bb && bd < 60) pr.push({ d: bd, in: inEll(a.fix, bb.fix.la, bb.fix.lo) }); }
  console.log(`  lines <= ${D} d (${kl.length}): placed ${P.length}, median a ${q(P.map((s) => s.fix.a), 0.5)} km, why ${JSON.stringify(why)}; refs ${ref}; odd/even placed ${H[0].length}+${H[1].length}, paired ${pr.length}, gap median ${q(pr.map((p) => p.d), 0.5).toFixed(1)}, inside ${pr.length ? Math.round(100 * pr.filter((p) => p.in).length / pr.length) : "-"}%`);
}
