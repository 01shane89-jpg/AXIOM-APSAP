// proof-v1: the planted case for the radar-emitter detector (CEO brief rules, 16 Dec 2026: "every detector proves on a schedule
// that it can fire ... no flag means the job goes red"). A detector that has silently stopped flagging anything looks exactly like a
// quiet world, so every run of tools/refresh_rfi.mjs replays a frozen known positive through the live rules and fails red when it
// no longer fires.
//
// The known positive is a public civil weather radar from the answer key (tools/rfi_refs.mjs, WMO radar database) that is in the
// C band Sentinel-1 hears and listed operational: PROOF_REFS, first one found. The first run whose live rules find a site within
// PROOF_KM of it freezes the evidence once: every scene record of the window whose footprint covers the radar, and the kept burst
// lines within LINE_KM, with that run's time. The fixture lives only in the sealed state (state.json.gz); it is never published.
// After that the fixture never changes: the rules change and the fixture stays, which is the point. Replaying it is
// findSites + fixSites at the frozen time, the same calls the live run makes.
//
// state.proof = { v, ref (name), la, lo, frozen (ISO), now (ms), scenes: [scene records], lines: [compact rows], last (ISO of the
// last replay that fired), runs, fails }
import { findSites, fixSites, km, compactLines, expandLines, WINDOW_D } from "./rfi_lib.mjs";

export const PROOF = "proof-v1", PROOF_KM = 35, LINE_KM = 300;
export const PROOF_REFS = ["La Dôle", "Weissfluhgipfel"];

/** the reference radar the proof uses: { n, la, lo } or null when the answer key has none of PROOF_REFS in band and operational */
export function proofRef(refs) {
  const rs = (refs && refs.radars) || [];
  for (const n of PROOF_REFS) {
    const r = rs.find((x) => x.n === n && x.h === "in" && x.st === "op" && isFinite(x.la) && isFinite(x.lo));
    if (r) return { n: r.n, la: r.la, lo: r.lo };
  }
  return null;
}

function inPoly(c, lo, la) {
  if (!Array.isArray(c) || c.length < 3) return false;
  const ref = c[0][0], un = (x) => x + (x - ref > 180 ? -360 : x - ref < -180 ? 360 : 0), x = un(lo);
  let ins = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    const xi = un(c[i][0]), yi = c[i][1], xj = un(c[j][0]), yj = c[j][1];
    if ((yi > la) !== (yj > la) && x < ((xj - xi) * (la - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

const pos = (s) => (s.fix && isFinite(s.fix.la) ? s.fix : s);
/** the distance (km) from ref to the nearest site, or null when there is none */
export function nearestKm(sites, ref) {
  let best = null;
  for (const s of sites || []) { const p = pos(s), d = km(ref.la, ref.lo, p.la, p.lo); if (best == null || d < best) best = d; }
  return best;
}

/** the evidence to freeze: scene records covering ref (inside the window at now) and kept lines near it */
export function capture(scenes, kept, ref, now) {
  const from = now - WINDOW_D * 864e5;
  const sc = (scenes || []).filter((s) => Date.parse(s.t) >= from && inPoly(s.c, ref.lo, ref.la)).map((s) => { const c = { ...s }; delete c._m; return c; });
  const ln = (kept || []).filter((l) => km(ref.la, ref.lo, l.la, l.lo) <= LINE_KM);
  return { v: PROOF, ref: ref.n, la: ref.la, lo: ref.lo, frozen: new Date(now).toISOString(), now, scenes: sc, lines: compactLines(ln) };
}

/** runs the live rules on a frozen fixture: { ok, km (nearest site, rounded), sites (count) } */
export function replay(fx) {
  const scenes = fx.scenes.map((s) => ({ ...s }));
  const sites = findSites(scenes, fx.now);
  fixSites(sites, scenes, expandLines(fx.lines));
  const d = nearestKm(sites, fx);
  return { ok: d != null && d <= PROOF_KM, km: d == null ? null : Math.round(d * 10) / 10, sites: sites.length };
}

/**
 * one run's proof step. prev = state.proof (or undefined); live = { sites, scenes, kept, refs, now }.
 * Returns { proof (the new state.proof, or prev unchanged when nothing could be frozen yet), out (for rfi.json), red (true = fail the run) }.
 */
export function proofStep(prev, live) {
  const ref = proofRef(live.refs);
  let p = prev && prev.v === PROOF && Array.isArray(prev.scenes) && prev.scenes.length ? prev : null, captured = false;
  if (!p) {
    // freeze only evidence the live rules flag now; until then the proof is "waiting" (not red: there is nothing to replay yet)
    if (!ref) return { proof: prev, out: { v: PROOF, st: "no-ref" }, red: false };
    const d = nearestKm(live.sites, ref);
    if (d == null || d > PROOF_KM) return { proof: prev, out: { v: PROOF, st: "waiting" }, red: false };
    p = { ...capture(live.scenes, live.kept, ref, live.now), runs: 0, fails: 0 };
    captured = true;
  }
  let r;
  try { r = replay(p); } catch (e) { r = { ok: false, km: null, sites: 0, err: String(e.message || e).slice(0, 80) }; }
  const t = new Date(live.now).toISOString();
  if (captured && !r.ok) return { proof: prev, out: { v: PROOF, st: "waiting" }, red: false }; // the live flag did not survive replay: do not freeze it
  const proof = { ...p, runs: (p.runs || 0) + 1, fails: (p.fails || 0) + (r.ok ? 0 : 1), last: r.ok ? t : p.last };
  return { proof, out: { v: PROOF, st: r.ok ? "fired" : "FAILED", ok: r.ok, last: proof.last || null, frozen: p.frozen, scenes: p.scenes.length, km: r.km, err: r.err }, red: !r.ok };
}

/** the numbers-only log line */
export function proofLine(out) {
  if (out.st === "fired" || out.st === "FAILED") return `proof ${PROOF}: ${out.st}, nearest site ${out.km == null ? "none" : out.km + " km"} (limit ${PROOF_KM} km), fixture of ${out.scenes} scenes frozen ${String(out.frozen).slice(0, 10)}, last fired ${out.last ? out.last.slice(0, 10) : "never"}` + (out.err ? "; error " + out.err : "");
  return `proof ${PROOF}: ${out.st} (nothing frozen yet)`;
}
