/* History and patterns for one possible radar emitter (hist-v1, Shane 14 Dec 2026: "I want to be able to review historics and
   look for patterns regarding a detected signal"). LOCKED like the rest of the radar work (tools/locked.mjs entry rfi): the edge
   function serves this file only to the owner and named radar grants, and its data, rfi-hist.json on the live-rfi branch, is
   sealed for the owner key.
   - Data: tools/rfi_lib.mjs history(): every Sentinel-1 pass that listened at the site's strongest 0.1-degree cell in the 90-day
     window, flagged or not, with the orbit it came on. Read only when the panel is first opened, so the map's own file stays small.
   - The panel (opened from the emitter pop-up's "History and patterns" button) lays those passes out: one row per orbit across the
     days, on and off spells, by weekday, by orbit and time of day, by satellite, and other emitters active nearby (same days).
   - Pattern checks are shuffle tests on the site's own passes: how often the same flags, dealt out again at random, come out as
     uneven as the real ones. The weekday check shuffles inside each orbit, so an orbit that hears the site better cannot pass for
     a weekday habit. Small counts are said to be small. Nothing here says what the transmitter is, who runs it, or why it is on.
   - Sentinel-1 is sun-synchronous: each orbit crosses a place at the same clock time every pass (about dawn going one way, dusk the
     other), so "time of day" can only mean which of those passes heard it, never when a transmitter switched on.
   - War zones (tools/rfi_warzone.mjs): those sites carry the history of their 30-days-late picture only, and say so.
   - The window is the 90 days the site was found in, from the day it starts in (91 days at most, one bar per day).
   The panel marks itself data-osap-locked, so QA screenshots leave it out (assets/osap-tier.js) and the public guide never names it. */
