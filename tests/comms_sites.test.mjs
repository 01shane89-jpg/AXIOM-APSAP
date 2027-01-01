// Government mobile site lists for the Comms tab (tools/build_comms_sites.py -> data/comms/sites): the shape of every file,
// that the counts add up, that the sites stand in their country, and that nothing but place, height, network and generation
// is stored (no antenna direction, frequency, power, address or station number; docs/LOCKED_FEATURES.md).
// Run from the repo root: node tests/comms_sites.test.mjs
import { readFileSync, readdirSync } from "node:fs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const D = "data/comms/sites/", ix = JSON.parse(readFileSync(D + "index.json", "utf8"));
await import("../assets/osap-comms.js");
const L = globalThis.OSAP_COMMS_LIB;
ok(ix.v === 1 && ix.shard === 7, "index version and tile zoom");
ok(["fr", "pl", "ch", "lu"].every((c) => ix.countries[c]), "France, Poland, Switzerland and Luxembourg are stored");
// a place in each country whose tile must hold sites, and the boxes its sites may stand in (France with its overseas territories)
const AT = { fr: [48.8566, 2.3522], pl: [52.2297, 21.0122], ch: [46.948, 7.4474], lu: [49.6116, 6.1319] };
const BOX = { pl: [48.9, 14, 55, 24.2], ch: [45.7, 5.9, 47.9, 10.6], lu: [49.4, 5.7, 50.2, 6.6] };
const FIELDS = ["at", "licence", "n", "note", "ops", "source", "total", "url"], PERMIT = { pl: true }; // Poland lists radio permits, not stations on air
for (const [cc, c] of Object.entries(ix.countries)) {
  ok(Object.keys(c).sort().join() === (PERMIT[cc] ? [...FIELDS, "permit"].sort() : FIELDS).join(), cc + ": index holds only the known fields");
  ok(!!c.permit === !!PERMIT[cc], cc + ": marked as permits only where the list is of permits");
  ok(c.source && c.licence && /^https:\/\//.test(c.url) && /^\d{4}-\d\d-\d\d$/.test(c.at), cc + ": source, licence, link and date");
  const files = readdirSync(D + cc).map((f) => f.replace(/\.json$/, "")).sort();
  ok(files.join() === Object.keys(c.n).sort().join(), cc + ": one file per tile in the index");
  let n = 0, shape = 0, place = 0, count = 0; const ids = new Set();
  for (const q of files) {
    const j = JSON.parse(readFileSync(D + cc + "/" + q + ".json", "utf8"));
    if (Object.keys(j).join() !== "q,m" || j.q !== q || j.m.length !== c.n[q]) count++;
    for (const r of j.m) {
      n++; ids.add(r[0]);
      const [id, lat, lon, h, o] = r;
      if (r.length !== 5 || !new RegExp("^" + cc + ":-?[\\d.]+,-?[\\d.]+(:\\d+)?$").test(id) || !(h === null || (Number.isInteger(h) && h > 0 && h < 1000)) ||
        !Array.isArray(o) || !o.length || o.length % 2 || o.some((v, i) => !Number.isInteger(v) || v < 0 || v >= (i % 2 ? 16 : c.ops.length))) shape++;
      const z = L.cell(lat, lon), b = BOX[cc];
      if (L.shardOf(z[0], z[1]) !== q || (b && (lat < b[0] || lon < b[1] || lat > b[2] || lon > b[3]))) place++;
    }
  }
  ok(!count, cc + ": every file names its tile and holds the number of sites the index says");
  ok(!shape, cc + ": every row is id, place, height and networks with 2G to 5G, and nothing else (" + shape + " bad)");
  ok(!place, cc + ": every site stands in its tile and country (" + place + " bad)");
  ok(n === c.total && ids.size === n, cc + ": " + n + " sites, each with its own id");
  if (AT[cc]) { const z = L.cell(...AT[cc]); ok(c.n[L.shardOf(z[0], z[1])] > 50, cc + ": the capital's tile has sites"); }
}
// the four French networks each run tens of thousands of sites; a list that loses one is broken
ok(ix.countries.fr.ops.slice(0, 4).sort().join() === "Bouygues Telecom,Free Mobile,Orange,SFR", "France: the four national networks lead the list");
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
