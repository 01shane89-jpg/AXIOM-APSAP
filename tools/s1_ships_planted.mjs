// Planted case for radar ships (s1ships-v1, CEO brief 16 Dec 2026: every detector proves it can fire, else the job goes red).
// tools/s1_ships_planted.json.gz is a real piece of a Sentinel-1 VH picture (Contains modified Copernicus Sentinel data,
// Planetary Computer sentinel-1-rtc, CC BY 4.0; made by tools/make_s1_ships_planted.mjs) with ships on it, and one stand-in AIS
// report per ship (stand-in MMSIs, positions taken from the radar picture itself, no real ship's identity or AIS data), and the
// targets earlier passes found on the piece (fixed things: the Middelgrunden wind turbines must come out fixed, not dark).
// The proof: with every report present no ship may be a dark candidate (control); with the target ship's report removed that
// ship, and only it, must come out as a dark candidate. Anything else = the chain picture -> sea -> bright spots -> ships ->
// AIS check -> label can no longer fire, and the job fails after publishing.
import fs from "node:fs";
import zlib from "node:zlib";
import { fromUtm, toUtm } from "./s1_scenes.mjs";
import { detect, markFixed, matchAis, classify, km } from "./s1_ships.mjs";

export const PLANTED = "s1planted-v1";

export function readPlanted(file = new URL("./s1_ships_planted.json.gz", import.meta.url).pathname) {
  const j = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString());
  if (j.v !== PLANTED) throw new Error("planted fixture is " + j.v + ", expected " + PLANTED);
  const q = Buffer.from(j.q, "base64"), data = new Float32Array(j.w * j.h);
  // stored as uint8 = (dB + 40) * 4 (0.25 dB steps, -40 to +23.75 dB), 0 = no data
  for (let i = 0; i < data.length; i++) { const u = q[i]; data[i] = u ? Math.pow(10, (u / 4 - 40) / 10) : NaN; }
  const r = { data, w: j.w, h: j.h, x0: j.x0, y0: j.y0, px: j.px, epsg: j.epsg,
    toLatLon: (c, rr) => fromUtm(j.epsg, j.x0 + (c + 0.5) * j.px, j.y0 - (rr + 0.5) * j.px),
    toPixel: (la, lo) => { const u = toUtm(j.epsg, la, lo); return [(u[0] - j.x0) / j.px - 0.5, (j.y0 - u[1]) / j.px - 0.5]; } };
  return { r, t: j.t, ais: j.ais, target: j.target, opts: j.opts || {}, src: j.src, prior: j.prior || [] };
}

/** { v, ok, control, flagged, found, ships } — ok only when the control is clean and exactly the target is flagged */
export function runPlanted(c = readPlanted()) {
  const d = detect(c.r, c.opts), all = () => true;
  const run = (ais) => classify(matchAis(markFixed(d.targets, c.prior), ais, c.t).targets, all);
  const ctl = run(c.ais), cut = run(c.ais.filter((a) => a.mmsi !== c.target));
  const tgt = c.ais.find((a) => a.mmsi === c.target), cand = cut.filter((g) => g.status === "dark_candidate");
  const control = ctl.filter((g) => g.status === "dark_candidate").length === 0;
  const flagged = cand.length === 1 && km(cand[0].lat, cand[0].lon, tgt.la, tgt.lo) <= 0.5;
  return { v: PLANTED, ok: control && flagged, control, flagged, found: d.targets.length, ships: c.ais.length };
}
