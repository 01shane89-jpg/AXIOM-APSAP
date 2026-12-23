// OSAP's own ship sources for ships gone quiet (tools/ais_sources.mjs): licences, sold-version filter, parsers, merging.
// Run from the repo root: node tests/ais_sources.test.mjs   (no network)
import { SOURCES, OPENWATERS_OWNER, covers, fromDigitraffic, fromAishub, mergeFeatures } from "../tools/ais_sources.mjs";
import { BOXES, toFix, emptyState, sweepBox } from "../tools/darkships_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const by = (id) => SOURCES.find((s) => s.id === id);
const T0 = Date.parse("2026-12-13T00:00:00Z"), MIN = 60e3, H = 36e5;

// ---------- licences: the sold version may only ask commercial-OK sources
ok(by("digitraffic").nc === false && /CC BY 4\.0/.test(by("digitraffic").lic) && /Fintraffic \/ digitraffic\.fi, license CC 4\.0 BY/.test(by("digitraffic").credit),
  "Fintraffic: CC BY 4.0, commercial OK, credit in Fintraffic's own wording");
ok(by("aishub").nc === false && by("aishub").key === "AISHUB_KEY" && !by("aishub").keyOptional && /Data: AISHub contributors/.test(by("aishub").credit),
  "AISHub: commercial OK with the credit, needs a member key (never asked without one)");
ok(by("openwaters").nc === true, "Open Waters: personal use only, tagged nc (the sold version never asks it)");
const { usable } = await import("../tools/nc_strip.mjs");
ok(usable(SOURCES).length === SOURCES.length, "free version: every source may be asked");
process.env.OSAP_COMMERCIAL = "true";
const sold = (await import("../tools/nc_strip.mjs?sold")).usable(SOURCES).map((s) => s.id);
ok(sold.join() === "digitraffic,aishub,stations", "sold version: only Fintraffic, AISHub and OSAP's own receiver network (" + sold + ")");

// ---------- areas
const box = (id) => BOXES.find((b) => b[0] === id);
ok(covers(by("digitraffic"), box("finland")) && covers(by("digitraffic"), box("baltic")) && !covers(by("digitraffic"), box("hormuz")) && !covers(by("digitraffic"), box("danish")),
  "Fintraffic covers the Gulf of Finland and the northern Baltic, not Hormuz or the Danish Straits");
ok(BOXES.every((b) => covers(by("aishub"), b)), "AISHub is asked for the world (one request a minute) and clipped to the boxes");

// ---------- Fintraffic parser (shapes as served 13 Dec 2026)
const loc = { type: "FeatureCollection", dataUpdatedTime: "2026-12-13T00:00:00Z", features: [
  { mmsi: 273432110, type: "Feature", geometry: { type: "Point", coordinates: [28.41, 59.77] }, properties: { mmsi: 273432110, sog: 11.2, cog: 256.5, navStat: 0, rot: 0, posAcc: false, raim: false, heading: 255, timestamp: 14, timestampExternal: T0 } },
  { mmsi: 230000001, type: "Feature", geometry: { type: "Point", coordinates: [24.9, 60.1] }, properties: { mmsi: 230000001, sog: 102.3, cog: 360, navStat: 15, timestampExternal: T0 - MIN } },
  { mmsi: 230000002, type: "Feature", geometry: { type: "Point", coordinates: [24.9, 60.1] }, properties: { mmsi: 230000002, sog: 5 } }, // no time: left out
] };
const meta = [{ mmsi: 273432110, name: "SEVERNIY PROECT ", shipType: 70, imo: 9202053, callSign: "UFAV", destination: "RU LED" }];
const dt = fromDigitraffic(loc, meta);
ok(dt.length === 2 && dt[0].properties.name === "SEVERNIY PROECT" && dt[0].properties.type === 70 && dt[0].properties.imo === 9202053 && dt[0].properties.source === "digitraffic",
  "Fintraffic: positions joined to names, types and IMO by MMSI");
ok(dt[1].properties.sog === null && dt[1].properties.cog === null && dt[1].properties.nav_status === null && dt[1].properties.name === "",
  "Fintraffic: 'not available' speed, course and status are left empty, never guessed; no name stays empty");
const f0 = toFix(dt[0]);
ok(f0 && f0.mmsi === "273432110" && f0.la === 59.77 && f0.lo === 28.41 && f0.t === T0 && f0.sog === 11.2 && f0.imo === "9202053", "Fintraffic: the sweep reads it like any other source");
ok(fromDigitraffic(loc, null).length === 2, "Fintraffic: names missing (vessel list failed) still gives positions");
let thrown = ""; try { fromDigitraffic({}, null); } catch (e) { thrown = e.message; }
ok(thrown === "unexpected answer", "Fintraffic: a wrong answer is an error, not an empty sea");

