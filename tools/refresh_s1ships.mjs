// Radar ships job (s1ships-v2, OWNER-ONLY: docs/LOCKED_FEATURES.md "s1ships"). Run by .github/workflows/refresh-s1ships.yml.
// usage: node tools/refresh_s1ships.mjs <out dir> <prev dir> [darkships state.json]
//
// For every area in tools/s1_ships.mjs AOIS, finds the Sentinel-1 passes of the last LOOK_H hours not read yet (Planetary
// Computer sentinel-1-grd, and sentinel-1-rtc for a slice missing there: the GRD copy is out hours earlier), reads each tile of the area from the pass's pictures at 20 m (VH and VV), finds the radar ships
// (tools/s1_ships.mjs detect), marks fixed things from the tile's earlier passes, and, where the area has an AIS source, checks
// each ship against the Fintraffic reports the ships-gone-quiet job kept around that pass (tools/s1_snap.mjs). Writes
// s1ships.json (the passes, every radar ship with its label) and s1state.json (passes read, each tile's earlier targets).
// Tiles with fewer than FIXED_READY earlier passes are first filled from older passes (BACKFILL per tile per run) and, until
// then, label unmatched ships "fixed_check_pending" rather than dark candidates. A pass is read again when another slice of it is
// published, and its earlier record is replaced. When the rules change, the memory of earlier passes is rebuilt, because fixed
// things must have been found by the same rules. Logs carry counts only.
import fs from "node:fs";
import path from "node:path";
import { search, readBox } from "./s1_scenes.mjs";
import { RULES, AOIS, PREV_PASSES, FIXED_READY, tiles, landGrid, dedupe, seaMask, detect, markFixed, matchAis, classify, snapReports } from "./s1_ships.mjs";
import { nearCovered } from "./darkships_lib.mjs";
import { runPlanted } from "./s1_ships_planted.mjs";

export const SCHEMA = "osap-s1ships/1";
const LOOK_H = +(process.env.LOOK_H || 60), KEEP_D = 8, BACKFILL = +(process.env.BACKFILL || 3), BUDGET_MS = +(process.env.BUDGET_MIN || 40) * 60e3, MIN_VALID = 0.2;
const [OUT, PREV, DSSTATE] = process.argv.slice(2);
const now = Date.now(), t0 = Date.now();
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const prev = (PREV && readJson(path.join(PREV, "s1ships.json"))) || null;
const state = (PREV && readJson(path.join(PREV, "s1state.json"))) || { done: {}, tiles: {} };
if (state.rules !== RULES) { state.done = {}; state.tiles = {}; state.rules = RULES; }
const ds = DSSTATE ? readJson(DSSTATE) : null;
const extraLand = landGrid(readJson(new URL("./s1_land.json", import.meta.url).pathname)); // s1land-v1; null = picture only
const passKey = (s) => s.start.slice(0, 13) + "/" + s.relOrbit;
const tileKey = (aoi, bb) => aoi + ":" + bb.join(",");
const valid = (r) => { let n = 0; for (const v of r.data) if (v === v) n++; return n / (r.w * r.h); };

/** the area's slices, newest first: GRD, plus RTC slices with no GRD copy listed */
async function slices(bb, from, to, seaH) {
  const [g, r] = await Promise.allSettled(["sentinel-1-grd", "sentinel-1-rtc"].map((c) => search(fetch, bb, from, to, 100, c)));
  if (g.status === "rejected" && r.status === "rejected") throw g.reason;
  const grd = (g.value || []).map((s) => ({ ...s, seaH })), have = new Set(grd.map((s) => s.grd));
  return [...grd, ...(r.value || []).filter((s) => !have.has(s.grd))].sort((a, b) => b.start.localeCompare(a.start));
}

/** the pass's best picture for a tile (most valid pixels), or null when no slice covers it; a failed read throws */
async function readTile(scenes, bb, pol = "vh") {
  let best = null, err = null;
  for (const s of scenes) {
    try { const r = await readBox(fetch, s, pol, bb, 1); r.v = valid(r); r.scene = s; if (!best || r.v > best.v) best = r; } catch (e) { if (!/outside this scene/.test(e.message)) err = e; }
  }
  if (err && !(best && best.v >= 0.98)) throw err; // a slice that could not be read may hold the missing part
  return best && best.v >= MIN_VALID ? best : null;
}

