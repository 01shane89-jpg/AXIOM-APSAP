// OWNER-ONLY standing radar watch (watch-v1, Shane 2 Dec 2026: "Begin collecting data on the border and on Ream naval base").
// Every Sentinel-1 scene over a watch area is kept in state.watch past the WINDOW_D days the rest of the layer keeps, so the
// history keeps growing. Flags inside an area are grouped into spots (SPOT_KM). A spot raises one alert when it is flagged on
// WATCH_DAYS different days, and another when crossing passes fix it (fix-v1). Possible emitters only: nothing here says what
// a transmitter is or who runs it. Locked with the rest of the radar layer (tools/locked.mjs): it lives in the sealed state and
// rfi.json and never feeds public pages.
import { sampleQuad, km, burstLines, fixSite } from "./rfi_lib.mjs";

export const WATCH = "watch-v1", WATCH_DAYS = 3, SPOT_KM = 25, WATCH_MAX = 8000, SPOTS_MAX = 25, WATCH_KEEP_D = 14;
export const AREAS = {
  border: { name: "Thailand-Cambodia border", bb: [9.5, 101.5, 15.5, 106.5] },
  ream: { name: "Ream Naval Base", c: [10.505, 103.612], km: 40 },
};

export function inArea(a, la, lo) {
  return a.bb ? la >= a.bb[0] && la <= a.bb[2] && lo >= a.bb[1] && lo <= a.bb[3] : km(la, lo, a.c[0], a.c[1]) <= a.km;
}

const touches = (s, areas) => Array.isArray(s.c) && s.c.some((p) => Object.values(areas).some((a) => [0, 2, -2].some((d) => inArea(a, p[1] + d, p[0]))));

/** the kept scenes (id -> scene record) plus the scenes over any area in `scenes`; a kept scene gains burst reports read later.
 *  Oldest dropped past WATCH_MAX. */
export function keepWatch(kept, scenes, areas = AREAS) {
  const out = { ...(kept || {}) };
  for (const s of scenes || []) {
    if (!s || !s.id || !touches(s, areas)) continue;
    const o = out[s.id];
    if (!o) out[s.id] = s;
    else if (!Array.isArray(o.b) && Array.isArray(s.b)) out[s.id] = { ...o, b: s.b };
  }
  const ids = Object.keys(out);
  if (ids.length > WATCH_MAX) ids.sort((a, b) => (out[a].t < out[b].t ? -1 : 1)).slice(0, ids.length - WATCH_MAX).forEach((k) => delete out[k]);
  return out;
}

/** spots per area and the alerts not raised before (a spot inside a smaller area alerts once, under that area). alerted: { spotId: { repeat?: t, fix?: t } }, updated in place.
 *  Returns { areas: { key: { name, passes, flags, from, to, spots: [...] } }, alerts: [{ id, area, kind, la, lo, days, flagged,
 *  listened, looks, last: { t, id }, fix? }] } */
