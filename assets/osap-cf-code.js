/* AXIOM OSAP · Incident record coding (ACLED-style), shared by the conflict tabs (assets/osap-conflicts.js, window.OSAP_CF_CODE)
   and the jobs (tools/cf_decision_lib.mjs, tools/refresh_cfcode.mjs, through Node's require of this same file), so the page and the
   job that records a decision use one list of event types and one set of field rules.
   A coded incident record holds, for an incident an analyst confirmed: event type and sub-event type, the two actors (each with what
   the attribution rests on), the place with its precision, and the fatalities a named report gives. Every field is a source claim or
   an analyst's coding of one: a fatality figure is "as reported by" the report it cites, and an actor is "named by the source",
   "claimed by the actor" or "attributed by a party", never established fact.
   Suggestions: rules() reads one report (its machine-sorted kind, the conflict's parties, the gazetteer pin, the headline's figure);
   the AI job adds model suggestions, each checked by checkAi() against the report's own headline. Both are proposals. Only the
   analyst's ticked fields make a record, and checkCoding() refuses a coding that leaves a field unticked. */
(function (root, make) {
  var m = make();
  if (typeof module === "object" && module.exports) module.exports = m; else root.OSAP_CF_CODE = m;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  // event types and their sub-event types (the ACLED codebook's categories)
  var TYPES = {
    "Battles": ["Armed clash", "Government regains territory", "Non-state actor overtakes territory"],
    "Explosions/Remote violence": ["Air/drone strike", "Shelling/artillery/missile attack", "Remote explosive/landmine/IED", "Suicide bomb", "Grenade", "Chemical weapon"],
    "Violence against civilians": ["Attack", "Abduction/forced disappearance", "Sexual violence"],
    "Protests": ["Peaceful protest", "Protest with intervention", "Excessive force against protesters"],
    "Riots": ["Violent demonstration", "Mob violence"],
    "Strategic developments": ["Agreement", "Arrests", "Change to group/activity", "Disrupted weapons use", "Headquarters or base established",
      "Looting/property destruction", "Non-violent transfer of territory", "Other"]
  };
  // actors that name no group: usable whatever the conflict
  var GENERIC = ["Unidentified armed group", "Civilians", "Protesters", "Rioters", "Police forces", "Military forces", "Security forces", "Militia", "Rebel group"];
  var BASIS = [["named_by_source", "Named by the source"], ["claimed_by_actor", "Claimed by the actor"], ["attributed_by_party", "Attributed by a party"], ["unidentified", "Not identified"]];
  var PRECISION = [[1, "1 · the named town or exact spot"], [2, "2 · near a town, or a small part of a district"], [3, "3 · only a province or region"]];
  var FIELDS = ["event_type", "sub_event_type", "actor1", "actor2", "place", "fatalities"];
  var NUMW = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen",
    "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
  var DEATH = /\b(died|dies|dead|deaths?|killed|killing|kills?|fatal\w*|murder\w*|bod(?:y|ies)|slain|lives? lost|toll)\b/i;
  var CIVIL = /\b(civilians?|villagers?|residents?|teachers?|monks?|worshipp?ers?|students?|child(?:ren)?|wom[ae]n|farmers?|workers?|families|family|passengers?|journalists?|aid workers?|patients?)\b/i;

  function title(i) { return String((i && (i.title_en || i.title)) || ""); }
  function clean(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n || 120); }
  function isType(t) { return Object.prototype.hasOwnProperty.call(TYPES, t); }
  function isSub(t, s) { return isType(t) && TYPES[t].indexOf(s) >= 0; }

  // rule suggestion for one report: { event_type, sub_event_type, actor1, actor2, place, fatalities } (each null when the rules
  // cannot say). parties: the conflict's party names.
  function rules(i, parties) {
    var k = String((i && i.kind) || ""), t = title(i), civ = CIVIL.test(t), et = null, se = null;
    if (/protest|rally|demonstrat|march(?:ed|es)? (?:on|against)/i.test(t)) { et = "Protests"; se = "Peaceful protest"; }
    if (/\briot/i.test(t)) { et = "Riots"; se = "Violent demonstration"; }
    if (!et) {
      if (k === "airstrike" || k === "drone") { et = "Explosions/Remote violence"; se = "Air/drone strike"; }
      else if (k === "missile" || k === "shelling") { et = "Explosions/Remote violence"; se = "Shelling/artillery/missile attack"; }
      else if (k === "ied") { et = "Explosions/Remote violence"; se = /suicide/i.test(t) ? "Suicide bomb" : /grenade/i.test(t) ? "Grenade" : "Remote explosive/landmine/IED"; }
      else if (k === "abduction") { et = "Violence against civilians"; se = "Abduction/forced disappearance"; }
      else if (k === "raid_or_arrest") { et = "Strategic developments"; se = "Arrests"; }
      else if (k === "talks") { et = "Strategic developments"; se = "Agreement"; }
      else if (k === "ground" || k === "ambush" || k === "shooting" || k === "attack") { if (civ) { et = "Violence against civilians"; se = "Attack"; } else { et = "Battles"; se = "Armed clash"; } }
      else if (k) { et = "Strategic developments"; se = "Other"; }
    }
    // actors: the conflict's parties the headline names, in the order it names them
    var low = t.toLowerCase(), named = (parties || []).map(function (p) { return { p: p, at: partyAt(low, p) }; })
      .filter(function (x) { return x.at >= 0; }).sort(function (a, b) { return a.at - b.at; }), at0 = named.length ? named[0].at : -1;
    named = named.map(function (x) { return x.p; });
    var a1 = named[0] || (et === "Protests" ? "Protesters" : et && et !== "Strategic developments" ? "Unidentified armed group" : null);
    var a2 = named[1] || (et === "Violence against civilians" ? "Civilians" : null);
    // "X claims attack": the attribution rests on the actor's own claim
    var cl = low.search(/\bclaim(?:s|ed)?\b/);
    var b1 = named[0] ? (cl > at0 ? "claimed_by_actor" : "named_by_source") : "unidentified";
    var pl = null;
    // unlocated (p "area": only a sea area or strait is named): no place is coded, it has no position
    if (i && i.geo && i.geo.la != null && i.geo.p !== "area") pl = { n: clean(i.geo.n), la: +i.geo.la, lo: +i.geo.lo, precision: i.geo.p === "province" || i.geo.p === "country" ? 3 : 1, from_fp: i.fp || null };
    var f = i && typeof i.killed === "number" && i.killed >= 0 ? i.killed : null;
    return { event_type: et, sub_event_type: se, actor1: a1 ? { name: a1, basis: b1 } : null,
      actor2: a2 ? { name: a2, basis: named[1] ? "named_by_source" : "unidentified" } : null, place: pl, fatalities: f == null ? null : { n: f, from_fp: i.fp || null } };
  }
  // where a party is named in a lowercased headline: its full name, its bracketed short form (TTP), or its first distinctive word
  function partyAt(low, p) {
    var s = String(p).toLowerCase(), m = s.match(/\(([^)]+)\)/), cands = [s.replace(/\s*\([^)]*\)/, "").trim()];
    if (m) cands.push(m[1].trim());
    // the first distinctive word of the name, and of its bracketed part ("Afghanistan (Taliban government)": Afghanistan, Taliban)
    [cands[0], m ? m[1] : ""].forEach(function (part) {
      var w = part.split(/[^\p{L}\p{N}]+/u).filter(function (x) { return x.length > 3 && !/^(government|forces|army|party|front|state|people|national|group|movement|islamic|liberation|armed)$/.test(x); });
      if (w.length) cands.push(w[0]);
    });
    var best = -1;
    cands.forEach(function (c) { if (!c) return; var re = new RegExp("(^|[^\\p{L}\\p{N}-]|(?<!anti)-)" + c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u"), x = low.search(re); if (x >= 0 && (best < 0 || x < best)) best = x; });
    return best;
  }

  // the numbers a headline gives (digits, and one to twenty spelled out)
  function figures(t) {
    var have = {};
    (String(t).match(/\d+(?:,\d{3})*/g) || []).forEach(function (x) { have[+x.replace(/,/g, "")] = 1; });
    NUMW.forEach(function (w, n) { if (new RegExp("\\b" + w + "\\b", "i").test(t)) have[n] = 1; });
    return have;
  }
  // an actor name a suggestion may use: a party, a generic actor, or words the headline itself contains
  function actorOk(name, i, parties) {
    var n = clean(name, 80); if (!n) return false;
    var l = n.toLowerCase();
    if ((parties || []).some(function (p) { return String(p).toLowerCase() === l; }) || GENERIC.some(function (g) { return g.toLowerCase() === l; })) return true;
    var low = title(i).toLowerCase(), ws = l.split(/[^\p{L}\p{N}]+/u).filter(function (w) { return w.length > 2; });
    return ws.length > 0 && ws.every(function (w) { return low.indexOf(w) >= 0; });
  }
  // checks a model's suggestion for one report field by field: { ok: {field: value}, bad: [why] }. A field that fails is left out;
  // the others still count. The headline is the only text the model saw, so every name and figure must come from it.
  function checkAi(s, i, parties) {
    var ok = {}, bad = [];
    if (!s || typeof s !== "object") return { ok: ok, bad: ["no suggestion"] };
    if (isType(s.event_type)) ok.event_type = s.event_type; else if (s.event_type != null) bad.push("event type not in the list");
    if (ok.event_type && isSub(ok.event_type, s.sub_event_type)) ok.sub_event_type = s.sub_event_type; else if (s.sub_event_type != null) bad.push("sub-event type not under the event type");
    ["actor1", "actor2"].forEach(function (f) {
      var v = s[f]; if (v == null || v === "") return;
      if (typeof v === "string" && actorOk(v, i, parties)) ok[f] = { name: clean(v, 80), basis: (parties || []).some(function (p) { return String(p).toLowerCase() === v.toLowerCase(); }) || title(i).toLowerCase().indexOf(v.toLowerCase()) >= 0 ? "named_by_source" : "unidentified" };
      else bad.push(f + " not a party, a generic actor or a name in the headline");
    });
    if (typeof s.place === "string" && s.place.trim()) {
      var p = clean(s.place, 120);
      if (title(i).toLowerCase().indexOf(p.toLowerCase()) >= 0 || (i.geo && String(i.geo.n || "").toLowerCase() === p.toLowerCase())) ok.place = p; else bad.push("place not in the headline");
    }
    if (s.fatalities != null && s.fatalities !== "") {
      var n = Number(s.fatalities), t = title(i);
      if (Number.isInteger(n) && n > 0 && n <= 100000 && figures(t)[n] && DEATH.test(t)) ok.fatalities = n; else bad.push("fatality figure not one the headline gives");
    }
    return { ok: ok, bad: bad };
  }

  // checks an analyst's coding from a decision issue. reps: Map fp -> report (the job's own copy) of the incident's reports.
  // Returns { coding } (cleaned) or { why }.
  function checkCoding(c, reps, parties) {
    if (!c || typeof c !== "object" || Array.isArray(c)) return { why: "coding must be an object" };
    var tick = Array.isArray(c.checked) ? c.checked : [];
    var miss = FIELDS.filter(function (f) { return tick.indexOf(f) < 0; });
    if (miss.length) return { why: "every field must be checked by the analyst; not checked: " + miss.join(", ") };
    if (!isType(c.event_type)) return { why: "event_type must be one of " + Object.keys(TYPES).join(", ") };
    if (!isSub(c.event_type, c.sub_event_type)) return { why: "sub_event_type must be one of " + TYPES[c.event_type].join(", ") };
    var out = { event_type: c.event_type, sub_event_type: c.sub_event_type };
    var bk = BASIS.map(function (b) { return b[0]; });
    function actor(a, f, need) {
      if (a == null) return need ? f + " is needed (use Unidentified armed group when the source names none)" : null;
      if (typeof a !== "object" || !clean(a.name, 80)) return f + " needs a name";
      if (bk.indexOf(a.basis) < 0) return f + " basis must be one of " + bk.join(", ");
      out[f] = { name: clean(a.name, 80), basis: a.basis }; return null;
    }
    var w = actor(c.actor1, "actor1", true) || actor(c.actor2, "actor2", false); if (w) return { why: w };
    if (!out.actor2) out.actor2 = null;
    var p = c.place;
    if (!p || typeof p !== "object") return { why: "place is needed" };
    if ([1, 2, 3].indexOf(p.precision) < 0) return { why: "place precision must be 1, 2 or 3" };
    var la = p.la == null ? null : Number(p.la), lo = p.lo == null ? null : Number(p.lo);
    if ((la == null) !== (lo == null) || (la != null && !(isFinite(la) && isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180))) return { why: "place coordinates must be a latitude and longitude, or none" };
    if (!clean(p.n) && la == null) return { why: "place needs a name or coordinates" };
    out.place = { n: clean(p.n), la: la == null ? null : Math.round(la * 1e5) / 1e5, lo: lo == null ? null : Math.round(lo * 1e5) / 1e5, precision: p.precision, from_fp: null };
    if (p.from_fp != null) {
      var r = reps.get(p.from_fp);
      if (!r) return { why: "the place's report is not one of this incident's reports" };
      if (!(r.geo && la != null && Math.abs(r.geo.la - la) < 1e-3 && Math.abs(r.geo.lo - lo) < 1e-3)) return { why: "the place's coordinates are not that report's pin" };
      out.place.from_fp = p.from_fp;
    }
    var f = c.fatalities;
    if (f == null || f.n == null) out.fatalities = { n: null, from_fp: null };
    else {
      var n = Number(f.n);
      if (!(Number.isInteger(n) && n >= 0 && n <= 100000)) return { why: "fatalities must be a whole number from 0 to 100000, or unknown" };
      var fr = reps.get(f.from_fp);
      if (!fr) return { why: "a fatality figure must cite one of this incident's reports (it stays as that report gives it)" };
      out.fatalities = { n: n, from_fp: f.from_fp, outlet: clean(fr.outlet, 120), reported_in_headline: typeof fr.killed === "number" ? fr.killed : null };
    }
    // what the analyst was shown for each field (untrusted, for the disposition only): its source and value
    var sh = c.shown && typeof c.shown === "object" ? c.shown : {}, shown = {};
    FIELDS.forEach(function (k) { var x = sh[k]; if (x && (x.src === "ai" || x.src === "rules")) shown[k] = { src: x.src, v: key(k, x.v) }; });
    out.shown = shown;
    out.disposition = {};
    FIELDS.forEach(function (k) { out.disposition[k] = !shown[k] ? "coded" : shown[k].v === key(k, out[k]) ? "accepted " + shown[k].src : "changed"; });
    return { coding: out };
  }
  // one comparable string per field value (for accepted vs changed)
  function key(f, v) {
    if (v == null) return "";
    if (f === "actor1" || f === "actor2") return typeof v === "object" ? clean(v.name, 80).toLowerCase() : clean(v, 80).toLowerCase();
    if (f === "place") return typeof v === "object" ? clean(v.n).toLowerCase() + "|" + (v.precision || "") : clean(v).toLowerCase();
    if (f === "fatalities") return typeof v === "object" ? (v.n == null ? "" : String(v.n)) : String(v);
    return clean(v);
  }

  // one CSV row per coded incident (ACLED-like columns), for an analyst's own download
  var CSV = ["incident_id", "conflict", "event_date", "event_type", "sub_event_type", "actor1", "actor1_basis", "actor2", "actor2_basis", "location", "latitude", "longitude",
    "geo_precision", "fatalities_reported", "fatalities_source", "reports", "sources", "decision_id", "decided_at", "analyst_reason"];
  function csvCell(v) { var s = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function csv(rows) { return [CSV.join(",")].concat(rows.map(function (r) { return CSV.map(function (k) { return csvCell(r[k]); }).join(","); })).join("\r\n") + "\r\n"; }

  /* ---------- coded event history: open datasets coded into the same categories ----------
     The events a published, open dataset already coded (UCDP GED, from 1989), shown in the incident record's ACLED-style columns.
     These are DATASET CODINGS: the dataset's own reading of media and NGO reports, mapped here by fixed, versioned rules. They are
     not analyst-confirmed incidents and never become one by being listed; the analyst's record above stays separate.
     Every dataset carries its licence, and nc:true marks one whose terms forbid commercial use, so the sold version can drop it
     (tools/nc_strip.mjs). Only keyless, openly downloadable datasets belong here. */
  var DATASETS = {
    ucdp_ged: { id: "ucdp_ged", name: "UCDP Georeferenced Event Dataset (GED)", by: "Uppsala Conflict Data Program, Uppsala University", licence: "CC BY 4.0",
      licence_url: "https://creativecommons.org/licenses/by/4.0/", nc: false, url: "https://ucdp.uu.se/downloads/",
      cite: "Sundberg, R. and Melander, E. (2013) Introducing the UCDP Georeferenced Event Dataset. Journal of Peace Research 50(4)",
      covers: "Organized violence that killed at least one person, in a conflict with 25 or more deaths in a year (state-based, non-state, one-sided)" },
    ucdp_candidate: { id: "ucdp_candidate", name: "UCDP Candidate Events Dataset (monthly, provisional)", by: "Uppsala Conflict Data Program, Uppsala University", licence: "CC BY 4.0",
      licence_url: "https://creativecommons.org/licenses/by/4.0/", nc: false, url: "https://ucdp.uu.se/downloads/",
      cite: "Hegre, H. et al. (2020) Introducing the UCDP Candidate Events Dataset. Research & Politics 7(3)",
      covers: "Provisional monthly events after the last yearly GED release; UCDP revises them in its next release" },
    mm_protest: { id: "mm_protest", name: "Mass Mobilization Protest Data", by: "David Clark and Patrick Regan (Mass Mobilization Project)", licence: "CC0 1.0",
      licence_url: "https://creativecommons.org/publicdomain/zero/1.0/", nc: false, url: "https://doi.org/10.7910/DVN/HTTWYL",
      cite: "Clark, D. and Regan, P. (2016) Mass Mobilization Protest Data. Harvard Dataverse, doi:10.7910/DVN/HTTWYL",
      covers: "Protests against governments with 50 or more people, 162 countries, 1990 to 2020, with demands and the state's response; no death figures" },
    polecat: { id: "polecat", name: "POLECAT (Political Event Classification, Attributes and Types)", by: "POLECAT project (PLOVER ontology), Harvard Dataverse", licence: "CC0 1.0",
      licence_url: "https://creativecommons.org/publicdomain/zero/1.0/", nc: false, url: "https://doi.org/10.7910/DVN/AJGVIT", machine_coded: true,
      cite: "Halterman, A. et al. (2023) PLOVER and POLECAT: A New Political Event Ontology and Dataset. Harvard Dataverse, doi:10.7910/DVN/AJGVIT",
      covers: "Events coded by software from news stories; here its protests and riots from 2021 on, after Mass Mobilization ends. Machine coding misreads some stories" }
  };
  // rule version: changes whenever the mapping below changes, so a downloaded row says which rules coded it
  var UCDP_RULES = "ucdp-acled-v1";
  // UCDP's type of violence -> the nearest ACLED event type. UCDP does not record how violence was carried out (air strike, shelling,
  // ground fighting, bomb), so the sub-event type is left blank rather than guessed.
  var UCDP_TYPE = { 1: ["Battles", "State-based"], 2: ["Battles", "Non-state"], 3: ["Violence against civilians", "One-sided"] };
  var ACTOR_TYPES = ["State forces", "Rebel group", "Non-state armed group", "Civilians"];
  // an actor's type from how UCDP names it and the type of violence: "Government of X" is a state; UCDP's state-based conflicts set a
  // government against an organized opposition (a rebel group, in ACLED's terms) or another government; in non-state and one-sided
  // violence a side that is not a government is an armed group UCDP does not sort further
  function ucdpActorType(name, type) {
    var n = String(name || "").trim();
    if (/^Government of\b/i.test(n)) return "State forces";
    if (/^Civilians$/i.test(n)) return "Civilians";
    if (+type === 1) return "Rebel group";
    return "Non-state armed group";
  }
  // UCDP where_prec (1 exact place, 2 within about 25 km, 3 district, 4 province, 5 a stretch of land or part of a country,
  // 6 the country, 7 sea or air) -> the record's geo precision 1-3
  function ucdpPrecision(p) { p = +p || 0; return p <= 1 ? 1 : p <= 3 ? 2 : 3; }
  /* one UCDP event (a history row: id, date, end, lat, lon, type, best, low, high, civ, sideA, sideB, place, province, where_prec,
     candidate; with its year file k = {sides, adm, release}) as a coded history row. scope: the history it was read from (a conflict
     id or cc/<cc>). The SHA-256 input is the same string the History of violence pop-up hashes. */
  function fromUcdp(r, k, scope) {
    var t = UCDP_TYPE[r[5]] || UCDP_TYPE[1], cand = !!r[15], ds = DATASETS[cand ? "ucdp_candidate" : "ucdp_ged"];
    var a1 = k.sides[r[10]] || "", a2 = k.sides[r[11]] || "", i1 = ucdpActorType(a1, r[5]), i2 = ucdpActorType(a2, r[5]);
    if (+r[5] === 3 && !a2) { a2 = "Civilians"; i2 = "Civilians"; }
    return { record_basis: "dataset_coded", coding_method: "human", dataset: ds.id, dataset_release: cand ? "candidate" : String(k.release || ""), source_event_id: String(r[0]),
      provisional: cand ? 1 : 0, licence: ds.licence, non_commercial: ds.nc ? 1 : 0, coding_rules: UCDP_RULES, scope: scope || "",
      event_date: r[1], end_date: r[2] || "", event_type: t[0], sub_event_type: "", source_violence_type: t[1],
      actor1: a1, inter1: i1, actor2: a2, inter2: i2, interaction: i1 + " vs " + i2,
      admin1: k.adm[r[13]] || "", location: r[12] || "", latitude: r[3], longitude: r[4], geo_precision: ucdpPrecision(r[14]), source_geo_precision: r[14],
      fatalities_best: r[6], fatalities_low: r[7], fatalities_high: r[8], fatalities_civilians: r[9], fatalities_basis: "UCDP estimate from reports",
      source_url: ds.url, sha256_input: ["ucdp", cand ? "candidate" : k.release, r[0], r[1], r[3], r[4], r[5], r[6], r[7], r[8]].join("|"), sha256: "" };
  }
  /* Mass Mobilization protests (tools/refresh_coded_protests.mjs rows: id, date, end, lat, lon, prec, violence, location, place,
     participants, identity, demands, responses). The dataset codes whether protesters used violence and how the state responded;
     that is all the rules read. */
  var MM_RULES = "mm-acled-v1";
  function mmCode(violence, responses) {
    var r = String(responses || "").toLowerCase();
    if (+violence === 1) return ["Riots", "Violent demonstration"];
    if (/\b(killings|shootings|beatings)\b/.test(r)) return ["Protests", "Excessive force against protesters"];
    if (/\b(arrests|crowd dispersal)\b/.test(r)) return ["Protests", "Protest with intervention"];
    return ["Protests", "Peaceful protest"];
  }
  function fromMm(r, f, scope) {
    var ds = DATASETS.mm_protest, t = mmCode(r[6], r[12]), riot = t[0] === "Riots", force = /\b(killings|shootings|beatings|arrests|crowd dispersal)\b/i.test(String(r[12] || ""));
    return { record_basis: "dataset_coded", coding_method: "human", dataset: ds.id, dataset_release: "2020 (final)", source_event_id: String(r[0]), provisional: 0, licence: ds.licence, non_commercial: ds.nc ? 1 : 0,
      coding_rules: MM_RULES, scope: scope || "", event_date: r[1], end_date: r[2] || "", event_type: t[0], sub_event_type: t[1], source_violence_type: "Protest" + (+r[6] === 1 ? " (protester violence)" : ""),
      actor1: (riot ? "Rioters" : "Protesters") + (r[10] ? " (" + r[10] + ")" : ""), inter1: riot ? "Rioters" : "Protesters",
      actor2: force ? "State forces" : "", inter2: force ? "State forces" : "", interaction: (riot ? "Rioters" : "Protesters") + (force ? " vs State forces" : " only"),
      admin1: "", location: r[8] || r[7] || "", latitude: r[3] == null ? "" : r[3], longitude: r[4] == null ? "" : r[4], geo_precision: r[5], source_geo_precision: r[7] || "",
      fatalities_best: "", fatalities_low: "", fatalities_high: "", fatalities_civilians: "", fatalities_basis: "not recorded by the dataset",
      demands: r[11] || "", state_response: r[12] || "", participants: r[9] || "",
      source_url: ds.url, sha256_input: ["mm", r[0], r[1], r[2] || "", r[7] || "", r[6], r[12] || ""].join("|"), sha256: "" };
  }
  /* POLECAT protests (tools/refresh_coded_polecat.mjs rows: id, date, end, lat, lon, prec, riot, place, mode, merged, role, target).
     Machine-coded: software read the stories, so the record says so in coding_method and the sub-event type stays blank (the
     software does not say whether the state intervened). */
  var PC_RULES = "polecat-acled-v1";
  function fromPolecat(r, f, scope) {
    var ds = DATASETS.polecat, riot = +r[6] === 1, mode = r[8] || "";
    return { record_basis: "dataset_coded", coding_method: "machine", dataset: ds.id, dataset_release: "Dataverse", source_event_id: String(r[0]), provisional: 0, licence: ds.licence, non_commercial: ds.nc ? 1 : 0,
      coding_rules: PC_RULES, scope: scope || "", event_date: r[1], end_date: "", event_type: riot ? "Riots" : "Protests", sub_event_type: riot ? "Violent demonstration" : "",
      source_violence_type: "PROTEST" + (mode ? " (" + mode + ")" : "") + (+r[9] > 1 ? ", " + r[9] + " machine-coded events merged" : ""),
      actor1: (riot ? "Rioters" : "Protesters") + (r[10] ? " (" + r[10] + ")" : ""), inter1: riot ? "Rioters" : "Protesters", actor2: "", inter2: "", interaction: (riot ? "Rioters" : "Protesters") + " only",
      admin1: "", location: r[7] || "", latitude: r[3] == null ? "" : r[3], longitude: r[4] == null ? "" : r[4], geo_precision: r[5], source_geo_precision: "",
      fatalities_best: "", fatalities_low: "", fatalities_high: "", fatalities_civilians: "", fatalities_basis: "not recorded by the dataset",
      demands: "", state_response: "", participants: "", target: r[11] || "",
      source_url: ds.url, sha256_input: ["polecat", r[0], r[1], r[7] || "", mode, r[9]].join("|"), sha256: "" };
  }
  var EVCSV = ["record_basis", "coding_method", "dataset", "dataset_release", "source_event_id", "provisional", "licence", "non_commercial", "coding_rules", "scope",
    "event_date", "end_date", "event_type", "sub_event_type", "source_violence_type", "actor1", "inter1", "actor2", "inter2", "interaction",
    "admin1", "location", "latitude", "longitude", "geo_precision", "source_geo_precision",
    "fatalities_best", "fatalities_low", "fatalities_high", "fatalities_civilians", "fatalities_basis", "demands", "state_response", "participants", "target", "source_url", "sha256"];
  function evCsv(rows) { return [EVCSV.join(",")].concat(rows.map(function (r) { return EVCSV.map(function (k) { return csvCell(r[k]); }).join(","); })).join("\r\n") + "\r\n"; }

  return { TYPES: TYPES, GENERIC: GENERIC, BASIS: BASIS, PRECISION: PRECISION, FIELDS: FIELDS, CSV: CSV, rules: rules, checkAi: checkAi, checkCoding: checkCoding,
    key: key, csv: csv, isType: isType, isSub: isSub,
    DATASETS: DATASETS, UCDP_RULES: UCDP_RULES, ACTOR_TYPES: ACTOR_TYPES, EVCSV: EVCSV, fromUcdp: fromUcdp, ucdpActorType: ucdpActorType, ucdpPrecision: ucdpPrecision, evCsv: evCsv,
    MM_RULES: MM_RULES, mmCode: mmCode, fromMm: fromMm, PC_RULES: PC_RULES, fromPolecat: fromPolecat };
});
