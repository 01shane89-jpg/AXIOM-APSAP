// Multi-sensor agreement (rules msscore-v2, owner 16 Dec 2026, idea 4 of the seven dark-detection additions).
//
// For every aircraft or ship the sweeps flagged as gone quiet, this lays out what each OTHER sensor OSAP already runs says about
// the same event, one line per sensor, and counts them. It never grades the event, never changes a grade and never adds anything
// to the Dark fleet register: the detector's own proposed grade stays the detector's, the owner's grade stays his.
//
// The sensors (each line is one of agree / against / clear / to_read / no_look):
//   rx     the receivers that lost it (the detector itself, shown as the base line, NOT counted): its proposed grade; a ship an
//          innocent explanation fits (dark-v2 "explained") is "against" with the reasons.
//   gps    OSAP's own GPS-interference cells at its last position and where it would be (aircraft: the airdark-assess gnss test).
//          Interference there = "against" (a receiver problem fits); measured clean = "clear"; ships: no_look (no ship test yet).
//   idt    identity tricks (idtrick-v4, live-air/ids.json, live-ais/ids.json): an event on the same address / MMSI from 24 h
//          before the silence to 24 h after it ended = "agree" (the same identity also did something odd); none = "clear".
//          msscore-v2 (2 Jan 2027): a call sign change that identity tricks marks as a likely receiver mix-up (idtrick-v4 "mix",
//          nothing else about it standing out) is a receiver's error about another aircraft, so it is set aside and said so.
//   sat    tip and cue (tipcue-v1, live-tipcue/state.json): a usable Sentinel-2 / Landsat / Sentinel-1 pass over the likely area
//          while it was dark = "to_read" (an image to look at, not an answer); passes but none usable, or none = "clear".
//   radar  radar ships (s1ships-v2, live-s1ships/s1ships.json, ships only): a radar ship with no AIS match ("dark_candidate")
//          within RADAR_NM of the likely area during the silence = "agree"; a pass there with none = "clear".
//   key    answer key (answerkey-v1, live-answerkey/answerkey.json): the vessel or aircraft is on the key of source claims =
//          "agree" (a source claim, not a fact); not on it = "clear".
// The counts: agree, against, and "looked" (sensors other than rx that are not no_look). The page writes "2 of 4 sensors that
// looked agree, 0 against": counts laid out, no likelihood words, no score that reads as a probability.
//
// Pure: no network, no clock except the now passed in. Every input may be missing; a missing input makes its sensor no_look.
// Planted case (proof): stand-in events built here must give exact counts; a second pass must give the same answer.

export const RULES = "msscore-v2", SCHEMA = "osap-msscore/1", PROOF = "osap-msscore-proof/1";
export const IDT_PAD_H = 24, RADAR_NM = 15, MAX_EVENTS = 400, SAT_STATES_DONE = ["none", "seen_not_usable"];
export const SENSORS = ["rx", "gps", "idt", "sat", "radar", "key"];
export const NAMES = { rx: "Receivers that lost it", gps: "GPS interference cells", idt: "Identity tricks", sat: "Satellite passes (tip and cue)", radar: "Radar ships (Sentinel-1)", key: "Answer key" };
const GRADES = ["High", "Moderate", "Low"];

const num = (x) => typeof x === "number" && isFinite(x);
const txt = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const sec = (iso) => { const t = Date.parse(iso); return isFinite(t) ? Math.round(t / 1000) : NaN; };
const hexOk = (s) => (/^[0-9a-f]{6}$/i.test(String(s == null ? "" : s)) ? String(s).toLowerCase() : null);
const mmsiOk = (s) => (/^\d{9}$/.test(String(s == null ? "" : s)) ? String(s) : null);
function nm(a0, o0, a1, o1) {
  const r = Math.PI / 180, x = Math.sin(((a1 - a0) * r) / 2), y = Math.sin(((o1 - o0) * r) / 2);
  return 2 * 3440.065 * Math.asin(Math.sqrt(x * x + Math.cos(a0 * r) * Math.cos(a1 * r) * y * y));
}

