// Exercise warnings as watch cues (rules exercue-v1, owner 16 Dec 2026, idea 6 of the seven dark-detection additions).
//
// Military exercises, firing practice and missile tests are announced in advance as navigational warnings (NAVAREA / HYDROPAC /
// HYDROLANT through NGA, the other coordinators OSAP reads) and airspace restrictions (FAA TFRs), all already in OSAP's public
// "Airspace and sea warnings" file (data/live/warnings-geo.json, tools/refresh_warngeo.mjs). Military aircraft and warships
// often switch their transponders off there. This turns those warnings into cues, two ways:
//   1. Watch cues: every military warning active now or in the next CUE_AHEAD_H hours, with which OSAP watched areas it touches
//      (aircraft: the gone-quiet hot spots; ships: the chokepoints) and which it does not ("not watched": a gap to know about).
//   2. Event cues: every aircraft or ship flagged as gone quiet whose last position was inside, or within PAD_NM of, a military
//      warning active at that time. A cue is context, never an explanation and never a grade: the page says "a declared military
//      activity was there then", with the warning's own text a click away.
// A warning is "military" when its text says so (MIL below); rocket launches and space debris are left out (not exercises).
// Active: inside one of its windows (WIN_PAD_H either side); else between from/issued and to (open when to is missing).
// Pure: no network; the clock is the now passed in. Planted case: stand-in warnings and events with exact expected matches.

