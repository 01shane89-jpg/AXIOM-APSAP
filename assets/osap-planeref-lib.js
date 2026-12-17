/* AXIOM OSAP · Rainbow reference database: the lookup (rules "planeref-v1"). OWNER ONLY: a locked asset (tools/locked.mjs
   "planeref"), served to no one else.
   What the database is: each row is one aircraft found in a Sentinel-2 pass by the rainbow detector (assets/osap-planes-lib.js)
   that was also broadcasting its position (ADS-B) at that moment, with the detector's measurements (brightness of each of the
   four pictures, size of each image, background, apparent speed, the pass's sun and viewing angles) beside what the aircraft
   said about itself (ICAO type, operator class, altitude, ground speed). Rows come from the calibration bench (sealed seed file
   data/locked/planeref-seed.json) and from "Check this pass" (the owner adds matched finds; netlify/functions/osap-planeref.mjs).
   What the lookup does: for a find nobody's broadcast explains, likely() compares its brightness, apparent speed and number of
   pictures with every row and returns the share of the nearest rows in each aircraft class, with how many rows that rests on.
   It is a PROPOSAL from look-alikes, never an identification: grey paint reads about half as bright as white, so a grey aircraft
   looks a class smaller; a person decides. Held-out accuracy is in docs/S2PLANES_CALIBRATION.md.
   API (window.OSAP_PLANEREF_LIB, or require()): RULES, klass(type), dims(type), size(m), likely(q, rows, {k}), row(find, pass, ac) */