// ---------- AISHub parser (format=1 JSON, aishub.net/api)
const ah = [{ ERROR: false, USERNAME: "AH_X", FORMAT: "HUMAN", RECORDS: 2 }, [
  { MMSI: 636000001, TIME: "2026-12-13 00:00:00 GMT", LONGITUDE: 56.4, LATITUDE: 26.3, COG: 300.1, SOG: 12.1, HEADING: 301, ROT: 0, NAVSTAT: 0, IMO: 9187629, NAME: "TEST TANKER", CALLSIGN: "X", TYPE: 80 },
  { MMSI: 311000002, TIME: "2026-12-13 00:01:00 GMT", LONGITUDE: 56.5, LATITUDE: 26.2, COG: 360, SOG: 102.3, HEADING: 511, NAVSTAT: 15, IMO: 0, NAME: "", TYPE: 0 },
  { MMSI: 311000003, TIME: "bad", LONGITUDE: 56.5, LATITUDE: 26.2 },
]];
const af = fromAishub(ah);
ok(af.length === 2 && af[0].properties.seen === "2026-12-13T00:00:00.000Z" && af[0].properties.imo === 9187629 && af[0].properties.source === "aishub", "AISHub: GMT times, IMO and names read; a bad time is left out");
ok(af[1].properties.sog === null && af[1].properties.cog === null && af[1].properties.nav_status === null && af[1].properties.imo === 0, "AISHub: 102.3 kn, 360 degrees and status 15 mean not available");
thrown = ""; try { fromAishub([{ ERROR: true, FORMAT: "HUMAN", ERROR_MESSAGE: "Too frequent requests!" }]); } catch (e) { thrown = e.message; }
ok(thrown === "AISHub: Too frequent requests!", "AISHub: its error message becomes the source's error");

// ---------- merging two sources that hear the same ship
const feat = (mmsi, la, lo, t, source) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lo, la] }, properties: { kind: "vessel", mmsi, seen: new Date(t).toISOString(), sog: 12, cog: 90, nav_status: 0, type: 70, name: "S", source } });
const m = mergeFeatures([[feat("636000001", 11, 51, T0, "digitraffic"), feat("636000002", 11, 51.2, T0, "digitraffic")], [feat("636000001", 11, 51.01, T0 + MIN, "aishub")]]);
ok(m.length === 2 && m.find((f) => f.properties.mmsi === "636000001").properties.source === "aishub", "merge: one feature per ship, the newest report from any source wins");
{ // the same ship heard by two sources a few seconds apart never becomes a position jump or a second ship
  const BOX = ["t", "T", 10, 50, 12, 54], st = emptyState(); let t = T0, ev = 0;
  for (let i = 0; i < 6; i++, t += 5 * MIN) {
    const a = feat("636000009", 11, 50.5 + i * 0.02, t, "digitraffic"), b = feat("636000009", 11, 50.5 + i * 0.02 + 0.001, t + 20e3, "aishub");
    ev += sweepBox(st, BOX, mergeFeatures([[a], [b]]), t + 30e3).events.length;
  }
  ok(ev === 0 && Object.keys(st.boxes.t.v).length === 1, "merge: two sources hearing one ship give one ship and no jump");
  const again = JSON.stringify(st); sweepBox(st, BOX, mergeFeatures([[feat("636000009", 11, 50.6, t - 5 * MIN + 20e3, "aishub")]]), t);
  ok(JSON.parse(again).boxes.t.v["636000009"].n === st.boxes.t.v["636000009"].n, "merge: a report already held changes nothing when delivered again (idempotent)");
}

// Open Waters switched off on the owner's account (20 Dec 2026: no written OK from Open Waters yet). Negative case: every place the
// owner's account could reach Open Waters reads the one switch, and the switch is off.
{
  const { readFileSync } = await import("node:fs");
  const rd = (f) => readFileSync(f, "utf8");
  ok(OPENWATERS_OWNER === false, "Open Waters is off on the owner's account (OPENWATERS_OWNER false)");
  ok(/!\(who && who\.owner && OPENWATERS_OWNER\)\) return reply\("not in the sold version", 503\)/.test(rd("netlify/edge-functions/osap-ships.js")), "ship relay: the owner is refused in the sold version while it is off");
  ok(/const owOff = \(x\) => x\.id === "openwaters" && !OPENWATERS_OWNER;/.test(rd("tools/refresh_darkships.mjs")) && /&& !owOff\(x\)\)/.test(rd("tools/refresh_darkships.mjs")), "ships gone quiet: the owner's sweep leaves Open Waters out");
  ok(/for \(const a of OPENWATERS_OWNER \? AOIS\.filter/.test(rd("tools/s1_snap.mjs")), "radar-pass snapshots: no Open Waters box request");
  ok(/const aisOk = OPENWATERS_OWNER && usable\(\[AIS_SOURCE\]\)/.test(rd("tools/refresh_rfi.mjs")), "radar heard at sea: no new Open Waters AIS check");
  ok(/if \(W\.OSAP_SOLD \|\| W\.OSAP_OWNER_FREE\) \{/.test(rd("assets/osap-traffic.js")), "app ship layer: the owner's browser never asks Open Waters directly");
}

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
