// cal-check (test branch tool, numbers only, never positions): do the live state's 95 % fix ellipses hold on held-out data?
// Fits every site from odd days and from even days apart (scenes and kept burst lines split by day), pairs fixes within 60 km,
// and counts how often the other half's fix falls inside this half's ellipse; also by ellipse size. Usage: node rfi_calcheck.mjs STATE
import fs from "node:fs"; import zlib from "node:zlib";
import path from "node:path"; import os from "node:os";
// SWEEP="2:53,2.5:67,3:80:8" (K:MAX_A[:smallest semi-axis km, default 4]) re-runs with FIX_K:FIX_MAX_A patched into a temporary copy of rfi_lib (nothing in the repo changes)
const here = path.dirname(new URL(import.meta.url).pathname), variants = (process.env.SWEEP || "").split(",").filter(Boolean);
async function lib(v) {
  if (!v) return { L: await import("./rfi_lib.mjs"), SC: await import("./rfi_score.mjs"), R: await import("./rfi_refs.mjs") };
  const [k, m, fl] = v.split(":"), d = fs.mkdtempSync(path.join(os.tmpdir(), "cal"));
  for (const f of ["rfi_score.mjs", "rfi_refs.mjs"]) fs.copyFileSync(path.join(here, f), path.join(d, f));
  fs.writeFileSync(path.join(d, "rfi_lib.mjs"), fs.readFileSync(path.join(here, "rfi_lib.mjs"), "utf8").replace(/FIX_K = [0-9.]+/, "FIX_K = " + k).replace(/FIX_MAX_A = [0-9.]+/, "FIX_MAX_A = " + m).replace(/Math\.max\(4, FIX_K/g, "Math.max(" + (fl || 4) + ", FIX_K"));
  return { L: await import(path.join(d, "rfi_lib.mjs")), SC: await import(path.join(d, "rfi_score.mjs")), R: await import(path.join(d, "rfi_refs.mjs")) };
}
const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[2])).toString());
async function run({ L, SC, R }) {
const now = Math.max(...st.scenes.map((s) => Date.parse(s.t))) + 864e5, kept = L.expandLines((st.lines && st.lines.l) || []);
const day = (t) => Math.floor(Date.parse(t) / 864e5), q = (a, f) => { a = a.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(f * (a.length - 1))] : NaN; };
const half = (par) => { const sc = st.scenes.filter((s) => day(s.t) % 2 === par), kl = kept.filter((l) => day(l.t) % 2 === par); const x = L.findSites(sc, now); L.fixSites(x, sc, kl); return x; };
const inEll = (f, la, lo, k = 1) => { const kx = 111.32 * Math.cos((f.la * Math.PI) / 180), X = (lo - f.lo) * kx, Y = (la - f.la) * 110.57, t = (f.az * Math.PI) / 180, u = X * Math.sin(t) + Y * Math.cos(t), v = X * Math.cos(t) - Y * Math.sin(t); return (u / (k * f.a)) ** 2 + (v / (k * f.b)) ** 2 <= 1; };
const A = half(0), B = half(1), pr = [];
for (const [X, Y] of [[A, B], [B, A]]) for (const a of X) if (a.fix) { let bd = 1e9, bb = null; for (const b of Y) if (b.fix) { const d = L.km(a.fix.la, a.fix.lo, b.fix.la, b.fix.lo); if (d < bd) { bd = d; bb = b; } } if (bb && bd < 60) pr.push({ d: bd, a: a.fix.a, cd: L.km(a.la, a.lo, bb.la, bb.lo), fa: a.fix, fb: bb.fix, near: X.filter((o) => o !== a && o.fix && L.km(o.fix.la, o.fix.lo, a.fix.la, a.fix.lo) < 35).length, in1: inEll(a.fix, bb.fix.la, bb.fix.lo), in7: inEll(a.fix, bb.fix.la, bb.fix.lo, 0.7) }); }
const pc = (a, f) => (a.length ? Math.round((100 * a.filter(f).length) / a.length) + "%" : "-");
console.log(`calcheck ${L.FIX}/${L.FIX_CAL || "-"} K ${L.FIX_K} maxA ${L.FIX_MAX_A}: scenes ${st.scenes.length}, kept lines ${kept.length}; halves placed ${A.filter((s) => s.fix).length}+${B.filter((s) => s.fix).length}; paired ${pr.length}, gap median ${q(pr.map((p) => p.d), 0.5).toFixed(1)} km p90 ${q(pr.map((p) => p.d), 0.9).toFixed(1)}; other half inside 95% ellipse ${pc(pr, (p) => p.in1)} (at 0.7x size ${pc(pr, (p) => p.in7)}); median a ${q(pr.map((p) => p.a), 0.5)} km`);
for (const [lo, hi] of [[0, 20], [20, 35], [35, 99]]) { const g = pr.filter((p) => p.a >= lo && p.a < hi); console.log(`  ellipse a ${lo}-${hi} km: pairs ${g.length}, inside ${pc(g, (p) => p.in1)}, gap median ${g.length ? q(g.map((p) => p.d), 0.5).toFixed(1) : "-"}`); }
  { const t = pr.filter((p) => p.d > 25), r = pr.filter((p) => p.d <= 25), m = (a, k) => a.length ? q(a.map((p) => +p.fa[k] || 0), 0.5) : "-";
    console.log(`  tail (gap > 25 km): ${t.length} of ${pr.length}; site centres > 35 km apart ${pc(t, (p) => p.cd > 35)} (rest ${pc(r, (p) => p.cd > 35)}); another fixed site < 35 km in same half ${pc(t, (p) => p.near > 0)} (rest ${pc(r, (p) => p.near > 0)}); fix keys ${Object.keys((pr[0] || {}).fa || {}).join("/")}`);
    for (const k of Object.keys((pr[0] || {}).fa || {})) if (typeof pr[0].fa[k] === "number" && !/^(la|lo|az)$/.test(k)) console.log(`    median ${k}: tail ${m(t, k)} rest ${m(r, k)}`); }
  const sites = L.findSites(st.scenes, now); L.fixSites(sites, st.scenes, kept); for (const s of sites) s.cf = L.confidence(s);
  const cwd = process.cwd(); process.chdir(path.join(here, ".."));
  try { console.log("  " + SC.scoreLine(SC.scorecard({ sites, scenes: st.scenes, kept, refs: R.loadRefs(), af: R.loadAirfields(), now }))); } finally { process.chdir(cwd); }
}
for (const v of ["", ...variants]) await run(await lib(v));
