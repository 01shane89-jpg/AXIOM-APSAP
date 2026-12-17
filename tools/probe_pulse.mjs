// pulse probe (test branch tool, numbers only, never positions): does Sentinel-1's frequency-domain RFI report tell a pulsed
// transmitter (a radar: "isolated" RFI, a few lines hit across the band) from a steady one (a carrier: "persistent" RFI, the same
// narrow slice in every block)? Reads the sealed live state, finds the sites, re-reads the annotation of the scenes that flagged each
// one and, for the burst that saw it, keeps isolated / persistent numbers. Reports the share of persistent bursts per site, its
// spread, and the two in-band weather radars (pulsed by design) as the answer key. Usage: node tools/probe_pulse.mjs STATE
import fs from "node:fs"; import zlib from "node:zlib";
import { SOURCE, findSites, fixSites, expandLines, confidence, sampleQuad, km } from "./rfi_lib.mjs";
import { loadRefs, loadAirfields } from "./rfi_refs.mjs";

const st = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[2])).toString());
const MAX_SCENES = +process.env.MAX_SCENES || 8000, CONC = 24, UA = { "user-agent": "AXIOM-OSAP/1.0 (situational awareness; Sentinel-1 RFI annotation)" };
const now = Math.max(...st.scenes.map((s) => Date.parse(s.t))) + 864e5;
const sites = findSites(st.scenes, now); fixSites(sites, st.scenes, expandLines((st.lines && st.lines.l) || []));
for (const s of sites) s.cf = confidence(s);
const refs = loadRefs(), af = loadAirfields().filter((a) => a.t === "L");
const pos = (s) => (s.fix && isFinite(s.fix.la) ? s.fix : s);
const near = (s, la, lo, d) => km(pos(s).la, pos(s).lo, la, lo) <= d;
const keyRadars = refs.radars.filter((r) => r.h === "in" && r.st === "op");
const pick = sites.filter((s) => s.cf.g !== "low" || keyRadars.some((r) => near(s, r.la, r.lo, 35)));
function inQ(q, x, y) { let ins = false; for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins; }
// for each picked site: the flagged packets whose ground quad covers it -> (scene, swath, time in ds)
const want = new Map(); // scene id -> [{ si, sw, t }]
const sceneById = new Map(st.scenes.map((s) => [s.id, s]));
pick.forEach((s, si) => {
  const p = pos(s);
  for (const sc of st.scenes) {
    if (!sc.c || Math.abs(sc.c[0][1] - p.la) > 3) continue;
    for (const x of sc.n) {
      if (!x[2]) continue;
      const q = sampleQuad(sc, x); if (!q) continue;
      const lo = p.lo + (p.lo - q[0][0] > 180 ? -360 : p.lo - q[0][0] < -180 ? 360 : 0);
      if (inQ(q, lo, p.la)) { (want.get(sc.id) || want.set(sc.id, []).get(sc.id)).push({ si, sw: x[0], t: x[1] }); }
    }
  }
});
const ids = [...want.keys()].slice(0, MAX_SCENES);
console.log(`pulse probe: ${sites.length} sites, ${pick.length} picked (moderate/high or near an in-band reference radar), ${want.size} scenes flagged over them, reading ${ids.length}`);
async function getJson(url, opt = {}) { for (let i = 1; ; i++) { try { const r = await fetch(url, { ...opt, headers: { ...UA, ...(opt.headers || {}) }, signal: AbortSignal.timeout(60000) }); if (r.ok) return await r.json(); if (i >= 5) throw new Error("HTTP " + r.status); } catch (e) { if (i >= 5) throw e; } await new Promise((r) => setTimeout(r, 3000 * i)); } }
let token = "", tokenAt = 0;
async function sas() { if (token && Date.now() - tokenAt < 30 * 60e3) return token; for (const u of SOURCE.tokens || [SOURCE.token]) { try { const j = await getJson(u); if (j && j.token) { token = j.token; tokenAt = Date.now(); return token; } } catch (e) {} } throw new Error("no token"); }
const href = new Map();
for (let k = 0; k < ids.length; k += 100) {
  try { const j = await getJson(SOURCE.stac + "/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ collections: ["sentinel-1-grd"], ids: ids.slice(k, k + 100), limit: 100, fields: { include: ["id", "assets.schema-product-vv.href", "assets.schema-product-hh.href"], exclude: ["links", "geometry"] } }) });
    for (const f of (j && j.features) || []) { const a = f.assets || {}; href.set(f.id, (a["schema-product-vv"] || a["schema-product-hh"] || {}).href); } } catch (e) {}
}
const tag = (s, t) => { const m = new RegExp("<" + t + ">([^<]{0,40})</" + t + ">").exec(s); return m ? +m[1] : NaN; };
const SW = ["IW1", "IW2", "IW3"];
const per = pick.map(() => []); // bursts: { iso, isoBW, pers, persBW, ratio, td }
let qi = 0, ok = 0, fail = 0;
await Promise.all(Array.from({ length: CONC }, async () => {
  while (qi < ids.length) {
    const id = ids[qi++], h = href.get(id), sc = sceneById.get(id);
    if (!h || !/^https:\/\/sentinel1euwest\.blob\.core\.windows\.net\/s1-grd\//.test(h)) { fail++; continue; }
    try {
      const r = await fetch(h + "?" + (await sas()), { headers: UA, signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const xml = await r.text(), start = Date.parse(/<startTime>([^<]+)</.exec(xml)[1] + "Z");
      const bursts = [];
      for (const m of xml.matchAll(/<rfiBurstReport>([\s\S]{0,2500}?)<\/rfiBurstReport>/g)) {
        const b = m[1], sw = SW.indexOf((/<swath>([^<]+)</.exec(b) || [])[1]), t = (Date.parse(/<azimuthTime>([^<]+)</.exec(b)[1] + "Z") - start) / 100;
        const iso = /<isolatedRfiReport>([\s\S]*?)<\/isolatedRfiReport>/.exec(b);
        bursts.push({ sw, t, td: tag(b, "percentageAffectedLines"), iso: iso ? tag(iso[1], "percentageAffectedLines") : NaN, isoBW: iso ? tag(iso[1], "maxPercentageAffectedBW") : NaN, pers: tag(b, "percentageBlocksPersistentRfi"), persBW: tag(b, "maxPercentageBWAffectedPersistentRfi"), ratio: tag(b, "inBandOutBandPowerRatio") });
      }
      for (const w of want.get(id)) {
        // the burst of that swath nearest the noise packet (within 30 ds), the strongest in time domain if several
        const c = bursts.filter((b) => b.sw === w.sw && Math.abs(b.t - w.t) <= 30).sort((a, b) => b.td - a.td)[0];
        if (c && isFinite(c.pers) && isFinite(c.iso)) per[w.si].push({ ...c, d: Math.floor(Date.parse(sc.t) / 864e5) });
      }
      ok++;
    } catch (e) { fail++; }
  }
}));
const q = (a, f) => { a = a.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(f * (a.length - 1))] : NaN; };
const share = (bs) => bs.length ? bs.filter((b) => b.pers > 0).length / bs.length : NaN;
const rows = pick.map((s, i) => ({ s, bs: per[i], sh: share(per[i]) })).filter((r) => r.bs.length >= 3);
console.log(`read ${ok} scenes (${fail} failed); ${rows.length} sites with 3+ matched bursts`);
const hist = [0, 0, 0, 0, 0, 0];
for (const r of rows) hist[r.sh === 0 ? 0 : r.sh < 0.25 ? 1 : r.sh < 0.5 ? 2 : r.sh < 0.75 ? 3 : r.sh < 1 ? 4 : 5]++;
console.log(`share of bursts with persistent RFI, per site: none ${hist[0]}, <25% ${hist[1]}, 25-50% ${hist[2]}, 50-75% ${hist[3]}, 75-<100% ${hist[4]}, all ${hist[5]}`);
const all = rows.flatMap((r) => r.bs);
console.log(`all matched bursts ${all.length}: persistent>0 ${Math.round(100 * share(all))}%; isolated lines median ${q(all.map((b) => b.iso), 0.5)}%, p90 ${q(all.map((b) => b.iso), 0.9)}%; isolated BW median ${q(all.map((b) => b.isoBW), 0.5)}%; persistent BW (when >0) median ${q(all.filter((b) => b.pers > 0).map((b) => b.persBW), 0.5)}%; in/out power ratio median ${q(all.map((b) => b.ratio), 0.5)}`);
for (const r of keyRadars) {
  const g = rows.filter((x) => near(x.s, r.la, r.lo, 35));
  const bs = g.flatMap((x) => x.bs);
  console.log(`  reference ${r.n} (in-band weather radar, pulsed): ${g.length} sites, ${bs.length} bursts, persistent share ${bs.length ? Math.round(100 * share(bs)) + "%" : "-"}, isolated lines median ${q(bs.map((b) => b.iso), 0.5)}%, isolated BW median ${q(bs.map((b) => b.isoBW), 0.5)}%`);
}
const ap = rows.filter((x) => af.some((a) => near(x.s, a.la, a.lo, 30))), rest = rows.filter((x) => !ap.includes(x));
for (const [n, g] of [["near a large airport (airborne radars likely)", ap], ["elsewhere", rest], ["high grade", rows.filter((x) => x.s.cf.g === "high")], ["moderate grade", rows.filter((x) => x.s.cf.g === "moderate")]]) {
  const bs = g.flatMap((x) => x.bs);
  console.log(`  ${n}: ${g.length} sites, site share median ${q(g.map((x) => x.sh), 0.5)}, sites with no persistent burst ${g.length ? Math.round(100 * g.filter((x) => x.sh === 0).length / g.length) : "-"}%, with half or more ${g.length ? Math.round(100 * g.filter((x) => x.sh >= 0.5).length / g.length) : "-"}%; bursts persistent ${bs.length ? Math.round(100 * share(bs)) : "-"}%`);
}
// does it repeat? odd/even day halves: a site's label on odd-day bursts vs on even-day bursts (label = share >= 0.5)
const lab = (bs) => (bs.length >= 2 ? (share(bs) >= 0.5 ? "steady" : "pulsed") : null);
let agree = 0, n = 0;
for (const r of rows) {
  const la = lab(r.bs.filter((b) => b.d % 2 === 0)), lb = lab(r.bs.filter((b) => b.d % 2 === 1));
  if (la && lb) { n++; if (la === lb) agree++; }
}
const pSteady = rows.length ? rows.filter((x) => x.sh >= 0.5).length / rows.length : 0;
console.log(`  repeat: odd-day label = even-day label for ${n ? Math.round((100 * agree) / n) : "-"}% of ${n} sites (by chance ${Math.round(100 * (pSteady * pSteady + (1 - pSteady) * (1 - pSteady)))}%)`);
