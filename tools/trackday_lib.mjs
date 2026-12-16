// A day of military aircraft tracks in the SITREP areas (trackday-v1, owner only; Shane 16 Dec 2026 chose "Build it, owner-only"
// for the SITREP gap "no 24-hour history on the aircraft layer"). Locked under the standing rule: a day of military tracks shows
// patterns, which is more than awareness (tools/locked.mjs, docs/LOCKED_FEATURES.md). The file is sealed for the owner key in
// the job and opened only through the locked path.
//
// What it keeps: each sweep of the live air traffic job (tools/refresh_air.mjs, about every five minutes) adds the position of
// every aircraft the aggregator database marks military (flag 1 in tools/air_rows.mjs) inside an area below, for 24 hours.
// Points are as reported, about five minutes apart; nothing is drawn or guessed in between. Many military aircraft fly with
// ADS-B off and many areas have no volunteer receivers, so an empty area means "not heard", never "nothing flew".
//
// Tools, not targets (docs/LOCKED_FEATURES.md, 7 Dec 2026): nothing inside an active war zone (tools/warzones.json) is kept,
// so the areas are the Taiwan Strait and the Gulf, and any point the war-zone check places in a zone is dropped.
import { zoneAt } from "./rfi_warzone.mjs";

export const VERSION = "trackday-v1";
export const KEEP_S = 24 * 3600, MAX_PTS = 400, MAX_AIRCRAFT = 600;
// [west, south, east, north]
export const AREAS = [
  { id: "taiwan", name: "Taiwan and the Strait", box: [116, 20.5, 125, 27.5] },
  { id: "gulf", name: "The Gulf, Strait of Hormuz and Gulf of Oman", box: [47.5, 22, 60.5, 30.5] },
];
// row fields (tools/air_rows.mjs FIELDS): hex 0, cs 1, reg 2, t 3, desc 4, lat 5, lon 6, alt 7, gs 8, trk 9, pos 10, src 11, sqk 12, cat 13, fl 14
const areaOf = (la, lo) => AREAS.find((a) => lo >= a.box[0] && lo <= a.box[2] && la >= a.box[1] && la <= a.box[3]);

/** prev: the earlier file (or null). rows: this sweep's rows. nowS: Unix seconds. Pure; returns the new file object. */
export function step(prev, rows, nowS) {
  const out = { schema: "osap-trackday/1", v: VERSION, built: nowS, keep_s: KEEP_S, areas: AREAS.map(({ id, name, box }) => ({ id, name, box })),
    note: "Military-marked aircraft heard on ADS-B in these areas over 24 hours. Many fly with transponders off; no receivers = not heard.",
    ac: {}, sweeps: [] };
  const old = prev && prev.schema === "osap-trackday/1" && prev.ac ? prev.ac : {};
  const cut = nowS - KEEP_S;
  for (const [hex, a] of Object.entries(old)) {
    const pts = (a.p || []).filter((p) => Array.isArray(p) && p[0] >= cut);
    if (pts.length) out.ac[hex] = { ...a, p: pts };
  }
  let added = 0;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!Array.isArray(r) || !((r[14] | 0) & 1) || ((r[14] | 0) & 4)) continue;   // military only; not on the ground
    const la = r[5], lo = r[6];
    if (typeof la !== "number" || typeof lo !== "number") continue;
    const area = areaOf(la, lo);
    if (!area || zoneAt(la, lo)) continue;
    const hex = String(r[0]);
    const a = out.ac[hex] || (out.ac[hex] = { cs: null, reg: null, type: null, area: area.id, p: [] });
    a.cs = r[1] || a.cs; a.reg = r[2] || a.reg; a.type = r[3] || a.type; a.area = area.id;
    const last = a.p[a.p.length - 1];
    if (last && last[0] === nowS) continue;
    a.p.push([nowS, +la.toFixed(3), +lo.toFixed(3), typeof r[7] === "number" ? r[7] : null]);
    if (a.p.length > MAX_PTS) a.p = a.p.slice(-MAX_PTS);
    added++;
  }
  // keep the aircraft heard most recently when over the cap
  const hexes = Object.keys(out.ac);
  if (hexes.length > MAX_AIRCRAFT) {
    hexes.sort((x, y) => out.ac[y].p[out.ac[y].p.length - 1][0] - out.ac[x].p[out.ac[x].p.length - 1][0]);
    for (const h of hexes.slice(MAX_AIRCRAFT)) delete out.ac[h];
  }
  const sweeps = prev && Array.isArray(prev.sweeps) ? prev.sweeps.filter((s) => s[0] >= cut) : [];
  sweeps.push([nowS, added]);
  out.sweeps = sweeps.slice(-400);
  return out;
}
