/* AXIOM OSAP: Signals converging, on Today in the "OSAP finds" band.
   Self-contained block loaded before assets/osap-today.js, which mounts it (window.OSAP_CONVERGE.mount).
   A card says "something may be building here": separate kinds of feed (local news, social media, security reporting, disaster and
   infrastructure reporting, hazard sensors and official warnings, satellite fire detections, navigation warnings, military aircraft
   and drones broadcasting ADS-B) reporting in one area within a few hours. The idea follows World Monitor's signal convergence.
   It differs from "Nobody's reporting this" (tools/quiet_lib.mjs), which looks for sensor flags with NO headline: this card looks for
   reporting and sensors piling up in the same place.
   - Every card is a typed proposal (schema osap-convergence/1, status "proposal"), never a finding: a fixed rule found reports close
     together in place and time. It does not say they are about the same thing, or that anything is happening. The analyst decides.
   - Every card lists each report it is built from, with its source, time and own link; reports held on this page open in the
     report view with their SHA-256 record fingerprint. The card's own fingerprint is a SHA-256 of the rule version and its members.
   - Free and keyless: it reads only what the page already holds (this country's records, the open-data feeds, the hazard and
     navigation-warning files) plus, once per Today visit, the public live-drones file the Live drones overlay reads.
   - Locked features (tools/locked.mjs) stay locked: it reads only the public position fields of the live-drones file (never the
     owner-only orbit flags a.pat / a.ev, trackday, aircraft or ships gone quiet, radar, GPS interference or seismic blasts), and
     a locked data set's records (Chinese, Russian, Iranian presence) exist on the page only for the owner, so only the owner's
     cards can contain them. Cards are built on the device and never written to a data file.
   - Runs on this device. Read-only: it never changes a record, a claim status or a layer. "Dismiss" only hides a card on this device.
   Pure rule: OSAP_CONVERGE.detect(signals, options), tested in tests/converge.test.mjs. */
