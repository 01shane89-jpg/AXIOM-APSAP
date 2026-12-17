/* AXIOM OSAP · Possible matches between claims (the headlines of a claim ledger, assets/osap-ledger.js) and incident records
   (data/live/incidents/maritime.js, tools/incident_registry_lib.mjs: UKMTO and the other shipping-incident lists OSAP reads).
   window.OSAP_INCIDENT_MATCH in the page, default import in Node.

   A machine proposal, never a link. It only says "this incident record is close in time to this claim, and nothing in the claim's
   words rules it out; an analyst may judge they describe the same incident". The analyst decides with "Same incident" or "Not the
   same", which opens a decision issue (tools/claim_link_lib.mjs, actions link_incident / reject_incident_link / unlink_incident).
   Until then nothing is linked. A link never makes the claim true, never makes the record's account true, and never names a ship
   that neither source names. No AIS track is ever joined here: OSAP's ship-track features are a separate, locked lane.

   Rules "imatch-v1", fixed and versioned so a proposal can always be explained:
   - the claim must be about shipping: its headline names a ship, tanker, vessel, mine, strait or the like (SEA below);
   - time: the claim comes at most 96 hours after the incident, or at most 12 hours before it (a party can speak before the
     record is filed). When the record was filed late ("time-late") and gives no incident time of its own, 48 hours before;
   - place: the claim's place words (PLACES below, approximate points with a radius each) must include the record's position
     within that place's radius. A claim that names no place is "unlocated": it may still be proposed, but only when the ship
     types agree and the claim comes within 48 hours, and it is said so beside it. A claim whose named places are all far from
     the record is never proposed;
   - ship type: when both name a type and they differ (a tanker against a bulk carrier), the pair is never proposed;
   - the best three per claim, closest first (score: hours apart over 72, plus distance over the place's radius, or 1 when the
     claim is unlocated, plus 0.25 when only one side names a ship type).
   Hints shown beside a proposal (never part of the rule): how each side says it happened (a mine, a projectile, a drone ...),
   so "the claim says mine, the record says unknown projectile" is visible, and the number of ships the claim names. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OSAP_INCIDENT_MATCH = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var RULES = "imatch-v1", AFTER_H = 96, BEFORE_H = 12, BEFORE_LATE_H = 48, UNLOC_H = 48, MAX = 3, H = 36e5;
  var SEA = /\b(ships?|tankers?|supertankers?|vessels?|carriers?|freighters?|boats?|dhows?|tugs?|cargo|lpg|lng|mines?|minefield|naval|maritime|seafarers?|crew|strait|hormuz|shipping|merchant)\b/i;
  /* Approximate points with a radius in km; a word list, not a gazetteer of record. "Hormuz" is read as the strait (what nearly
     every claim means by it) with a wide 180 km radius, because claims use it loosely for the anchorages off Fujairah and Khor
     Fakkan too. When a claim names several places, the closest fit to the record counts. */
  var PLACES = [
    ["Bab el-Mandeb", /\bbab[ -]?(?:el|al)[ -]?mandeb\b/i, 12.6, 43.4, 120],
    ["Gulf of Aden", /\bgulf of aden\b/i, 12.5, 47.0, 450],
    ["Gulf of Oman", /\bgulf of oman\b|\bsea of oman\b|\boman sea\b/i, 24.6, 58.3, 380],
    ["Persian Gulf", /\b(?:persian|arabian) gulf\b/i, 27.0, 51.5, 550],
    ["Red Sea", /\bred sea\b/i, 20.0, 38.5, 900],
    ["Strait of Hormuz", /\bhormuz\b|\bhormoz\b|\bormuz\b/i, 26.57, 56.25, 180],
    ["Khor Fakkan", /\bkhor ?fakkan\b/i, 25.34, 56.35, 45],
    ["Ras al Khaimah", /\bras al[- ]khaimah\b/i, 25.8, 55.95, 50],
    ["Bandar Abbas", /\bbandar[- ]abbas\b/i, 27.18, 56.27, 50],
    ["Ras Tanura", /\bras tanura\b/i, 26.64, 50.16, 40],
    ["Ras Laffan", /\bras laffan\b/i, 25.9, 51.55, 40],
    ["Jebel Ali", /\bjebel ali\b/i, 25.0, 55.06, 40],
    ["Abu Musa", /\babu musa\b/i, 25.87, 55.03, 30],
    ["Tunb", /\btunbs?\b/i, 26.26, 55.3, 30],
    ["Khasab", /\bkhasab\b/i, 26.18, 56.25, 40],
    ["Musandam", /\bmusandam\b/i, 26.2, 56.3, 60],
    ["Limah", /\blimah\b/i, 25.95, 56.42, 40],
    ["Dibba", /\bdibba\b/i, 25.62, 56.27, 40],
    ["Fujairah", /\bfujairah\b/i, 25.12, 56.35, 50],
    ["Kalba", /\bkalba\b/i, 25.05, 56.35, 30],
    ["Sohar", /\bsohar\b/i, 24.36, 56.75, 50],
    ["Muscat", /\bmuscat\b/i, 23.6, 58.55, 60],
    ["Duqm", /\bduqm\b/i, 19.6, 57.7, 60],
    ["Qeshm", /\bqeshm\b|\bkeshm\b/i, 26.85, 55.9, 60],
    ["Larak", /\blarak\b/i, 26.85, 56.36, 30],
    ["Jask", /\bjask\b/i, 25.64, 57.77, 60],
    ["Chabahar", /\bchabahar\b/i, 25.29, 60.64, 60],
    ["Bushehr", /\bbushehr\b/i, 28.97, 50.84, 60],
    ["Kharg", /\bkharg\b/i, 29.24, 50.31, 40],
    ["Bahrain", /\bbahrain\b/i, 26.0, 50.55, 80],
    ["Hodeidah", /\bhodeidah\b|\bhudaydah\b/i, 14.8, 42.95, 60],
    ["Mokha", /\bmokha\b|\bmocha\b/i, 13.32, 43.25, 50],
    ["Aden", /\baden\b/i, 12.8, 45.0, 60]
  ];
  /* ship types: a claim's words and the record's own type (UKMTO's "victim": tanker, cargo, merchant, tug, dhow, other) */
  var TYPES = [["tanker", /\b(?:super)?tankers?\b|\blpg\b|\blng\b|\bgas carriers?\b|\boil carriers?\b/i], ["cargo", /\bbulk carriers?\b|\bbulkers?\b|\bcontainer ?ships?\b|\bcargo\b|\bfreighters?\b|\bcar carriers?\b/i],
    ["tug", /\btugs?\b|\btugboats?\b/i], ["dhow", /\bdhows?\b/i], ["fishing", /\bfishing\b|\btrawlers?\b/i], ["pleasure craft", /\byachts?\b|\bpleasure craft\b/i]];
  var TYPE_OF_VICTIM = { tanker: "tanker", cargo: "cargo", tug: "tug", dhow: "dhow", "pleasure craft": "pleasure craft", fishing: "fishing" };
  /* how it happened, as each side words it (hints only) */
  var MEANS = [["mine", /\bmines?\b|\bminefield\b|\bmined\b/i], ["projectile", /\bprojectiles?\b/i], ["missile", /\bmissiles?\b/i], ["drone", /\bdrones?\b|\buavs?\b|\busv\b|\bunmanned\b/i],
    ["explosion", /\bexplo(?:sion|ded|des|de)\b|\bblasts?\b/i], ["fire", /\bfires?\b|\bablaze\b|\bburning\b|\bcaught fire\b/i], ["boarding or seizure", /\bboard(?:ed|ing)\b|\bseiz(?:ed|ure|es)\b|\bhijack/i],
    ["small craft", /\bsmall craft\b|\bskiffs?\b|\bspeed ?boats?\b/i]];
  var NUM = { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

  function km(a, b, c, d) {
    var r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
    return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
  }
  function ms(s) { var t = Date.parse(String(s || "").slice(0, 16).replace(" ", "T") + (String(s || "").length <= 10 ? "T00:00Z" : "Z")); return isFinite(t) ? t : null; }
  function places(text) { var s = String(text || ""), out = []; PLACES.forEach(function (p) { if (p[1].test(s)) out.push({ name: p[0], la: p[2], lo: p[3], r: p[4] }); }); return out; }
  function shipType(text) { var s = String(text || ""); for (var i = 0; i < TYPES.length; i++) if (TYPES[i][1].test(s)) return TYPES[i][0]; return null; }
  function means(text) { var s = String(text || ""), out = []; MEANS.forEach(function (m) { if (m[1].test(s)) out.push(m[0]); }); return out; }
  /* ships the claim counts ("three tankers", "2 oil tankers"); null when it gives no number */
  function shipCount(text) {
    var m = String(text || "").toLowerCase().match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:more\s+)?(?:oil\s+|gas\s+|commercial\s+|merchant\s+|foreign\s+)?(?:super)?(?:tankers?|ships?|vessels?|carriers?|freighters?)\b/);
    return m ? (NUM[m[1]] || +m[1]) : null;
  }
  /* A claim, from a ledger row [outlet, kind, outlet's country, date, link, headline, mt, roles] or { t, title, link }. */
  function claimOf(row) {
    if (Array.isArray(row)) return { outlet: row[0], kind: row[1], t: row[3], link: row[4], title: row[5], mt: !!row[6] };
    return row || {};
  }
  /* One claim against one incident: null when the rules say no, else { hours, km, place, radius, unlocated, type, score }.
     inc: an incident of data/live/incidents/maritime.js { id, fp, at, late, at_basis, lat, lon, vessel: { type }, text } */
  function pair(claim, inc) {
    var c = claimOf(claim), title = String(c.title || "");
    if (!inc || inc.lat == null || inc.lon == null || !SEA.test(title)) return null;
    var tc = ms(c.t), ti = ms(inc.at); if (tc == null || ti == null) return null;
    var hours = (tc - ti) / H, before = inc.late && inc.at_basis !== "incident" ? BEFORE_LATE_H : BEFORE_H;
    if (hours > AFTER_H || hours < -before) return null;
    var ct = shipType(title), it = inc.vessel && TYPE_OF_VICTIM[inc.vessel.type] || null;
    if (ct && it && ct !== it) return null;
    var ps = places(title), best = null;
    ps.forEach(function (p) { var d = km(p.la, p.lo, +inc.lat, +inc.lon); if (d <= p.r && (!best || d / p.r < best.km / best.radius)) best = { place: p.name, km: Math.round(d * 10) / 10, radius: p.r }; });
    if (ps.length && !best) return null;
    var unloc = !ps.length;
    if (unloc && !(ct && it && ct === it && Math.abs(hours) <= UNLOC_H)) return null;
    var score = Math.abs(hours) / 72 + (unloc ? 1 : best.km / best.radius) + (ct && it ? 0 : 0.25);
    return { hours: Math.round(hours * 10) / 10, km: best ? best.km : null, place: best ? best.place : null, radius: best ? best.radius : null, unlocated: unloc,
      type: ct && it ? "agree" : ct || it ? "one side" : "neither", score: Math.round(score * 1000) / 1000 };
  }
  function hints(claim, inc) {
    var c = claimOf(claim), h = [], cm = means(c.title), im = means(inc.text);
    if (cm.length || im.length) h.push("the claim says " + (cm.length ? cm.join(", ") : "nothing on how") + "; the record says " + (im.length ? im.join(", ") : "nothing on how"));
    var n = shipCount(c.title); if (n != null && n > 1) h.push("the claim names " + n + " ships; one record is one incident");
    if (c.mt) h.push("the headline is a machine translation");
    if (inc.late) h.push("the record was filed late" + (inc.at_basis === "incident" ? " (it gives its own incident time)" : ", without an incident time of its own"));
    return h;
  }
  /* claim: a ledger row (or { t, title, link }). incidents: the registry's list. Up to three proposals, best first:
     { inc, hours, km, place, radius, unlocated, type, score, hints, rules } */
  function propose(claim, incidents) {
    var out = [];
    (incidents || []).forEach(function (inc) { var p = pair(claim, inc); if (p) { p.inc = inc; out.push(p); } });
    return out.sort(function (a, b) { return a.score - b.score || (String(a.inc.id) < String(b.inc.id) ? -1 : 1); }).slice(0, MAX)
      .map(function (p) { p.hints = hints(claim, p.inc); p.rules = RULES; return p; });
  }
  return { RULES: RULES, AFTER_H: AFTER_H, BEFORE_H: BEFORE_H, BEFORE_LATE_H: BEFORE_LATE_H, PLACES: PLACES, SEA: SEA, km: km, places: places, shipType: shipType,
    means: means, shipCount: shipCount, claimOf: claimOf, pair: pair, hints: hints, propose: propose };
});
