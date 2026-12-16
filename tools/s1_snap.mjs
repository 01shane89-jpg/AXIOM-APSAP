// Radar ships (s1ships-v1, OWNER-ONLY): called by the ships-gone-quiet job (tools/refresh_darkships.mjs) on every sweep.
// AIS can't be asked for the past, and a Sentinel-1 picture reaches Planetary Computer hours after it was taken, so this keeps
// the Fintraffic reports heard around each expected pass over an AIS-covered radar area (tools/s1_ships.mjs AOIS with ais set).
// The radar job (tools/refresh_s1ships.mjs) later checks the picture's ships against them. Kept in the sealed state.json as
// state.s1plan (expected passes, refreshed every PLAN_EVERY_H hours from the last 13 days of scenes) and state.s1ais (one
// snapshot per pass, SNAP_KEEP_H hours). Only Fintraffic reports (CC BY 4.0) are kept; nothing here is ever published openly.
import { AOIS, AIS_WIN_MIN, SNAP_WIN_MIN, SNAP_KEEP_H, PLAN_EVERY_H, planPasses, snapAdd } from "./s1_ships.mjs";
import { search } from "./s1_scenes.mjs";
import { toFix } from "./darkships_lib.mjs";

/** refreshes the pass plan when stale (network; failures leave the old plan), then adds this sweep to the snapshots due now */
export async function s1Snap(state, features, now, cells, fetchFn = fetch) {
  const aois = AOIS.filter((a) => a[3]);
  let planned = false;
  if (!state.s1plan || now - state.s1plan.at > PLAN_EVERY_H * 36e5) {
    const p = {};
    for (const a of aois) p[a[0]] = planPasses(await search(fetchFn, a[2], new Date(now - 13 * 864e5).toISOString(), new Date(now).toISOString(), 100), now);
    state.s1plan = { at: now, p };
    planned = true;
  }
  return { planned, ...s1SnapNow(state, features, now, cells) };
}

/** the part without network: adds the sweep's Fintraffic reports to each pass due within SNAP_WIN_MIN + AIS_WIN_MIN minutes */
export function s1SnapNow(state, features, now, cells) {
  state.s1ais = state.s1ais || {};
  for (const k of Object.keys(state.s1ais)) if (now - state.s1ais[k].t > SNAP_KEEP_H * 36e5) delete state.s1ais[k];
  const win = (SNAP_WIN_MIN + AIS_WIN_MIN) * 60e3, plan = (state.s1plan && state.s1plan.p) || {};
  let fixes = null, added = 0;
  for (const a of AOIS) for (const ps of plan[a[0]] || []) {
    if (Math.abs(now - ps.t) > win) continue;
    fixes = fixes || (features || []).filter((f) => f && f.properties && f.properties.source === "digitraffic").map(toFix).filter(Boolean);
    const key = a[0] + "@" + new Date(ps.t).toISOString().slice(0, 16);
    const snap = (state.s1ais[key] = state.s1ais[key] || { aoi: a[0], t: ps.t, rel: ps.rel, bb: a[2], v: {}, cells: [], sweeps: 0 });
    snapAdd(snap, fixes, (cells || []).filter((c) => { const [i, j] = c.split(":").map(Number); return j * 0.25 + 0.25 >= a[2][0] && j * 0.25 <= a[2][2] && i * 0.25 + 0.25 >= a[2][1] && i * 0.25 <= a[2][3]; }));
    snap.sweeps++;
    added++;
  }
  return { snaps: added };
}