(function () {
  "use strict";
  var D = document, W = window;
  var RULE = "osap-convergence/1";
  /* the rule's numbers, shown on every card */
  var OPT = { hours: 6, recentH: 24, km: 40, baseDays: 7, max: 12 };
  /* kinds of feed. "event" sensors (hazard, fire, maritime) are instruments or official notices about a place, so two kinds are enough
     when one of them is an event sensor; otherwise three kinds are needed. Aircraft count as a kind but never make a pair on their own
     (military aircraft fly near bases every day). */
  var FAM = {
    news: { label: "Local news", kind: "reporting" },
    social: { label: "Social media", kind: "reporting" },
    security: { label: "Security reporting", kind: "reporting" },
    civil: { label: "Disaster, health and infrastructure reporting", kind: "reporting" },
    hazard: { label: "Hazard sensors and official warnings", kind: "event" },
    fire: { label: "Satellite fire detections", kind: "event" },
    maritime: { label: "Navigation warnings", kind: "event" },
    air: { label: "Military aircraft and drones (ADS-B)", kind: "sensor" }
  };
  /* when one link sits in two layers (an article sorted into Local news and Insurgency), it counts once, as the more specific kind */
  var RANK = { hazard: 7, fire: 6, maritime: 5, air: 4, security: 3, civil: 2, news: 1, social: 0 };
  var SECURITY = /^(insurgency|border|crime|scam|aml|security|presence|partners|protests?|cf-.*)$/, CIVIL = /^(flood|weather|safety|health|infra|transport|crisis|alerts|hazards)$/;
  var PREC_KM = { exact: 10, approx: 0, province: 60 };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  function clip(s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function km(a, b) {
    var t = Math.PI / 180, dl = (b.lat - a.lat) * t, dn = (b.lon - a.lon) * t;
    var h = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dn / 2) * Math.sin(dn / 2);
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function num(x) { return typeof x === "number" && isFinite(x); }
  /* a time with hours and minutes; a bare date cannot be placed within hours, so it is left out */
  function tms(s) {
    s = String(s == null ? "" : s);
    if (!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(s)) return NaN;
    var P = W.OSAP_TIME && W.OSAP_TIME.parseT, t = P ? P(s) : NaN;
    if (isFinite(t)) return t;
    s = s.replace(" ", "T"); if (!/(Z|[+-]\d\d:?\d\d)$/.test(s)) s = s.slice(0, 16) + "Z";
    return Date.parse(s);
  }
  /* a NAVAREA date-time group: "231229Z OCT 26" */
  var MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
  function dtg(s) {
    var m = /^(\d\d)(\d\d)(\d\d)Z\s+([A-Z]{3})\s+(\d\d)/.exec(String(s || "").toUpperCase());
    return m && m[4] in MON ? Date.UTC(2000 + +m[5], MON[m[4]], +m[1], +m[2], +m[3]) : NaN;
  }

  /* ---------- the rule ---------- */
  /* a report whose words say something happened to people or places (attack, blast, fire, flood, evacuation...). Reports without such
     words (a court case, a business story) sit in a busy city every day, so a proposal needs at least one of these */
  var HOT = /\b(attack\w*|kill\w*|dead|death\w*|died|injur\w*|wound\w*|explo\w*|blast\w*|bomb\w*|shell\w*|strike\w*|struck|drone\w*|missile\w*|rocket\w*|airstrike\w*|clash\w*|fight\w*|gun\w*|shoot\w*|shot|ambush\w*|raid\w*|assault\w*|militant\w*|insurgen\w*|rebel\w*|troop\w*|soldier\w*|militar\w*|protest\w*|riot\w*|unrest|curfew|evacuat\w*|fire\w*|blaze|burn\w*|flood\w*|landslide\w*|quake\w*|earthquake\w*|tsunami|eruption|erupt\w*|typhoon\w*|cyclone\w*|storm\w*|collapse\w*|outage\w*|blackout|threat\w*|hostage\w*|kidnap\w*|abduct\w*|arson|displac\w*|refugee\w*|crash\w*|derail\w*|spill\w*|leak\w*|closed|closure\w*|cancel\w*)\b/i;
  function hot(m) { return FAM[m.fam].kind === "reporting" && HOT.test(String(m.title || "")); }
  function qualifies(fams, srcs, nHot) {
    var n = fams.length, ev = fams.some(function (f) { return FAM[f] && FAM[f].kind === "event"; });
    if (srcs < 2 || !nHot) return false;
    return n >= 3 || (n === 2 && ev);
  }
  function djb(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0; return h.toString(16); }
  /* signals: [{ key, fam, lat, lon, t (ms), src, title, url, place, prec, tol (km), rec (record id), sev }]
     returns proposals, best first. A proposal's window ends at its newest report and reaches back opt.hours; the newest report is
     inside the last opt.recentH hours. Members lie within opt.km of the newest report (wider for a report placed only by province). */
  function detect(signals, o) {
    o = Object.assign({}, OPT, o || {});
    var now = num(o.now) ? o.now : Date.now(), H = o.hours * 36e5, S = [], seen = {};
    (signals || []).forEach(function (s) {
      if (!s || !FAM[s.fam] || !num(s.lat) || !num(s.lon) || !num(s.t) || Math.abs(s.lat) > 90) return;
      var k = s.url ? "u:" + s.url : s.key;
      if (seen[k]) { if (RANK[s.fam] > RANK[seen[k].fam]) seen[k].fam = s.fam; return; }
      var c = Object.assign({}, s); seen[k] = c; S.push(c);
    });
    var recent = S.filter(function (s) { return s.t <= now + 6e5 && s.t >= now - o.recentH * 36e5 - H; });
    var old = S.filter(function (s) { return s.t < now - o.recentH * 36e5 - H; });
    var oldest = S.reduce(function (m, s) { return Math.min(m, s.t); }, now);
    var used = {}, out = [];
    function around(a) {
      return recent.filter(function (m) {
        if (used[m.key] || m.t > a.t || m.t < a.t - H) return false;
        return km(a, m) <= Math.max(o.km, PREC_KM[m.prec] || 0, PREC_KM[a.prec] || 0, m.tol || 0);
      });
    }
    function build(a) {
      var M = around(a); if (!M.length) return null;
      var fams = {}, srcs = {};
      M.forEach(function (m) { fams[m.fam] = (fams[m.fam] || 0) + 1; srcs[(m.src || "").toLowerCase()] = 1; });
      var F = Object.keys(fams).sort(function (x, y) { return RANK[y] - RANK[x]; }), ns = Object.keys(srcs).length, nHot = M.filter(hot).length;
      if (!qualifies(F, ns, nHot)) return null;
      /* centre: precise reports weigh more than ones placed by a place name or a province */
      var wsum = 0, la = 0, lo = 0;
      M.forEach(function (m) { var w = m.prec === "exact" ? 3 : m.prec === "province" ? 0.5 : 1; wsum += w; la += m.lat * w; lo += m.lon * w; });
      var c = { lat: la / wsum, lon: lo / wsum }, r = Math.max(o.km, Math.round(M.reduce(function (x, m) { return Math.max(x, km(c, m)); }, 0)));
      var from = M.reduce(function (x, m) { return Math.min(x, m.t); }, Infinity);
      /* the usual level here: reports within the same distance in the days held before this window, per window of the same length */
      var held = Math.min(o.baseDays, (from - oldest) / 864e5), base = null;
      if (held >= 1) {
        var n0 = 0;
        old.concat(recent).forEach(function (s) { if (s.t < from && s.t >= from - o.baseDays * 864e5 && km(c, s) <= r) n0++; });
        var rate = n0 / (held * 24 / o.hours);
        base = { days: Math.round(held * 10) / 10, perWindow: Math.round(rate * 10) / 10, ratio: Math.round(M.length / Math.max(rate, 0.5) * 10) / 10 };
      }
      var ev = F.some(function (f) { return FAM[f].kind === "event"; });
      /* reporting at the usual level is routine (a capital's news, social posts and police news every day): kept only with an event sensor */
      if (base && base.ratio < 2 && !ev) return null;
      var pl = {}; M.forEach(function (m) { var p = String(m.place || "").split(",")[0].trim(); if (p) pl[p] = (pl[p] || 0) + (m.prec === "exact" ? 2 : 1); });
      var place = Object.keys(pl).sort(function (x, y) { return pl[y] - pl[x]; })[0] || "";
      var sev = M.reduce(function (x, m) { return Math.max(x, m.sev || 0); }, 0);
      var score = F.length * 10 + (ev ? 4 : 0) + Math.min(nHot, 4) + (base ? Math.min(base.ratio, 6) * 2 : 3) + Math.min(ns, 6) + sev * 2 + Math.min(M.length, 12) / 2;
      M.sort(function (x, y) { return RANK[y.fam] - RANK[x.fam] || y.t - x.t; });
      return { lat: Math.round(c.lat * 1e4) / 1e4, lon: Math.round(c.lon * 1e4) / 1e4, radiusKm: r, place: place, from: from, to: a.t, families: F, perFamily: fams,
        sources: ns, hot: nHot, members: M, baseline: base, score: Math.round(score * 10) / 10 };
    }
    for (var guard = 0; guard < o.max; guard++) {
      var best = null;
      recent.forEach(function (a) { if (used[a.key] || a.t < now - o.recentH * 36e5) return; var p = build(a); if (p && (!best || p.score > best.score || p.score === best.score && p.to > best.to)) best = p; });
      if (!best) break;
      best.members.forEach(function (m) { used[m.key] = 1; });
      out.push(best);
    }
    return out.map(function (p) {
      var keys = p.members.map(function (m) { return m.key; }).sort();
      return Object.assign(p, { schema: RULE, type: "convergence-proposal", status: "proposal", id: "cv-" + djb(keys.join("|")), keys: keys,
        rule: { hours: o.hours, recentH: o.recentH, km: o.km, baseDays: o.baseDays, needs: "3+ kinds of feed, or 2 when one is a hazard sensor, fire detection or navigation warning; 2+ sources; at least one report of an incident (an attack, blast, fire, flood, evacuation and the like); more reports than usual here unless a sensor or warning is among them" },
        generatedAt: now, generatedBy: "rule " + RULE + " on this device" });
    });
  }

  /* ---------- what the page holds ---------- */
  var CC = "", AIR = null, AIRERR = "", airAsked = false;
  function country() { return (W.OSAP_COUNTRIES || []).filter(function (c) { return c.id === CC; })[0] || null; }
  function inBounds(b, lat, lon) { return !b || lat >= b[0][0] - 0.5 && lat <= b[1][0] + 0.5 && lon >= b[0][1] - 0.5 && lon <= b[1][1] + 0.5; }
  function famOf(r) {
    var l = String(r.layer || "");
    if (r.warn || r.quake || r.type === "observation" && /earthquake|quake|tsunami|volcan/i.test(r.cat || "")) return "hazard";
    if (l === "news") return "news";
    if (l === "social" || r.social) return "social";
    if (SECURITY.test(l)) return "security";
    if (CIVIL.test(l)) return "civil";
    return "";
  }
  function gather() {
    var C = country(), B = C && C.bounds, out = [];
    function mine(ccs, lat, lon) { return Array.isArray(ccs) && ccs.length ? ccs.indexOf(CC) >= 0 : inBounds(B, lat, lon); }
    var T = W.TSAP, R = T && T.records || [], A = T && T.areaApi;
    R.forEach(function (r) {
      if (r.xcc || !num(r.lat) || !num(r.lon) || r.prec === "none") return;
      var f = famOf(r), t = tms(r.tsLabel) || tms(r.ts); if (!f || !isFinite(t)) return;
      out.push({ key: "r:" + r.id, rec: r.id, fam: f, lat: r.lat, lon: r.lon, t: t, src: r.src ? r.src.name : "", title: r.title, url: r.url || "", place: [r.place, r.prov].filter(Boolean).join(", "),
        prec: r.prec, sev: r.sev || 0 });
    });
    var od = []; try { od = A && A.openData ? A.openData() : []; } catch (e) {}
    od.forEach(function (i) {
      if (i.cat !== "Hazards" || !num(i.la) || !num(i.lo) || /T00:00/.test(String(i.d || ""))) return;
      var t = tms(i.d); if (!isFinite(t)) return;
      out.push({ key: "o:" + (i.u || i.t + "|" + i.d + "|" + i.la + "," + i.lo), fam: /fire|firms/i.test(i.src + " " + i.t) ? "fire" : "hazard", lat: i.la, lon: i.lo, t: t, src: i.src, title: i.t, url: i.u || "", place: "", prec: "exact" });
    });
    var Q = W.ASAP_QUAKES;
    (Q && Q.features || []).forEach(function (q) {
      if (!num(q.lat) || !num(q.time) || !inBounds(B, q.lat, q.lon)) return;
      out.push({ key: "q:" + q.id, fam: "hazard", lat: q.lat, lon: q.lon, t: q.time, src: "U.S. Geological Survey", title: "M" + q.mag + " earthquake, " + (q.place || ""), url: q.url || "", place: q.place || "", prec: "exact" });
    });
    var NQ = W.ASAP_NQ;
    (NQ && NQ.items || []).forEach(function (q) {
      if (!num(q.lat) || !mine(q.ccs, q.lat, q.lon)) return;
      var t = tms(q.time); if (!isFinite(t)) return;
      out.push({ key: "nq:" + q.agency + q.id, fam: "hazard", lat: q.lat, lon: q.lon, t: t, src: q.agency, title: "M" + q.mag + " earthquake, " + (q.place || ""), url: q.link || "", place: q.place || "", prec: "exact" });
    });
    var E = W.ASAP_EONET;
    (E && E.items || []).forEach(function (e) {
      var l = e.last || {}; if (!num(l.lat) || !mine(e.ccs, l.lat, l.lon)) return;
      var t = tms(l.date); if (!isFinite(t)) return;
      out.push({ key: "e:" + e.id, fam: /fire/i.test(e.cat || "") ? "fire" : "hazard", lat: l.lat, lon: l.lon, t: t, src: "NASA EONET" + (e.srcs ? " (" + e.srcs + ")" : ""), title: e.title, url: e.link || "", place: "", prec: "exact" });
    });
    var ST = W.ASAP_STORMS;
    (ST && ST.storms || []).forEach(function (s) {
      (s.products || []).forEach(function (p) {
        var n = p.now || {}; if (!num(n.lat) || !inBounds(B, n.lat, n.lon)) return;
        var t = tms(n.t); if (!isFinite(t)) return;
        out.push({ key: "s:" + p.id + n.t, fam: "hazard", lat: n.lat, lon: n.lon, t: t, src: p.agencyName || p.agency, title: (n.cat || "Storm") + " " + (s.name || "") + " position", url: "", place: "", prec: "exact", tol: n.storm_km || n.r_km || 0 });
      });
    });
    var NW = W.ASAP_NAVW;
    (NW && NW.items || []).forEach(function (w) {
      var p = (w.pos || [])[0]; if (!p || !num(p[0]) || !mine(w.ccs, p[0], p[1])) return;
      var t = dtg(w.issued); if (!isFinite(t)) return;
      out.push({ key: "n:" + w.id, fam: "maritime", lat: p[0], lon: p[1], t: t, src: "NGA navigation warnings (" + String(w.id).split(" ").slice(0, 2).join(" ") + ")", title: clip(w.text, 160), url: NW.src || "", place: w.subregion || "", prec: "exact" });
    });
    var AD = AIR || (W.OSAP_AIR && W.OSAP_AIR.data && W.OSAP_AIR.data());
    if (AD && Array.isArray(AD.ac)) AD.ac.forEach(function (a) {
      if (!num(a.lat) || !num(a.pos_ms) || Date.now() - a.pos_ms > 30 * 60e3 || !inBounds(B, a.lat, a.lon)) return;
      var s = (AD.sources || {})[a.src] || {}, track = safeUrl(String(s.track || "").replace("{hex}", encodeURIComponent(a.hex)));
      out.push({ key: "a:" + a.hex, fam: "air", lat: a.lat, lon: a.lon, t: a.pos_ms, src: s.name || "ADS-B", title: (a.why ? "Drone" : "Military aircraft") + (a.cs ? " " + a.cs : "") + (a.t ? " (" + a.t + ")" : "") + " broadcasting its position",
        url: track, place: "", prec: "exact" });
    });
    return out;
  }
  function loadAir(done) {
    if (airAsked || W.OSAP_AIR && W.OSAP_AIR.data && W.OSAP_AIR.data()) return done();
    airAsked = true;
    var ctl = W.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
    fetch("https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/live-drones/drones.json", ctl ? { signal: ctl.signal } : {}).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status); return r.json();
    }).then(function (j) { if (j && j.schema === "osap-live-air/1" && Array.isArray(j.ac)) AIR = j; else AIRERR = "unexpected file"; })
      .catch(function (e) { AIRERR = e && e.name === "AbortError" ? "no answer in 15 s" : String(e && e.message || e); })
      .then(function () { clearTimeout(to); done(); });
  }

  /* ---------- the card ---------- */
  var el = null, list = [], shown = 3, openId = {}, FPS = {}, last = "", timer = 0, mapMark = null;
  var DK = "osap-conv-dismissed";
  function dismissed() { try { var o = JSON.parse(localStorage.getItem(DK) || "{}"), n = Date.now(), k; for (k in o) if (n - o[k] > 3 * 864e5) delete o[k]; return o; } catch (e) { return {}; } }
  function dismiss(id) { var o = dismissed(); o[id] = Date.now(); try { localStorage.setItem(DK, JSON.stringify(o)); } catch (e) {} }
  function when(t) { var T = W.OSAP_TIME; return T && T.dualT ? T.dualT(t, { date: true }) : new Date(t).toISOString().slice(0, 16).replace("T", " ") + "Z"; }
  function ago(t) { var m = Math.round((Date.now() - t) / 6e4); return m < 2 ? "just now" : m < 60 ? m + " min ago" : m < 48 * 60 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago"; }
  function span(p) { var m = Math.round((p.to - p.from) / 6e4); return m < 60 ? plural(m, "minute") : (Math.round(m / 6) / 10) + " hours"; }
  function sha(text) {
    if (!(W.crypto && crypto.subtle && W.TextEncoder)) return Promise.resolve("");
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }, function () { return ""; });
  }
  /* the proposal as a plain record: what "Copy proposal" puts on the clipboard */
  function record(p) {
    return { schema: p.schema, type: p.type, status: p.status, note: "Automatic proposal: reports from separate feeds close together in place and time. Not a finding and not verified.",
      id: p.id, fingerprint: FPS[p.id] || "", country: CC, area: { lat: p.lat, lon: p.lon, radius_km: p.radiusKm, place: p.place },
      window: { from: new Date(p.from).toISOString(), to: new Date(p.to).toISOString() }, kinds: p.families.map(function (f) { return FAM[f].label; }), sources: p.sources,
      baseline: p.baseline, rule: p.rule, generated_at: new Date(p.generatedAt).toISOString(), generated_by: p.generatedBy,
      members: p.members.map(function (m) { return { kind: FAM[m.fam].label, source: m.src, title: m.title, time: new Date(m.t).toISOString(), link: m.url || null, record: m.rec || null, lat: m.lat, lon: m.lon, placed: m.prec || "" }; }) };
  }
  var CSS = ".tdconv{grid-column:1/-1;text-align:left}.cnhead{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.tdconv h2{margin:0}.cnsub{font-size:12px;color:var(--muted)}" +
    ".cnlist{list-style:none;margin:6px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,400px),1fr));gap:8px 14px}" +
    ".cnlist>li{border:1px solid var(--line);border-left:4px solid #b45309;border-radius:6px;padding:8px 10px;min-width:0;overflow-wrap:anywhere}" +
    ".cnt{font-weight:700;font-size:14.5px}.cntag{display:inline-block;font:700 10.5px/1.6 inherit;letter-spacing:.03em;text-transform:uppercase;border-radius:3px;padding:0 6px;margin-left:6px;vertical-align:1px;cursor:help;" +
      "color:#78350f;background:#fef3c7;border:1px solid #f59e0b}" +
    ".cnmeta{display:block;font-size:12.5px;color:var(--muted);margin-top:2px}.cnmeta b{color:var(--ink);font-weight:600}" +
    ".cnfam{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0 2px;padding:0;list-style:none}.cnfam li{font-size:12px;border:1px solid var(--line);border-radius:999px;padding:1px 8px}" +
    ".cnacts{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.cnacts button{min-height:32px;padding:3px 10px;font-size:12.5px;font-weight:600}" +
    ".cnsrc summary{cursor:pointer;font-size:12.5px;min-height:28px;padding-top:4px;color:var(--accent,#1f5f99)}.cnsrc ul{list-style:none;margin:2px 0 0;padding:0 0 0 10px;border-left:2px solid var(--line)}" +
    ".cnsrc li{padding:4px 0;font-size:12.5px;line-height:1.35}.cnsrc .cnk{font-weight:600}.cnsrc .cnrec{display:inline;min-height:0;padding:0;border:0;background:none;color:var(--accent,#1f5f99);text-align:left;font:inherit;text-decoration:underline;cursor:pointer}" +
    ".cno{color:var(--muted)}.cnmore{margin-top:6px;min-height:32px;padding:3px 12px;font-weight:600}.cnfoot{margin-top:6px;font-size:12px;color:var(--muted)}" +
    "@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .cntag{color:#fde68a;background:#422006;border-color:#b45309}}:root[data-theme=dark] .cntag{color:#fde68a;background:#422006;border-color:#b45309}";
  function cardHtml(p) {
    var b = p.baseline, fp = FPS[p.id];
    return '<li data-cnid="' + esc(p.id) + '"><span class="cnt">' + esc(p.place ? "Near " + clip(p.place, 60) : "At " + p.lat.toFixed(2) + ", " + p.lon.toFixed(2)) + "</span>" +
      '<span class="cntag" tabindex="0" title="An automatic proposal from a fixed rule, not a finding and not verified. The reports are close in place and time; they may be about different things.">Proposal</span>' +
      '<span class="cnmeta"><b>' + plural(p.families.length, "kind") + " of feed</b> · " + plural(p.members.length, "report") + " from " + plural(p.sources, "source") + " within " + p.radiusKm + " km and " + esc(span(p)) +
      " · latest " + esc(ago(p.to)) + "</span>" +
      '<span class="cnmeta">' + esc(when(p.from)) + " to " + esc(when(p.to)) + "</span>" +
      '<ul class="cnfam">' + p.families.map(function (f) { return "<li>" + esc(FAM[f].label) + " (" + p.perFamily[f] + ")</li>"; }).join("") + "</ul>" +
      '<span class="cnmeta">' + (b ? (b.ratio >= 2 ? "<b>" + b.ratio + "×</b> the usual number of reports here" : "About the usual number of reports here") +
        " (" + b.perWindow + " per " + p.rule.hours + " h over the " + b.days + " days held)" : "Too little history held to say what is usual here") + "</span>" +
      '<details class="cnsrc" data-cnsrc="' + esc(p.id) + '"' + (openId[p.id] ? " open" : "") + "><summary>The " + plural(p.members.length, "report") + "</summary><ul>" + p.members.map(function (m) {
        var u = safeUrl(m.url), t = esc(clip(m.title, 180));
        return '<li><span class="cnk">' + esc(FAM[m.fam].label) + "</span> · " +
          (m.rec ? '<button type="button" class="cnrec" data-cnrec="' + esc(m.rec) + '">' + t + "</button>" : u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + t + "</a>" : t) +
          '<div class="cno">' + esc(m.src || "") + " · " + esc(when(m.t)) + (m.place ? " · " + esc(clip(m.place, 60)) : "") + (m.prec && m.prec !== "exact" ? " · placed by " + (m.prec === "province" ? "province" : "place name") : "") +
          (m.rec && u ? ' · <a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">source</a>' : "") + "</div></li>";
      }).join("") + '</ul><div class="cno">Proposal fingerprint (SHA-256 of the rule and its reports): ' + esc(fp ? fp.slice(0, 16) + "…" : "working…") + "</div></details>" +
      '<div class="cnacts"><button type="button" data-cnmap="' + esc(p.id) + '">Show on map</button><button type="button" data-cncopy="' + esc(p.id) + '">Copy proposal</button>' +
      '<button type="button" data-cndis="' + esc(p.id) + '" title="Hide this card on this device">Dismiss</button></div></li>';
  }
  function render() {
    if (!el) return;
    var dz = dismissed(), L = list.filter(function (p) { return !dz[p.id]; });
    if (!L.length) { el.hidden = true; el.innerHTML = ""; return; }
    el.innerHTML = '<div class="cnhead"><h2>Signals converging</h2><span class="cnsub">' + plural(L.length, "area") + " where separate feeds reported close together in the last " + OPT.recentH + " hours</span></div>" +
      '<ul class="cnlist">' + L.slice(0, shown).map(cardHtml).join("") + "</ul>" +
      (L.length > shown ? '<button type="button" class="cnmore" data-cnmore>Show ' + Math.min(3, L.length - shown) + " more of " + L.length + "</button>" : "") +
      '<div class="cnfoot">Automatic proposals, not findings: a fixed rule (' + esc(RULE) + ") looks for " + esc(L[0].rule.needs) + ", within " + OPT.km + " km and " + OPT.hours +
      " hours. Reports are the sources' claims and may be about different things; check each one. Read from feeds already in the app" + (AIRERR ? "; the live aircraft file could not be read (" + esc(AIRERR) + ")" : "") + ".</div>";
    el.hidden = false;
  }
  function compute() {
    var S = gather(), sig = S.length + "|" + (S.length ? S[S.length - 1].key : "") + "|" + Math.floor(Date.now() / 3e5);
    if (sig === last) return;
    last = sig; list = detect(S);
    list.forEach(function (p) { if (FPS[p.id] == null) { FPS[p.id] = ""; sha(RULE + "\n" + p.keys.join("\n")).then(function (h) { FPS[p.id] = h; render(); }); } });
    render();
  }
  function showOnMap(p) {
    if (W.OSAP_TODAY && W.OSAP_TODAY.hide) W.OSAP_TODAY.hide();
    if (W.TSAP && W.TSAP.setView) W.TSAP.setView("timeline");
    var map = W.__asapMap; if (!map || !W.L) return;
    if (mapMark) { try { map.removeLayer(mapMark); } catch (e) {} }
    mapMark = L.circle([p.lat, p.lon], { radius: p.radiusKm * 1000, color: "#b45309", weight: 2, dashArray: "6 5", fill: true, fillOpacity: 0.06, interactive: false });
    mapMark.addTo(map);
    try { map.fitBounds(mapMark.getBounds(), { maxZoom: 11 }); } catch (e) { map.setView([p.lat, p.lon], 9); }
    setTimeout(function () { if (mapMark) { try { map.removeLayer(mapMark); } catch (e) {} mapMark = null; } }, 120000);
  }
  function mount(box, cc) {
    el = box; CC = cc; el.classList.add("tdconv");
    if (!D.getElementById("cn-css")) { var st = D.createElement("style"); st.id = "cn-css"; st.textContent = CSS; D.head.appendChild(st); }
    el.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("button"); if (!t) return;
      var id, p;
      if (t.hasAttribute("data-cnmore")) { shown += 3; render(); return; }
      if ((id = t.getAttribute("data-cnrec"))) { if (W.OSAP_TODAY && W.OSAP_TODAY.hide) W.OSAP_TODAY.hide(); if (W.TSAP) { W.TSAP.setView("timeline"); W.TSAP.select(id, true); } return; }
      if ((id = t.getAttribute("data-cndis"))) { dismiss(id); render(); return; }
      if ((id = t.getAttribute("data-cnmap") || t.getAttribute("data-cncopy"))) {
        p = list.filter(function (x) { return x.id === id; })[0]; if (!p) return;
        if (t.hasAttribute("data-cnmap")) { showOnMap(p); return; }
        var txt = JSON.stringify(record(p), null, 2);
        (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { t.textContent = "Copied"; }, function () { t.textContent = "Copy failed"; });
        setTimeout(function () { t.textContent = "Copy proposal"; }, 2500);
      }
    });
    el.addEventListener("toggle", function (e) { var d = e.target; if (d.hasAttribute && d.hasAttribute("data-cnsrc")) openId[d.getAttribute("data-cnsrc")] = d.open; }, true);
    compute();
    loadAir(function () { last = ""; compute(); });
    clearInterval(timer);
    /* records arrive for a while after the page opens: look again every few seconds while the card is on screen (cheap when nothing changed) */
    timer = setInterval(function () { if (el && el.isConnected && !(W.OSAP_TODAY && W.OSAP_TODAY.isOpen && !W.OSAP_TODAY.isOpen())) compute(); }, 5000);
  }
  W.OSAP_CONVERGE = { mount: mount, refresh: function () { last = ""; compute(); }, detect: detect, gather: function () { return gather(); }, list: function () { return list.slice(); },
    record: record, families: FAM, rule: RULE, options: OPT };
})();
