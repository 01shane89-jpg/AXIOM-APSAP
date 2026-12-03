// Radar heard at sea (sea-v1), for the possible radar emitters layer (tools/rfi_lib.mjs). A site needs flags on 3 passes on 3 days
// at one place, so a transmitter that moves (a ship, an aircraft) never becomes one. Here every flagged listen-only packet whose
// whole footprint lies COAST_DEG (about 25 km) or more from land is kept as a single-pass event for SEA_KEEP_D days: when and where
// Sentinel-1 heard something in its band over open water. Only about 5.38 to 5.43 GHz is heard: merchant ship radars work at
// 3 and 9 GHz and are never heard, so an event is most often a naval or other C-band radar, an offshore platform or an aircraft.
// AIS check (Open Waters AIS, while OSAP is free): for a fresh event (at most AIS_MAX_H old) the ships that reported positions near
// it are asked for their tracks, and the ones inside the flagged strip at the time of the pass are counted, military (type 35) and
// law enforcement (type 55) apart. Where few ships report at all (AIS receivers are sparse in much of the Gulf, the Red Sea and the
// Black Sea) it says the coverage is too thin to tell, never that a ship had its AIS off. Nothing here says what the transmitter is.
import { sampleQuad, km } from "./rfi_lib.mjs";

export const SEA = "sea-v1", SEA_KEEP_D = 30, SEA_SHOW_D = 7, COAST_DEG = 0.25, MERGE_DS = 60, SEA_MAX = 4000;
export const AIS_MAX_H = 36, AIS_COV_MIN = 10, AIS_KN = 12, AIS_PAD_KM = 3, AIS_WIN_MIN = 15, AIS_PER_EVENT = 15;
const GOV = new Set([35, 55]); // military, law enforcement (ITU ship type)

/** single-pass flags at sea: [{ t, id, sat, dir, rel, sw, psd, la, lo, q: [[lon, lat] x4] }], newest first. Flagged packets of one
 *  scene and sub-swath less than MERGE_DS deciseconds (6 s) apart (record times are deciseconds from the scene start) are one event (the strip from the first to the last). isLand(la, lo) -> true on or
 *  near land. */
