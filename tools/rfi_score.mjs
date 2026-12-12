// Possible radar emitters: the daily scorecard (score-v1). Run once a day by tools/refresh_rfi.mjs, inside the locked job; the
// result is sealed with the other live-rfi files (score.json) and its history is kept in state.score. The Actions log gets one line
// of numbers only (rates, counts, and the distances to the published in-band reference radars), never a site position.
//
// What it measures, the same way every day, so a change to the method shows as a change in the numbers:
//  refound: the passes are split by UTC day (odd days, even days). Sites and fixes are built from each half alone, graded (conf-v1),
//    and looked for in the other half within REFOUND_KM. The share found again, by grade, both ways added up. A half has half the
//    passes, so these rates read low against the full window; what matters is that they hold or rise, and that High stays above Low.
//    ex-v1 (Shane 11 Dec 2026: each number gets the one that would show it lying): beside each rate, the same sites moved 250 km
//    east and west (chance, the average of the two), and the excess (found again minus chance), a count of real repeats. A rate
//    can climb only because sites grow denser; the excess cannot.
//  known: each working in-band radar in the answer key (tools/rfi_refs.mjs, Sentinel-1 can hear it): the distance from it to the
//    nearest site (its fix where it has one), and whether that site is placed.
//  placed: how many sites have a fix, and the median long semi-axis of their 95 % ellipses.
//  false alarms: sites near radars Sentinel-1 cannot hear and near big airfields, against chance (the same places moved 250 km):
//    co-location, not hearing. A ratio that climbs means the method is drifting toward busy places rather than transmitters.
import { findSites, fixSites, confidence, km } from "./rfi_lib.mjs";
import { scoreRefs } from "./rfi_refs.mjs";

export const SCORE = "score-v1", REFOUND_KM = 35, SCORE_KEEP = 180;
const day = (t) => Math.floor(Date.parse(t) / 864e5);
const pos = (s) => (s.fix && isFinite(s.fix.la) ? s.fix : s);

function half(scenes, kept, parity, now) {
  const sc = scenes.filter((s) => day(s.t) % 2 === parity), kl = kept.filter((l) => day(l.t) % 2 === parity);
  const sites = findSites(sc, now);
  fixSites(sites, sc, kl);
  for (const s of sites) s.cf = confidence(s);
  return sites;
}
function refound(a, b) {
  const out = {};
  const near = (P) => b.some((x) => { const Q = pos(x); return Math.abs(Q.la - P.la) < 0.5 && km(P.la, P.lo, Q.la, Q.lo) <= REFOUND_KM; });
  for (const s of a) {
    const g = s.cf.g, o = out[g] || (out[g] = [0, 0, 0]), P = pos(s), kx = 111.32 * Math.max(0.05, Math.cos((P.la * Math.PI) / 180));
    o[1]++;
    if (near(P)) o[0]++;
    // chance: the same site moved 250 km east and west (ex-v1)
    for (const sh of [250, -250]) if (near({ la: P.la, lo: ((((P.lo + sh / kx + 180) % 360) + 360) % 360) - 180 })) o[2] += 0.5;
  }
  return out;
}

/** the day's scorecard. sites: the full window's sites (graded, fixed); scenes: the window's scenes; kept: expanded kept lines;
 *  refs/af: the answer key (may be null). Returns a small object of numbers. */
export function scorecard({ sites, scenes, kept = [], refs = null, af = [], now = Date.now() }) {
  const A = half(scenes, kept, 0, now), B = half(scenes, kept, 1, now), r1 = refound(A, B), r2 = refound(B, A), rf = {};
  // per grade: [found again, sites, chance]
  for (const g of ["high", "moderate", "low"]) { const x = r1[g] || [0, 0, 0], y = r2[g] || [0, 0, 0]; rf[g] = [x[0] + y[0], x[1] + y[1], x[2] + y[2]]; }
  const fx = sites.filter((s) => s.fix && isFinite(s.fix.a)).map((s) => s.fix.a).sort((p, q) => p - q);
  const grades = { high: 0, moderate: 0, low: 0 };
  for (const s of sites) if (s.cf && grades[s.cf.g] != null) grades[s.cf.g]++;
  const card = { v: SCORE, t: new Date(now).toISOString().slice(0, 16) + "Z", scenes: scenes.length, sites: sites.length, grades, refound: rf,
    placed: fx.length, medA: fx.length ? fx[fx.length >> 1] : null };
  if (refs) {
    card.known = refs.radars.filter((r) => r.st === "op" && r.h === "in").map((r) => {
      let best = null;
      for (const s of sites) { const P = pos(s), d = km(r.la, r.lo, P.la, P.lo); if (!best || d < best[0]) best = [d, !!s.fix]; }
      return [r.n, best ? Math.round(best[0] * 10) / 10 : null, best ? best[1] : false];
    });
    const sr = scoreRefs(sites, refs, af), o = sr.groups.out, l = sr.airfields && sr.airfields.large;
    card.out = [o.hit, o.chance];
    if (l) card.air = [l.hit, l.chance];
  }
  return card;
}

/** is a scorecard due: none yet today (UTC) */
export function scoreDue(hist, now = Date.now()) {
  const last = Array.isArray(hist) && hist.length ? hist[hist.length - 1].t : "";
  return String(last).slice(0, 10) !== new Date(now).toISOString().slice(0, 10);
}

/** one log line, numbers only */
export function scoreLine(c) {
  const pc = (x) => (x && x[1] ? Math.round((100 * x[0]) / x[1]) + "% of " + x[1] + (x.length > 2 ? ` vs ${Math.round((100 * x[2]) / x[1])}% chance (excess ${Math.round(x[0] - x[2])})` : "") : "-");
  return `scorecard ${c.v}: refound high ${pc(c.refound.high)}, moderate ${pc(c.refound.moderate)}, low ${pc(c.refound.low)}; ` +
    `grades ${c.grades.high}/${c.grades.moderate}/${c.grades.low}; placed ${c.placed} (median ellipse ${c.medA ?? "-"} km)` +
    (c.known ? "; in-band reference radars " + c.known.map((k) => `${k[0]} ${k[1] ?? "-"} km${k[2] ? " placed" : ""}`).join(", ") : "") +
    (c.out ? `; near radars it cannot hear ${c.out[0]} vs ${c.out[1]} by chance` : "") + (c.air ? `; near large airports ${c.air[0]} vs ${c.air[1]} by chance` : "");
}
