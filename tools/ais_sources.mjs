// Ship (AIS) sources for ships gone quiet (tools/refresh_darkships.mjs, rules dark-v1 in tools/darkships_lib.mjs). OSAP's own data
// path (13 Dec 2026, owner: "build our own software to meet the need of the ships gone quiet"): the sweep asks each source directly
// and merges what they hear, so the layer no longer depends on one reseller. Each source states its own licence, credit and area;
// the sold version only asks the ones whose terms allow commercial use (nc:false; tools/nc_strip.mjs `usable`).
//
// Sources (terms read 13 Dec 2026):
//   - digitraffic: Fintraffic / digitraffic.fi marine AIS, no key. CC BY 4.0, commercial use allowed with credit
//     (digitraffic.fi/en/terms-of-service). Finnish receivers: the Gulf of Finland, Gulf of Bothnia and northern Baltic. Class A
//     ships only; Fintraffic drops fishing vessels (type 30) and groups ship types into tens. Asks need a Digitraffic-User header.
//   - aishub: AISHub, the receiver-sharing network (aishub.net/terms, 8 Oct 2026). An API key comes only with a member station
//     (our own receiver: 10+ ships seen, 90% uptime). Commercial products allowed with the credit "Data: AISHub contributors" and a
//     link; raw positions and tracks must not be passed on to others (the layer is owner-only and is never offered as a download).
//     One request a minute: one world request per sweep, clipped to the boxes here. Off until the GitHub secret AISHUB_KEY is set.
//   - stations: OSAP's own receiver network (16 Dec 2026, tools/ais_stations.mjs): volunteer hosts' AIS-catcher stations post to
//     /api/ais-ingest; the sweep reads every live station's newest reports from /api/ais-stations?export=1 with the shared secret
//     OSAP_AIS_SWEEP_TOKEN (GitHub secret + Netlify env). Hosts agree OSAP may use what their station hears, including in the sold
//     version. Its area is the coarse boxes around the stations that posted in the last 15 minutes, so a chokepoint with no
//     station near it stays "Not watched", never 0. Off until the token is set.
//   - openwaters: Open Waters AIS (re-serves the two above, Kystverket, aisstream.io and volunteers). Free for personal use only,
//     so nc:true: the sold version never asks it. Kept for the free version and for comparison.
// Not used, and why (13 Dec 2026): aisstream.io shuts down on 31 Dec 2026 and no longer issues keys; Global Fishing Watch is
// non-commercial; Kystverket/BarentsWatch covers Norway only (no box here) and needs a client sign-up; Danish Maritime Authority
// files are next-day history, not live.
//
// Every source answers with GeoJSON-like features in Open Waters' shape (properties kind, mmsi, seen, sog, cog, nav_status, type,
// name, flag, imo, source), so tools/darkships_lib.mjs toFix reads them all the same way. Unknown values are left out, never guessed.

/** Open Waters AIS on the owner's own unsold account. OFF since 20 Dec 2026: the owner approved the CEO brief item "Open Waters: no
 * written OK has arrived. Say the word and the thread switches it off." With false, nothing on the owner's account asks Open
 * Waters: the ships-gone-quiet sweep (tools/refresh_darkships.mjs), the radar-pass snapshots (tools/s1_snap.mjs), the ship relay
 * (netlify/edge-functions/osap-ships.js) and the app's ship layer (assets/osap-traffic.js). Set true again only with Open
 * Waters' written OK on file (licence ledger). The paid version never asks it either way (tools/nc_strip.mjs usable()). */
export const OPENWATERS_OWNER = false;

