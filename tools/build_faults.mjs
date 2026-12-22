// Builds the two fault files of Map overlays > Earthquakes (assets/osap-quake.js):
//   data/quake/plates.json  plate boundaries by kind, trenches (subduction zones) among them
//   data/quake/faults.json  mapped active faults on land and near shore
// Run by hand when a source publishes a new version (they change every few years), from the repo root:
//   node tools/build_faults.mjs [DIR]     DIR holds copies of the three source files; without it they are downloaded
//
// Sources, both free to use in a paid product with credit:
//   plates: Bird, P. (2003), An updated digital model of plate boundaries (PB2002), as GeoJSON by Hugo Ahlenius, Nordpil.
//     Open Data Commons Attribution License 1.0. https://github.com/fraxen/tectonicplates
//   faults: GEM Global Active Faults Database (Styron and Pagani, 2020), harmonized file. CC BY-SA 4.0, so faults.json, which is a
//     shortened copy of it, is shared under the same licence. https://github.com/GEMScienceTools/gem-global-active-faults
//     Its own copy of Bird 2003 is left out here (plates.json carries it). It has few or no faults for Canada, Madagascar and
//     parts of the Malay Archipelago: no line there means not in the list, not no fault.
// Both files are GeoJSON (longitude first), thinned to about 200 m (faults) and 1 km (plates): context, not a survey.
//   plates properties: { k: kind, p: the two plates' codes, full names in the file's "names" }   k: sub (trench; the plate on the RIGHT of the line's direction goes under
//     the one on its LEFT), ocb and ccb (plates pushing together), osr and crb (pulling apart), otf and ctf (sliding past)
//   faults properties: { k: "r" thrust or reverse | "n" normal | "s" strike-slip | "o" other or not given, n: name, r: net slip in mm a year, c: GEM catalogue }
import fs from "node:fs";
import path from "node:path";
import { thin } from "./shake_lib.mjs";

const DIR = process.argv[2], OUT = "data/quake";
const SRC = {
  names: ["PB2002_plates.json", "https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_plates.json"],
  plates: ["PB2002_steps.json", "https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_steps.json"],
  faults: ["gem_active_faults_harmonized.geojson", "https://raw.githubusercontent.com/GEMScienceTools/gem-global-active-faults/master/geojson/gem_active_faults_harmonized.geojson"],
};
async function load([name, url]) {
  if (DIR) return JSON.parse(fs.readFileSync(path.join(DIR, name), "utf8"));
  const r = await fetch(url, { signal: AbortSignal.timeout(120000) }); if (!r.ok) throw new Error(name + ": HTTP " + r.status); return r.json();
}
const r3 = (p) => p.map((q) => [Math.round(q[0] * 1000) / 1000, Math.round(q[1] * 1000) / 1000]);
const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
const write = (name, meta, features) => {
  fs.mkdirSync(OUT, { recursive: true });
  // one feature a line, so a rebuild shows what changed
  fs.writeFileSync(path.join(OUT, name), JSON.stringify({ type: "FeatureCollection", ...meta }).slice(0, -1) + ',"features":[\n' + features.map((f) => JSON.stringify(f)).join(",\n") + "\n]}\n");
  console.log(name + ": " + features.length + " lines, " + features.reduce((n, f) => n + f.geometry.coordinates.length, 0) + " points, " + Math.round(fs.statSync(path.join(OUT, name)).size / 1024) + " KB");
};
const line = (properties, c) => ({ type: "Feature", properties, geometry: { type: "LineString", coordinates: c } });

// ---- plate boundaries: PB2002's short steps joined into lines while the kind, the plates and the end points match
{
  const steps = (await load(SRC.plates)).features.sort((a, b) => a.properties.SEQNUM - b.properties.SEQNUM), out = []; let cur = null;
  for (const f of steps) {
    const p = f.properties, k = p.STEPCLASS.toLowerCase(), pb = p.PLATEBOUND, c = f.geometry.coordinates;
    if (!/^(sub|ocb|ccb|osr|crb|otf|ctf)$/.test(k)) throw new Error("unknown kind " + k);
    if (cur && cur.k === k && cur.pb === pb && same(cur.c[cur.c.length - 1], c[0])) cur.c.push(...c.slice(1));
    else out.push(cur = { k, pb, c: c.slice() });
  }
  const names = Object.fromEntries((await load(SRC.names)).features.map((f) => [f.properties.Code, f.properties.PlateName]).sort());
  write("plates.json", { src: "Bird (2003) PB2002, GeoJSON by Hugo Ahlenius, Nordpil", lic: "ODC-By 1.0", licUrl: "https://opendatacommons.org/licenses/by/1-0/", cite: "Bird, P. (2003), doi:10.1029/2001GC000252", changes: "Changed by AXIOM OSAP: short steps joined into lines, points thinned to about 1 km, some trench lines turned round", url: "https://github.com/fraxen/tectonicplates", names }, out.map((o) => {
    // PB2002 names the plate on the left of the line first; "/" means the second goes under the first, "\" the first under the
    // second. Lines of the second sort are turned round, so the plate that stays on top is always on the left
    const [a, b] = o.pb.split(/[-/\\]/), flip = o.k === "sub" && o.pb.includes("\\");
    if (o.k === "sub" && !/[\\/]/.test(o.pb)) throw new Error("trench without a direction: " + o.pb);
    const c = r3(thin(o.c, 0.01));
    return line({ k: o.k, p: flip ? b + "-" + a : a + "-" + b }, flip ? c.reverse() : c);
  }));
}
// ---- active faults
{
  const kind = (s) => { s = String(s || ""); return /^(Reverse|Blind|Subduction|Sinistral-Reverse|Dextral-Reverse)/.test(s) ? "r" : /^Normal/.test(s) ? "n" : /^(Dextral|Sinistral|Strike)/.test(s) ? "s" : "o"; };
  const fs_ = (await load(SRC.faults)).features.filter((f) => f.properties.catalog_name !== "Bird 2003" && f.geometry && f.geometry.type === "LineString" && f.geometry.coordinates.length > 1);
  write("faults.json", { src: "GEM Global Active Faults Database (Styron and Pagani, 2020)", lic: "CC BY-SA 4.0", licUrl: "https://creativecommons.org/licenses/by-sa/4.0/", cite: "Styron, R. and Pagani, M. (2020), doi:10.1177/8755293020944182", changes: "Changed by AXIOM OSAP: points thinned to about 200 m, most columns and the Bird 2003 lines left out. This file is shared under the same licence", url: "https://github.com/GEMScienceTools/gem-global-active-faults" }, fs_.map((f) => {
    const p = f.properties, o = { k: kind(p.slip_type), c: p.catalog_name }, slip = parseFloat((/^\(([\d.]+)/.exec(p.net_slip_rate || "") || [])[1]), n = String(p.name || "").trim();
    if (n && !/^(unnamed|unknown|none|null|\d+)$/i.test(n)) o.n = n.slice(0, 80);
    if (slip > 0) o.r = Math.round(slip * 100) / 100;
    return line(o, r3(thin(f.geometry.coordinates.map((q) => [q[0], q[1]]), 0.002)));
  }));
}