/** The flagged events, one per silence, keyed like tip and cue and the answer key ("air:hex@t", "sea:mmsi@t", t = last fix, s). */
export function events(air, sea) {
  const out = new Map();
  for (const e of air && Array.isArray(air.events) ? air.events : []) {
    const hex = hexOk(e && e.hex), t = Number(e && e.last_t); if (!hex || !num(t) || (e.k && e.k !== "quiet")) continue;
    const a = e.assess || {}, g = a.tests && a.tests.gnss;
    out.set("air:" + hex + "@" + t, { key: "air:" + hex + "@" + t, kind: "air", id: hex, t, t1: e.back && num(e.back.t) ? e.back.t : null,
      label: txt(e.cs || hex.toUpperCase(), 12), grade: GRADES.includes(a.grade) ? a.grade : null, la: e.lat, lo: e.lon,
      gnss: Array.isArray(g) ? [g[0], txt(g[1], 120)] : null, expl: null });
  }
  const seaOne = (e, t, t1, la, lo, expl) => {
    const mmsi = mmsiOk(e && e.mmsi); if (!mmsi || !num(t)) return;
    const k = "sea:" + mmsi + "@" + t, prev = out.get(k);
    if (prev && prev.t1 && !t1) return;
    out.set(k, { key: k, kind: "sea", id: mmsi, imo: e.imo ? String(e.imo) : "", t, t1: num(t1) ? t1 : null, label: txt(e.name || mmsi, 30),
      grade: expl ? "explained" : e.grade && GRADES.includes(e.grade.level) ? e.grade.level : null, la, lo, gnss: null,
      expl: expl ? (Array.isArray(e.why) ? e.why : []).map((w) => txt(typeof w === "string" ? w : w && (w.k || w.why || ""), 80).replace(/_/g, " ")).slice(0, 5) : null });
  };
  if (sea) {
    for (const e of Array.isArray(sea.quiet) ? sea.quiet : []) seaOne(e, sec(e.last), null, e.la, e.lo, false);
    for (const e of Array.isArray(sea.events) ? sea.events : []) if (e && e.k === "reappeared" && Array.isArray(e.from)) seaOne(e, sec(e.from[2]), Array.isArray(e.to) ? sec(e.to[2]) : null, e.from[0], e.from[1], false);
    for (const e of Array.isArray(sea.explained) ? sea.explained : []) seaOne(e, sec(e.last), null, e.la, e.lo, true);
  }
  return [...out.values()];
}

/** Everything the sensors need, indexed once a run. Any input may be null (that sensor is then no_look for every event). */
export function context(inp) {
  const I = inp || {}, cx = { have: {} };
  cx.have.idt = !!(I.idsAir || I.idsSea);
  cx.idt = new Map();
  for (const f of [I.idsAir, I.idsSea]) for (const e of f && Array.isArray(f.events) ? f.events : []) {
    if (!e || !e.id || !num(e.t)) continue; const k = e.kind + ":" + e.id; (cx.idt.get(k) || cx.idt.set(k, []).get(k)).push(e);
  }
  cx.have.sat = !!(I.tipcue && I.tipcue.cues);
  cx.cues = I.tipcue && I.tipcue.cues && typeof I.tipcue.cues === "object" ? I.tipcue.cues : {};
  cx.areas = new Map();
  for (const t of I.tipcue && Array.isArray(I.tipcue.targets) ? I.tipcue.targets : []) if (t && t.key && Array.isArray(t.pts)) cx.areas.set(t.key, t.pts);
  cx.have.radar = !!(I.s1 && Array.isArray(I.s1.passes));
  cx.passes = (I.s1 && Array.isArray(I.s1.passes) ? I.s1.passes : []).map((p) => ({ t: sec(p.t), aoi: p.aoi, tg: Array.isArray(p.targets) ? p.targets.filter((g) => g && num(g.lat) && num(g.lon)) : [] })).filter((p) => num(p.t));
  cx.have.key = !!(I.answerkey && Array.isArray(I.answerkey.entries));
  cx.keyEntries = cx.have.key ? I.answerkey.entries : [];
  cx.keyMatched = new Set((I.answerkey && Array.isArray(I.answerkey.matches) ? I.answerkey.matches : []).map((m) => m && m.key));
  return cx;
}

function near(pts, la, lo, maxNm) { for (const p of pts) if (nm(p[0], p[1], la, lo) <= maxNm) return true; return false; }
function onKey(cx, ev) {
  if (cx.keyMatched.has(ev.key)) return true;
  return cx.keyEntries.some((k) => k && k.kind === ev.kind && (ev.kind === "air" ? k.hex === ev.id : (ev.imo && k.imo === ev.imo) || (k.mmsi && k.mmsi === ev.id)));
}