const passes = (prev && prev.passes ? prev.passes : []).filter((p) => now - Date.parse(p.t) <= KEEP_D * 864e5);
const errors = [], delays = [];
let read = 0, backfilled = 0, outOfTime = false;
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null; // a test run on some areas only
for (const [id, name, bb, ais, seaH] of AOIS) {
  if (ONLY && !ONLY.has(id)) continue;
  let scenes;
  try { scenes = await slices(bb, new Date(now - 24 * 864e5).toISOString(), new Date(now).toISOString(), seaH); }
  catch (e) { errors.push(id + ": search " + String(e.message || e).slice(0, 60)); continue; }
  const byPass = new Map();
  for (const s of scenes) { const k = passKey(s); if (!byPass.has(k)) byPass.set(k, []); byPass.get(k).push(s); }
  const newPasses = [...byPass.entries()].filter(([k, ss]) => now - Date.parse(ss[0].start) <= LOOK_H * 36e5 && !(state.done[id + "|" + k] && state.done[id + "|" + k].n >= ss.length)).sort((a, b) => a[0].localeCompare(b[0]));
  const older = [...byPass.entries()].filter(([, ss]) => now - Date.parse(ss[0].start) > LOOK_H * 36e5).sort((a, b) => b[0].localeCompare(a[0]));
  for (const [k, ss] of newPasses) {
    if (Date.now() - t0 > BUDGET_MS) { outOfTime = true; break; }
    const t = Date.parse(ss[0].start) + 12e3;
    // AIS kept around this pass by the ships-gone-quiet job (nearest planned pass within 10 minutes)
    let snap = null;
    if (ais && ds && ds.s1ais) for (const s of Object.values(ds.s1ais)) if (s.aoi === id && Math.abs(s.t - t) <= 10 * 60e3) snap = s;
    const cells = new Set(snap ? snap.cells : []), covered = (la, lo) => !!snap && nearCovered(cells, la, lo);
    const pass = { aoi: id, k, rules: RULES, read: new Date(now).toISOString(), from: [...new Set(ss.map((s) => s.kind || "rtc"))], t: new Date(t).toISOString(), rel: ss[0].relOrbit, dir: ss[0].dir, sats: [...new Set(ss.map((s) => s.sat))], scenes: ss.map((s) => s.id),
      ais: ais ? (snap ? { src: ais, kept: true, ships: Object.keys(snap.v).length, cells: snap.cells.length } : { src: ais, kept: false }) : null,
      tiles: 0, sea_km2: 0, targets: [], ais_unmatched: 0 };
    let failed = 0;
    const reports = snap ? snapReports(snap) : [];
    for (const tb of tiles(bb)) {
      const tk = tileKey(id, tb), T = (state.tiles[tk] = state.tiles[tk] || { p: [] });
      // fill the tile's memory of earlier passes first (fixed things), newest first
      for (const [ok, oss] of older) {
        if (T.p.length >= FIXED_READY || T.bf >= BACKFILL || Date.now() - t0 > BUDGET_MS) break;
        if (T.p.some((x) => x.k === ok)) continue;
        T.bf = (T.bf || 0) + 1;
        const r = await readTile(oss, tb).catch(() => undefined);
        if (r === undefined) continue; // could not be read: tried again next run
        if (!r) { T.p.push({ k: ok, n: null }); continue; }
        T.p.push({ k: ok, pts: detect(r, { extraLand }).targets.map((g) => [g.lat, g.lon]) });
        backfilled++;
      }
      delete T.bf;
      const r = await readTile(ss, tb).catch((e) => { failed++; errors.push(id + ": read " + String(e.message || e).slice(0, 60)); return null; });
      if (!r) continue;
      const vv = await readBox(fetch, r.scene, "vv", tb, 1).catch(() => null);
      const m = seaMask(r, { extraLand }), d = detect(r, { mask: m, vv: vv && vv.w === r.w && vv.h === r.h ? vv : null });
      const prior = T.p.filter((x) => x.pts && x.k !== k).map((x) => x.pts);
      const onSea = (la, lo) => { const [c, rr] = r.toPixel(la, lo), x = Math.round(c), y = Math.round(rr); return x >= 0 && y >= 0 && x < r.w && y < r.h && m[y * r.w + x] === 1 && covered(la, lo); };
      const mm = matchAis(markFixed(d.targets, prior), reports, t, { onSea });
      const lab = classify(mm.targets, covered, { fixedReady: prior.length >= FIXED_READY });
      pass.targets.push(...lab.map(({ col, row, ...g }) => g));
      pass.tiles++; pass.sea_km2 += d.sea_km2; pass.ais_unmatched += mm.ais_unmatched.length;
      T.p = [{ k, pts: d.targets.map((g) => [g.lat, g.lon]) }, ...T.p.filter((x) => x.k !== k)];
      T.p = T.p.slice(0, PREV_PASSES);
      read++;
    }
    pass.targets = dedupe(pass.targets);
    pass.counts = {};
    for (const g of pass.targets) pass.counts[g.status] = (pass.counts[g.status] || 0) + 1;
    if (!failed) state.done[id + "|" + k] = { at: now, n: ss.length }; // a pass with a failed read is tried again next run
    if (!pass.tiles) continue;
    delays.push((now - t) / 36e5);
    const old = passes.findIndex((p) => p.aoi === id && Math.abs(Date.parse(p.t) - t) <= 10 * 60e3);
    if (old >= 0) passes.splice(old, 1);
    passes.push(pass);
  }
}
for (const k of Object.keys(state.done)) if (now - state.done[k].at > 30 * 864e5) delete state.done[k];