export const RULES = "exercue-v1", SCHEMA = "osap-exercues/1", PROOF = "osap-exercues-proof/1";
export const PAD_NM = 20, WIN_PAD_H = 1, CUE_AHEAD_H = 48, MAX_CUES = 200, MAX_EVENTS = 300, TEXT_MAX = 600;
export const MIL = /EXERCIS|FIRING|GUNNERY|MISSILE|LIVE FIRE|WEAPONS|MILITARY|NAVAL OPERATIONS|AIR DEFEN[CS]E|BOMBING|TORPEDO|SUBMARINE OPERATIONS|AERIAL REFUEL/i;
const H = 3600e3;
const num = (x) => typeof x === "number" && isFinite(x);
const ms = (s) => { const t = Date.parse(String(s || "").replace(" ", "T")); return isFinite(t) ? t : NaN; };
const txt = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim().slice(0, n);
export function nm(a0, o0, a1, o1) {
  const r = Math.PI / 180, x = Math.sin(((a1 - a0) * r) / 2), y = Math.sin(((o1 - o0) * r) / 2);
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(a0 * r) * Math.cos(a1 * r) * y * y)));
}
function inRing(la, lo, ring) { // ring: [[lon, lat], ...]
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > la) !== (yj > la) && lo < ((xj - xi) * (la - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segNm(la, lo, a, b) { // distance to a short segment, flat approximation (fine within a few hundred nm)
  const k = Math.cos((la * Math.PI) / 180), ax = a[0] * k, ay = a[1], bx = b[0] * k, by = b[1], px = lo * k, py = la;
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return nm(la, lo, ay + t * dy, (ax + t * dx) / k);
}
/** Distance in nm from (la, lo) to one feature of the warnings file (0 inside an area or circle), or Infinity. */
export function distTo(f, la, lo) {
  const g = f && f.geometry, p = (f && f.properties) || {};
  if (!g) return Infinity;
  if (g.type === "Point") { const d = nm(la, lo, g.coordinates[1], g.coordinates[0]); return p.shape === "circle" && num(p.radius_m) ? Math.max(0, d - p.radius_m / 1852) : d; }
  if (g.type === "LineString") { let d = Infinity; const c = g.coordinates; for (let i = 1; i < c.length; i++) d = Math.min(d, segNm(la, lo, c[i - 1], c[i])); return d; }
  if (g.type === "Polygon" || g.type === "MultiPolygon") {
    if (p.shape === "country") return Infinity; // a whole country outline (EASA bulletin) is not an exercise area
    const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    let d = Infinity;
    for (const poly of polys) {
      const ring = poly[0]; if (!Array.isArray(ring) || ring.length < 4) continue;
      if (inRing(la, lo, ring)) return 0;
      for (let i = 1; i < ring.length; i++) d = Math.min(d, segNm(la, lo, ring[i - 1], ring[i]));
    }
    return d;
  }
  return Infinity;
}
/** Is the warning active at time t (ms)? */
export function activeAt(w, t) {
  const wins = Array.isArray(w.windows) ? w.windows.map((x) => [ms(x.from), ms(x.to)]).filter((x) => isFinite(x[0]) && isFinite(x[1])) : [];
  if (wins.length) return wins.some(([a, b]) => t >= a - WIN_PAD_H * H && t <= b + WIN_PAD_H * H);
  const a = isFinite(ms(w.from)) ? ms(w.from) : ms(w.issued), b = ms(w.to);
  return (!isFinite(a) || t >= a - WIN_PAD_H * H) && (!isFinite(b) || t <= b + WIN_PAD_H * H);
}
/** Next time the warning is active from t on (ms), or NaN. */
function nextActive(w, t) {
  if (activeAt(w, t)) return t;
  const wins = Array.isArray(w.windows) ? w.windows.map((x) => ms(x.from)).filter((x) => isFinite(x) && x > t) : [];
  if (wins.length) return Math.min(...wins);
  const a = isFinite(ms(w.from)) ? ms(w.from) : NaN;
  return isFinite(a) && a > t ? a : NaN;
}
export function military(w) { return !!w && w.kind !== "launch" && MIL.test(String(w.text || "")); }

/** The military warnings of the file, each with its features and bounding box. */
export function warnings(geo) {
  const W = geo && geo.warnings && typeof geo.warnings === "object" ? geo.warnings : {}, feats = {};
  for (const f of geo && Array.isArray(geo.features) ? geo.features : []) { const k = f && f.properties && f.properties.w; if (k && W[k]) (feats[k] = feats[k] || []).push(f); }
  const out = [];
  for (const [key, w] of Object.entries(W)) {
    if (!military(w) || !feats[key]) continue;
    const pts = [];
    for (const f of feats[key]) {
      const g = f.geometry, c = g.type === "Point" ? [g.coordinates] : g.type === "LineString" ? g.coordinates : g.type === "Polygon" ? g.coordinates[0] : g.type === "MultiPolygon" ? g.coordinates.flatMap((p) => p[0]) : [];
      for (const q of c) if (Array.isArray(q) && num(q[0]) && num(q[1])) pts.push(q);
    }
    if (!pts.length || feats[key].every((f) => f.properties && f.properties.shape === "country")) continue;
    const r = Math.max(0, ...feats[key].map((f) => (f.properties && num(f.properties.radius_m) ? f.properties.radius_m / 111120 : 0)));
    const bbox = [Math.min(...pts.map((q) => q[1])) - r, Math.min(...pts.map((q) => q[0])) - r, Math.max(...pts.map((q) => q[1])) + r, Math.max(...pts.map((q) => q[0])) + r].map((x) => Math.round(x * 1e4) / 1e4);
    out.push({ key, w, feats: feats[key], bbox });
  }
  return out;
}
const boxHit = (bb, b) => !(bb[2] < b[2] || bb[0] > b[4] || bb[3] < b[3] || bb[1] > b[5]); // bb [s,w,n,e]; b [id,name,s,w,n,e]
function brief(x) {
  const w = x.w;
  return { key: x.key, id: txt(w.id, 60), cat: w.cat === "air" ? "air" : "sea", src: txt(w.src, 10), area: txt(w.area, 40), where: txt(w.where, 120), kind: txt(w.kind, 20),
    from: w.from || null, to: w.to || null, issued: w.issued || null, windows: (w.windows || []).slice(0, 12), text: txt(w.text, TEXT_MAX), link: /^https:\/\//.test(String(w.link || "")) ? String(w.link) : null, bbox: x.bbox };
}

/** Watch cues: military warnings active now or within CUE_AHEAD_H, with the watched areas they touch. */
export function cues(list, nowMs, airBoxes, seaBoxes) {
  const out = [];
  for (const x of list) {
    const n = nextActive(x.w, nowMs);
    if (!isFinite(n) || n > nowMs + CUE_AHEAD_H * H) continue;
    const air = (airBoxes || []).filter((b) => boxHit(x.bbox, b)).map((b) => b[0]), sea = (seaBoxes || []).filter((b) => boxHit(x.bbox, b)).map((b) => b[0]);
    out.push({ ...brief(x), active_now: n === nowMs, starts: n === nowMs ? null : new Date(n).toISOString(), watched: { air, sea }, not_watched: !air.length && !sea.length });
  }
  return out.sort((a, b) => (b.active_now - a.active_now) || (a.not_watched - b.not_watched) || String(a.id).localeCompare(String(b.id))).slice(0, MAX_CUES);
}

/** Event cues: flagged events whose last position was in or near a military warning active then. events: [{key, kind, id, label, t (s), la, lo}] */
export function eventCues(list, events) {
  const out = [];
  for (const e of events) {
    if (!num(e.la) || !num(e.lo) || !num(e.t)) continue;
    const hits = [];
    for (const x of list) {
      if (!activeAt(x.w, e.t * 1000)) continue;
      const b = x.bbox, padDeg = PAD_NM / 60 / Math.max(0.2, Math.cos((e.la * Math.PI) / 180));
      if (e.la < b[0] - PAD_NM / 60 || e.la > b[2] + PAD_NM / 60 || e.lo < b[1] - padDeg || e.lo > b[3] + padDeg) continue;
      const d = Math.min(...x.feats.map((f) => distTo(f, e.la, e.lo)));
      if (d <= PAD_NM) hits.push({ key: x.key, id: txt(x.w.id, 60), nm: Math.round(d), inside: d === 0, where: txt(x.w.where, 120) });
    }
    if (hits.length) out.push({ ...e, hits: hits.sort((a, b) => a.nm - b.nm).slice(0, 5) });
  }
  return out.sort((a, b) => b.t - a.t).slice(0, MAX_EVENTS);
}

/** Flagged events from the sweeps' files, keyed like tip and cue (aircraft quiet flags, ships quiet and heard again). */
export function eventsFrom(air, sea) {
  const out = [], sec = (iso) => { const t = Date.parse(iso); return isFinite(t) ? Math.round(t / 1000) : NaN; };
  for (const e of air && Array.isArray(air.events) ? air.events : []) {
    if (!e || (e.k && e.k !== "quiet") || !/^[0-9a-f]{6}$/.test(String(e.hex || "")) || !num(e.last_t)) continue;
    out.push({ key: "air:" + e.hex + "@" + e.last_t, kind: "air", id: e.hex, label: txt(e.cs || e.hex.toUpperCase(), 12), t: e.last_t, la: e.lat, lo: e.lon });
  }
  const sea1 = (e, t, la, lo) => { if (/^\d{9}$/.test(String(e.mmsi || "")) && num(t)) out.push({ key: "sea:" + e.mmsi + "@" + t, kind: "sea", id: String(e.mmsi), imo: e.imo ? String(e.imo) : undefined, label: txt(e.name || e.mmsi, 30), t, la, lo }); };
  for (const e of sea && Array.isArray(sea.quiet) ? sea.quiet : []) sea1(e, sec(e.last), e.la, e.lo);
  for (const e of sea && Array.isArray(sea.events) ? sea.events : []) if (e && e.k === "reappeared" && Array.isArray(e.from)) sea1(e, sec(e.from[2]), e.from[0], e.from[1]);
  return out;
}

// Planted case: stand-in warnings (never real ids) and events at fixed times.
const T0 = Date.parse("2026-12-01T12:00:00Z");
export function plantedGeo() {
  const iso = (h) => new Date(T0 + h * H).toISOString().slice(0, 16) + "Z";
  return {
    warnings: {
      "p:EX1": { cat: "sea", id: "PLANTED EX1", kind: "hazard", issued: iso(-48), from: iso(-2), to: iso(10), windows: [], text: "NAVAL EXERCISE IN AREA BOUND BY", where: "PLANTED SEA" },
      "p:EX2": { cat: "sea", id: "PLANTED EX2", kind: "hazard", issued: iso(-48), windows: [{ from: iso(30), to: iso(34) }], text: "GUNNERY FIRING", where: "PLANTED SEA 2" },
      "p:LAUNCH": { cat: "sea", id: "PLANTED LAUNCH", kind: "launch", issued: iso(-48), text: "ROCKET LAUNCHING OPERATIONS", where: "x" },
      "p:CABLE": { cat: "sea", id: "PLANTED CABLE", kind: "operations", issued: iso(-48), text: "CABLE OPERATIONS", where: "x" },
      "p:CIRC": { cat: "air", id: "PLANTED TFR", kind: "security", issued: iso(-1), to: iso(5), text: "MILITARY OPERATIONS AIRSPACE", where: "x" },
    },
    features: [
      { type: "Feature", geometry: { type: "Polygon", coordinates: [[[56, 26], [57, 26], [57, 27], [56, 27], [56, 26]]] }, properties: { w: "p:EX1", shape: "area" } },
      { type: "Feature", geometry: { type: "Polygon", coordinates: [[[120, 22], [121, 22], [121, 23], [120, 23], [120, 22]]] }, properties: { w: "p:EX2", shape: "area" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [56.5, 26.5] }, properties: { w: "p:LAUNCH", shape: "point" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [56.5, 26.5] }, properties: { w: "p:CABLE", shape: "point" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [40, 35] }, properties: { w: "p:CIRC", shape: "circle", radius_m: 18520 } },
    ],
  };
}
export function proof() {
  const list = warnings(plantedGeo()), s = (h) => Math.round((T0 + h * H) / 1000);
  const ev = [
    { key: "inside", kind: "sea", id: "299999501", t: s(1), la: 26.5, lo: 56.5 },   // inside EX1 while active
    { key: "near", kind: "sea", id: "299999502", t: s(1), la: 26.5, lo: 57.25 },   // ~13 nm east of EX1
    { key: "far", kind: "sea", id: "299999503", t: s(1), la: 26.5, lo: 58.0 },     // ~54 nm off
    { key: "late", kind: "sea", id: "299999504", t: s(20), la: 26.5, lo: 56.5 },   // inside EX1 after it ended
    { key: "circle", kind: "air", id: "a00095", t: s(2), la: 35.1, lo: 40.1 },     // inside the 10 nm circle
    { key: "window", kind: "sea", id: "299999505", t: s(31), la: 22.5, lo: 120.5 }, // inside EX2's window
    { key: "outwin", kind: "sea", id: "299999506", t: s(1), la: 22.5, lo: 120.5 },  // inside EX2 outside its window
  ];
  const got = Object.fromEntries(eventCues(list, ev).map((e) => [e.key, e.hits.map((h) => h.id)]));
  const want = { inside: ["PLANTED EX1"], near: ["PLANTED EX1"], circle: ["PLANTED TFR"], window: ["PLANTED EX2"] };
  const cases = Object.entries(want).map(([k, v]) => ({ case: k, ok: JSON.stringify(got[k] || []) === JSON.stringify(v) }));
  cases.push({ case: "far, late, outside window: no cue", ok: !got.far && !got.late && !got.outwin });
  cases.push({ case: "launch and cable warnings are not military", ok: list.length === 3 });
  const c = cues(list, T0 + 1 * H, [["x", "X", 34, 39, 36, 41]], [["hz", "HZ", 24.5, 54.5, 27.5, 58.5]]);
  cases.push({ case: "watch cues: active now in watched areas, the next window ahead", ok: c.length === 3 && !c.find((x) => x.id === "PLANTED EX2").active_now && !!c.find((x) => x.id === "PLANTED EX2").starts && c.find((x) => x.id === "PLANTED EX2").not_watched && c.find((x) => x.id === "PLANTED EX1").watched.sea[0] === "hz" && c.find((x) => x.id === "PLANTED TFR").watched.air[0] === "x" });
  return { schema: PROOF, v: RULES, ok: cases.every((x) => x.ok), cases };
}

export function publish(cueList, evCues, nowMs, prf, inputs) {
  return { schema: SCHEMA, rules: RULES, built: new Date(nowMs).toISOString(), pad_nm: PAD_NM, ahead_h: CUE_AHEAD_H, inputs, proof: prf,
    cues: cueList, events: prf && prf.ok ? evCues : [],
    counts: { cues: cueList.length, active_now: cueList.filter((c) => c.active_now).length, not_watched: cueList.filter((c) => c.not_watched).length, events: evCues.length },
    note: "A declared military activity near where an aircraft or ship went quiet is context, not an explanation and not a finding. Warning shapes are read from the warning text and can be wrong: the text is given." };
}