/** a call sign borrowed from a near-identical address by a receiver, with nothing else odd: no evidence about this aircraft */
const mixedUp = (e) => !!(e && e.k === "cs_change" && e.mix && !(e.odd > 0));
/** The lines for one event: [{ s, v, why }]. nowS: seconds. */
export function lines(ev, cx, nowS) {
  const L = [], end = ev.t1 || nowS;
  // rx: the detector's own call (base, not counted)
  if (ev.grade === "explained") L.push({ s: "rx", v: "against", why: "the ship sweep found an innocent explanation: " + (ev.expl && ev.expl.length ? ev.expl.join("; ") : "see its pop-up") });
  else L.push({ s: "rx", v: ev.grade ? "agree" : "no_look", why: ev.grade ? "proposed grade " + ev.grade + " (the detector's own proposal)" : "not graded" });
  // gps
  if (ev.kind === "air" && ev.gnss) L.push({ s: "gps", v: ev.gnss[0] === "fail" ? "against" : ev.gnss[0] === "pass" ? "clear" : "no_look", why: ev.gnss[1] || "" });
  else L.push({ s: "gps", v: "no_look", why: ev.kind === "sea" ? "no ship GPS-interference test yet" : "no GPS-interference test on this flag" });
  // idt
  if (!cx.have.idt) L.push({ s: "idt", v: "no_look", why: "identity tricks file missing" });
  else {
    const all = (cx.idt.get(ev.kind + ":" + ev.id) || []).filter((e) => e.t >= ev.t - IDT_PAD_H * 3600 && e.t <= end + IDT_PAD_H * 3600);
    const hits = all.filter((e) => !mixedUp(e)), mix = all.length - hits.length;
    L.push(hits.length ? { s: "idt", v: "agree", why: [...new Set(hits.map((e) => e.k))].join(", ") + " on the same " + (ev.kind === "air" ? "address" : "MMSI") + " within " + IDT_PAD_H + " h" } :
      { s: "idt", v: "clear", why: "nothing odd about its identity within " + IDT_PAD_H + " h" + (mix ? " (" + mix + " call sign change" + (mix === 1 ? "" : "s") + " set aside as a likely receiver mix-up)" : "") });
  }
  // sat
  const cue = cx.cues[ev.key];
  if (!cx.have.sat || !cue || cue.state === "unread") L.push({ s: "sat", v: "no_look", why: !cx.have.sat ? "tip and cue file missing" : !cue ? "not asked yet" : "catalogs did not answer" });
  else if (cue.state === "usable") {
    const u = (cue.during || []).filter((p) => p && p.usable);
    L.push({ s: "sat", v: "to_read", why: u.length + " usable pass" + (u.length === 1 ? "" : "es") + " over the area while dark (" + [...new Set(u.map((p) => p.src))].join(", ") + "): images to look at, not an answer" });
  } else if (SAT_STATES_DONE.includes(cue.state)) L.push({ s: "sat", v: "clear", why: cue.state === "none" ? "no pass over the area while dark" : "passes, none usable (cloud or cover)" });
  else L.push({ s: "sat", v: "no_look", why: "no pass yet (" + txt(cue.state, 20) + ")" });
  // radar (ships)
  if (ev.kind !== "sea") L.push({ s: "radar", v: "no_look", why: "aircraft: no radar check" });
  else if (!cx.have.radar) L.push({ s: "radar", v: "no_look", why: "radar ships file missing" });
  else {
    const pts = cx.areas.get(ev.key) || (num(ev.la) && num(ev.lo) ? [[ev.la, ev.lo]] : []);
    const inWin = cx.passes.filter((p) => p.t >= ev.t && p.t <= end);
    const looked = inWin.filter((p) => p.tg.length && p.tg.some((g) => near(pts, g.lat, g.lon, RADAR_NM * 4)));
    const dark = looked.flatMap((p) => p.tg.filter((g) => g.status === "dark_candidate" && near(pts, g.lat, g.lon, RADAR_NM)));
    L.push(dark.length ? { s: "radar", v: "agree", why: dark.length + " radar ship" + (dark.length === 1 ? "" : "s") + " with no AIS within " + RADAR_NM + " nm of the area while it was silent" } :
      looked.length ? { s: "radar", v: "clear", why: looked.length + " radar pass" + (looked.length === 1 ? "" : "es") + " near the area, no unmatched ship in it" } :
      { s: "radar", v: "no_look", why: "no radar pass over the area while silent" });
  }
  // key
  if (!cx.have.key) L.push({ s: "key", v: "no_look", why: "answer key file missing" });
  else L.push(onKey(cx, ev) ? { s: "key", v: "agree", why: "on the answer key (a source claim, not a fact)" } : { s: "key", v: "clear", why: "not on the answer key" });
  return L;
}

export function count(L) {
  const o = L.filter((x) => x.s !== "rx");
  return { agree: o.filter((x) => x.v === "agree").length, against: o.filter((x) => x.v === "against").length, to_read: o.filter((x) => x.v === "to_read").length, looked: o.filter((x) => x.v !== "no_look").length };
}

/** One run: every event with its lines and counts, most agreeing first. */
export function score(inp, nowS) {
  const cx = context(inp), out = [];
  for (const ev of events(inp && inp.air, inp && inp.sea)) {
    const L = lines(ev, cx, nowS), c = count(L);
    out.push({ key: ev.key, kind: ev.kind, id: ev.id, imo: ev.imo || undefined, label: ev.label, t: ev.t, t1: ev.t1, grade: ev.grade, la: num(ev.la) ? ev.la : null, lo: num(ev.lo) ? ev.lo : null, lines: L, ...c });
  }
  out.sort((a, b) => b.agree - a.agree || a.against - b.against || b.t - a.t);
  return out.slice(0, MAX_EVENTS);
}

