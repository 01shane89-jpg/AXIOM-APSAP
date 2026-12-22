// "off" fixes probe (test branch tool, numbers only, never positions): about 276 sites have passes that cross well but the
// crossing lands outside the site's flagged area (fd.why "off"), so no fix is shown. Are those crossings real? Refits them with
// anywhere and compares with the shown ("ok") fixes on: odd/even agreement, landing on another site's fix (a neighbour's
// transmitter), and civil answer keys (WMO radars any band, large airports) within 30 km vs the same point moved 250 km (chance).
// Usage: node tools/probe_off.mjs STATE
import fs from "node:fs"; import zlib from "node:zlib"; import path from "node:path";
import * as L from "./rfi_lib.mjs"; import { loadRefs, loadAirfields } from "./rfi_refs.mjs";
const here = path.dirname(new URL(import.meta.url).pathname);
const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[2])).toString());
const now = Math.max(...st.scenes.map((s) => Date.parse(s.t))) + 864e5, kept = L.expandLines((st.lines && st.lines.l) || []);
const cwd = process.cwd(); process.chdir(path.join(here, "..")); const refs = loadRefs(), afs = loadAirfields().filter((a) => a.t === "L"); process.chdir(cwd);
const day = (t) => Math.floor(Date.parse(t) / 864e5), q = (a, f) => { a = a.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(f * (a.length - 1))] : NaN; };
const wrap = (lo) => ((((lo + 180) % 360) + 360) % 360) - 180;
const inEll = (f, la, lo) => { const kx = 111.32 * Math.cos((f.la * Math.PI) / 180), X = (lo - f.lo) * kx, Y = (la - f.la) * 110.57, t = (f.az * Math.PI) / 180, u = X * Math.sin(t) + Y * Math.cos(t), v = X * Math.cos(t) - Y * Math.sin(t); return (u / f.a) ** 2 + (v / f.b) ** 2 <= 1; };
function fit(scenes, kl) {
  const S = L.findSites(scenes, now); L.fixSites(S, scenes, kl);
  const lines = L.burstLines(scenes).concat(kl), idx = new Map();
  for (const l of lines) { const k = Math.floor(l.la) + ":" + Math.floor(wrap(l.lo)); (idx.get(k) || idx.set(k, []).get(k)).push(l); }
  const ok = S.filter((s) => s.fix).map((s) => ({ s, f: s.fix })), off = [];
  for (const s of S) if (s.fd && s.fd.why === "off") {
    const near = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) { const a = idx.get(Math.floor(s.la) + dy + ":" + Math.floor(wrap(s.lo + dx))); if (a) near.push(...a); }
    const f = L.fixSite(s, near, { anywhere: true }); if (f) off.push({ s, f, d: s.fd.off });
  }
  return { S, ok, off };
}
const near = (la, lo, set, k) => set.some((r) => L.km(la, lo, r.la, r.lo) <= k);
const key = (P, set) => { let h = 0, c = 0; for (const p of P) { if (near(p.f.la, p.f.lo, set, 30)) h++; if (near(p.f.la, wrap(p.f.lo + 250 / (111.32 * Math.cos((p.f.la * Math.PI) / 180))), set, 30)) c++; } return `${h} vs ${c} chance`; };
const keyS = (P, set) => { let h = 0, c = 0; for (const p of P) { if (near(p.s.la, p.s.lo, set, 30)) h++; if (near(p.s.la, wrap(p.s.lo + 250 / (111.32 * Math.cos((p.s.la * Math.PI) / 180))), set, 30)) c++; } return `${h} vs ${c} chance`; };
const A = fit(st.scenes, kept);
const onOther = A.off.filter((o) => A.ok.some((k) => L.km(o.f.la, o.f.lo, k.f.la, k.f.lo) <= 10)).length;
const offWithinOtherSite = A.off.filter((o) => A.S.some((s) => s !== o.s && L.km(o.f.la, o.f.lo, s.la, s.lo) <= (s.r || 5) + 10)).length;
console.log(`off probe: ${st.scenes.length} scenes, ${A.S.length} sites, ok ${A.ok.length}, off ${A.off.length}; off distance median ${q(A.off.map((o) => o.d), 0.5)} p90 ${q(A.off.map((o) => o.d), 0.9)} km; median a ok ${q(A.ok.map((o) => o.f.a), 0.5)} off ${q(A.off.map((o) => o.f.a), 0.5)}; off on an ok fix <=10 km ${onOther}, inside another site's area ${offWithinOtherSite}`);
console.log(`  radars any band <=30 km: ok fix ${key(A.ok, refs.radars)}; off fix ${key(A.off, refs.radars)}; off site centre ${keyS(A.off, refs.radars)}`);
console.log(`  large airports <=30 km: ok fix ${key(A.ok, afs)}; off fix ${key(A.off, afs)}; off site centre ${keyS(A.off, afs)}`);
const H = [0, 1].map((p) => fit(st.scenes.filter((s) => day(s.t) % 2 === p), kept.filter((l) => day(l.t) % 2 === p)));
for (const kind of ["ok", "off"]) {
  const pr = []; for (const a of H[0][kind]) { let bd = 1e9, bb = null; for (const b of H[1][kind]) { const d = L.km(a.f.la, a.f.lo, b.f.la, b.f.lo); if (d < bd) { bd = d; bb = b; } } if (bb && bd < 60) pr.push({ d: bd, in: inEll(a.f, bb.f.la, bb.f.lo) }); }
  // chance pairing: the other half's fixes moved 250 km east
  let ch = 0; for (const a of H[0][kind]) if (H[1][kind].some((b) => L.km(a.f.la, a.f.lo, b.f.la, wrap(b.f.lo + 250 / (111.32 * Math.cos((b.f.la * Math.PI) / 180)))) < 60)) ch++;
  console.log(`  odd/even ${kind}: ${H[0][kind].length}+${H[1][kind].length}, paired ${pr.length} (chance ${ch}), gap median ${q(pr.map((p) => p.d), 0.5).toFixed(1)} p90 ${q(pr.map((p) => p.d), 0.9).toFixed(1)}, inside ${pr.length ? Math.round((100 * pr.filter((p) => p.in).length) / pr.length) : "-"}%`);
}
// step 2 (22 Dec): the off fixes that are NOT a neighbour's shown fix (none within 10 km), one per 10 km, as extra placed points;
// their ellipses scaled by s to find the width that holds ~78% on odd/even (two noisy fixes)
const fresh = (R) => { const out = []; for (const o of R.off.slice().sort((a, b) => b.s.hits - a.s.hits)) { if (R.ok.some((k) => L.km(o.f.la, o.f.lo, k.f.la, k.f.lo) <= 10) || out.some((k) => L.km(o.f.la, o.f.lo, k.f.la, k.f.lo) <= 10)) continue; out.push(o); } return out; };
const N = fresh(A);
console.log(`  new points: ${N.length} (median a ${q(N.map((o) => o.f.a), 0.5)}); radars any band ${key(N, refs.radars)}; large airports ${key(N, afs)}`);
const N0 = fresh(H[0]), N1 = fresh(H[1]);
for (const sc of [1, 1.25, 1.5, 2]) {
  const pr = []; for (const a of N0) { let bd = 1e9, bb = null; for (const b of N1.concat(H[1].ok)) { const d = L.km(a.f.la, a.f.lo, b.f.la, b.f.lo); if (d < bd) { bd = d; bb = b; } } if (bb && bd < 60) pr.push({ d: bd, in: inEll({ ...a.f, a: a.f.a * sc, b: a.f.b * sc }, bb.f.la, bb.f.lo), w: a.f.a * sc <= 53 }); }
  let ch = 0; for (const a of N0) if (N1.concat(H[1].ok).some((b) => L.km(a.f.la, a.f.lo, b.f.la, wrap(b.f.lo + 250 / (111.32 * Math.cos((b.f.la * Math.PI) / 180)))) < 60)) ch++;
  const kept = pr.filter((p) => p.w);
  console.log(`  new odd/even x${sc}: ${N0.length}+${N1.length}, paired ${pr.length} (chance ${ch}), gap median ${q(pr.map((p) => p.d), 0.5).toFixed(1)}, inside ${pr.length ? Math.round((100 * pr.filter((p) => p.in).length) / pr.length) : "-"}%; under a 53 cap ${kept.length} inside ${kept.length ? Math.round((100 * kept.filter((p) => p.in).length) / kept.length) : "-"}%`);
}