export function seaFlags(scenes, isLand) {
  const out = [];
  for (const s of scenes) {
    const t0 = Date.parse(s.t), runs = new Map();
    for (const x of (s.n || []).filter((y) => y[2]).sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      const q = sampleQuad(s, x);
      if (!q) continue;
      const pts = q.concat([[(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2]]);
      if (pts.some((p) => isLand(p[1], p[0]))) { runs.delete(x[0]); continue; }
      const r = runs.get(x[0]);
      if (r && x[1] - r.ms1 < MERGE_DS) { r.ms1 = x[1]; r.q1 = q; r.psd = Math.max(r.psd, x[2]); continue; }
      const e = { ms0: x[1], ms1: x[1], q0: q, q1: q, psd: x[2], sw: x[0] };
      runs.set(x[0], e);
      out.push({ s, e, t0 });
    }
  }
  return out.map(({ s, e, t0 }) => {
    // strip: the first packet's leading edge to the last one's trailing edge, across the sub-swath
    const q = [e.q0[0], e.q0[1], e.q1[2], e.q1[3]].map((p) => [Math.round(p[0] * 1e3) / 1e3, Math.round(p[1] * 1e3) / 1e3]);
    return {
      t: new Date(t0 + Math.round(((e.ms0 + e.ms1) / 2) * 100)).toISOString().slice(0, 19) + "Z", id: s.id, sat: s.sat, dir: s.dir, rel: s.rel,
      sw: ["IW1", "IW2", "IW3"][e.sw], psd: e.psd, la: Math.round((q.reduce((a, p) => a + p[1], 0) / 4) * 1e3) / 1e3, lo: Math.round((q.reduce((a, p) => a + p[0], 0) / 4) * 1e3) / 1e3, q,
    };
  }).sort((a, b) => (a.t < b.t ? 1 : -1));
}

/** the kept events: old + new, one per scene, sub-swath and time, SEA_KEEP_D days, newest first, SEA_MAX at most; an old event keeps its AIS check */
export function keepSea(old, add, now = Date.now()) {
  const from = new Date(now - SEA_KEEP_D * 864e5).toISOString(), seen = new Map();
  for (const e of [...(old || []), ...(add || [])]) {
    if (!e || !e.t || e.t < from) continue;
    const k = e.id + e.sw + e.t;
    if (!seen.has(k)) seen.set(k, e);
  }
  return [...seen.values()].sort((a, b) => (a.t < b.t ? 1 : -1)).slice(0, SEA_MAX);
}

/** events inside a site (its fix ellipse or flagged radius, plus 10 km) get site = its id: that transmitter is already a site */
export function markSites(events, sites) {
  for (const e of events) {
    delete e.site;
    for (const s of sites) {
      const p = s.fix && isFinite(s.fix.la) ? s.fix : s, r = (s.fix ? s.fix.a : s.r) + 10;
      if (Math.abs(p.la - e.la) < 1.5 && km(p.la, p.lo, e.la, e.lo) <= r) { e.site = s.id; break; }
    }
  }
  return events.filter((e) => e.site).length;
}

/** is (la, lo) inside the strip q ([[lon, lat] x4]) or within padKm of it */
export function inStrip(q, la, lo, padKm = 0) {
  let ins = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const [xi, yi] = q[i], [xj, yj] = q[j];
    if ((yi > la) !== (yj > la) && lo < ((xj - xi) * (la - yi)) / (yj - yi) + xi) ins = !ins;
  }
  if (ins || padKm <= 0) return ins;
  // distance to the edges, flat-earth (strips are tens of km)
  const kx = 111.32 * Math.cos((la * Math.PI) / 180), P = [lo * kx, la * 110.57];
  for (let i = 0, j = 3; i < 4; j = i++) {
    const A = [q[j][0] * kx, q[j][1] * 110.57], B = [q[i][0] * kx, q[i][1] * 110.57], d = [B[0] - A[0], B[1] - A[1]];
    const L = d[0] * d[0] + d[1] * d[1], u = L ? Math.max(0, Math.min(1, ((P[0] - A[0]) * d[0] + (P[1] - A[1]) * d[1]) / L)) : 0;
    if (Math.hypot(P[0] - A[0] - u * d[0], P[1] - A[1] - u * d[1]) <= padKm) return true;
  }
  return false;
}

/** the position in a track (Open Waters /track answer) nearest the time t, if one lies within AIS_WIN_MIN minutes: [la, lo] */
export function atTime(track, t) {
  const c = track && track.geometry && track.geometry.coordinates, ts = track && track.properties && track.properties.times;
  if (!Array.isArray(c) || !Array.isArray(ts) || c.length !== ts.length) return null;
  let best = -1, bd = Infinity;
  ts.forEach((x, i) => { const d = Math.abs(Date.parse(x) - t); if (d < bd) { bd = d; best = i; } });
  return best >= 0 && bd <= AIS_WIN_MIN * 6e4 ? [c[best][1], c[best][0]] : null;
}

// the point `dist` km behind (la, lo) on course `cog` (degrees): where a ship on that course was that far back
function back(la, lo, cog, dist) {
  const r = (cog + 180) * Math.PI / 180;
  return [la + (dist * Math.cos(r)) / 110.57, lo + (dist * Math.sin(r)) / (111.32 * Math.max(0.05, Math.cos((la * Math.PI) / 180)))];
}

/** AIS check of one event. get(path) -> parsed JSON from ais.openwaters.io (the caller adds the token and User-Agent and throws on
 *  failure). budget.tracks is spent one per track asked. Returns { at, cov ("ok" | "thin"), near (ships reporting round it), cand (could have been in the strip), govCand (of them military or law enforcement), checked (tracks asked), fixAt (of them with a position within AIS_WIN_MIN minutes of the pass), n (in the strip), mil, le, partial?,
 *  src: [attribution keys] } or { at, err }. areaCap: the token's square degrees per request. */
