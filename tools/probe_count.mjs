// emitter-count probe (test branch tool, numbers only, never positions): does a site's burst-line picture hold a SECOND place
// where lines agree, apart from the best one, and does that "two emitters" reading repeat on held-out days above chance?
// Patches a temporary copy of rfi_lib (nothing in the repo changes) so fixSite reports, in its diag, the second local peak of its
// score grid: distance from the first, score drop, and how many passes / looks back it and not the first.
// Usage: node tools/probe_count.mjs STATE
import fs from "node:fs"; import zlib from "node:zlib"; import path from "node:path"; import os from "node:os";
const here = path.dirname(new URL(import.meta.url).pathname), d = fs.mkdtempSync(path.join(os.tmpdir(), "cnt"));
let src = fs.readFileSync(path.join(here, "rfi_lib.mjs"), "utf8");
const A = "r.flat = g.filter((q) => q[2] >= m - 1);", B = "const first = peak(L, 0, 0, FIX_HALF, 2), flat = first.flat;";
if (!src.includes(A) || !src.includes(B)) throw new Error("rfi_lib changed: patch points not found");
src = src.replace(A, A + " r.g = g; r.m = m;").replace(B, B + `
  if (D && opt.peaks) {
    const g = first.g, m = first.m, step = 2, key = (x, y) => Math.round(x / step) + ":" + Math.round(y / step), V = new Map(g.map((q) => [key(q[0], q[1]), q[2]]));
    const w = (o, x, y) => { const dx = x - o.X, dy = y - o.Y, al = dx * o.eu[0] + dy * o.eu[1], cr = Math.abs(dx * o.ev[0] + dy * o.ev[1]) - o.l.half; return Math.exp(-0.5 * (al / FIX_SA) ** 2) * (cr <= 0 ? 1 : Math.exp(-0.5 * (cr / FIX_SC) ** 2)); };
    const [fx, fy] = first; let best = null;
    for (const [x, y, v] of g) {
      if (Math.hypot(x - fx, y - fy) < 20) continue;
      let loc = true; for (let i = -1; i <= 1 && loc; i++) for (let j = -1; j <= 1; j++) { if (!i && !j) continue; const u = V.get(key(x + i * step, y + j * step)); if (u != null && u > v) { loc = false; break; } }
      if (!loc) continue;
      const own = L.filter((o) => w(o, x, y) > 0.5 && w(o, fx, fy) < 0.1);
      const c = { km: Math.round(Math.hypot(x - fx, y - fy)), drop: Math.round((m - v) * 10) / 10, n: own.length, g: new Set(own.map((o) => o.l.geo)).size };
      if (c.n >= 3 && c.g >= 2 && (!best || c.drop < best.drop)) best = c;
    }
    D.pk2 = best; D.nL = L.length;
  }`);
src = src.replace("const fd = {}, f = fixSite(s, near, { diag: fd });", "const fd = {}, f = fixSite(s, near, { diag: fd, peaks: true });");
if (!src.includes("peaks: true")) throw new Error("rfi_lib changed: fixSites call not found");
fs.writeFileSync(path.join(d, "rfi_lib.mjs"), src);
for (const f of ["rfi_refs.mjs"]) fs.copyFileSync(path.join(here, f), path.join(d, f));
const L = await import(path.join(d, "rfi_lib.mjs")), R = await import(path.join(d, "rfi_refs.mjs"));
const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[2])).toString());
const now = Math.max(...st.scenes.map((s) => Date.parse(s.t))) + 864e5, kept = L.expandLines((st.lines && st.lines.l) || []);
const day = (t) => Math.floor(Date.parse(t) / 864e5);
const run = (sc, kl) => { const x = L.findSites(sc, now); L.fixSites(x, sc, kl); for (const s of x) s.cf = L.confidence(s); return x; };
const cwd = process.cwd(); process.chdir(path.join(here, "..")); const refs = R.loadRefs(); process.chdir(cwd);
const keyR = refs.radars.filter((r) => r.h === "in" && r.st === "op");
const TS = [2, 4, 6, 10];
const two = (s, T) => !!(s.fd && s.fd.pk2 && s.fd.pk2.drop <= T);
const elig = (s) => s.fd && s.fd.nL >= L.FIX_MIN && s.fd.per && Object.keys(s.fd.per).length >= 2;
const full = run(st.scenes, kept), E = full.filter(elig);
console.log(`count probe: ${full.length} sites, ${E.length} with ${L.FIX_MIN}+ pass lines from 2+ looks`);
for (const T of TS) { const t = E.filter((s) => two(s, T)); console.log(`  drop <= ${T}: two places ${t.length} (${Math.round(100 * t.length / E.length)}%), median gap ${t.length ? t.map((s) => s.fd.pk2.km).sort((a, b) => a - b)[t.length >> 1] : "-"} km; high ${E.filter((s) => s.cf.g === "high" && two(s, T)).length}/${E.filter((s) => s.cf.g === "high").length}`); }
for (const r of keyR) { const s = E.find((x) => L.km(x.la, x.lo, r.la, r.lo) < 35); console.log(`  reference ${r.n} (one radar): ${s ? "pk2 " + JSON.stringify(s.fd.pk2) + " lines " + s.fd.nL : "no eligible site"}`); }
const H = [0, 1].map((p) => run(st.scenes.filter((s) => day(s.t) % 2 === p), kept.filter((l) => day(l.t) % 2 === p)).filter(elig));
const pairs = [];
for (const a of H[0]) { let bd = 1e9, bb = null; for (const b of H[1]) { const dd = L.km(a.la, a.lo, b.la, b.lo); if (dd < bd) { bd = dd; bb = b; } } if (bb && bd < 35) pairs.push([a, bb]); }
console.log(`  odd/even: eligible ${H[0].length}+${H[1].length}, paired ${pairs.length}`);
for (const T of TS) {
  const pa = pairs.filter(([a]) => two(a, T)).length / (pairs.length || 1), pb = pairs.filter(([, b]) => two(b, T)).length / (pairs.length || 1);
  const both = pairs.filter(([a, b]) => two(a, T) && two(b, T)).length, agree = pairs.filter(([a, b]) => two(a, T) === two(b, T)).length;
  const ta = pairs.filter(([a]) => two(a, T)).length;
  console.log(`  drop <= ${T}: odd says two ${ta}, of those even also two ${ta ? Math.round(100 * both / ta) : "-"}% vs even base ${Math.round(100 * pb)}% (excess ${Math.round(both - ta * pb)}); agree ${Math.round(100 * agree / (pairs.length || 1))}% vs chance ${Math.round(100 * (pa * pb + (1 - pa) * (1 - pb)))}%`);
}
