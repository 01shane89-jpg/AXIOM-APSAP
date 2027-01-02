// Live air traffic layer: sweeps the free, keyless community ADS-B aggregators circle by circle around the globe and writes
// one small JSON file per 10° x 10° map cell with every aircraft that broadcast a position in the last few minutes.
//
//   node tools/refresh_air.mjs <outdir> [previous outdir] [max seconds]
//
// Sources (no key, no account):
//   adsb.fi   https://github.com/adsbfi/opendata   1 request a second allowed; asked most often. adsb.fi's own terms, tagged NC
//   adsb.lol  https://api.adsb.lol/docs           data under ODbL 1.0; answers 429 after ~15 quick calls, so asked every 6 s
// Neither sends CORS headers, so the page cannot ask them for the area on screen; .github/workflows/refresh-air.yml runs this
// in a loop and publishes the files on the live-air branch, which the page reads from raw.githubusercontent.com (CORS open).
//
// The aggregators answer only "aircraft within 250 nm of a point", so the world is covered by a fixed grid of overlapping
// circles. Circles that had aircraft last time are asked first; empty ones (open ocean, mostly) every sixth sweep. adsb.fi's
// one request a second covers about 300 circles in a five-minute sweep, not the whole world, so an aircraft from a circle not
// asked this time stays on from the previous file until its position is CARRY minutes old. OpenSky Network's anonymous
// whole-world snapshot (one call, 4 of its 400 free daily credits) is added every 15 minutes for aircraft the sweep missed.
// Each aircraft keeps the source and time of its own position, so the map shows exactly how old every one is.
// What this is: positions aircraft broadcast (ADS-B / MLAT), as reported, a few minutes old on the map. Not every aircraft:
// many military and state aircraft fly with ADS-B off, and areas without volunteer receivers show nothing.
// GPS interference: every adsb.fi / adsb.lol record also goes, before it is trimmed, to tools/gnss.mjs, which keeps per-cell
// hourly counts of aircraft reporting good and poor navigation accuracy (gnss-state.json, carried like the cells) and, when
// an hour completes, writes the 24-hour and daily maps to $GNSS_DIR (the workflow commits data/live/gnss on main).
import fs from "fs";
import path from "path";
import * as gnss from "./gnss.mjs";
import * as tracks from "./air_tracks.mjs";
import * as trackday from "./trackday_lib.mjs";
import { COMMERCIAL, usable } from "./nc_strip.mjs";
import { FIELDS, row, str } from "./air_rows.mjs";
import { EMERG, RULES as MILPAT } from "./milpat_lib.mjs";
import * as airdark from "./airdark_lib.mjs";
import * as airdarkAssess from "./airdark_assess.mjs";
import * as idtricks from "./idtricks_lib.mjs";
import * as thinning from "./thinning_lib.mjs";
import * as jamloc from "./jamloc_lib.mjs";
import { clientFor } from "./client_name.mjs";
export { FIELDS, row };

const OUT = process.argv[2] || "air-out";
const PREV = process.argv[3] || OUT;
const BUDGET = (+process.argv[4] || 330) * 1000; // stop asking after this long so a sweep publishes on time
// sold version (OSAP_COMMERCIAL, tools/nc_strip.mjs): the sources with non-commercial terms (adsb.fi, OpenSky) are not asked
const SRC = usable([
  { id: "fi", name: "adsb.fi", site: "https://adsb.fi/", url: (la, lo) => `https://opendata.adsb.fi/api/v3/lat/${la}/lon/${lo}/dist/250`,
    hex: (h) => `https://opendata.adsb.fi/api/v2/hex/${h}`,
    licence: "adsb.fi open data terms", nc: true, track: "https://globe.adsb.fi/?icao={hex}", gap: 1100, wait429: 10000 },
  { id: "lol", name: "adsb.lol", site: "https://adsb.lol/", url: (la, lo) => `https://api.adsb.lol/v2/point/${la}/${lo}/250`,
    hex: (h) => `https://api.adsb.lol/v2/hex/${h}`,
    licence: "ODbL 1.0", nc: false, track: "https://globe.adsb.lol/?icao={hex}", gap: 6000, wait429: 30000 },
]);
const OSKY = { id: "osky", name: "OpenSky Network", site: "https://opensky-network.org/", url: "https://opensky-network.org/api/states/all",
  licence: "OpenSky Network terms (non-commercial and research use)", nc: true, track: "https://map.opensky-network.org/?icao={hex}" };