export function watchReport(kept, alerted = {}, areas = AREAS) {
  const scenes = Object.values(kept || {}), lines = burstLines(scenes.filter((s) => Array.isArray(s.b) && s.b.length));
  const res = { areas: {}, alerts: [] }, claimed = [];
  // areas inside others (Ream inside the border box): the smaller area goes first and a spot it already holds alerts under it alone
  const order = Object.entries(areas).sort((x, y) => (x[1].bb ? 1 : 0) - (y[1].bb ? 1 : 0));
  for (const [k, a] of order) {
    const looks = [], F = [];
    for (const s of scenes) for (const x of s.n || []) {
      const q = sampleQuad(s, x);
      if (!q) continue;
      const la = q.reduce((z, p) => z + p[1], 0) / 4, lo = q.reduce((z, p) => z + p[0], 0) / 4;
      if (!inArea(a, la, lo)) continue;
      const r = { t: s.t, id: s.id, la, lo, pk: s.sat + s.dir + s.rel + s.t.slice(0, 10), geo: s.dir + s.rel };
      looks.push(r);
      if (x[2]) F.push(r);
    }
    F.sort((x, y) => (x.t < y.t ? -1 : 1));
    const groups = [];
    for (const f of F) {
      let g = groups.find((p) => km(p.la0, p.lo0, f.la, f.lo) <= SPOT_KM);
      if (!g) groups.push((g = { la0: f.la, lo0: f.lo, f: [] }));
      g.f.push(f);
    }
    const spots = groups.map((g) => {
      const la = g.f.reduce((z, f) => z + f.la, 0) / g.f.length, lo = g.f.reduce((z, f) => z + f.lo, 0) / g.f.length;
      const near = looks.filter((l) => km(l.la, l.lo, la, lo) <= SPOT_KM);
      const fx = fixSite({ la, lo, r: SPOT_KM }, lines.filter((l) => Math.abs(l.la - la) < 1.2 && Math.abs(l.lo - lo) < 1.5));
      const last = g.f[g.f.length - 1];
      return {
        id: k + ":" + g.la0.toFixed(2) + "," + g.lo0.toFixed(2), la: +la.toFixed(3), lo: +lo.toFixed(3),
        flagged: new Set(g.f.map((f) => f.pk)).size, listened: new Set(near.map((l) => l.pk)).size,
        days: new Set(g.f.map((f) => f.t.slice(0, 10))).size, looks: new Set(g.f.map((f) => f.geo)).size,
        first: g.f[0].t, last: { t: last.t, id: last.id },
        fix: fx ? { la: fx.la, lo: fx.lo, a: fx.a, b: fx.b, az: fx.az, n: fx.n, g: fx.g } : undefined,
      };
    }).sort((x, y) => y.days - x.days || y.flagged - x.flagged || (x.id < y.id ? -1 : 1));
    const ts = looks.map((l) => l.t).sort();
    res.areas[k] = { name: a.name, passes: new Set(looks.map((l) => l.pk)).size, flags: F.length, from: ts[0] || null, to: ts[ts.length - 1] || null, spots: spots.slice(0, SPOTS_MAX) };
    const mine = [];
    for (const s of spots) {
      mine.push(s);
      const w = alerted[s.id] || {};
      if (claimed.some((c) => km(c.la, c.lo, s.la, s.lo) <= SPOT_KM)) { if (s.days >= WATCH_DAYS) w.repeat = w.repeat || s.last.t; if (s.fix) w.fix = w.fix || s.last.t; if (w.repeat || w.fix) alerted[s.id] = w; continue; }
      const base = { id: s.id, area: a.name, la: s.la, lo: s.lo, days: s.days, flagged: s.flagged, listened: s.listened, looks: s.looks, last: s.last };
      if (s.days >= WATCH_DAYS && !w.repeat) { res.alerts.push({ ...base, kind: "repeat" }); w.repeat = s.last.t; }
      if (s.fix && !w.fix) { res.alerts.push({ ...base, kind: "fix", fix: s.fix }); w.fix = s.last.t; }
      if (w.repeat || w.fix) alerted[s.id] = w;
    }
    claimed.push(...mine);
  }
  return res;
}

/** the watch alerts rfi-new.json carries: the ones kept from earlier runs plus `fresh` (watchReport alerts), as page records
 *  { id, kind: "watch", wk, area, la, lo, r, geo, hits, looks, days, since, fix? }, unique by id, dropped WATCH_KEEP_D days after since. */
export function watchAlerts(recent, fresh, now = Date.now()) {
  const out = new Map();
  for (const a of recent || []) if (a && a.id && a.since && now - Date.parse(a.since.t) <= WATCH_KEEP_D * 864e5) out.set(a.id, a);
  for (const a of fresh || []) {
    const id = "watch:" + a.id + ":" + a.kind;
    if (out.has(id)) continue;
    const f = a.kind === "fix" && a.fix;
    out.set(id, { id, kind: "watch", wk: a.kind, area: a.area, la: f ? f.la : a.la, lo: f ? f.lo : a.lo, r: f ? f.a : SPOT_KM, geo: a.looks,
      hits: a.flagged, looks: a.listened, days: a.days, since: { t: a.last.t, id: a.last.id }, fix: f || undefined });
  }
  return [...out.values()].sort((x, y) => (x.since.t < y.since.t ? 1 : -1));
}