(function () {
  "use strict";
  var W = window, D = document, URL_H = "locked/live-rfi/rfi-hist.json", NEAR_KM = 150, LBAND_KM = 50, SHUF = 2000;
  var HIST = null, HERR = "", busy = null, cur = null, panel = null, lastFocus = null;
  var WD = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function dayMs(iso) { return Date.parse(String(iso).slice(0, 10) + "T00:00:00Z"); }
  function fmt(ms) { var d = new Date(ms); return d.getUTCDate() + " " + MON[d.getUTCMonth()]; }
  function km(a, b, c, d) { var r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2), y = Math.sin(((d - b) * r) / 2), h = x * x + Math.cos(a * r) * Math.cos(c * r) * y * y; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); }
  function pos(s) { return s && s.fix && isFinite(s.fix.la) && isFinite(s.fix.lo) ? s.fix : s; }
  function rfi() { return W.OSAP_RFI && W.OSAP_RFI.data ? W.OSAP_RFI.data() : null; }
  function site(id) { var d = rfi(); return ((d && d.sites) || []).filter(function (x) { return x.id === id; })[0] || null; }
  function pct(a, b) { return b ? Math.round((100 * a) / b) + "%" : "-"; }

  /* rfi-hist.json entry -> { d0 (ms), g: [{ sat, dir, rel, utc, i }], looks: [{ i (day in window), t (ms, day start), g, h }] } */
  function decode(h) {
    if (!h || typeof h.l !== "string" || !Array.isArray(h.g) || !/^\d{4}-\d\d-\d\d$/.test(h.d || "")) return null;
    var d0 = dayMs(h.d), g = h.g.map(function (x, i) { return { sat: String(x[0] || ""), dir: x[1] === "D" ? "D" : "A", rel: +x[2] || 0, utc: /^\d\d:\d\d$/.test(x[3] || "") ? x[3] : "", i: i }; }), looks = [];
    for (var k = 0; k + 3 <= h.l.length; k += 3) {
      var i = parseInt(h.l.substr(k, 2), 36), c = h.l.charCodeAt(k + 2), hit = c >= 65 && c <= 90, gi = c - (hit ? 65 : 97);
      if (!isFinite(i) || gi < 0 || gi >= g.length) continue;
      looks.push({ i: i, t: d0 + i * 864e5, g: gi, h: hit });
    }
    return { d0: d0, g: g, looks: looks };
  }
  function load() {
    if (HIST) return Promise.resolve(HIST);
    if (busy) return busy;
    busy = fetch(URL_H, { cache: "no-cache" }).then(function (r) {
      if (r.status === 404) throw new Error("not built yet: the next 3-hourly radar run writes it");
      if (!r.ok) throw new Error("could not be read (" + r.status + ")");
      return r.json();
    }).then(function (j) {
      if (!j || j.schema !== "osap-rfi-hist/1" || !j.sites) throw new Error("is not in the expected form");
      HIST = j; HERR = ""; return j;
    }).catch(function (e) { HERR = String((e && e.message) || e); throw e; }).then(function (j) { busy = null; return j; }, function (e) { busy = null; throw e; });
    return busy;
  }

  /* ---------- the measures ---------- */
  /* local sun time from the UTC clock time and the longitude (15 degrees an hour): what "dawn" or "dusk" means there */
  function sunTime(utc, lo) {
    if (!utc || !isFinite(lo)) return "";
    var m = +utc.slice(0, 2) * 60 + +utc.slice(3, 5) + Math.round((lo / 15) * 60);
    m = ((m % 1440) + 1440) % 1440;
    return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  }
  function part(sun) { if (!sun) return ""; var h = +sun.slice(0, 2); return h >= 3 && h < 11 ? "morning pass" : h >= 15 && h < 23 ? "evening pass" : "night pass"; }
  /* runs of flagged / quiet passes, all orbits in time order (same-day passes count one by one), newest first */
  function spells(looks) {
    var out = [], r = null;
    looks.forEach(function (l) {
      if (!r || r.h !== l.h) { r = { h: l.h, n: 0, from: l.t, to: l.t }; out.push(r); }
      r.n++; r.to = l.t;
    });
    return out.reverse();
  }
  /* the spread of hits over categories: sum of (hits - expected)^2 / expected-variance, the classic chi-square form */
  function spread(looks, key, n) {
    var hh = new Array(n).fill(0), oo = new Array(n).fill(0), H = 0;
    looks.forEach(function (l) { var k = key(l); oo[k]++; if (l.h) { hh[k]++; H++; } });
    var p = looks.length ? H / looks.length : 0, x = 0;
    if (p <= 0 || p >= 1) return 0;
    for (var i = 0; i < n; i++) if (oo[i]) { var e = oo[i] * p; x += ((hh[i] - e) * (hh[i] - e)) / (e * (1 - p)); }
    return x;
  }
  /* seeded, so a panel opened twice says the same */
  function rng(seed) { var s = seed >>> 0 || 1; return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  /* how often SHUF random re-deals of the same flags are at least as uneven over key(); strata: shuffle only inside each stratum */
  function shuffleP(looks, key, n, strata) {
    var obs = spread(looks, key, n);
    if (!(obs > 0)) return null;
    var groups = {}, R = rng(looks.length * 7919 + n), ge = 0;
    looks.forEach(function (l, i) { var s = strata ? strata(l) : 0; (groups[s] = groups[s] || []).push(i); });
    var hits = looks.map(function (l) { return l.h; }), fake = looks.map(function (l) { return { i: l.i, t: l.t, g: l.g, h: l.h }; });
    for (var k = 0; k < SHUF; k++) {
      Object.keys(groups).forEach(function (s) {
        var ix = groups[s], hv = ix.map(function (i) { return hits[i]; });
        for (var j = hv.length - 1; j > 0; j--) { var q = Math.floor(R() * (j + 1)), t = hv[j]; hv[j] = hv[q]; hv[q] = t; }
        ix.forEach(function (i, j) { fake[i].h = hv[j]; });
      });
      if (spread(fake, key, n) >= obs - 1e-9) ge++;
    }
    return (ge + 1) / (SHUF + 1);
  }
  function weekday(l) { return (new Date(l.t).getUTCDay() + 6) % 7; }
  function pWords(p, smallest) {
    if (p === null) return "No check: every pass here was flagged, or none was.";
    var share = Math.max(1, Math.round(p * 100));
    var t = p < 0.01 ? "Very unlikely by chance: shuffled at random, the same flags came out this uneven in under 1 in 100 tries." :
      p < 0.05 ? "Unlikely by chance: shuffled at random, the same flags came out this uneven in about " + share + " in 100 tries." :
      "Within what chance gives: shuffled at random, the same flags came out this uneven in about " + share + " in 100 tries.";
    return t + (smallest < 4 ? " Some rows have fewer than 4 passes, so read it loosely." : "");
  }
  /* everything the panel shows, as numbers (tests read this too) */
  function measure(s, h) {
    var lo = pos(s).lo, looks = h.looks, n = looks.length, hits = looks.filter(function (l) { return l.h; }).length;
    var wd = WD.map(function (name, i) { var L = looks.filter(function (l) { return weekday(l) === i; }); return { name: name, looks: L.length, hits: L.filter(function (l) { return l.h; }).length }; });
    var orb = h.g.map(function (g) {
      var L = looks.filter(function (l) { return l.g === g.i; }), sun = sunTime(g.utc, lo);
      return { sat: g.sat, dir: g.dir, rel: g.rel, utc: g.utc, sun: sun, part: part(sun), looks: L.length, hits: L.filter(function (l) { return l.h; }).length };
    });
    var sats = {};
    orb.forEach(function (o) { var x = sats[o.sat] = sats[o.sat] || { sat: o.sat, looks: 0, hits: 0 }; x.looks += o.looks; x.hits += o.hits; });
    var parts = {};
    orb.forEach(function (o) { var k = o.part || "unknown"; var x = parts[k] = parts[k] || { part: k, looks: 0, hits: 0 }; x.looks += o.looks; x.hits += o.hits; });
    var sp = spells(looks), on = sp.filter(function (r) { return r.h; }), off = sp.filter(function (r) { return !r.h; });
    var longest = function (a) { return a.slice().sort(function (x, y) { return y.n - x.n || y.to - x.to; })[0] || null; };
    var minOf = function (a) { var m = Infinity; a.forEach(function (x) { if (x.looks) m = Math.min(m, x.looks); }); return m; };
    return {
      id: s.id, looks: n, hits: hits, from: n ? looks[0].t : null, to: n ? looks[n - 1].t : null,
      weekday: wd, pWeekday: n >= 8 ? shuffleP(looks, weekday, 7, function (l) { return l.g; }) : null, weekdayMin: minOf(wd),
      orbits: orb, pOrbit: n >= 8 && orb.length > 1 ? shuffleP(looks, function (l) { return l.g; }, orb.length) : null, orbitMin: minOf(orb),
      sats: Object.keys(sats).sort().map(function (k) { return sats[k]; }),
      parts: Object.keys(parts).sort().map(function (k) { return parts[k]; }),
      spells: sp, now: sp[0] || null, longestOn: longest(on), longestOff: longest(off),
    };
  }
  /* other C-band emitters within NEAR_KM flagged on the same days, and L-band (NISAR) sites within LBAND_KM */
  function nearby(s, h) {
    var d = rfi(), p = pos(s), out = [], myDays = {};
    h.looks.forEach(function (l) { if (l.h) myDays[l.t] = 1; });
    ((d && d.sites) || []).forEach(function (o) {
      if (o.id === s.id) return;
      var q = pos(o), k = km(p.la, p.lo, q.la, q.lo);
      if (!(k <= NEAR_KM)) return;
      var oh = HIST && HIST.sites && decode(HIST.sites[o.id]), both = 0, theirs = 0;
      if (oh) oh.looks.forEach(function (l) { if (l.h) { theirs++; if (myDays[l.t]) { both++; myDays[l.t] = 2; } } });
      out.push({ id: o.id, km: Math.round(k), hits: o.hits, looks: o.looks, same: oh ? both : null, wz: !!o.wz });
    });
    Object.keys(myDays).forEach(function (t) { if (myDays[t] === 2) myDays[t] = 1; });
    out.sort(function (a, b) { return (b.same || 0) - (a.same || 0) || a.km - b.km; });
    var lb = [];
    var nd = W.OSAP_RFI && W.OSAP_RFI.lband ? W.OSAP_RFI.lband() : null;
    ((nd && nd.sites) || []).forEach(function (o) {
      if (!isFinite(o.la) || !isFinite(o.lo)) return;
      var k = km(p.la, p.lo, o.la, o.lo);
      if (k <= LBAND_KM) lb.push({ id: o.id, km: Math.round(k), hits: o.hits, looks: o.looks, days: o.days, g: o.g });
    });
    lb.sort(function (a, b) { return a.km - b.km; });
    return { c: out.slice(0, 8), more: Math.max(0, out.length - 8), l: lb.slice(0, 5) };
  }

  /* ---------- the panel ---------- */
  function orbName(o) { return o.sat + " " + (o.dir === "D" ? "falling" : "rising") + ", orbit " + o.rel; }
  /* one row per orbit, one column per day of the window: filled = flagged, ring = listened and heard nothing */
  function matrix(s, h) {
    var days = Math.max(90, h.looks.reduce(function (a, l) { return Math.max(a, l.i + 1); }, 0)), rows = h.g.length, rowH = 16, end = h.d0 + (days - 1) * 864e5, cells = "";
    for (var i = 0; i < days; i += 7) cells += '<rect x="' + i + '" y="0" width="7" height="' + rows * rowH + '" fill="' + ((i / 7) % 2 ? "#eef1f4" : "#fff") + '"/>';
    for (var r = 1; r < rows; r++) cells += '<rect x="0" y="' + (r * rowH - 0.5) + '" width="' + days + '" height="1" fill="#dfe4e8"/>';
    h.looks.forEach(function (l) {
      var y = l.g * rowH;
      cells += l.h ? '<rect x="' + (l.i + 0.1) + '" y="' + (y + 2) + '" width="0.8" height="' + (rowH - 4) + '" fill="#7b1fa2"><title>' + esc(fmt(l.t) + ": flagged") + "</title></rect>" :
        '<rect x="' + (l.i + 0.1) + '" y="' + (y + rowH - 6) + '" width="0.8" height="4" fill="#78909c"><title>' + esc(fmt(l.t) + ": heard nothing") + "</title></rect>";
    });
    var labels = h.g.map(function (g, i) { return '<div class="rhh-lab" style="top:' + i * rowH + 'px">' + esc(orbName({ sat: g.sat, dir: g.dir, rel: g.rel })) + "</div>"; }).join("");
    return '<div class="rhh-mx"><div class="rhh-labs" style="height:' + rows * rowH + 'px">' + labels + "</div>" +
      '<svg viewBox="0 0 ' + days + " " + rows * rowH + '" preserveAspectRatio="none" style="height:' + rows * rowH + 'px" role="img" aria-label="' + esc("Every pass by orbit and day, " + fmt(h.d0) + " to " + fmt(end)) + '">' + cells + "</svg></div>" +
      '<p class="rhh-axis"><span>' + esc(fmt(h.d0)) + "</span><span>weeks shaded</span><span>" + esc(fmt(end)) + "</span></p>";
  }
  function bars(rows, label) {
    return '<table class="rhh-t"><tbody>' + rows.map(function (r) {
      var share = r.looks ? r.hits / r.looks : 0;
      return "<tr><th>" + esc(label(r)) + '</th><td class="rhh-n">' + esc(r.hits) + " of " + esc(r.looks) + '</td><td class="rhh-b"><span style="width:' + Math.round(share * 100) + '%"></span></td><td class="rhh-n">' + esc(pct(r.hits, r.looks)) + "</td></tr>";
    }).join("") + "</tbody></table>";
  }
  function spellText(r, bare) { return (bare ? "" : (r.h ? "On" : "Off") + ", ") + fmt(r.from) + (r.to !== r.from ? " to " + fmt(r.to) : "") + ": " + r.n + (r.n === 1 ? " pass " : " passes in a row ") + (r.h ? "flagged" : "heard nothing"); }
  function body(s, h) {
    var m = measure(s, h), nb = nearby(s, h), wz = s.wz;
    var nowTxt = m.now ? (m.now.h ? "<b>On</b> at the latest passes: " : "<b>Off</b> at the latest passes: ") + esc(m.now.n) + (m.now.n === 1 ? " pass" : " in a row") + " since " + esc(fmt(m.now.from)) + "." : "";
    var html = '<p class="rhh-p">' + (wz ? "<b>Inside an active war zone</b>: this is the history of the picture of " + esc(String(wz.asOf || "").slice(0, 10)) + ", " + esc(wz.delay || 30) + " days late, as everywhere in a zone. " : "") +
      "<b>" + esc(m.hits) + " of " + esc(m.looks) + "</b> passes that listened here were flagged" + (m.from ? ", " + esc(fmt(m.from)) + " to " + esc(fmt(m.to)) : "") + ". " + nowTxt + "</p>" +
      "<h3>Every pass, by orbit and day</h3>" + matrix(s, h) +
      '<p class="rhh-s">Tall bar: flagged. Short grey bar: the pass listened and heard nothing. Blank: that orbit did not pass that day (each comes back every 12 days).</p>' +
      "<h3>On and off spells</h3>" +
      '<p class="rhh-p">' + (m.longestOn ? "Longest on: " + esc(spellText(m.longestOn, 1)) + ". " : "") + (m.longestOff ? "Longest off: " + esc(spellText(m.longestOff, 1)) + "." : "") + "</p>" +
      '<ul class="rhh-l">' + m.spells.slice(0, 8).map(function (r) { return '<li class="' + (r.h ? "on" : "off") + '">' + esc(spellText(r)) + "</li>"; }).join("") + "</ul>" +
      (m.spells.length > 8 ? '<p class="rhh-s">Newest 8 of ' + esc(m.spells.length) + " spells. A spell counts passes, not days: on a day two orbits pass, both count.</p>" : "") +
      "<h3>By weekday</h3>" + bars(m.weekday, function (r) { return r.name; }) +
      '<p class="rhh-s">' + esc(pWords(m.pWeekday, m.weekdayMin)) + " Shuffled inside each orbit, so an orbit that hears this place better cannot pass for a weekday habit. Days are UTC.</p>" +
      "<h3>By orbit and time of day</h3>" +
      '<table class="rhh-t"><tbody>' + m.orbits.map(function (o) {
        return "<tr><th>" + esc(orbName(o)) + '<span class="rhh-s">' + (o.utc ? esc(o.utc) + " UTC, about " + esc(o.sun) + " local sun time (" + esc(o.part) + ")" : "time not kept") + '</span></th><td class="rhh-n">' + esc(o.hits) + " of " + esc(o.looks) + '</td><td class="rhh-b"><span style="width:' + Math.round((o.looks ? o.hits / o.looks : 0) * 100) + '%"></span></td><td class="rhh-n">' + esc(pct(o.hits, o.looks)) + "</td></tr>";
      }).join("") + "</tbody></table>" +
      '<p class="rhh-s">' + esc(m.orbits.length > 1 ? pWords(m.pOrbit, m.orbitMin) : "One orbit only: nothing to compare.") + " Sentinel-1 crosses a place at the same clock time on every pass of an orbit (about dawn one way, dusk the other), so time of day here means which passes heard it, not when a transmitter switched on. An orbit can hear a place better or worse because of the look angle, not only because the transmitter was off.</p>" +
      (m.parts.length > 1 ? bars(m.parts, function (r) { return r.part === "unknown" ? "time not kept" : r.part.charAt(0).toUpperCase() + r.part.slice(1) + "es"; }) : "") +
      "<h3>By satellite</h3>" + bars(m.sats, function (r) { return r.sat; }) +
      "<h3>Activity nearby</h3>" +
      (nb.c.length ? '<table class="rhh-t rhh-nb"><tbody>' + nb.c.map(function (o) {
        return '<tr><th><button type="button" data-rfihist="' + esc(o.id) + '">C band, ' + esc(o.km) + " km</button>" + (o.wz ? ' <span class="rhh-s">war zone, 30 days late</span>' : "") + '</th><td class="rhh-n">' + esc(o.hits) + " of " + esc(o.looks) + "</td><td>" + (o.same === null ? "" : esc(o.same) + " same " + (o.same === 1 ? "day" : "days") + " flagged") + "</td></tr>";
      }).join("") + "</tbody></table>" + (nb.more ? '<p class="rhh-s">And ' + esc(nb.more) + " more within " + NEAR_KM + " km.</p>" : "") :
        '<p class="rhh-p">No other C-band emitter within ' + NEAR_KM + " km.</p>") +
      (nb.l.length ? '<p class="rhh-p"><b>L band (NISAR)</b> within ' + LBAND_KM + " km: " + nb.l.map(function (o) { return esc(o.km) + " km, " + esc(o.hits) + " of " + esc(o.looks) + " passes on " + esc(o.days) + " days" + (o.g === 1 ? " (stronger)" : ""); }).join("; ") + ". A different band, so most likely a different transmitter at the same place.</p>" : "") +
      '<p class="rhh-s">Same days flagged: days both were flagged by any pass. Neighbours under about 70 km apart often share passes, so shared days there partly mean the same pass heard both; farther apart, many shared days hint the two switch on together. Tap one to open its history.</p>' +
      '<p class="rhh-s">The last 90 days of passes, from the cell that heard it most. A possible emitter, not an identification: nothing here says what the transmitter is, who runs it, or why it was on.</p>';
    return { html: html, m: m, nb: nb };
  }
  function css() {
    if (D.getElementById("rhh-css")) return;
    var st = D.createElement("style");
    st.id = "rhh-css";
    st.textContent = "#rfihist{position:fixed;z-index:3050;box-sizing:border-box;inset:0;background:#fff;color:#1b1f23;display:flex;flex-direction:column;font:14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;box-shadow:0 0 18px rgba(0,0,0,.25)}" +
      "@media (min-width:760px){#rfihist{left:auto;width:440px;border-left:1px solid #cfd8dc}}" +
      "#rfihist header{display:flex;align-items:center;gap:8px;padding:calc(8px + env(safe-area-inset-top,0px)) 12px 8px;border-bottom:1px solid #e0e0e0}" +
      "#rfihist header h2{flex:1;margin:0;font-size:16px}#rfihist header .rhh-tag{font-size:11px;opacity:.75;font-weight:400}" +
      "#rfihist header button{font:inherit;min-width:44px;min-height:44px;border:1px solid #b0bec5;border-radius:6px;background:#fff;cursor:pointer}" +
      "#rfihist .rhh-body{flex:1;overflow:auto;padding:4px 14px calc(84px + env(safe-area-inset-bottom,0px));-webkit-overflow-scrolling:touch}" +
      "#rfihist h3{font-size:14px;margin:14px 0 4px}#rfihist .rhh-p{margin:6px 0}#rfihist .rhh-s{font-size:12px;opacity:.8;margin:4px 0}" +
      "#rfihist .rhh-mx{display:flex;gap:6px}#rfihist .rhh-labs{position:relative;flex:0 0 132px;font-size:11px}#rfihist .rhh-lab{position:absolute;left:0;right:0;height:16px;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      "#rfihist .rhh-mx svg{flex:1;min-width:0;display:block}#rfihist .rhh-axis{display:flex;justify-content:space-between;margin:2px 0 0 138px;font-size:11px;opacity:.75}" +
      "#rfihist .rhh-t{width:100%;border-collapse:collapse;font-size:12.5px;table-layout:fixed}#rfihist .rhh-t th{text-align:left;font-weight:500;padding:3px 6px 3px 0;vertical-align:top;text-transform:none;letter-spacing:normal;font-size:12.5px;color:inherit;overflow-wrap:anywhere}#rfihist .rhh-t th .rhh-s{display:block;font-weight:400}#rfihist .rhh-t th,#rfihist .rhh-t td{border:0;border-bottom:1px solid #e3e7eb;background:none}#rfihist .rhh-t td{padding:3px 4px;vertical-align:top}" +
      "#rfihist .rhh-n{white-space:nowrap;text-align:right;width:58px}#rfihist .rhh-t td.rhh-n:last-child{width:40px}#rfihist .rhh-b{width:24%}#rfihist .rhh-nb td{width:auto}#rfihist .rhh-nb td.rhh-n{width:58px}#rfihist .rhh-b span{display:block;height:10px;margin-top:3px;background:#7b1fa2;border-radius:2px;min-width:1px}" +
      "#rfihist .rhh-l{margin:4px 0;padding-left:18px;font-size:12.5px}#rfihist .rhh-l li.on{color:#6a1b9a}#rfihist .rhh-l li.off{color:#455a64}" +
      "#rfihist .rhh-nb button{font:inherit;font-size:12.5px;min-height:32px;padding:2px 8px;border:1px solid #0b7285;border-radius:5px;background:#fff;color:#0b7285;cursor:pointer}" +
      "#rfihist .rhh-wait{padding:20px 14px}";
    D.head.appendChild(st);
  }
  function close() {
    if (!panel) return;
    panel.remove(); panel = null; cur = null;
    if (lastFocus && lastFocus.focus && D.contains(lastFocus)) try { lastFocus.focus(); } catch (e) {}
  }
  function shell(title) {
    css();
    if (!panel) {
      lastFocus = D.activeElement;
      panel = D.createElement("section");
      panel.id = "rfihist";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-modal", "false");
      panel.setAttribute("data-osap-locked", "");
      panel.innerHTML = '<header><h2></h2><button type="button" data-rhh-close aria-label="Close the history">Close</button></header><div class="rhh-body" tabindex="-1"></div>';
      D.body.appendChild(panel);
    }
    panel.setAttribute("aria-label", title);
    panel.querySelector("h2").innerHTML = esc(title) + ' <span class="rhh-tag">C band, Sentinel-1</span>';
    return panel.querySelector(".rhh-body");
  }
  function open(id) {
    var s = site(id), b = shell("History and patterns");
    cur = id;
    if (!s) { b.innerHTML = '<p class="rhh-wait">This emitter is not on the map any more (the radar data was refreshed). Open it again from the map.</p>'; return Promise.resolve(null); }
    b.innerHTML = '<p class="rhh-wait" aria-live="polite">Reading the history...</p>';
    panel.querySelector("[data-rhh-close]").focus();
    return load().then(function () {
      if (cur !== id || !panel) return null;
      var h = decode(HIST.sites[id]);
      if (!h || !h.looks.length) { b.innerHTML = '<p class="rhh-wait">No pass history for this emitter yet: the history is written with each 3-hourly radar run, so a site first seen since the last run has none.</p>'; return null; }
      var r = body(s, h);
      b.innerHTML = r.html; b.scrollTop = 0;
      return r.m;
    }, function () {
      if (cur !== id || !panel) return null;
      b.innerHTML = '<p class="rhh-wait">The history ' + esc(HERR) + '. <button type="button" data-rfihist="' + esc(id) + '">Try again</button></p>';
      return null;
    });
  }
  D.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-rfihist],[data-rhh-close]") : null;
    if (!t) return;
    e.preventDefault();
    if (t.hasAttribute("data-rhh-close")) close(); else open(t.getAttribute("data-rfihist"));
  });
  D.addEventListener("keydown", function (e) { if (panel && e.key === "Escape") close(); });

  W.OSAP_RFIHIST = {
    open: open, close: close,
    isOpen: function () { return !!panel; },
    ready: load,
    /* the numbers for one site, as the panel shows them (tests) */
    measure: function (id) { var s = site(id), h = HIST && HIST.sites && decode(HIST.sites[id]); return s && h ? { m: measure(s, h), near: nearby(s, h) } : null; },
    _decode: decode, _sunTime: sunTime,
  };
})();