const CELL = 10, EMPTY_EVERY = 6, MAX_AGE = 300, CARRY = 15 * 60, OSKY_EVERY = 15 * 60e3, R_NM = 240;
let FIELDS_G;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// hex grid of circle centres: rows 6° apart, centres about 6.9° (at the equator) apart along a row, so 240 nm circles overlap
// with no gaps and the 250 nm query covers each with a margin. -56° to 74° holds every inhabited place and the shipping lanes.
export function circles() {
  const c = [];
  let row = 0;
  for (let la = -56; la <= 74; la += 6, row++) {
    const step = Math.min(120, (Math.sqrt(3) * 4) / Math.cos((la * Math.PI) / 180));
    const n = Math.max(1, Math.round(360 / step)), d = 360 / n, off = row % 2 ? d / 2 : 0;
    for (let i = 0; i < n; i++) { let lo = -180 + off + i * d; if (lo >= 180) lo -= 360; c.push([la, +lo.toFixed(2)]); }
  }
  return c;
}

async function ask(src, la, lo) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(src.url(la, lo), { headers: { "User-Agent": clientFor(src.url(la, lo)), Accept: "application/json" }, signal: ctl.signal });
    if (r.status === 429) return { busy: true };
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json(), ac = Array.isArray(j.ac) ? j.ac : Array.isArray(j.aircraft) ? j.aircraft : null;
    if (!ac) throw new Error("no aircraft list");
    return { ac, now: typeof j.now === "number" ? j.now : Date.now() };
  } finally { clearTimeout(t); }
}

