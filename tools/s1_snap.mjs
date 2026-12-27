// Radar ships (s1ships-v2, OWNER-ONLY): called by the ships-gone-quiet job (tools/refresh_darkships.mjs) on every sweep.
// AIS can't be asked for the past, and a Sentinel-1 picture reaches Planetary Computer hours after it was taken, so this keeps
// the Fintraffic reports heard around each expected pass over an AIS-covered radar area (tools/s1_ships.mjs AOIS with ais set).
// The radar job (tools/refresh_s1ships.mjs) later checks the picture's ships against them. Kept in the sealed state.json as
// state.s1plan (expected passes, refreshed every PLAN_EVERY_H hours from the last 13 days of scenes) and state.s1ais (one
// snapshot per pass, SNAP_KEEP_H hours). Gulf of Finland areas keep Fintraffic reports (CC BY 4.0) from the sweep. Hormuz, Taiwan
// and Korea ask Open Waters AIS (live only, mostly AISHub) for the area box while a pass is due: the owner's decision of 16 Dec 2026,
// for his locked, never-sold account only. These snapshots stay in the sealed state; nothing here is ever published openly or
// reaches the paid app.
import { AOIS, AIS_WIN_MIN, SNAP_WIN_MIN, SNAP_KEEP_H, PLAN_EVERY_H, planPasses, snapAdd } from "./s1_ships.mjs";
import { search } from "./s1_scenes.mjs";
import { toFix, coverage } from "./darkships_lib.mjs";
import { OPENWATERS_OWNER } from "./ais_sources.mjs";

export const OW_API = "https://ais.openwaters.io/v1/vessels";

/** refreshes the pass plan when stale (network; failures leave the old plan), then adds this sweep to the snapshots due now */
export async function s1Snap(state, features, now, cells, fetchFn = fetch, owHeaders = {}) {
  const aois = AOIS.filter((a) => a[3]);
  let planned = false;
  if (!state.s1plan || now - state.s1plan.at > PLAN_EVERY_H * 36e5) {
    const p = {};
    for (const a of aois) p[a[0]] = planPasses(await search(fetchFn, a[2], new Date(now - 13 * 864e5).toISOString(), new Date(now).toISOString(), 100, "sentinel-1-grd"), now);
    state.s1plan = { at: now, p };
    planned = true;
  }
  // Open Waters areas: one box request per area while one of its passes is due (minLat,minLon,maxLat,maxLon)
  const extra = {}, win = (SNAP_WIN_MIN + AIS_WIN_MIN) * 60e3, plan = state.s1plan.p || {};
  let owErr = null;
  // off since 20 Dec 2026 until Open Waters gives a written OK (OPENWATERS_OWNER, tools/ais_sources.mjs): those areas get no snapshot
  for (const a of OPENWATERS_OWNER ? AOIS.filter((a) => a[3] === "openwaters") : []) {
    if (!(plan[a[0]] || []).some((ps) => Math.abs(now - ps.t) <= win)) continue;
    try {
      const [w, s, e, n] = a[2], r = await fetchFn(`${OW_API}?bbox=${s},${w},${n},${e}`, { headers: owHeaders, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      if (!j || !Array.isArray(j.features)) throw new Error("unexpected answer");
      const fixes = j.features.map(toFix).filter(Boolean);
      extra[a[0]] = { fixes, cells: coverage(fixes, now) };
    } catch (e) { owErr = "openwaters " + a[0] + ": " + String(e.message || e).slice(0, 60); }
  }
  return { planned, ...s1SnapNow(state, features, now, cells, extra), ...(owErr ? { owErr } : {}) };
}

/** the part without network: adds the sweep's Fintraffic reports to each pass due within SNAP_WIN_MIN + AIS_WIN_MIN minutes */
export function s1SnapNow(state, features, now, cells, extra = {}) {
  state.s1ais = state.s1ais || {};
  for (const k of Object.keys(state.s1ais)) if (now - state.s1ais[k].t > SNAP_KEEP_H * 36e5) delete state.s1ais[k];
  const win = (SNAP_WIN_MIN + AIS_WIN_MIN) * 60e3, plan = (state.s1plan && state.s1plan.p) || {};
  let fixes = null, added = 0;
  for (const a of AOIS) for (const ps of plan[a[0]] || []) {
    if (Math.abs(now - ps.t) > win) continue;
    if (a[3] === "openwaters" && !extra[a[0]]) continue; // not asked this sweep (or the request failed)
    fixes = fixes || (features || []).filter((f) => f && f.properties && f.properties.source === "digitraffic").map(toFix).filter(Boolean);
    const key = a[0] + "@" + new Date(ps.t).toISOString().slice(0, 16);
    const snap = (state.s1ais[key] = state.s1ais[key] || { aoi: a[0], t: ps.t, rel: ps.rel, bb: a[2], v: {}, cells: [], sweeps: 0 });
    if (a[3] === "openwaters") snapAdd(snap, extra[a[0]].fixes, extra[a[0]].cells);
    else snapAdd(snap, fixes, (cells || []).filter((c) => { const [i, j] = c.split(":").map(Number); return j * 0.25 + 0.25 >= a[2][0] && j * 0.25 <= a[2][2] && i * 0.25 + 0.25 >= a[2][1] && i * 0.25 <= a[2][3]; }));
    snap.sweeps++;
    added++;
  }
  return { snaps: added };
}