const counts = {};
for (const p of passes) for (const [k, n] of Object.entries(p.counts || {})) counts[k] = (counts[k] || 0) + n;
let proof;
try { proof = runPlanted(); } catch (e) { proof = { ok: false, error: String(e.message || e).slice(0, 120) }; }
proof.at = new Date(now).toISOString();
if (proof.ok) state.proof_ok = proof.at;
proof.last_ok = state.proof_ok || null;
const body = { schema: SCHEMA, rules: RULES, built: new Date(now).toISOString(),
  src: { name: "Copernicus Sentinel-1 (Planetary Computer sentinel-1-grd and sentinel-1-rtc)", credit: "Contains modified Copernicus Sentinel data " + new Date(now).getUTCFullYear(), licence: "Copernicus Sentinel data terms (GRD); CC BY 4.0 (RTC)", ais: "Fintraffic Digitraffic (CC BY 4.0)" },
  aois: AOIS.map(([id, name, bb, ais]) => ({ id, name, bb, ais, last: (passes.filter((p) => p.aoi === id).map((p) => p.t).sort().pop()) || null })),
  passes: passes.sort((a, b) => b.t.localeCompare(a.t)), counts, errors, proof };
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "s1ships.json"), JSON.stringify(body) + "\n");
fs.writeFileSync(path.join(OUT, "s1state.json"), JSON.stringify(state) + "\n");
console.log(`radar ships ${RULES}: ${read} tiles read, ${backfilled} earlier tiles filled, ${passes.length} passes kept (${KEEP_D} d); ` +
  Object.entries(counts).map(([k, n]) => k + " " + n).join(", ") + (delays.length ? "; read " + delays.sort((a, b) => a - b)[delays.length >> 1].toFixed(1) + " h after capture (middle of " + delays.length + ")" : "") + (errors.length ? "; " + errors.length + " errors" : "") + (outOfTime ? "; time budget reached, the rest next run" : ""));
console.log("planted case " + (proof.v || "") + ": " + (proof.ok ? "flagged as it must (proved able to fire)" : "::error::NOT flagged" + (proof.error ? " (" + proof.error + ")" : "")) + "; last proved " + (proof.last_ok || "never"));
if (!proof.ok) fs.writeFileSync(path.join(OUT, "proof-failed"), JSON.stringify(proof) + "\n");
if (errors.length && !read) process.exit(1);