export async function aisCheck(ev, get, budget, now = Date.now(), areaCap = 100) {
  const t = Date.parse(ev.t), h = (now - t) / 36e5, at = new Date(now).toISOString().slice(0, 16) + "Z";
  if (!(h >= 0) || h > AIS_MAX_H) return null;
  try {
    const reach = AIS_KN * 1.852 * h + 50; // km a ship could have gone since, plus half the strip
    let dLa = Math.min(reach / 110.57, 10), dLo = Math.min(reach / (111.32 * Math.max(0.2, Math.cos((ev.la * Math.PI) / 180))), 10);
    const k = Math.min(1, Math.sqrt(areaCap / (4 * dLa * dLo))); dLa *= k; dLo *= k;
    const box = [ev.la - dLa, ev.lo - dLo, ev.la + dLa, ev.lo + dLo].map((v, i) => (i % 2 ? Math.max(-180, Math.min(180, v)) : Math.max(-90, Math.min(90, v))).toFixed(3));
    const j = await get("/v1/vessels?bbox=" + box.join(",") + "&max_age=" + Math.ceil(h + 1) + "h");
    const fs_ = (Array.isArray(j && j.features) ? j.features : []).filter((f) => f && f.geometry && f.properties && f.properties.kind !== "aton" && f.properties.kind !== "station");
    const src = Object.keys((j && j.attribution) || {});
    if (fs_.length < AIS_COV_MIN) return { at, cov: "thin", near: fs_.length, src };
    // candidates: ships whose position, run back along their course and speed to the time of the pass, falls near the strip (a
    // ship that turned since can be off by a fifth of the way it went; the track itself then decides), nearest first
    const cand = fs_.map((f) => {
      const [lo, la] = f.geometry.coordinates, p = f.properties, sog = Math.max(0, +p.sog || 0), cog = +p.cog;
      const dt = Math.max(0, (Date.parse(p.seen) - t) / 36e5) || h, go = sog * 1.852 * dt;
      const b = isFinite(cog) && go > 0 ? back(la, lo, cog, go) : [la, lo];
      return { f, d: km(ev.la, ev.lo, b[0], b[1]), tol: 50 + 30 + 0.2 * go };
    }).filter((x) => x.d <= x.tol).sort((a, b) => GOV.has(+b.f.properties.type) - GOV.has(+a.f.properties.type) || a.d - b.d);
    // military and law-enforcement candidates are asked first; at most AIS_PER_EVENT tracks an event, so a busy lane cannot eat the run
    const govCand = cand.filter((x) => GOV.has(+x.f.properties.type)).length;
    let checked = 0, n = 0, mil = 0, le = 0, fixAt = 0;
    for (const x of cand) {
      if (budget.tracks <= 0 || checked >= AIS_PER_EVENT) break;
      budget.tracks--; checked++;
      const tr = await get("/v1/vessels/" + encodeURIComponent(String(x.f.properties.mmsi || x.f.id)) + "/track?from=" + new Date(t - 20 * 6e4).toISOString().slice(0, 19) + "Z&to=" +
        new Date(t + 20 * 6e4).toISOString().slice(0, 19) + "Z&interval=1m");
      const p = atTime(tr, t);
      if (p) fixAt++;
      if (p && inStrip(ev.q, p[0], p[1], AIS_PAD_KM)) { n++; if (+x.f.properties.type === 35) mil++; if (+x.f.properties.type === 55) le++; }
    }
    return { at, cov: "ok", near: fs_.length, cand: cand.length, govCand, checked, fixAt, n, mil, le, partial: checked < cand.length || undefined, src };
  } catch (e) {
    return { at, err: String((e && e.message) || e).slice(0, 80) };
  }
}