(function (root) {
  "use strict";
  var RULES = "planeref-v1";
  // ICAO type -> [length m, span m], public manufacturer figures rounded (enough to put an aircraft in a size class)
  var D = {
    A388: [73, 80], B748: [76, 68], B744: [71, 64], B742: [71, 60], B77W: [74, 65], B773: [74, 61], B772: [64, 61], B77L: [64, 65], B779: [77, 72],
    A35K: [74, 65], A359: [67, 65], A346: [75, 64], A343: [64, 60], A333: [64, 60], A332: [59, 60], A339: [64, 64], A338: [59, 64], MD11: [61, 52],
    B789: [63, 60], B78X: [68, 60], B788: [57, 60], B763: [55, 48], B762: [49, 48], B764: [61, 52], B752: [47, 38], B753: [54, 38], A306: [54, 45], A30B: [54, 45], A310: [47, 44],
    A21N: [45, 36], A321: [45, 34], A320: [38, 34], A20N: [38, 36], A319: [34, 34], A19N: [34, 36], A318: [31, 34], BCS3: [38, 35], BCS1: [35, 35], C919: [39, 36],
    B738: [40, 36], B739: [42, 36], B737: [34, 36], B38M: [40, 36], B39M: [42, 36], B37M: [36, 36], B3XM: [44, 36], B734: [36, 29], B733: [33, 29], B712: [37, 28],
    E190: [36, 29], E195: [39, 29], E290: [36, 34], E295: [42, 35], E75L: [32, 26], E75S: [32, 26], E170: [30, 26], CRJ9: [36, 25], CRJX: [39, 25], CRJ7: [33, 23], CRJ2: [27, 21], E145: [30, 20], E135: [26, 20],
    AT76: [27, 27], AT75: [27, 27], AT72: [27, 27], AT45: [23, 25], DH8D: [33, 28], DH8C: [26, 27], D328: [21, 21], SF34: [20, 21], AJ27: [33, 27],
    GLF6: [30, 30], GL7T: [34, 32], GLEX: [30, 29], GL5T: [30, 29], GLF5: [30, 29], GLF4: [27, 24], G280: [20, 19], GALX: [19, 17], F2TH: [20, 19], F900: [20, 19], FA7X: [23, 26], FA8X: [25, 26], FA50: [19, 19],
    CL60: [21, 19], CL35: [21, 21], CL30: [21, 19], C68A: [19, 22], C700: [22, 22], C750: [22, 20], C680: [20, 19], C56X: [16, 17], C560: [15, 17], C550: [15, 16], C25A: [14, 15], C25B: [16, 16], C25C: [16, 16], C525: [13, 14], C501: [13, 14],
    E55P: [16, 16], E550: [20, 20], E545: [18, 20], E50P: [13, 12], E35L: [26, 21], LJ45: [18, 15], LJ60: [18, 13], LJ31: [15, 14], H25B: [16, 16], HDJT: [13, 12], PC24: [17, 17], SF50: [9, 12], EA50: [10, 12], BE40: [15, 13], ASTR: [17, 16], WW24: [16, 14],
    PC12: [14, 16], TBM7: [11, 13], TBM9: [11, 13], BE20: [13, 17], BE30: [13, 17], B350: [14, 18], BE9L: [11, 15], C208: [12, 16], DHC6: [16, 20], MU2: [12, 12], P46T: [9, 13], PA46: [9, 13], PIAT: [14, 14],
    C172: [8, 11], C182: [9, 11], C72R: [8, 11], P28A: [7, 11], P28R: [8, 11], P32R: [9, 11], PA23: [9, 11], SR22: [8, 12], SR20: [8, 12], DA40: [8, 12], DA42: [9, 14], BE36: [8, 10], BE35: [8, 10], BE58: [9, 12], C150: [7, 10], C152: [7, 10], M20P: [8, 11], RV10: [8, 10], LNP4: [9, 13], SLG4: [8, 13],
    C17: [53, 52], C5M: [75, 68], KC10: [55, 50], C30J: [34, 40], C130: [30, 40], K35R: [41, 40], KC46: [50, 48], E3TF: [47, 44], E3CF: [47, 44], E6: [47, 45], E8: [47, 45], P8: [40, 38], P3: [36, 30], R135: [41, 40], B52: [49, 56], B1: [45, 42], C12: [13, 17], C40: [33, 36], C32: [47, 38], V22: [17, 14],
    C2: [17, 25], E2: [18, 25], MQ9: [11, 20], RQ4: [15, 40], U2: [19, 31], CN35: [21, 26], C295: [24, 26],
    F16: [15, 10], F15: [19, 13], F18: [17, 12], F18S: [18, 13], F35: [16, 11], F22: [19, 14], A10: [16, 18], F5: [14, 8], T38: [14, 8], TEX2: [10, 10], HAWK: [12, 10], PC9: [10, 10],
    Y8: [34, 38], Y9: [36, 38], KJ50: [36, 38], H6: [35, 33], Y20: [47, 50], J10: [17, 10], J11: [22, 15], J16: [22, 15], SU30: [22, 15], J20: [21, 13], WZ7: [14, 25]
  };
  var FIGHTER = { F16: 1, F15: 1, F18: 1, F18S: 1, F35: 1, F22: 1, A10: 1, F5: 1, T38: 1, J10: 1, J11: 1, J16: 1, SU30: 1, J20: 1, HAWK: 1, TEX2: 1, PC9: 1 };
  var MIL = { C17: 1, C5M: 1, KC10: 1, C30J: 1, C130: 1, K35R: 1, KC46: 1, E3TF: 1, E3CF: 1, E6: 1, E8: 1, P8: 1, P3: 1, R135: 1, B52: 1, B1: 1, C40: 1, C32: 1, CN35: 1, C295: 1, Y8: 1, Y9: 1, KJ50: 1, H6: 1, Y20: 1, V22: 1, C12: 1, C2: 1, E2: 1, MQ9: 1, RQ4: 1, U2: 1, WZ7: 1 };
  var REGIONAL = { CRJX: 1, CRJ9: 1, E195: 1, E190: 1, E290: 1, E295: 1, BCS1: 1 };
  var HELI = /^(EC|H6|H47|H64|A1[0-9]|AS|B06|B4[0-9]|B212|R44|R22|S92|UH|AH|EH|H500|CH|MH|A169|A139)/;
  var CLASSES = ["widebody", "narrowbody", "regional", "bizjet", "turboprop/small", "light", "military large", "military medium", "fighter/trainer"];
  function dims(t) { return D[t] || null; }
  function klass(t) {
    t = String(t || "").toUpperCase();
    if (!t) return "unknown";
    if (!D[t] && HELI.test(t)) return "helicopter";
    if (FIGHTER[t]) return "fighter/trainer";
    var d = D[t]; if (!d) return "unknown";
    var a = d[0] * d[1];
    if (MIL[t]) return a > 600 ? "military large" : "military medium";
    if (REGIONAL[t]) return "regional";
    return a >= 2500 ? "widebody" : a >= 1000 ? "narrowbody" : a >= 500 ? "regional" : a >= 200 ? "bizjet" : a >= 100 ? "turboprop/small" : "light";
  }
  /* the size reading: mean of the blue, green and red summed excess (near-infrared left out: grey aircraft vanish in it) */
  function size(m) { if (!m || !m.sum) return null; var s = m.sum; return (s[0] + s[2] + s[3]) / 3; }
  function feat(q) { var sz = size(q.m); return sz == null || !(q.app >= 0) ? null : [Math.log(Math.max(sz, 0.02)), q.app / 100 * 0.35, q.bands === 3 ? 1 : 0]; }
  /* q: { m: {sum,...}, app: apparent speed m/s, bands: 3|4 }. rows: reference rows (planeref-v1). Returns the share of the k
     nearest look-alikes (distance-weighted) in each class, the types among them, and the rows it rests on. */
  function likely(q, rows, o) {
    o = o || {}; var k = o.k || 11, a = feat(q);
    if (!a) return { rules: RULES, n: 0, classes: [], types: [], near: [], note: "This find has no measurements (it was searched with older rules)." };
    var Dd = [];
    (rows || []).forEach(function (r) {
      if (!r || r.aside || !r.ac) return; var c = klass(r.ac.type); if (c === "unknown" || c === "helicopter") return;
      var b = feat({ m: r.m, app: r.m && r.m.app, bands: r.m && r.m.bands }); if (!b) return;
      Dd.push([Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + 0.5 * (a[2] - b[2]) * (a[2] - b[2])), r, c]);
    });
    Dd.sort(function (x, y) { return x[0] - y[0]; });
    var top = Dd.slice(0, k), C = {}, T = {}, tot = 0;
    top.forEach(function (x) { var w = 1 / (x[0] + 0.15); C[x[2]] = (C[x[2]] || 0) + w; T[x[1].ac.type] = (T[x[1].ac.type] || 0) + w; tot += w; });
    function list(M) { return Object.keys(M).map(function (c) { return { cls: c, p: Math.round(M[c] / tot * 100) / 100 }; }).sort(function (x, y) { return y.p - x.p; }); }
    return { rules: RULES, n: Dd.length, k: top.length, classes: tot ? list(C) : [], types: tot ? list(T).slice(0, 5).map(function (x) { return { type: x.cls, p: x.p }; }) : [],
      near: top.slice(0, 5).map(function (x) { return x[1].id; }),
      note: "Look-alikes, not an identification: grey paint reads about half as bright as white, so a grey aircraft looks a class smaller." };
  }
  /* A reference row from a find, its pass and the broadcast it was matched to (for "Check this pass"). Only listed fields. */
  function row(f, pass, ac) {
    var m = f && f.f && f.f.m; if (!m || !ac) return null;
    return { v: RULES, by: "panel", sensor: String(pass && pass.sensor || ""), item: String(pass && pass.id || ""), t: String(pass && pass.t || ""), lat: Math.round(f.lat * 1000) / 1000, lon: Math.round(f.lon * 1000) / 1000,
      rules: String(f.rules || ""), m: { pv: m.pv, sum: m.sum, area: m.area, bg: m.bg, rms: f.f.rms, bands: f.f.bands === 3 ? 3 : 4, app: f.ro ? f.ro.app : null, contrail: f.f.contrail || 0 },
      ac: { hex: ac.hex || ac.id || "", call: ac.call || "", type: ac.type || "", mil: ac.mil ? 1 : 0, alt: ac.alt, gs: ac.gs, trk: ac.trk }, fit: { posErr: ac.posErr, vErr: ac.vErr, grade: ac.grade || "" } };
  }
  var API = { RULES: RULES, CLASSES: CLASSES, dims: dims, klass: klass, size: size, likely: likely, row: row };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.OSAP_PLANEREF_LIB = API;
})(typeof self !== "undefined" ? self : this);