export const SOURCES = [
  { id: "digitraffic", name: "Fintraffic Digitraffic AIS", url: "https://www.digitraffic.fi/en/marine-traffic/",
    api: "https://meri.digitraffic.fi/api/ais/v1/locations", meta: "https://meri.digitraffic.fi/api/ais/v1/vessels",
    lic: "CC BY 4.0: commercial use allowed with credit and a note of changes (Fintraffic drops fishing vessels and groups ship types)",
    credit: "Source: Fintraffic / digitraffic.fi, license CC 4.0 BY (https://creativecommons.org/licenses/by/4.0/); OSAP derived quiet-ship flags from it",
    link: "https://www.digitraffic.fi/en/marine-traffic/", nc: false, area: [[56.0, 17.0, 66.5, 33.0]] },
  { id: "aishub", name: "AISHub", url: "https://www.aishub.net/", api: "https://data.aishub.net/ws.php",
    lic: "AISHub terms (8 Oct 2026): members' own products allowed, including commercial, with credit; raw positions never passed on",
    credit: "Data: AISHub contributors (https://www.aishub.net)", link: "https://www.aishub.net", nc: false, key: "AISHUB_KEY", area: "world" },
  { id: "stations", name: "OSAP receiver network", url: "https://osap.axiom-intelligence-systems.com/",
    api: "https://osap.axiom-intelligence-systems.com/api/ais-stations?export=1",
    lic: "OSAP's own: volunteer hosts agree OSAP may use what their stations hear, including in the sold version",
    credit: "Vessel positions: OSAP receiver network volunteers", link: "https://osap.axiom-intelligence-systems.com/",
    nc: false, key: "OSAP_AIS_SWEEP_TOKEN", area: "stations" },
  { id: "openwaters", name: "Open Waters AIS", url: "https://openwaters.io/ais/", api: "https://ais.openwaters.io/v1/vessels",
    lic: "Free for personal use (commercial use is paid); each position keeps its source's own licence and credit",
    credit: "Vessel positions: Open Waters AIS (openwaters.io/ais/)", link: "https://openwaters.io/ais/", nc: true, key: "OPENWATERS_TOKEN", keyOptional: true, area: "world", perBox: true },
];

export const MAX_BYTES = 60e6; // a whole-world AISHub answer is about 10 to 20 MB of JSON; anything far larger is refused

/** does a source's area overlap box b ([id, name, minLat, minLon, maxLat, maxLon])? */
export function covers(src, b) {
  if (src.area === "world") return true;
  // the receiver network: before its answer, any box may be covered (so it is asked); after, only boxes near a live station
  const area = src.area === "stations" ? src.cover : src.area;
  if (src.area === "stations" && !Array.isArray(area)) return true;
  return (area || []).some((a) => !(a[2] < b[2] || a[0] > b[4] || a[3] < b[3] || a[1] > b[5]));
}

const num = (x) => (typeof x === "number" && isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && isFinite(+x) ? +x : null);
const feature = (lo, la, p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lo, la] }, properties: p });

/**
 * Fintraffic Digitraffic: locations (GeoJSON, newest report of each ship) + vessels (names, types, IMO), joined by MMSI.
 * loc: parsed /locations answer; meta: parsed /vessels answer (may be null: positions still count, names stay empty).
 */
export function fromDigitraffic(loc, meta) {
  if (!loc || !Array.isArray(loc.features)) throw new Error("unexpected answer");
  const m = new Map();
  for (const v of Array.isArray(meta) ? meta : []) if (v && v.mmsi != null) m.set(String(v.mmsi), v);
  const out = [];
  for (const f of loc.features) {
    const p = f && f.properties, c = f && f.geometry && f.geometry.coordinates;
    if (!p || !Array.isArray(c)) continue;
    const t = num(p.timestampExternal);
    if (t == null) continue;
    const mmsi = String(p.mmsi == null ? f.mmsi : p.mmsi), v = m.get(mmsi) || {};
    const sog = num(p.sog), cog = num(p.cog), nav = num(p.navStat), type = num(v.shipType), imo = num(v.imo);
    out.push(feature(c[0], c[1], { kind: "vessel", mmsi, seen: new Date(t).toISOString(),
      sog: sog != null && sog < 102.2 ? sog : null, cog: cog != null && cog < 360 ? cog : null, nav_status: nav != null && nav !== 15 ? nav : null,
      type: type || 0, name: String(v.name || "").trim(), flag: "", imo: imo || 0, source: "digitraffic",
      // dark-v2: when this ship's last identity (static) message was received; newer than its last position = still transmitting
      ...(num(v.timestamp) ? { id_seen: new Date(num(v.timestamp)).toISOString() } : {}) }));
  }
  return out;
}

