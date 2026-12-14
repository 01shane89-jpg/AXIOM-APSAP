// hist-v1 probe (counts only, no positions): opens the sealed live-rfi state, builds this branch's sites and their history,
// and reports file sizes and the panel's shuffle checks, on the real sites and on null copies (flags dealt at random).
import fs from "node:fs"; import zlib from "node:zlib"; import vm from "node:vm";
import { findSites } from "./rfi_lib.mjs";
const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[2])));
const now = Date.parse(st.scenes[0].t) + 3600e3;
const t0 = Date.now(), sites = findSites(st.scenes, now);
const hist = { schema: "osap-rfi-hist/1", v: "hist-v1", sites: {} };
for (const s of sites) { hist.sites[s.id] = s.hist; }
const hj = JSON.stringify(hist), plain = JSON.stringify(sites.map((s) => { const c = { ...s }; delete c.hist; return c; }));
const L = sites.map((s) => s.hist.l.length / 3).sort((a, b) => a - b), G = sites.map((s) => s.hist.g.length).sort((a, b) => a - b);
const q = (a, f) => a[Math.floor(f * (a.length - 1))];
const agree = sites.filter((s) => (s.hist.l.match(/[A-Z]/g) || []).length === s.hits && s.hist.l.length / 3 === s.looks).length;
const noT = sites.filter((s) => s.hist.g.some((g) => !g[3])).length;
console.log(`hist-v1 probe: ${sites.length} sites in ${Math.round((Date.now() - t0) / 1000)} s; sites json ${plain.length} B, hist file ${hj.length} B (gzip ${zlib.gzipSync(hj).length} B)`);
console.log(`looks per site p10/50/90/max ${q(L, .1)}/${q(L, .5)}/${q(L, .9)}/${L[L.length - 1]}; orbits per site p50/90/max ${q(G, .5)}/${q(G, .9)}/${G[G.length - 1]}; hits+looks agree ${agree}/${sites.length}; sites with an orbit without time ${noT}`);
// the panel's own code, in a bare sandbox
const W = { OSAP_RFI: { data: () => ({ sites }), lband: () => null } };
const D = { addEventListener() {}, getElementById() { return null; } };
let H = hist;
const ctx = { window: W, document: D, fetch: async () => ({ ok: true, status: 200, json: async () => H }), Promise, Math, Date, JSON, String, Number, Object, Array, isFinite, parseInt, Error, RegExp };
vm.createContext(ctx); vm.runInContext(fs.readFileSync(process.argv[3], "utf8"), ctx);
const R = W.OSAP_RFIHIST;
function run(tag) {
  const pw = [], po = [];
  for (const s of sites) { const r = R.measure(s.id); if (!r) continue; if (r.m.pWeekday !== null) pw.push(r.m.pWeekday); if (r.m.pOrbit !== null) po.push(r.m.pOrbit); }
  const f = (a, x) => a.length ? Math.round((100 * a.filter((p) => p < x).length) / a.length) + "%" : "-";
  console.log(`${tag}: weekday checked ${pw.length}, p<.05 ${f(pw, .05)}, p<.01 ${f(pw, .01)}; orbit checked ${po.length}, p<.05 ${f(po, .05)}, p<.01 ${f(po, .01)}`);
}
await R.ready();
const t1 = Date.now(); run("real"); console.log(`panel measures for all sites ${Math.round((Date.now() - t1) / 1000)} s`);
// null: each site's flags dealt again at random over its own passes (inside each orbit for the weekday null)
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
function deal(l, within) {
  const e = l.match(/.../g), by = {};
  e.forEach((x, i) => { const k = within ? x[2].toLowerCase() : "*"; (by[k] = by[k] || []).push(i); });
  const out = e.slice();
  for (const k in by) { const ix = by[k], hv = ix.map((i) => e[i][2] < "a"); for (let j = hv.length - 1; j > 0; j--) { const r = Math.floor(rnd() * (j + 1)); [hv[j], hv[r]] = [hv[r], hv[j]]; } ix.forEach((i, j) => { const c = e[i][2].toLowerCase(); out[i] = e[i].slice(0, 2) + (hv[j] ? c.toUpperCase() : c); }); }
  return out.join("");
}
H = { ...hist, sites: Object.fromEntries(Object.entries(hist.sites).map(([k, v]) => [k, { ...v, l: deal(v.l, true) }])) };
W.OSAP_RFIHIST = null; vm.runInContext(fs.readFileSync(process.argv[3], "utf8"), ctx); await W.OSAP_RFIHIST.ready();
const R2 = W.OSAP_RFIHIST; const pw = [];
for (const s of sites) { const r = R2.measure(s.id); if (r && r.m.pWeekday !== null) pw.push(r.m.pWeekday); }
console.log(`null (flags re-dealt inside each orbit): weekday p<.05 ${Math.round(100 * pw.filter((p) => p < .05).length / pw.length)}% of ${pw.length} (a fair check: about 5% or under)`);
H = { ...hist, sites: Object.fromEntries(Object.entries(hist.sites).map(([k, v]) => [k, { ...v, l: deal(v.l, false) }])) };
W.OSAP_RFIHIST = null; vm.runInContext(fs.readFileSync(process.argv[3], "utf8"), ctx); await W.OSAP_RFIHIST.ready();
const R3 = W.OSAP_RFIHIST; const po = [];
for (const s of sites) { const r = R3.measure(s.id); if (r && r.m.pOrbit !== null) po.push(r.m.pOrbit); }
console.log(`null (flags re-dealt over all passes): orbit p<.05 ${Math.round(100 * po.filter((p) => p < .05).length / po.length)}% of ${po.length} (a fair check: about 5% or under)`);