// Planted case: stand-in MMSIs 2999992xx and address a00097 (never real), times fixed.
const T0 = 1765800000;
export function plantedInputs() {
  const pts = [[26.5, 56.3], [26.6, 56.4], [26.5, 56.5]];
  return {
    air: { events: [{ k: "quiet", hex: "a00097", last_t: T0, lat: 25, lon: 55, cs: "PLNT97", assess: { grade: "Moderate", tests: { gnss: ["fail", "GPS interference graded high there"] } } }] },
    sea: {
      quiet: [{ mmsi: "299999201", name: "PLANTED A", imo: "9999993", last: new Date(T0 * 1000).toISOString(), la: 26.5, lo: 56.4, grade: { level: "High" } },
        { mmsi: "299999202", name: "PLANTED CONTROL", last: new Date(T0 * 1000).toISOString(), la: 10, lo: 10, grade: { level: "Low" } }],
      explained: [{ mmsi: "299999203", name: "PLANTED EXPLAINED", last: new Date(T0 * 1000).toISOString(), la: 30, lo: 30, why: ["port_or_anchorage"] }],
      events: [],
    },
    idsAir: { events: [{ k: "cs_change", kind: "air", id: "a00097", t: T0 + 600, odd: 0, mix: { id: "a00093", cs: "PLNT93", bits: 1, nm: 80 } }] }, // a receiver mix-up: must not agree
    idsSea: { events: [{ k: "id_change", kind: "sea", id: "299999201", t: T0 + 3600 }, { k: "id_change", kind: "sea", id: "299999202", t: T0 - 5 * 86400 }] },
    tipcue: { targets: [{ key: "sea:299999201@" + T0, pts }], cues: { ["sea:299999201@" + T0]: { state: "usable", during: [{ src: "s1", usable: true }] }, ["sea:299999202@" + T0]: { state: "none" } } },
    s1: { passes: [{ t: new Date((T0 + 7200) * 1000).toISOString(), aoi: "hormuz", targets: [{ lat: 26.55, lon: 56.45, status: "dark_candidate" }, { lat: 10.01, lon: 10.01, status: "matched" }] },
      { t: new Date((T0 + 7200) * 1000).toISOString(), aoi: "x", targets: [{ lat: 10.02, lon: 10.0, status: "matched" }] }] },
    answerkey: { entries: [{ kind: "sea", imo: "9999993", id: "ak-planted" }], matches: [] },
  };
}
export const PLANTED_WANT = {
  ["sea:299999201@" + T0]: { agree: 3, against: 0, to_read: 1, looked: 4 },
  ["sea:299999202@" + T0]: { agree: 0, against: 0, to_read: 0, looked: 4 },
  ["sea:299999203@" + T0]: { agree: 0, against: 0, to_read: 0, looked: 2 },
  ["air:a00097@" + T0]: { agree: 0, against: 1, to_read: 0, looked: 3 },
};
export function proof(nowS) {
  const n = num(nowS) ? nowS : T0 + 86400, cases = [];
  let ok = true;
  const a = score(plantedInputs(), T0 + 86400), b = score(plantedInputs(), T0 + 86400);
  for (const [k, want] of Object.entries(PLANTED_WANT)) {
    const got = a.find((x) => x.key === k), g = got ? { agree: got.agree, against: got.against, to_read: got.to_read, looked: got.looked } : null;
    const pass = !!g && Object.keys(want).every((f) => want[f] === g[f]);
    if (!pass) ok = false;
    cases.push({ key: k, want, got: g, ok: pass });
  }
  const exp = a.find((x) => x.key === "sea:299999203@" + T0);
  if (!exp || exp.lines[0].v !== "against") { ok = false; cases.push({ key: "explained base line", ok: false }); }
  if (JSON.stringify(a) !== JSON.stringify(b)) { ok = false; cases.push({ key: "second pass", ok: false }); }
  if (a[0].key !== "sea:299999201@" + T0) { ok = false; cases.push({ key: "order", ok: false }); }
  return { schema: PROOF, v: RULES, ok, at: new Date(n * 1000).toISOString(), cases };
}

export function publish(list, nowS, prf, inputs) {
  const by = (v) => list.filter((e) => e.agree >= v).length;
  return { schema: SCHEMA, rules: RULES, built: new Date(nowS * 1000).toISOString(), names: NAMES, inputs, proof: prf,
    counts: { events: list.length, agree_1: by(1), agree_2: by(2), agree_3: by(3), against: list.filter((e) => e.against).length },
    events: prf && prf.ok ? list : [],
    note: "Each line is what one sensor says about the same silence. Counts are laid out, not a probability; the detector's grade stays a proposal and only the owner grades." };
}
