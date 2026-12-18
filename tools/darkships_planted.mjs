// Planted case for "Ships gone quiet" (CEO brief 16 Dec 2026, owner "Action all suggestions"): proof, on every run, that the
// live rule can still raise a flag. A quiet rule and a broken rule look the same on a quiet day; this tells them apart.
//
// The case (tools/darkships_planted.json.gz, "planted-v1", made by tools/make_darkships_planted.mjs): real Gulf of Finland traffic
// recorded from Fintraffic Digitraffic (CC BY 4.0, "Source: Fintraffic / digitraffic.fi") every five minutes, cut to the ships near
// one target ship's path. The target ship was heard all the way through. Its reports after the `cut` time are REMOVED (the planted
// silence), so a working rule must flag it; it is not a ship that really switched off. MMSIs are replaced by stand-ins and names,
// IMOs and destinations are not kept, so the file identifies no vessel.
//
// runPlanted() replays the sweeps through the real sweepBox in a fresh state and returns:
//   { v, ok, flagged (target listed quiet at the end), control (the same sweeps with the target's reports KEPT raise no flag for
//     it), sweeps, gap_h }
// ok = flagged && control. tools/refresh_darkships.mjs runs it on every sweep run, writes the result into the sealed darkships.json
// (`proof`) and fails the run when ok is false, so a rule that can no longer fire turns the job red.
import fs from "node:fs";
import zlib from "node:zlib";
import { BOXES, emptyState, sweepBox } from "./darkships_lib.mjs";

export const PLANTED = "planted-v1";
export const PLANTED_FILE = new URL("./darkships_planted.json.gz", import.meta.url).pathname;

export function readPlanted(file = PLANTED_FILE) { return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString("utf8")); }

/** one recorded row [mmsi, lat, lon, seen (s since the case's t0), sog, cog, nav, type, id_seen (s since t0) or null] to a feature */
function feat(r, t0) {
  const p = { kind: "vessel", mmsi: r[0], seen: new Date((t0 + r[3]) * 1000).toISOString(), sog: r[4], cog: r[5], nav_status: r[6], type: r[7] || 0, name: "", flag: "", imo: 0, source: "digitraffic" };
  if (r[8] != null) p.id_seen = new Date((t0 + r[8]) * 1000).toISOString();
  return { type: "Feature", geometry: { type: "Point", coordinates: [r[2], r[1]] }, properties: p };
}

/** replays the case; opts.keep = true keeps the target's reports (control); ctxFor(state, features, now) for rules needing a context */
export function replay(c, opts = {}) {
  const box = BOXES.find((b) => b[0] === c.box), st = emptyState(), t0 = c.t0, cut = t0 + c.cut;
  if (!box) throw new Error("planted case box " + c.box + " is not a chokepoint box any more");
  let last = null;
  for (const s of c.sweeps) {
    const now = (t0 + s.t) * 1000;
    const rows = s.rows.filter((r) => opts.keep || r[0] !== c.target || t0 + r[3] <= cut)
      .map((r) => (!opts.keep && r[0] === c.target && r[8] != null && t0 + r[8] > cut ? [...r.slice(0, 8), null] : r)); // its later identity messages go too
    const f = rows.map((r) => feat(r, t0));
    last = sweepBox(st, box, f, now, null, opts.ctxFor ? opts.ctxFor(st, f, now) : undefined);
  }
  return last;
}

export function runPlanted(c = readPlanted(), opts = {}) {
  const a = replay(c, opts), q = a.quiet.find((x) => x.mmsi === c.target);
  const b = replay(c, { ...opts, keep: true }), control = !b.quiet.some((x) => x.mmsi === c.target);
  return { v: PLANTED, ok: !!q && control, flagged: !!q, control, sweeps: c.sweeps.length, gap_h: q ? q.gap_h : null, grade: q && q.grade ? q.grade.level : undefined };
}