// OpenSky state vector -> the same row: [icao24, callsign, country, time_position, last_contact, lon, lat, baro_alt m, on_ground,
// velocity m/s, true_track, vertical_rate, sensors, geo_alt m, squawk, spi, position_source]
export function oskyRow(v, srcIdx) {
  if (!Array.isArray(v) || typeof v[5] !== "number" || typeof v[6] !== "number" || typeof v[3] !== "number") return null;
  const ground = v[8] === true;
  return [String(v[0] || "").toLowerCase(), str(v[1]), null, null, null, +v[6].toFixed(4), +v[5].toFixed(4), ground || typeof v[7] !== "number" ? null : Math.round(v[7] / 0.3048),
    typeof v[9] === "number" ? Math.round(v[9] * 1.943844) : null, typeof v[10] === "number" ? Math.round(v[10]) : null, v[3], srcIdx, str(v[14]), null, (ground ? 4 : 0) | (v[16] === 3 ? 2 : 0)];
}
// great-circle distance in nautical miles
function nm(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(x)));
}
async function main() {
  const t0 = Date.now();
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(path.join(PREV, "index.json"), "utf8")); } catch (e) { prev = null; }
  if (prev && prev.schema !== "osap-air-traffic/1") prev = null;
  const ALL = COMMERCIAL ? SRC.slice() : [...SRC, OSKY], OI = SRC.length;
  const C = circles(), sweep = ((prev && prev.sweep) | 0) + 1;
  const last = prev && Array.isArray(prev.circ) && prev.circ.length === C.length ? prev.circ : C.map(() => null);
  const todo = [];
  // gone-quiet hot spots (tools/airdark_lib.mjs BOXES): circles centred in a box are asked first in every sweep, so the rule's
  // "two sweeps asked and did not hear" can happen there at all (the sold version asks only adsb.lol, ~49 circles a sweep)
  const hot = new Set(C.map((c, i) => (airdark.boxOf(c[0], c[1]) ? i : -1)).filter((i) => i >= 0));
  C.forEach((c, i) => { if (hot.has(i) || last[i] == null || last[i] > 0 || (i + sweep) % EMPTY_EVERY === 0) todo.push(i); });
  // busiest first, so a sweep cut short by the time budget loses the empty ocean, not Europe; circles never asked yet go by
  // latitude (the northern mid-latitudes carry most traffic)
  const prior = (i) => (hot.has(i) ? 1e9 : last[i] == null ? 1 - Math.abs(C[i][0] - 35) / 200 : last[i] + 1);
  todo.sort((a, b) => prior(b) - prior(a));
  const GS = gnss.readState(path.join(PREV, "gnss-state.json")), gClosed = gnss.roll(GS, Date.now());
  let gN = 0;
  const circ = last.slice(), seen = new Map(), stat = ALL.map((s) => ({ src: s.name, asked: 0, ok: 0, busy: 0, failed: 0, err: "" }));
  const asked = [];
  const JP = []; // GPS jammer locator (tools/jamloc_lib.mjs): every report that says something about the aircraft's own GPS
  const RAW = []; // every row every source answered, before merging (identity tricks: the same address in two places)
  function put(x) {
    const p = seen.get(x[0]);
    if (!p || x[10] > p[10]) {
      // keep what another source filled in (adsb.fi sends type descriptions, adsb.lol and OpenSky do not)
      if (p) for (const k of [1, 2, 3, 4, 13]) if (x[k] == null && p[k] != null) x[k] = p[k];
      if (p && p[14] & 1) x[14] |= 1;
      seen.set(x[0], x);
    } else {
      for (const k of [1, 2, 3, 4, 13]) if (p[k] == null && x[k] != null) p[k] = x[k];
      if (x[14] & 1) p[14] |= 1;
    }
  }
  let next = 0;
  async function worker(si) {
    const s = SRC[si], st = stat[si];
    while (Date.now() - t0 < BUDGET) {
      const i = todo[next++]; if (i == null) return;
      const t1 = Date.now();
      st.asked++;
      let r = null;
      try { r = await ask(s, C[i][0], C[i][1]); } catch (e) { st.failed++; st.err = String(e.message || e).slice(0, 60); }
      if (r && r.busy) { st.busy++; todo.push(i); await sleep(s.wait429); continue; }
      if (r) {
        st.ok++; asked.push(i);
        let n = 0;
        for (const a of r.ac) {
          if (!a.hex || String(a.hex).startsWith("~") || typeof a.lat !== "number" || typeof a.lon !== "number") continue;
          if ((a.seen_pos ?? a.seen ?? 0) > MAX_AGE) continue;
          n++; { const x = row(a, si, r.now); RAW.push(x.slice()); put(x); }
          if (gnss.add(GS, a)) gN++;
          for (const q of jamloc.pointsOf(a, Math.floor(Date.now() / 1000))) JP.push(q);
        }
        circ[i] = n;
      }
      const left = s.gap - (Date.now() - t1); if (left > 0) await sleep(left);
    }
  }
  // OpenSky's whole-world snapshot, at most every 15 minutes (anonymous: 400 credits a day, 4 per world call)
  let oskyAt = (prev && prev.osky_at) || 0;
  async function opensky() {
    if (COMMERCIAL || Date.now() - oskyAt < OSKY_EVERY) return;
    const st = stat[OI]; st.asked++;
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(OSKY.url, { headers: { "User-Agent": clientFor(OSKY.url), Accept: "application/json" }, signal: ctl.signal });
      if (r.status === 429) { st.busy++; oskyAt = Date.now(); return; }
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json(); if (!Array.isArray(j.states)) throw new Error("no state list");
      const nowS = Date.now() / 1000;
      for (const v of j.states) { const x = oskyRow(v, OI); if (x && x[0] && nowS - x[10] <= MAX_AGE) put(x); }
      st.ok++; oskyAt = Date.now();
    } catch (e) { st.failed++; st.err = String(e.message || e).slice(0, 60); oskyAt = Date.now() - OSKY_EVERY + 5 * 60e3; }
    finally { clearTimeout(t); }
  }
  await Promise.all([opensky(), ...SRC.map((s, i) => worker(i))]);
  const unasked = Math.max(0, todo.length - next);

  // carry on aircraft from the previous file whose circle was not asked this time, until their position is CARRY old
  const heardNow = new Set(seen.keys()); // aircraft in this sweep's own replies, before any are carried on
  let carried = 0;
  const nowS = Date.now() / 1000, prevRows = new Map();
  try {
    for (const f of fs.readdirSync(path.join(PREV, "a"))) {
      let j; try { j = JSON.parse(fs.readFileSync(path.join(PREV, "a", f), "utf8")); } catch (e) { continue; }
      for (const x of j.ac || []) {
        if (Array.isArray(x) && x[0]) prevRows.set(x[0], x);
        if (!Array.isArray(x) || seen.has(x[0]) || nowS - x[10] > CARRY) continue;
        if (asked.some((i) => nm(C[i][0], C[i][1], x[5], x[6]) <= R_NM)) continue; // asked this time and not heard: gone
        seen.set(x[0], x); carried++;
      }
    }
  } catch (e) { /* no previous files */ }

  const cells = {};
  for (const a of seen.values()) {
    const k = Math.floor(a[5] / CELL) * CELL + "_" + Math.floor(a[6] / CELL) * CELL;
    (cells[k] = cells[k] || []).push(a);
  }
  const built = new Date().toISOString();
  fs.mkdirSync(path.join(OUT, "a"), { recursive: true });
  for (const f of fs.readdirSync(path.join(OUT, "a"))) fs.unlinkSync(path.join(OUT, "a", f));
  const counts = {};
  for (const [k, list] of Object.entries(cells)) {
    list.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    counts[k] = list.length;
    fs.writeFileSync(path.join(OUT, "a", k + ".json"), JSON.stringify({ schema: "osap-air-cell/1", built, cell: k, ac: list }));
  }
  // recent paths (tools/air_tracks.mjs): this sweep's position added to each aircraft's path from the previous sweep
  // AIRFIELDS: OurAirports airports.csv (public domain; the workflow downloads it once a run) for where each flight left from
  if (FIELDS_G === undefined) FIELDS_G = process.env.AIRFIELDS ? tracks.loadAirfields(process.env.AIRFIELDS) : null;
  const TP = tracks.readTracks(PREV);
  const TR = tracks.step(TP, [...seen.values()], nowS, FIELDS_G), trOut = tracks.writeTracks(OUT, TR, built);
  // aircraft gone quiet mid-flight near hot spots (tools/airdark_lib.mjs, rules airdark-v3): last sweep's aircraft that this
  // sweep asked about and did not hear; carried-on aircraft count as heard, so only circles actually asked can flag one
  let AD = null;
  try { AD = JSON.parse(fs.readFileSync(path.join(PREV, "dark-state.json"), "utf8")); } catch (e) { AD = null; }
  AD = airdark.step(AD, prevRows, seen, asked.map((i) => C[i]), TP.tr, nowS, FIELDS_G ? (la, lo, r = 2, m = 60) => tracks.airfieldNm(FIELDS_G, la, lo, r, m) : null, (i) => i < OI,
    { heard: heardNow, dep: TP.dep });
  // still transmitting? one lookup per open flag (at most airdark.CHECK_MAX a sweep), on the first source that answers
  let checked = 0;
  for (const ev of airdark.toCheck(AD, nowS)) {
    if (!/^[0-9a-f]{6}$/.test(ev.hex)) continue;
    for (let si = 0; si < SRC.length; si++) {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 15000);
      try {
        const r = await fetch(SRC[si].hex(ev.hex), { headers: { "User-Agent": clientFor(SRC[si].hex(ev.hex)), Accept: "application/json" }, signal: ctl.signal });
        if (!r.ok) continue;
        airdark.applyCheck(ev, airdark.checkReply(await r.json(), ev.hex, si, Date.now())); checked++; break;
      } catch (e) { /* next source */ } finally { clearTimeout(tm); await sleep(SRC[si].gap); }
    }
  }
  // did it choose to go quiet? tests, a PROPOSED grade and the likely area while quiet (tools/airdark_assess.mjs); owner only,
  // inside the same sealed files
  airdarkAssess.assess(AD, seen.values(), nowS, { heard: heardNow, isSweepSrc: (i) => i < OI, freshS: airdark.FRESH_S,
    fieldNm: FIELDS_G ? (la, lo, r = 2, m = 60) => tracks.airfieldNm(FIELDS_G, la, lo, r, m) : null, gnss: gnss.sum(GS.hours), level: gnss.level });
  fs.writeFileSync(path.join(OUT, "dark-state.json"), JSON.stringify(AD));
  // seven days of flags and sweep lines for owner deep dives (sealed like dark.json; locked/live-air/dark-history.json)
  let ADH = null;
  try { ADH = JSON.parse(fs.readFileSync(path.join(PREV, "dark-history.json"), "utf8")); } catch (e) { ADH = null; }
  fs.writeFileSync(path.join(OUT, "dark-history.json"), JSON.stringify(airdark.history(ADH, AD, nowS, { asked: asked.length, heard: heardNow.size })));
  // a day of military aircraft tracks in the SITREP areas (owner only, sealed; tools/trackday_lib.mjs, locked/live-air/trackday.json)
  let TD = null;
  try { TD = JSON.parse(fs.readFileSync(path.join(PREV, "trackday.json"), "utf8")); } catch (e) { TD = null; }
  // the orbit finder's latest flags (owner only; live-drones orbits.json, opened by the workflow into ORBITS) become events on
  // these tracks; without the file the tracks are built as before
  let ORB = null;
  try { ORB = process.env.ORBITS ? JSON.parse(fs.readFileSync(process.env.ORBITS, "utf8")) : null; } catch (e) { ORB = null; }
  const TDn = trackday.step(TD, [...seen.values()], nowS, ORB);
  fs.writeFileSync(path.join(OUT, "trackday.json"), JSON.stringify(TDn));
  console.log("trackday: " + Object.keys(TDn.ac).length + " aircraft, orbit finder " + (TDn.orbits.used ? TDn.orbits.flagged + " flagged now (" + TDn.orbits.rules + ")" : "not used: " + TDn.orbits.why));
  // identity tricks (tools/idtricks_lib.mjs, rules idtrick-v4, owner only, sealed as ids.json): the same address in two places in
  // this sweep, a jump no aircraft could fly since the last sweep, a call sign changed in the air; with the planted case's result
  let IDS = null;
  try { IDS = JSON.parse(fs.readFileSync(path.join(PREV, "ids.json"), "utf8")); } catch (e) { IDS = null; }
  const idLost = (IDS && IDS.lost) || {}, idNew = idtricks.airSweep(RAW, prevRows, seen, nowS, ALL.map((s) => s.name), idLost), idProof = idtricks.proof();
  const idLostNow = idtricks.lostStep(idLost, prevRows, seen, asked.map((i) => C[i]), heardNow, nowS); // for a call sign changed across a gap
  const idKept = idtricks.keep(IDS && IDS.schema === idtricks.SCHEMA ? IDS.events : [], idNew, nowS);
  fs.writeFileSync(path.join(OUT, "ids.json"), JSON.stringify({ ...idtricks.publish(idKept, built, idProof, ALL.map((s) => ({ id: s.id, name: s.name, site: s.site, licence: s.licence, nc: s.nc }))), lost: idLostNow }));
  console.log("identity tricks (" + idtricks.RULES + "): " + idNew.length + " new, " + idKept.length + " kept, " + idNew.filter((e) => e.k === "cs_change").length + " call sign changes (" + idNew.filter((e) => e.odd > 0).length + " stand out, " + idNew.filter((e) => e.mix).length + " likely receiver mix-ups), " + Object.keys(idLostNow).length + " lost remembered; planted case " + (idProof.ok ? "fired" : "DID NOT FIRE"));
  // traffic baselines (tools/thinning_lib.mjs, rules thinning-v1, owner only, sealed as thinning.json): aircraft heard in each hot
  // spot this sweep, counted only when every circle centred in it was asked; the baseline is kept per mix of answering sources
  let TF = null;
  try { TF = JSON.parse(fs.readFileSync(path.join(PREV, "thinning.json"), "utf8")); } catch (e) { TF = null; }
  const tfAsked = new Set(asked), tfSig = stat.slice(0, OI).filter((s) => s.ok > 0).map((s) => s.src).sort().join("+") || "none";
  const tfN = {};
  for (const h of heardNow) { const x = seen.get(h); const b = x ? airdark.boxOf(x[5], x[6]) : null; if (b) tfN[b] = (tfN[b] || 0) + 1; }
  const tfSamples = airdark.BOXES.map((b) => {
    const mine = C.map((c, i) => (airdark.boxOf(c[0], c[1]) === b[0] ? i : -1)).filter((i) => i >= 0);
    return { kind: "air", id: b[0], name: b[1], bbox: b.slice(2), sig: tfSig, n: tfN[b[0]] || 0, looked: mine.length > 0 && mine.every((i) => tfAsked.has(i)) };
  });
  const tfRun = thinning.step(TF && TF.state, tfSamples, Math.round(nowS)), tfProof = thinning.proof();
  fs.writeFileSync(path.join(OUT, "thinning.json"), JSON.stringify({ ...thinning.publish(tfRun.rows, tfRun.state, built, tfProof, ALL.slice(0, OI).map((s) => ({ id: s.id, name: s.name, licence: s.licence, nc: s.nc }))), state: tfRun.state }));
  console.log("traffic baselines (" + thinning.RULES + "): " + tfRun.rows.filter((r) => r.looked).length + "/" + tfRun.rows.length + " areas looked, " +
    tfRun.rows.filter((r) => r.state === "learning").length + " learning, " + tfRun.rows.filter((r) => r.state === "thinning").length + " thinning, " +
    tfRun.rows.filter((r) => r.state === "network_dip").length + " network dip; planted case " + (tfProof.ok ? "fired" : "DID NOT FIRE"));
  // GPS jammer locator (tools/jamloc_lib.mjs, rules jamloc-v1, owner only, sealed as jamloc.json + jamloc-state.json): where a
  // ground jammer could be for the aircraft reporting poor GPS in the last hour to be hit, and gone-quiet aircraft inside it
  {
    let JS = null, JO = null;
    try { JS = JSON.parse(fs.readFileSync(path.join(PREV, "jamloc-state.json"), "utf8")); } catch (e) { JS = null; }
    try { JO = JSON.parse(fs.readFileSync(path.join(PREV, "jamloc.json"), "utf8")); } catch (e) { JO = null; }
    const jNow = Math.floor(nowS), jst = jamloc.step(jamloc.readState(JS), JP, jNow), jAreas = jamloc.locate(jst.pts), jProof = jamloc.proof();
    jst.spells = jamloc.spells(jst.spells, jAreas, jNow);
    const jEv = jamloc.eventCues(jAreas, AD.events.filter((e) => e.k === "quiet" && !e.back));
    fs.writeFileSync(path.join(OUT, "jamloc-state.json"), JSON.stringify(jst));
    fs.writeFileSync(path.join(OUT, "jamloc.json"), JSON.stringify(jamloc.publish(jAreas, jst.spells, jEv, built, jProof,
      { reports: jst.pts.length, prev: !!(JO && JO.schema === jamloc.SCHEMA), sources: ALL.slice(0, OI).map((s) => s.name) })));
    console.log("GPS jammer locator (" + jamloc.RULES + "): " + jAreas.length + " areas (" + jAreas.filter((a) => a.quality === "tight").length + " tight), " +
      jst.pts.length + " reports kept, " + jEv.length + " gone-quiet inside; planted case " + (jProof.ok ? "fired" : "DID NOT FIRE"));
  }
  fs.writeFileSync(path.join(OUT, "dark.json"), JSON.stringify(airdark.publish(AD, built, ALL.slice(0, OI).map((s) => ({ id: s.id, name: s.name, site: s.site, licence: s.licence, nc: s.nc, track: s.track })))));
  const total = seen.size, ages = [...seen.values()].map((x) => nowS - x[10]).sort((a, b) => a - b);
  const index = {
    schema: "osap-air-traffic/1", built, sweep, took_s: Math.round((Date.now() - t0) / 1000), cell: CELL, f: FIELDS,
    note: "Positions aircraft broadcast (ADS-B/MLAT), passed on by volunteer receiver networks. Reported, not verified. Only aircraft broadcasting ADS-B appear, and only where receivers hear them.",
    sources: ALL.map((s) => ({ id: s.id, name: s.name, site: s.site, licence: s.licence, nc: s.nc, track: s.track })),
    status: stat, asked: asked.length, unasked, carried, total, age_p50_s: Math.round(ages[ages.length >> 1] || 0), osky_at: oskyAt, cells: counts, circ,
    // each aircraft's current flight in t/<first two hex digits>.json (tools/air_tracks.mjs)
    tracks: trOut, airfields: FIELDS_G ? FIELDS_G.count : 0,

    // emergency squawks worldwide (7500, 7600, 7700, tools/milpat_lib.mjs), airborne only, as broadcast: the page lists them
    emerg: [...seen.values()].filter((x) => EMERG[x[12]] && !(x[14] & 4) && isFinite(x[5]) && isFinite(x[6])).sort((a, b) => b[10] - a[10]).slice(0, 50), emerg_rules: MILPAT,
  };
  if (!stat.some((s) => s.ok)) { console.error("every source failed", JSON.stringify(stat)); process.exit(2); }
  fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify(index));
  // GPS interference: GNSS_FLUSH=1 (test runs) closes the hour now so a single sweep writes the files
  if (process.env.GNSS_FLUSH === "1") gClosed.push(...gnss.roll(GS, Date.now() + gnss.HOUR));
  fs.writeFileSync(path.join(OUT, "gnss-state.json"), JSON.stringify(GS));
  const gWrote = process.env.GNSS_DIR ? gnss.writeOut(process.env.GNSS_DIR, GS, gClosed, Date.now()) : [];
  const gCur = Object.values(GS.cur ? GS.cur.c : {}).reduce((t, c) => t + Object.keys(c).length, 0);
  console.log("GPS interference: " + gN + " reports counted, " + gCur + " aircraft-cells this hour, " + GS.hours.length + " hours kept" +
    (gWrote.length ? ", wrote " + gWrote.join(" ") : ""));
  console.log(built.slice(11, 16) + "Z sweep " + sweep + ": " + total + " aircraft (" + carried + " carried on) in " + Object.keys(counts).length + " cells, median age " +
    index.age_p50_s + " s, " + index.took_s + " s, " + index.asked + "/" + C.length + " circles asked, paths " + JSON.stringify(trOut) + (FIELDS_G ? "" : " (no airfield list)") + (unasked ? ", " + unasked + " left for lack of time" : "") + " | " +
    "gone quiet (" + airdark.RULES + "): " + AD.events.filter((e) => e.t === nowS).length + " new, " + AD.events.length + " kept, " + Object.keys(AD.cand).length + " watched, " + checked + " checked; " +
    stat.map((s) => s.src + " ok " + s.ok + (s.busy ? " busy " + s.busy : "") + (s.failed ? " failed " + s.failed + " (" + s.err + ")" : "")).join("; "));
}
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) main().catch((e) => { console.error(e); process.exit(1); });
