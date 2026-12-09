// cal-check (test branch tool, numbers only, never positions): do the live state's 95 % fix ellipses hold on held-out data?
// Fits every site from odd days and from even days apart (scenes and kept burst lines split by day), pairs fixes within 60 km,
// and counts how often the other half's fix falls inside this half's ellipse; also by ellipse size. Usage: node rfi_calcheck.mjs STATE
import fs from "node:fs"; import zlib from "node:zlib";
import * as L from "./rfi_lib.mjs";
const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[2])).toString());
const now = Math.max(...st.scenes.map((s) => Date.parse(s.t))) + 864e5, kept = L.expandLines((st.lines && st.lines.l) || []);
const day = (t) => Math.floor(Date.parse(t) / 864e5), q = (a, f) => { a = a.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(f * (a.length - 1))] : NaN; };
const half = (par) => { const sc = st.scenes.filter((s) => day(s.t) % 2 === par), kl = kept.filter((l) => day(l.t) % 2 === par); const x = L.findSites(sc, now); L.fixSites(x, sc, kl); return x; };
const inEll = (f, la, lo, k = 1) => { const kx = 111.32 * Math.cos((f.la * Math.PI) / 180), X = (lo - f.lo) * kx, Y = (la - f.la) * 110.57, t = (f.az * Math.PI) / 180, u = X * Math.sin(t) + Y * Math.cos(t), v = X * Math.cos(t) - Y * Math.sin(t); return (u / (k * f.a)) ** 2 + (v / (k * f.b)) ** 2 <= 1; };
const A = half(0), B = half(1), pr = [];
for (const [X, Y] of [[A, B], [B, A]]) for (const a of X) if (a.fix) { let bd = 1e9, bb = null; for (const b of Y) if (b.fix) { const d = L.km(a.fix.la, a.fix.lo, b.fix.la, b.fix.lo); if (d < bd) { bd = d; bb = b; } } if (bb && bd < 60) pr.push({ d: bd, a: a.fix.a, in1: inEll(a.fix, bb.fix.la, bb.fix.lo), in7: inEll(a.fix, bb.fix.la, bb.fix.lo, 0.7) }); }
const pc = (a, f) => (a.length ? Math.round((100 * a.filter(f).length) / a.length) + "%" : "-");
console.log(`calcheck ${L.FIX}/${L.FIX_CAL || "-"} K ${L.FIX_K}: scenes ${st.scenes.length}, kept lines ${kept.length}; halves placed ${A.filter((s) => s.fix).length}+${B.filter((s) => s.fix).length}; paired ${pr.length}, gap median ${q(pr.map((p) => p.d), 0.5).toFixed(1)} km p90 ${q(pr.map((p) => p.d), 0.9).toFixed(1)}; other half inside 95% ellipse ${pc(pr, (p) => p.in1)} (at 0.7x size ${pc(pr, (p) => p.in7)}); median a ${q(pr.map((p) => p.a), 0.5)} km`);
for (const [lo, hi] of [[0, 20], [20, 35], [35, 99]]) { const g = pr.filter((p) => p.a >= lo && p.a < hi); console.log(`  ellipse a ${lo}-${hi} km: pairs ${g.length}, inside ${pc(g, (p) => p.in1)}, gap median ${g.length ? q(g.map((p) => p.d), 0.5).toFixed(1) : "-"}`); }
