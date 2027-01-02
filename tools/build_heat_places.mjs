// What stands near a heat detection (assets/osap-heatdates.js, the "Known here" line; owner 2 Jan 2027, "Build all three"):
//   data/places/heat-places.json { v, at, src, kinds, left, items: [[kind, name, lat, lon, record]] }
// From Wikidata (CC0), two kinds of place that are often hot for a long time:
//   v  volcanoes that carry a Smithsonian volcano number; the record is the Smithsonian's own page for that number (a link only:
//      nothing is copied from the Smithsonian)
//   o, g, b  oil fields, gas fields, oil and gas fields; the record is the Wikidata item
// Left out on purpose (docs/LOCKED_FEATURES.md, "tools, not targets"): single facilities (refineries, plants, depots, bases), and
// every oil or gas field in or near an active war zone (tools/warzones.json), so the card never ties heat there to a site.
// Also left out: places without a name in Latin letters, and positions Wikidata gives only to about 5 km or worse.
// Run by hand when the list should be renewed (it changes slowly):  node tools/build_heat_places.mjs [folder of saved answers v.json o.json g.json b.json]
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { clientFor } from "./client_name.mjs";
import { zoneAt, ZONES } from "./rfi_warzone.mjs";

const OUT = "data/places/heat-places.json", WDQS = "https://query.wikidata.org/sparql", COARSE = 0.05;
const KINDS = { v: ["Volcano", "wdt:P1886 ?n"], o: ["Oil field", "wdt:P31/wdt:P279* wd:Q211748"], g: ["Gas field", "wdt:P31/wdt:P279* wd:Q1349255"], b: ["Oil and gas field", "wdt:P31/wdt:P279* wd:Q4291415"] };
export const query = (k) => `SELECT ?v ?l ?p ?q ${k === "v" ? "?n " : ""}WHERE { ?v ${KINDS[k][1]}; p:P625 ?s. ?s a wikibase:BestRank; psv:P625 ?c.
 ?c wikibase:geoLatitude ?la; wikibase:geoLongitude ?lo; wikibase:geoPrecision ?q. BIND(CONCAT(STR(?la)," ",STR(?lo)) AS ?p)
 OPTIONAL{?v rdfs:label ?en FILTER(lang(?en)="en")} OPTIONAL{?v rdfs:label ?mu FILTER(lang(?mu)="mul")} BIND(COALESCE(?en,?mu) AS ?l) }`;

/** the rows of each kind's answer as the list, and how many were left out and why */
export function build(rows) {
  const by = new Map(), left = { noName: 0, coarse: 0, warZone: 0 };
  for (const k of Object.keys(KINDS)) for (const r of rows[k]) {
    const id = /Q\d+$/.exec(r.v.value)[0], vn = r.n && r.n.value, name = ((r.l && r.l.value) || "").trim(), [la, lo] = r.p.value.split(" ").map(Number);
    if (k === "v" && !/^\d{6}$/.test(vn)) continue;   /* an "unknown value" in Wikidata */
    if (!/[A-Za-z\u00c0-\u024f]{2}/.test(name) || /^Q\d+$/.test(name)) { left.noName++; continue; }
    if (!(Number(r.q.value) < COARSE) || !isFinite(la) || !isFinite(lo)) { left.coarse++; continue; }
    if (k !== "v" && zoneAt(la, lo)) { left.warZone++; continue; }
    const key = k === "v" ? "v" + id : id, had = by.get(key);
    if (had) { if (k !== "v" && !/\b(oil|gas)\b/i.test(name) && had[0] !== k) had[0] = "b"; continue; }   /* listed as an oil field and as a gas field: both */
    /* many items are filed as "oil field" whatever they are; their own name says it better */
    const kind = k === "v" ? k : /\boil (and|&) gas\b/i.test(name) ? "b" : /\bgas\b/i.test(name) && !/\boil\b/i.test(name) ? "g" : k;
    by.set(key, [kind, name, +la.toFixed(4), +lo.toFixed(4), k === "v" ? vn : id]);
  }
  const items = [...by.values()].sort((a, b) => b[2] - a[2] || a[3] - b[3] || (a[4] < b[4] ? -1 : 1));
  return { items, left };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2], rows = {};
  for (const k of Object.keys(KINDS)) {
    let j;
    if (dir) j = JSON.parse(fs.readFileSync(dir + "/" + k + ".json", "utf8"));
    else {
      const r = await fetch(WDQS + "?query=" + encodeURIComponent(query(k)), { headers: { Accept: "application/sparql-results+json", "User-Agent": clientFor(WDQS) }, signal: AbortSignal.timeout(90000) });
      if (!r.ok) throw new Error("Wikidata " + k + ": HTTP " + r.status);
      j = await r.json();
    }
    rows[k] = j.results.bindings;
  }
  const { items, left } = build(rows), n = (k) => items.filter((i) => i[0] === k).length;
  /* a short answer from a busy server never replaces a good list */
  if (n("v") < 1500 || items.length - n("v") < 5000) throw new Error("too few places (" + n("v") + " volcanoes, " + (items.length - n("v")) + " fields): kept the old list");
  const head = { v: 1, at: new Date().toISOString().slice(0, 10), src: "Wikidata (CC0)", kinds: Object.fromEntries(Object.entries(KINDS).map(([k, x]) => [k, x[0]])), left, zones: ZONES.map((z) => z.box) };
  fs.writeFileSync(OUT, JSON.stringify(head).slice(0, -1) + ',"items":' + JSON.stringify(items) + "}\n");
  console.log(Object.keys(KINDS).map((k) => KINDS[k][0] + " " + n(k)).join(", "), "left out", JSON.stringify(left), fs.statSync(OUT).size + " bytes");
}