/** AISHub ws.php, format=1 (human-readable) output=json: [header, [vessel, ...]]; throws the header's error message */
export function fromAishub(j) {
  if (!Array.isArray(j) || !j[0] || typeof j[0] !== "object") throw new Error("unexpected answer");
  if (j[0].ERROR) throw new Error("AISHub: " + String(j[0].ERROR_MESSAGE || "error").slice(0, 80));
  const out = [];
  for (const v of Array.isArray(j[1]) ? j[1] : []) {
    if (!v || typeof v !== "object") continue;
    const la = num(v.LATITUDE), lo = num(v.LONGITUDE), t = Date.parse(String(v.TIME || "").replace(" GMT", "Z").replace(" ", "T"));
    if (la == null || lo == null || !isFinite(t) || Math.abs(la) > 90 || Math.abs(lo) > 180) continue;
    const sog = num(v.SOG), cog = num(v.COG), nav = num(v.NAVSTAT), type = num(v.TYPE), imo = num(v.IMO);
    out.push(feature(lo, la, { kind: "vessel", mmsi: String(v.MMSI == null ? "" : v.MMSI), seen: new Date(t).toISOString(),
      sog: sog != null && sog < 102.2 ? sog : null, cog: cog != null && cog < 360 ? cog : null, nav_status: nav != null && nav !== 15 ? nav : null,
      type: type || 0, name: String(v.NAME || "").trim(), flag: "", imo: imo || 0, source: "aishub" }));
  }
  return out;
}

/** OSAP receiver network export (tools/ais_stations.mjs exportFeatures): { v, features, cover }; features are already in shape */
export function fromStations(j) {
  if (!j || j.v !== "ais-stations-v1" || !Array.isArray(j.features) || !Array.isArray(j.cover)) throw new Error("unexpected answer");
  const box = (b) => Array.isArray(b) && b.length === 4 && b.every((x) => typeof x === "number" && isFinite(x));
  const out = [];
  for (const f of j.features) {
    const p = f && f.properties, c = f && f.geometry && f.geometry.coordinates;
    if (!p || !Array.isArray(c) || num(c[0]) == null || num(c[1]) == null || !isFinite(Date.parse(p.seen))) continue;
    out.push(feature(c[0], c[1], { kind: "vessel", mmsi: String(p.mmsi || ""), seen: p.seen, sog: num(p.sog), cog: num(p.cog), nav_status: num(p.nav_status),
      type: num(p.type) || 0, name: String(p.name || "").trim().slice(0, 40), flag: "", imo: num(p.imo) || 0, source: "stations",
      ...(isFinite(Date.parse(p.id_seen)) ? { id_seen: p.id_seen } : {}) }));
  }
  return { features: out, cover: j.cover.filter(box), stations: num(j.stations) || 0 };
}

/**
 * Merges the features several sources gave for one area: one per MMSI per report time (the newest report of each ship from any
 * source wins, so two sources hearing the same ship never look like a jump or a second ship). Features without an MMSI pass through.
 */
export function mergeFeatures(lists) {
  const best = new Map(), other = [];
  for (const list of lists) for (const f of list || []) {
    const p = f && f.properties, k = p && p.mmsi != null ? String(p.mmsi) : "";
    if (!k) { other.push(f); continue; }
    const o = best.get(k);
    if (!o || Date.parse(p.seen) > Date.parse(o.properties.seen)) best.set(k, f);
  }
  return [...best.values(), ...other];
}
