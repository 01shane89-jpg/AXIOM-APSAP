// Conflict tabs and the layers a person switches on stack (Shane 15 Dec 2026: the Russia-Ukraine war and the radar emitter layer
// could not be on the map together). While a conflict tab is open assets/osap-conflicts.js hides every map pane that is not in
// CF_SHOW_PANES. A pane missing from that list makes its layer vanish on every conflict tab while its switch still says on, so
// every map pane the app creates must be named either there or below in CF_HIDE_PANES (the page's own marks for the tab it holds
// underneath, hidden on purpose). Static, no browser; listed in tests/map-smoke.txt so a PR need not touch a workflow file (the merge bot cannot merge those). Run from the repo root: node tests/cf_panes.test.mjs
import { readFileSync, readdirSync } from "node:fs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// hidden on purpose while a conflict tab is open, with why
const CF_HIDE_PANES = {
  marker: "Leaflet's own marker pane: the report pins of the tab the page holds underneath",
  shadow: "Leaflet's own marker shadows, with those pins",
  seepane: "the See on map ring for a story in the Report panel of the tab underneath",
  rvpane: "the ring round the item open in the Report panel of the tab underneath",
  rvlockpane: "the same ring for an owner-only item",
  xapane: "outlines of the countries added to the tab underneath",
  lblpane: "place and site labels of the tab underneath",
  sitepane: "the Thai border tab's sites (index.html), drawn only on that tab",
  bandpane: "the Thai border tab's border band", tambpane: "the Thai border tab's subdistricts", borderpane: "the Thai border tab's border line",
  firepane: "the Thai border tab's fire points", assetpane: "the Thai border tab's assets",
  stlines: "the whole-USA view's state lines (the page's own country view)",
  rtpvpane: "the route preview's own small map, never the main map", rtpvtop: "the route preview's own small map, never the main map",
  nimgcmp: "made inside nimgpane, not a pane of its own on the map pane",
};

const src = readFileSync("assets/osap-conflicts.js", "utf8");
const m = src.match(/var CF_SHOW_PANES = (\[[^\]]*\]);/);
ok(!!m, "assets/osap-conflicts.js declares CF_SHOW_PANES");
const SHOW = m ? JSON.parse(m[1]) : [];
ok(new Set(SHOW).size === SHOW.length, "CF_SHOW_PANES names each pane once");
ok(/"html\[data-cf\] #map \.leaflet-map-pane>\.leaflet-pane" \+ CF_SHOW_PANES\.map\(/.test(src), "the conflict tab's hiding rule is built from CF_SHOW_PANES");
ok(SHOW.every((p) => !(p in CF_HIDE_PANES)), "no pane is both shown and hidden on purpose");

// every pane the app makes or draws into on the main map
const files = ["index.html", ...readdirSync("assets").filter((f) => f.endsWith(".js")).map((f) => "assets/" + f)];
const panes = new Map();
for (const f of files) {
  const t = readFileSync(f, "utf8");
  for (const re of [/createPane\(\s*"([A-Za-z0-9_]+)"/g, /getPane\(\s*"([A-Za-z0-9_]+)"\s*\)/g, /\bpane:\s*"([A-Za-z0-9_]+)"/g,
    /\[\s*"([A-Za-z0-9_]+pane)"\s*,\s*\d+\s*\]/g, /\[\s*"(com[a-z]+)"\s*,\s*\d+\s*\]/g, /\[\s*"(traf[a-z]+pane)"/g]) {
    for (const x of t.matchAll(re)) if (!panes.has(x[1])) panes.set(x[1], f);
  }
}
// Leaflet's own panes go by tilePane, overlayPane ... and carry the class leaflet-tile-pane, leaflet-overlay-pane ...
const norm = (p) => (/^(tile|overlay|shadow|marker|tooltip|popup|map)Pane$/.test(p) ? p.replace(/Pane$/, "") : p);
const seen = [...panes.keys()].map(norm).filter((p) => p !== "map");
const loose = seen.filter((p) => !SHOW.includes(p) && !(p in CF_HIDE_PANES));
ok(loose.length === 0, "every map pane is shown on a conflict tab or hidden on purpose (" + seen.length + " panes)" + (loose.length ? "; add to CF_SHOW_PANES or CF_HIDE_PANES: " + loose.map((p) => p + " (" + panes.get(p) + ")").join(", ") : ""));

// the layers named in the bug, and the other layers a person switches on, stay shown
for (const p of ["rfipane", "gnsspane", "quietpane", "darkpane", "airdarkpane", "ugfpane", "rcpane", "warnpane", "asppane", "radpane", "plumepane", "hybpane", "plcpane", "dwpane", "wsshapes", "trafseapane", "trafairpane", "dsbpane", "dscpane", "cfpane", "tlpane", "overlay", "tile", "popup", "tooltip"])
  ok(SHOW.includes(p), "shown on a conflict tab: " + p);
ok(!SHOW.includes("marker") && !SHOW.includes("rvpane"), "the tab underneath keeps its report pins and Report-panel ring hidden");

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
