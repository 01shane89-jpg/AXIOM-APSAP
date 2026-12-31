// Builds tools/s1_ships_planted.json.gz (tools/s1_ships_planted.mjs): a SIZE x SIZE pixel piece of one Sentinel-1 VH picture
// at 20 m with ships on it, plus one stand-in AIS report per ship placed at the ship's radar position (no real AIS data).
// usage: node tools/make_s1_ships_planted.mjs <scene id> <lat> <lon> [prior.json]   (network: Planetary Computer; the scene must
// cover lat, lon). prior.json: [{ pts: [[lat, lon]...] }...], the targets of earlier passes of the same place (for the fixed check:
// wind turbines, islets and other fixed things on the piece must come out fixed, as in the live job). Without it the script finds
// them itself on the PRIORS passes before the scene. Run it again when the ship rules change.
import fs from "node:fs";
import zlib from "node:zlib";
import { search, readBox, toUtm, fromUtm } from "./s1_scenes.mjs";
import { detect, markFixed } from "./s1_ships.mjs";
import { PLANTED } from "./s1_ships_planted.mjs";

const [id, la, lo, priorFile] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5]], SIZE = +(process.env.SIZE || 480), OPTS = { minBlocks: 100 };
const m = id.match(/_(\d{8}T\d{6})_/), t0 = Date.parse(m[1].replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/, "$1-$2-$3T$4:$5:$6Z"));
const scene = (await search(fetch, [lo - 0.01, la - 0.01, lo + 0.01, la + 0.01], new Date(t0 - 60e3).toISOString(), new Date(t0 + 120e3).toISOString())).find((s) => s.id === id);
if (!scene) throw new Error("scene not found over that point: " + id);
const half = (SIZE / 2) * 20, [e, n] = toUtm(scene.epsg, la, lo);
const c1 = fromUtm(scene.epsg, e - half, n - half), c2 = fromUtm(scene.epsg, e + half, n + half);
const r0 = await readBox(fetch, scene, "vh", [c1[1], c1[0], c2[1], c2[0]], 1);
// crop to exactly SIZE x SIZE around the centre
const [cc, cr] = r0.toPixel(la, lo).map(Math.round), x0 = cc - SIZE / 2, y0 = cr - SIZE / 2;
const q = Buffer.alloc(SIZE * SIZE), data = new Float32Array(SIZE * SIZE);
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
  const v = r0.data[(y + y0) * r0.w + (x + x0)];
  const u = v > 0 ? Math.max(1, Math.min(255, Math.round((10 * Math.log10(v) + 40) * 4))) : 0; // uint8 0.25 dB steps from -40 dB
  q[y * SIZE + x] = u;
  data[y * SIZE + x] = u ? Math.pow(10, (u / 4 - 40) / 10) : NaN;
}
const X0 = r0.x0 + x0 * r0.px, Y0 = r0.y0 - y0 * r0.px;
const r = { data, w: SIZE, h: SIZE, px: r0.px, toLatLon: (c, rr) => fromUtm(scene.epsg, X0 + (c + 0.5) * r0.px, Y0 - (rr + 0.5) * r0.px) };
const c1x = fromUtm(scene.epsg, X0, Y0 - SIZE * r0.px), c2x = fromUtm(scene.epsg, X0 + SIZE * r0.px, Y0);
const inPiece = (p) => p[0] >= c1x[0] && p[0] <= c2x[0] && p[1] >= c1x[1] && p[1] <= c2x[1];
const priors = async () => {
  const bb = [c1[1], c1[0], c2[1], c2[0]], ss = (await search(fetch, bb, new Date(t0 - 30 * 864e5).toISOString(), new Date(t0 - 36e5).toISOString())).slice(0, +(process.env.PRIORS || 20));
  const got = await Promise.all(ss.map((s) => readBox(fetch, s, "vh", bb, 1).then((x) => ({ pts: detect(x, OPTS).targets.map((g) => [g.lat, g.lon]) }), () => null)));
  return got.filter(Boolean);
};
const prior = (priorFile ? JSON.parse(fs.readFileSync(priorFile, "utf8")) : await priors()).map((x) => x.pts.filter(inPiece));
const ships = markFixed(detect(r, OPTS).targets, prior).filter((g) => !g.fixed && g.px >= 6);
if (ships.length < 3) throw new Error("need at least three ships on the piece (AIS completeness pool), found " + ships.length);
const t = Date.parse(scene.start) + 12e3;
// stand-in reports: at the radar position, 30 s before the picture, stopped (no movement to model)
const ais = ships.map((g, i) => ({ mmsi: String(200000101 + i), la: g.lat, lo: g.lon, t: t - 30e3, sog: 0, cog: null }));
const target = ais[ships.indexOf(ships.reduce((a, b) => (b.px > a.px ? b : a)))].mmsi;
const out = { v: PLANTED, src: "Contains modified Copernicus Sentinel data " + scene.start.slice(0, 4) + " (Planetary Computer sentinel-1-rtc, CC BY 4.0)", scene: id,
  w: SIZE, h: SIZE, px: r0.px, epsg: scene.epsg, x0: X0, y0: Y0, t, opts: OPTS, ais, target, prior, q: q.toString("base64") };
fs.writeFileSync(new URL("./s1_ships_planted.json.gz", import.meta.url).pathname, zlib.gzipSync(JSON.stringify(out), { level: 9 }));
console.log("planted piece " + SIZE + " px, " + ships.length + " ships, target " + target);
