/* AXIOM OSAP: report builder core (owner 2026-11-18, thread "Design the OSAP report builder": "The formatting and
   quality/completeness needs to be unmatched. Including product rules like north seeking arrow, map scale, legend, source
   referencing per item"). Pure functions, no page access, so the same rules run in the browser and in tests/rb_core.test.mjs.
   What lives here:
   - the product model: one product (a SITREP for now) is the analyst's own draft built from clips held in the report sandbox.
     A clip is a reference, never evidence: a map snip keeps the drawn area, the base map and, per mark, the source's title,
     link, publisher, publish time, capture time, claim status and SHA-256 record fingerprint, so it can be re-rendered later and
     every item stays traceable. Nothing here changes a record, a claim status or a grade.
   - the product QC check: fixed rules (no AI) that an export must pass. A "block" stops the export unless the analyst gives a
     reason to override it; a "warn" must be acknowledged. Both are written into the release record and the printed QC annex.
   - analytic standards: ICD 203-style likelihood words and confidence levels, kept as separate fields, so a judgment always says
     how likely and how sure, and the two never blur.
   - release: each export is a numbered version with who, when, the QC result, any override reason and a SHA-256 over the
     product's canonical content (a decision record; the store is the analyst's browser, so it is attributable, not tamper-proof).
   - AI authority: every text block carries its origin. Text whose origin is "ai" must be approved by the analyst before release;
     the QC check blocks it otherwise. (AI drafting itself is a later milestone; the rule is in place first.)
   window.OSAP_RB_CORE (browser) or module.exports (Node). */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OSAP_RB_CORE = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var SCHEMA = "osap-rb/1";

  /* ICD 203 expressions of likelihood, with their ranges */
  var LIKELIHOOD = [
    ["almost-no-chance", "Almost no chance", "01-05%"],
    ["very-unlikely", "Very unlikely", "05-20%"],
    ["unlikely", "Unlikely", "20-45%"],
    ["even-chance", "Roughly even chance", "45-55%"],
    ["likely", "Likely", "55-80%"],
    ["very-likely", "Very likely", "80-95%"],
    ["almost-certain", "Almost certain", "95-99%"]
  ];
  var CONFIDENCE = [
    ["low", "Low confidence", "Sources are few, fragmentary, of doubtful reliability, or the judgment rests heavily on assumptions"],
    ["moderate", "Moderate confidence", "Credibly sourced and plausible, but not corroborated well enough for high confidence"],
    ["high", "High confidence", "Based on high-quality information from several sources, or the nature of the issue allows a solid judgment"]
  ];
  /* words that hedge without saying how likely; a key judgment should use the standard terms instead */
  var VAGUE = /\b(may|might|could|possibly|perhaps|potentially|appears? to|seems? to)\b/i;
  var LIK_WORDS = /\b(almost no chance|very unlikely|unlikely|roughly even chance|even chance|likely|very likely|almost certain(ly)?|probabl[ey]|improbabl[ey]|remote(ly)?|highly likely|highly unlikely)\b/gi;
  var SRC_TYPES = [
    ["official", "Official (government or military statement: a claim)"],
    ["media", "News media"],
    ["state-media", "State media"],
    ["wire", "Wire service"],
    ["independent", "Independent or research"],
    ["social", "Social media (unverified)"],
    ["open-data", "Open data"],
    ["sensor", "Instrument or sensor reading"],
    ["other", "Other"]
  ];
  var TEMPLATES = {
    sitrep: { name: "SITREP", long: "Situation report", code: "SR",
      sections: [["bluf", "Bottom line up front"], ["situation", "Situation"], ["kj", "Key judgments"], ["figs", "Maps and figures"],
        ["stats", "Data statistics"], ["gaps", "Intelligence gaps"], ["outlook", "Outlook and indicators to watch"], ["sources", "Sources"]] },
    /* one page made from a data set tab (assets/osap-dssit.js). Information only: no judgments, likelihood or outlook */
    dataset: { name: "Data set SITREP", long: "Open-source situation report", code: "DS",
      sections: [["bluf", "Bottom line up front"], ["map", "Map"], ["built", "What this is built from"], ["rec", "From the researched records"], ["gaps", "Gaps"], ["news", "Headlines"]] },
    /* made from a conflict tab (assets/osap-wksit.js): picked, checked and written by the analyst. Information only */
    weekly: { name: "War SITREP", long: "Open-source situation report", code: "WS",
      sections: [["bluf", "Bottom line up front"], ["map", "Map"], ["events", "Key events by area"], ["obs", "Key observations"], ["gaps", "Gaps"], ["tl", "Timeline"]] }
  };
  var LIMITS = { bluf: 700, situation: 6000, block: 4000, kj: 600, title: 140, kjs: 12, figs: 12, sources: 60, crowded: 120, staleH: 24, snipItems: 300 };

  function lik(k) { for (var i = 0; i < LIKELIHOOD.length; i++) if (LIKELIHOOD[i][0] === k) return LIKELIHOOD[i]; return null; }
  function conf(k) { for (var i = 0; i < CONFIDENCE.length; i++) if (CONFIDENCE[i][0] === k) return CONFIDENCE[i]; return null; }
  function srcType(k) { for (var i = 0; i < SRC_TYPES.length; i++) if (SRC_TYPES[i][0] === k) return SRC_TYPES[i]; return null; }
  function str(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").slice(0, n || 4000); }
  function safeUrl(u) { u = String(u || ""); return /^https?:\/\/[^\s"<>]+$/i.test(u) ? u : ""; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  var MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  /* military date-time group in Zulu: 180106Z NOV 26 */
  function dtg(ms) {
    if (!isFinite(ms) || ms == null) return "";
    var d = new Date(+ms);
    return pad(d.getUTCDate()) + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + "Z " + MON[d.getUTCMonth()] + " " + String(d.getUTCFullYear()).slice(2);
  }
  function ymd(ms) { var d = new Date(+ms); return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()); }

  /* canonical JSON: keys sorted, so the same content always hashes the same */
  function canon(v) {
    if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    return "{" + Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
  }

  /* ---------- store ---------- */
  function emptyStore() { return { schema: SCHEMA, clips: [], products: [] }; }
  function normStore(s) {
    if (!s || typeof s !== "object" || s.schema !== SCHEMA) return emptyStore();
    if (!Array.isArray(s.clips)) s.clips = [];
    if (!Array.isArray(s.products)) s.products = [];
    s.clips = s.clips.filter(function (c) { return c && typeof c.id === "string" && (c.kind === "snip" || c.kind === "source"); });
    s.products = s.products.filter(function (p) { return p && typeof p.id === "string" && TEMPLATES[p.tpl] && (p.tpl !== "dataset" || (p.ds && Array.isArray(p.ds.items))) && (p.tpl !== "weekly" || (p.ws && Array.isArray(p.ws.items) && Array.isArray(p.ws.tl) && Array.isArray(p.ws.stats))); });
    return s;
  }

  /* ---------- products ---------- */
  function nextNo(store, tpl, now) {
    var pre = "OSAP-" + TEMPLATES[tpl].code + "-" + ymd(now) + "-", n = 0;
    store.products.forEach(function (p) { if (p.no && p.no.indexOf(pre) === 0) n = Math.max(n, +p.no.slice(pre.length) || 0); });
    return pre + pad(n + 1);
  }
  function block(text, origin) { return { text: str(text), origin: origin === "ai" ? "ai" : "analyst", approved: origin !== "ai" }; }
  function newProduct(store, tpl, opts, now) {
    opts = opts || {}; tpl = TEMPLATES[tpl] ? tpl : "sitrep";
    var p = { id: opts.id || "p" + now.toString(36), tpl: tpl, no: nextNo(store, tpl, now), title: str(opts.title, LIMITS.title),
      handling: str(opts.handling || "UNCLASSIFIED // OPEN SOURCE. Built from publicly available information; not an official government product.", 300),
      aoi: str(opts.aoi, 200), author: str(opts.author, 60), asOf: now, created: now, updated: now,
      blocks: { bluf: block(""), situation: block(""), gaps: block(""), outlook: block("") },
      kjs: [], figs: [], srcs: [], releases: [] };
    return p;
  }
  function newKj(now) { return { id: "k" + now.toString(36) + Math.floor(Math.random() * 1e4).toString(36), text: "", lik: "", conf: "", origin: "analyst", approved: true }; }

  /* ---------- snips: a clip of the map. spec is data; the picture is drawn from it whenever it is shown ---------- */
  function statusOf(it) {
    if (it.kind === "open") return "Open data";
    if (it.kind === "social") return "Social media post, unverified";
    if (it.obj) return "Map object, as listed by its source";
    if (it.status === "Observed") return "Observed, not reviewed";
    if (it.claim) return "Official statement: a claim, not confirmed";
    return "Reported, not verified";
  }
  function typeOf(it) {
    if (it.kind === "open") return "open-data";
    if (it.kind === "social") return "social";
    if (it.status === "Observed") return "sensor";
    if (it.claim) return "official";
    if (it.obj) return "other";
    return "media";
  }
  /* items: from the area report's collect(): incidents I, other reports R, map objects M, each with its fingerprint (fp) */
  function makeSnip(input, now) {
    var items = (input.items || []).slice(0, LIMITS.snipItems).map(function (it) {
      return { no: str(it.no, 8), title: str(it.title, 300), url: safeUrl(it.url), src: str(it.src, 120), pub: it.t && isFinite(it.t) ? +it.t : null,
        when: str(it.when, 60), status: statusOf(it), stype: typeOf(it), layer: str(it.layer || it.group, 80), fp: /^[0-9a-f]{16,64}$/.test(it.fp || "") ? it.fp : "",
        lat: it.lat != null && isFinite(it.lat) ? +(+it.lat).toFixed(5) : null, lon: it.lon != null && isFinite(it.lon) ? +(+it.lon).toFixed(5) : null };
    });
    var marks = (input.marks || []).filter(function (m) { return m && isFinite(m.lat) && isFinite(m.lon); }).slice(0, 1500).map(function (m) {
      return { lat: +(+m.lat).toFixed(5), lon: +(+m.lon).toFixed(5), sym: str(m.sym, 40), no: str(m.no, 8), kind: str(m.kind, 20) };
    });
    var newest = items.reduce(function (x, it) { return Math.max(x, it.pub || 0); }, 0);
    return { id: input.id || "c" + now.toString(36), kind: "snip", v: 1, captured: now, dataAsOf: newest || null,
      P: (input.P || []).map(function (p) { return [+(+p[0]).toFixed(6), +(+p[1]).toFixed(6)]; }), base: str(input.base, 20), baseAttr: str(input.baseAttr, 300),
      cc: str(input.cc, 8), country: str(input.country, 80), period: str(input.period, 80), caption: str(input.caption, 400),
      legend: (input.legend || []).map(function (k) { return str(k, 40); }), dots: !!input.dots, dropped: Math.max(0, +input.dropped || 0),
      marks: marks, items: items, supersedes: input.supersedes || null, digest: "" };
  }
  /* what the snip's digest covers: everything but the digest itself and the analyst's caption (which they may edit) */
  function snipDigestInput(s) {
    var o = {}; Object.keys(s).forEach(function (k) { if (k !== "digest" && k !== "caption") o[k] = s[k]; });
    return canon(o);
  }

  /* ---------- sources: numbered references ---------- */
  /* standalone sources are S1..Sn; items in figure n are Fn.I3, Fn.R2, Fn.M1 */
  function refMap(p, clipsById) {
    var m = {};
    (p.srcs || []).forEach(function (s, i) { m["S" + (i + 1)] = { kind: "src", s: s }; });
    (p.figs || []).forEach(function (f, i) {
      var c = clipsById[f.clip]; if (!c) return;
      m["F" + (i + 1)] = { kind: "fig", c: c };
      c.items.forEach(function (it) { m["F" + (i + 1) + "." + it.no] = { kind: "item", it: it, c: c }; });
    });
    return m;
  }
  var CITE_RE = /\[((?:S\d{1,3}|F\d{1,2}(?:\.[IRM]\d{1,4})?)(?:\s*[,;]\s*(?:S\d{1,3}|F\d{1,2}(?:\.[IRM]\d{1,4})?))*)\]/g;
  function cites(text) {
    var out = []; String(text || "").replace(CITE_RE, function (m, g) { g.split(/\s*[,;]\s*/).forEach(function (r) { out.push(r); }); return m; });
    return out;
  }

  /* ---------- data statistics: fixed counts over everything the product cites from (owner 2026-11-18: "having data
     statistics is always good too"). Items shown on more than one figure count once (same SHA-256, else same link and title). */
  function stats(p, clipsById) {
    var seen = {}, rows = [];
    (p.figs || []).forEach(function (f) { var c = clipsById[f.clip]; if (c) c.items.forEach(function (it) { rows.push(it); }); });
    (p.srcs || []).forEach(function (s) { rows.push({ title: s.title, url: s.url, src: s.src, pub: s.pub, stype: s.stype || "", fp: s.fp, lat: null, standalone: 1 }); });
    rows = rows.filter(function (it) { var k = it.fp || (it.url + "|" + it.title); if (seen[k]) return false; seen[k] = 1; return true; });
    var byType = {}, bySrc = {}, days = {}, mapped = 0, linked = 0, t0 = 0, t1 = 0;
    rows.forEach(function (it) {
      var ty = it.stype || "other"; byType[ty] = (byType[ty] || 0) + 1;
      var sn = String(it.src || "").trim() || (/^https?:\/\/([^\/?#]+)/i.exec(it.url || "") || [])[1] || "Not stated"; sn = sn.replace(/^www\./, "");
      bySrc[sn] = (bySrc[sn] || 0) + 1;
      if (it.lat != null) mapped++;
      if (safeUrl(it.url)) linked++;
      if (it.pub) { t0 = t0 ? Math.min(t0, it.pub) : it.pub; t1 = Math.max(t1, it.pub); var d = new Date(it.pub).toISOString().slice(0, 10); days[d] = (days[d] || 0) + 1; }
    });
    var srcs = Object.keys(bySrc).map(function (k) { return [k, bySrc[k]]; }).sort(function (a, b) { return b[1] - a[1] || a[0].localeCompare(b[0]); });
    var types = SRC_TYPES.map(function (t) { return [t[0], t[1], byType[t[0]] || 0]; }).filter(function (t) { return t[2]; });
    /* the last 14 days that hold items, ending at the newest */
    var dayList = [];
    if (t1) for (var i = 13; i >= 0; i--) { var dd = new Date(Date.parse(new Date(t1).toISOString().slice(0, 10)) - i * 864e5).toISOString().slice(0, 10); dayList.push([dd, days[dd] || 0]); }
    var top = srcs.length ? srcs[0][1] / rows.length : 0;
    return { n: rows.length, sources: srcs.length, top: srcs.slice(0, 8), types: types, mapped: mapped, linked: linked, dated: Object.keys(days).reduce(function (x, d) { return x + days[d]; }, 0),
      from: t0 || null, to: t1 || null, days: dayList, topShare: top, official: byType.official || 0, state: byType["state-media"] || 0, social: byType.social || 0 };
  }

  /* ---------- data set SITREP: one page from one data set tab (owner 2026-12-23) ----------
     p.ds holds references copied from the tab: R1..Rn are researched records, H1..Hn are headlines (the news pool's, and the
     ones sorted into the layer automatically, which nobody has reviewed). The two are never counted together. A number belongs
     to its item for good, so leaving another item out never changes what a citation points at.
     on: 0 left out, 1 on the map only (researched records), 2 on the page as a line (and on the map where it has a position). */
  var DS_LIM = { recs: 300, heads: 200, lines: 5, stories: 12, oldDays: 30 };
  /* anything from an owner-only feature (tools/locked.mjs) stays out, whoever is signed in: a sitrep is made to be shared.
     Radar emitter records join the ordinary record list on the owner's account, and the presence tabs are owner-only data. */
  var DS_LOCKED_TABS = ["presence", "cnpresence", "rupresence", "irpresence"];
  function ownerOnly(r) {
    if (!r) return true;
    var id = String((r.src && r.src.id) || "");
    return !!(r.rfi || r.rfiId || r.locked || r.kind === "rfi" || id === "rfi" || DS_LOCKED_TABS.indexOf(r.layer) >= 0 || /(^|\/)locked\//.test(String(r.url || "") + " " + String(r.link || "")));
  }
  function timeOf(s) {
    s = String(s || ""); var day = /^\d{4}-\d\d-\d\d$/.test(s);
    var t = Date.parse(/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d$/.test(s) ? s.replace(" ", "T") + "Z" : s);
    return { ms: isFinite(t) ? t : null, day: day };
  }
  function dayTxt(ms) { var d = new Date(+ms), m = MON[d.getUTCMonth()]; return d.getUTCDate() + " " + m[0] + m.slice(1).toLowerCase() + " " + d.getUTCFullYear(); }
  var STOP = {}; "about after again against amid around been before being could from have into more most near over said says than that their them then there these they this under were what when which while will with would".split(" ").forEach(function (w) { STOP[w] = 1; });
  function tokens(s) {
    var o = {}; String(s || "").toLowerCase().split(/[^a-z0-9\u00c0-\u024f]+/).forEach(function (w) { if ((w.length > 3 || /^\d{2,}$/.test(w)) && !STOP[w]) o[w.replace(/(ies|es|s)$/, "")] = 1; });
    return Object.keys(o);
  }
  /* headlines that look like the same story: at least 3 words in common, making up 60% of the shorter one, within 5 days. Only a
     layout aid: each headline keeps its own number, link and tick, and the analyst can split it off again */
  function groupStories(heads) {
    var leads = [];
    heads.forEach(function (h) {
      var tk = tokens(h.t), hit = null;
      for (var i = 0; i < leads.length && !hit; i++) {
        var L = leads[i], n = tk.filter(function (w) { return L.set[w]; }).length;
        if (n >= 3 && n / Math.min(tk.length, L.n) >= 0.6 && Math.abs((h.pub || 0) - (L.pub || 0)) <= 5 * 864e5) hit = L;
      }
      if (hit) { h.g = hit.id; return; }
      var set = {}; tk.forEach(function (w) { set[w] = 1; }); leads.push({ id: h.id, set: set, n: Math.max(1, tk.length), pub: h.pub });
    });
  }
  function dsItem(id, o) {
    var pos = o.lat != null && o.lon != null && isFinite(o.lat) && isFinite(o.lon) && o.prec !== "none";
    return { id: id, g: "", on: 0, t: str(o.t, 300), t0: str(o.t, 300), o: str(o.o, 400), src: str(o.src, 120), url: safeUrl(o.url), pub: o.time.ms, day: o.time.day, st: str(o.st, 80),
      la: pos ? +(+o.lat).toFixed(4) : null, lo: pos ? +(+o.lon).toFixed(4) : null, place: str(o.place, 80), kind: str(o.kind, 40), mt: !!o.mt, ok: false, fp: "" };
  }
  /* input: { view, name, cc, ccName, period, box:[s,w,n,e], cover:{read,want,failed}, recs: the tab's records, pool: rows of the
     news pool [cc,date,title,orig,outlet,link,summary,flags] } */
  function makeDs(input, now) {
    var recs = [], heads = [], past = [], byKey = {}, collected = 0, skipped = 0, live = 0;
    function headline(o) {
      var u = safeUrl(o.url), had = (u && byKey["u" + u]) || byKey["t" + String(o.t).toLowerCase().trim() + "|" + o.src];
      if (had) {   /* the pool's copy of a headline the layer holds already: keep one, with whatever either knows */
        if (had.lat == null && o.lat != null) { had.lat = o.lat; had.lon = o.lon; had.prec = o.prec; had.place = o.place; }
        if (!had.o && o.o) had.o = o.o; had.mt = had.mt || o.mt; if (o.st === "State media") had.st = o.st; return;
      }
      heads.push(o); if (u) byKey["u" + u] = o; byKey["t" + String(o.t).toLowerCase().trim() + "|" + o.src] = o;
    }
    (input.recs || []).forEach(function (r) {
      if (!r || !r.title || r.sof) return;
      if (ownerOnly(r)) { skipped++; return; }
      var o = { t: r.title, o: r.orig || "", src: r.src ? r.src.name : "", url: r.url, time: timeOf(r.issued || r.ts), lat: r.lat, lon: r.lon, prec: r.prec, place: r.place || r.prov || "", kind: r.kind || "" };
      if (r.lf || r.news || r.social) {
        o.mt = !!r.orig; o.st = r.social ? "Social media, unverified" : r.type === "claim" ? "State media" : ""; headline(o); return;
      }
      if (r.live) live++;
      o.st = r.live ? "Automatic feed" : r.type === "claim" ? "Claim, not confirmed" : r.type === "observation" ? "Instrument reading" : "";
      var c = timeOf(r.recorded).ms; if (c && !r.live) collected = Math.max(collected, c);
      recs.push(o);
    });
    /* researched records dated before the period: offered, never ticked for the analyst, since they are not on the screen */
    (input.past || []).forEach(function (r) {
      if (!r || !r.title || r.sof || r.lf || r.news || r.social || r.live) return;
      if (ownerOnly(r)) { skipped++; return; }
      var c = timeOf(r.recorded).ms; if (c) collected = Math.max(collected, c);
      past.push({ t: r.title, o: r.orig || "", src: r.src ? r.src.name : "", url: r.url, time: timeOf(r.issued || r.ts), lat: r.lat, lon: r.lon, prec: r.prec, place: r.place || r.prov || "", kind: r.kind || "", past: true,
        st: r.type === "claim" ? "Claim, not confirmed" : r.type === "observation" ? "Instrument reading" : "" });
    });
    (input.pool || []).forEach(function (r) {
      var fl = String(r[7] || ""); if (!r[2]) return;
      headline({ t: r[2], o: r[3] || "", src: r[4], url: r[5], time: timeOf(r[1]), lat: null, lon: null, prec: "none", place: "", kind: "", mt: fl.indexOf("m") >= 0, st: fl.indexOf("g") >= 0 ? "State media" : "" });
    });
    function newest(a, b) { return (b.time.ms || 0) - (a.time.ms || 0); }
    recs.sort(newest); heads.sort(newest); past.sort(newest);
    var nR = recs.length, nH = heads.length;
    var R1 = recs.concat(past).slice(0, DS_LIM.recs).map(function (o, i) { var x = dsItem("R" + (i + 1), o); if (o.past) x.past = true; else x.on = i < DS_LIM.lines ? 2 : 1; return x; });
    var H1 = heads.slice(0, DS_LIM.heads).map(function (o, i) { return dsItem("H" + (i + 1), o); });
    groupStories(H1);
    /* what starts ticked: stories whose headline uses a word of the tab's own name first, then the rest, newest first in each.
       The tab's word list is wide on purpose ("fraud" files an exam scandal under Scam centers), so the plain newest are often off topic */
    var own = tokens(input.name).filter(function (w) { return !/^(center|centre|public|live|news|data|report)$/.test(w); });
    function fits(h) { var t = " " + h.t.toLowerCase(); return own.some(function (w) { return t.indexOf(w) >= 0; }); }
    var leads = H1.filter(function (h) { return !h.g; }), order = leads.filter(fits).concat(leads.filter(function (h) { return !fits(h); })).slice(0, DS_LIM.stories).map(function (h) { return h.id; });
    H1.forEach(function (h) { if (order.indexOf(h.g || h.id) >= 0) h.on = 2; });
    var cv = input.cover || {};
    return { v: 1, view: str(input.view, 40), name: str(input.name, 80), cc: str(input.cc, 8), ccName: str(input.ccName, 80), period: str(input.period, 80), made: now,
      box: (input.box || []).length === 4 ? input.box.map(function (n) { return +(+n).toFixed(4); }) : null, frame: "items",
      cover: { read: +cv.read || 0, want: +cv.want || 0, from: str(cv.from, 10), to: str(cv.to, 10), older: !!cv.older }, collected: collected || null, auto: live > 0, order: order, fit: true,
      found: { recs: nR, heads: nH, past: past.length, locked: skipped }, markers: !!input.markers, cap: "", capAuto: true, pages: 1, items: R1.concat(H1) };
  }
  var DS_CITE = /\[([RH]\d{1,3}(?:\s*[,;]\s*[RH]\d{1,3})*)\]/g;
  function dsCites(text) { var out = []; String(text || "").replace(DS_CITE, function (m, g) { g.split(/\s*[,;]\s*/).forEach(function (r) { out.push(r); }); return m; }); return out; }
  /* the lines the page prints: researched records one by one, headlines grouped by story */
  function dsLines(ds) {
    var rec = [], news = [], by = {};
    ds.items.forEach(function (it) {
      if (it.on !== 2) return;
      if (it.id[0] === "R") { rec.push({ head: it, all: [it] }); return; }
      var k = it.g || it.id;
      if (by[k]) by[k].all.push(it); else news.push(by[k] = { head: it, all: [it] });
    });
    return { rec: rec, news: news };
  }
  /* map letters: one per place a printed headline names */
  function dsLetters(ds) {
    var out = [], by = {};
    dsLines(ds).news.forEach(function (l) {
      var at = l.all.filter(function (x) { return x.la != null; })[0]; if (!at) return;
      var k = at.la.toFixed(2) + "," + at.lo.toFixed(2);
      if (!by[k]) { if (out.length >= 26) return; by[k] = { L: String.fromCharCode(65 + out.length), la: at.la, lo: at.lo, place: at.place, line: l, ids: [] }; out.push(by[k]); }
      by[k].ids.push(l.head.id);
    });
    return out;
  }
  function dsCounts(ds, asOf) {
    var R = ds.items.filter(function (x) { return x.id[0] === "R"; }), H = ds.items.filter(function (x) { return x.id[0] === "H"; });
    function max(l) { return l.reduce(function (m, x) { return Math.max(m, x.pub || 0); }, 0) || null; }
    var on = function (x) { return x.on > 0; }, r = R.filter(on), h = H.filter(on), nr = max(r), nh = max(h);
    return { recs: r.length, recsAll: Math.max(ds.found.recs + (ds.found.past || 0), R.length), past: r.filter(function (x) { return x.past; }).length, heads: h.length, headsAll: Math.max(ds.found.heads, H.length), newRec: nr, newHead: nh,
      recDays: nr ? Math.max(0, Math.floor((asOf - nr) / 864e5)) : null, headH: nh ? Math.max(0, Math.floor((asOf - nh) / 36e5)) : null,
      recMapped: r.filter(function (x) { return x.la != null; }).length, headUnplaced: dsLines(ds).news.filter(function (l) { return !l.all.some(function (x) { return x.la != null; }); }).length, stories: dsLines(ds).news.length };
  }
  /* a tab that also takes live feeds (quakes, warnings) holds records nobody researched: they are then just called records */
  function dsWord(ds) { return ds.auto ? "record" : "researched record"; }
  function pl(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }
  /* the draft wording, by fixed rules, from counts and the newest headline only. It is replaced as items are ticked until the
     analyst types in the box */
  function dsAutoText(ds, asOf) {
    var c = dsCounts(ds, asOf), L = dsLines(ds).news[0], b = [], g = [];
    if (L) b.push("Newest headline on this page: \u201c" + L.head.t.replace(/^["\u201c\u201d\s]+|["\u201c\u201d.\s]+$/g, "") + "\u201d (" + dsOutlet(L.head.src) + ") [" + L.head.id + "].");
    if (c.heads) b.push("This page carries " + pl(c.heads, "headline") + " on " + ds.name.toLowerCase() + " filed under " + ds.ccName + ", as each outlet reports them; none is verified here.");
    if (c.recs) b.push("It also draws on " + pl(c.recs, dsWord(ds)) + (c.past ? ", " + (c.past === c.recs ? "all" : c.past) + " dated before this period" : "") + ", the newest dated " + (c.newRec ? dayTxt(c.newRec) : "not stated") + (c.recDays > DS_LIM.oldDays ? ", " + c.recDays + " days ago, so it shows what was reported then, not what is happening now." : "."));
    if (c.heads) g.push("No headline here is independently confirmed in this report.");
    if (c.recs && c.recDays > DS_LIM.oldDays) g.push("What has changed at the places in the records since " + dayTxt(c.newRec) + " is not known from these records.");
    if (c.headUnplaced) g.push((c.headUnplaced === c.stories ? "None of the stories below names" : c.headUnplaced + " of the " + c.stories + " stories below do not name") + " a place that could be mapped.");
    if (c.heads) g.push("Reporting filed only under another country is not counted.");
    var m = [];
    if (c.recMapped) m.push("Yellow circles are " + dsWord(ds) + "s; the number is how many records, not sites. " + c.recMapped + " of " + c.recs + " have a position.");
    if (dsLetters(ds).length) m.push("Blue squares are places this page\u2019s headlines name, not confirmed locations.");
    if (!m.length) m.push("Nothing on this page has a position to show.");
    return { bluf: b.join(" "), gaps: g.join("\n"), cap: m.join(" ") };
  }
  function dsOutlet(s) { return String(s || "").replace(/\s*\((?:via|from) [^)]*\)\s*$/i, "").replace(/ on MSN$/, "").trim() || "Outlet not stated"; }
  /* the check for a data set SITREP: information only */
  var JUDGE = /\b(we (?:assess|judge|believe)|assess(?:es|ed|ment)?|(?:low|moderate|high) confidence|key judg)/i;
  function qcDataset(p, now) {
    var out = [], ds = p.ds || { items: [], cover: {}, found: {} }, b = p.blocks || {}, by = {}, lines = dsLines(ds), c = dsCounts(ds, p.asOf);
    function add(sev, id, where, msg) { out.push({ sev: sev, id: id, where: where, msg: msg }); }
    function t(k) { return String((b[k] && b[k].text) || "").trim(); }
    ds.items.forEach(function (x) { by[x.id] = x; });
    if (!String(p.title || "").trim()) add("block", "H1", "Header", "Give the page a title.");
    if (!/^OSAP-[A-Z]{2}-\d{8}-\d{2,}$/.test(p.no || "")) add("block", "H2", "Header", "The product number is missing or malformed.");
    if (!isFinite(p.asOf) || !p.asOf) add("block", "H3", "Header", "Set the as-of time.");
    else if (p.asOf > now + 5 * 60e3) add("block", "H3", "Header", "The as-of time is in the future.");
    if (!lines.rec.length && !lines.news.length) add("block", "P1", "Reports", "Tick at least one report to print.");
    if (!t("bluf")) add("block", "A1", "BLUF", "Write the bottom line: what was reported, by whom.");
    else {
      if (b.bluf.auto) add("warn", "A12", "BLUF", "This is still the automatic wording. Say what was reported in your own words, or keep it.");
      if (t("bluf").length > LIMITS.bluf) add("warn", "A2", "BLUF", "The BLUF runs " + t("bluf").length + " characters; keep it under " + LIMITS.bluf + ".");
      if (!dsCites(t("bluf")).length) add("warn", "A3", "BLUF", "The BLUF cites nothing. Add a number from the list, such as [H1].");
    }
    if (!t("gaps")) add("warn", "A8", "Gaps", "Say what is not known.");
    [["bluf", "BLUF"], ["gaps", "Gaps"]].forEach(function (k) {
      dsCites(t(k[0])).forEach(function (r) { if (!by[r] || by[r].on !== 2) add("block", "S1", k[1], "[" + r + "] is not on the page. Tick it, or take the number out."); });
    });
    if (Object.keys(b).some(function (k) { return b[k] && b[k].origin === "ai" && !b[k].approved && t(k); })) add("block", "A11", "Text", "AI-drafted text not yet approved by the analyst.");
    /* information only: open-source situation reports carry no judgments (owner 2026-11-30) */
    var typed = [["BLUF", t("bluf")], ["Gaps", t("gaps")], ["Map caption", ds.capAuto ? "" : ds.cap]].concat(ds.items.filter(function (x) { return x.on === 2 && x.t !== x.t0; }).map(function (x) { return [x.id, x.t]; }));
    typed.forEach(function (x) { var quoted = String(x[1] || "").replace(/\u201c[^\u201d]*\u201d|"[^"]*"/g, ""), m = quoted.match(LIK_WORDS) || quoted.match(JUDGE); if (m) add("warn", "I1", x[0], "\u201c" + m[0] + "\u201d reads as a judgment. This page is information only: say who reported it."); });
    var cv = ds.cover || {};
    if (cv.want && cv.read < cv.want) add("warn", "C1", "Coverage", "Only " + cv.read + " of " + cv.want + " days of news in this period could be read. The page says so.");
    if (cv.older) add("warn", "C2", "Coverage", "The period starts before the oldest day of news OSAP keeps, so older headlines are missing. The page says so.");
    if (c.recs && c.recDays > DS_LIM.oldDays) add("warn", "C3", "Records", "The newest one is " + c.recDays + " days old. The page prints that age.");
    var mt = ds.items.filter(function (x) { return x.on === 2 && x.mt && !x.ok && x.t === x.t0; });
    if (mt.length) add("warn", "T1", "Translations", pl(mt.length, "machine-translated line") + " not checked against the original (" + mt.slice(0, 6).map(function (x) { return x.id; }).join(", ") + (mt.length > 6 ? "\u2026" : "") + "). The page marks " + (mt.length === 1 ? "it" : "them") + ".");
    ds.items.forEach(function (x) { if (x.on !== 2) return; if (!String(x.t || "").trim()) add("block", "S2", x.id, "The line is empty."); if (!x.url) add("warn", "S3", x.id, "No link to the source."); });
    if (ds.pages > 1) add("warn", "L3", "Length", "This runs to " + ds.pages + " pages. Leave some lines out to keep it to one.");
    return out;
  }

  /* ---------- war SITREP: made from a conflict tab, by hand, without leaving OSAP (owner 2027-01-02: "let's close the gap") ----------
     p.ws holds what the analyst picked from the tab and wrote about it. Each item and timeline line carries its own sources, and each
     source carries the time the analyst opened it and found that it says what the line says (ok). Nothing is ticked for them.
     Information only: no judgments, likelihood or outlook. K1..Kn are items, T1..Tn timeline lines; numbers are never reused. */
  var WS_LIM = { items: 40, tl: 80, srcs: 6, stats: 4, letters: 26, days: 31, cand: 20000 };
  function wsSrc(c) {
    return { t0: str(c.t, 300), o: str(c.o, 400), src: str(c.src, 120), url: safeUrl(c.url), pub: isFinite(c.pub) && c.pub ? +c.pub : null, st: str(c.st, 80), mt: !!c.mt, fp: /^[0-9a-f]{16,64}$/.test(c.fp || "") ? c.fp : "", ok: null };
  }
  function newWs(input, now) {
    return { v: 1, cf: str(input.cf, 60), name: str(input.name, 120), ccs: (input.ccs || []).map(function (x) { return str(x, 4); }).slice(0, 30),
      sides: (input.sides || []).map(function (x) { return str(x, 60); }).filter(Boolean).slice(0, 8), bounds: input.bounds || null, from: +input.from, to: +input.to, made: now,
      n: 0, items: [], tl: [], stats: [], zoom: "items", cap: "", cover: null, pages: 1 };
  }
  /* what the picker offers: the tab's reports and, when words are typed, all news filed under the conflict's countries. One link once.
     input: { from, to, items: the tab's, pool: news index rows [cc,date,title,orig,outlet,link,summary,flags], ccs } */
  function wsCandidates(input) {
    var out = [], seen = {}, c = { tab: 0, silent: 0, locked: 0, pool: 0 };
    function add(o) { var k = o.url || o.t + "|" + o.src; if (seen[k]) { var h = seen[k]; if (h.la == null && o.la != null) { h.la = o.la; h.lo = o.lo; h.place = o.place; } return false; } seen[k] = o; o.id = "C" + out.length; out.push(o); return true; }
    (input.items || []).forEach(function (i) {
      var r = i._r || i, t = timeOf(i.date); if (!i.title || t.ms == null || t.ms < input.from || t.ms > input.to) return;
      if (ownerOnly(r)) { c.locked++; return; }
      c.tab++;
      /* a post OSAP holds only as a link (no text) says nothing that could be read here */
      if (i.notext) { c.silent++; return; }
      /* a place known only to the province keeps its name but no position: a ring there would say more than the report does */
      var g = i.geo || {}, pos = g.la != null && g.lo != null && isFinite(g.la) && isFinite(g.lo) && g.p !== "province";
      add({ t: str(i.title_en || i.title, 300), o: i.title_en && i.title_en !== i.title ? str(i.title, 400) : "", mt: !!i.title_en && i.title_en !== i.title || !!i.mt, src: str(i.outlet || (i.src && i.src.name), 120), url: safeUrl(i.link || i.url), pub: t.ms, kind: str(i.kind, 40), side: str(i.side, 20),
        st: i.state ? "State or military account" : i.via === "Telegram" ? "Social media, unverified" : "", la: pos ? +(+g.la).toFixed(4) : null, lo: pos ? +(+g.lo).toFixed(4) : null, place: str(g.n, 80), fp: i.fp || "", from: "tab" });
    });
    (input.pool || []).forEach(function (r) {
      var t = timeOf(r[1]), fl = String(r[7] || ""); if (!r[2] || t.ms == null || t.ms < input.from || t.ms > input.to) return;
      if (!String(r[0] || "").split(",").some(function (x) { return (input.ccs || []).indexOf(x) >= 0; })) return;
      if (add({ t: str(r[2], 300), o: str(r[3], 400), mt: fl.indexOf("m") >= 0, src: str(r[4], 120), url: safeUrl(r[5]), pub: t.ms, kind: "", side: "", st: fl.indexOf("g") >= 0 ? "State media" : "", la: null, lo: null, place: "", fp: "", from: "news" })) c.pool++;
    });
    out.sort(function (a, b) { return b.pub - a.pub; }); c.cut = Math.max(0, out.length - WS_LIM.cand); out = out.slice(0, WS_LIM.cand);
    return { rows: out, counts: c };
  }
  /* headlines about one story under one line, with how many outlets carry it; a reading aid, nothing is merged */
  function wsGroups(rows) {
    /* the same rule as groupStories, found through a word index: a war tab and its countries' news can be ten thousand headlines */
    var at = {}, leads = [];
    rows.forEach(function (r) {
      var tk = tokens(r.t), n = {}, hit = -1; r.g = "";
      tk.forEach(function (w) { (Object.prototype.hasOwnProperty.call(at, w) ? at[w] : []).forEach(function (i) { n[i] = (n[i] || 0) + 1; }); });
      Object.keys(n).forEach(function (i) { i = +i; var L = leads[i]; if (n[i] >= 3 && n[i] / Math.min(tk.length, L.n) >= 0.6 && Math.abs(r.pub - L.pub) <= 5 * 864e5 && (hit < 0 || i < hit)) hit = i; });
      if (hit >= 0) { r.g = leads[hit].id; return; }
      leads.push({ id: r.id, n: Math.max(1, tk.length), pub: r.pub }); tk.forEach(function (w) { if (!Object.prototype.hasOwnProperty.call(at, w)) at[w] = []; at[w].push(leads.length - 1); });
    });
    var by = {}, out = [];
    rows.forEach(function (r) { var k = r.g || r.id; if (!by[k]) { by[k] = { lead: r, all: [] }; out.push(by[k]); } by[k].all.push(r); });
    out.forEach(function (g) { var o = {}; g.all.forEach(function (r) { o[dsOutlet(r.src).toLowerCase()] = 1; }); g.outlets = Object.keys(o).length; });
    return out;
  }
  function wsAdd(ws, cands, where) {
    var c = cands[0], list = where === "tl" ? ws.tl : ws.items; if (!c || list.length >= (where === "tl" ? WS_LIM.tl : WS_LIM.items)) return null;
    ws.n++;
    var it = { id: (where === "tl" ? "T" : "K") + ws.n, t: c.t, srcs: cands.slice(0, WS_LIM.srcs).map(wsSrc) };
    if (where === "tl") { it.at = c.pub ? new Date(c.pub).toISOString().slice(0, 10) : ""; it.hm = ""; }
    else { it.sec = ""; it.side = ""; it.la = c.la; it.lo = c.lo; it.place = str(c.place, 80); it.map = c.la != null; it.bx = null; it.by = null; }
    list.push(it); return it;
  }
  function wsSecs(ws) {
    var by = {}, out = []; ws.items.forEach(function (i) { var k = String(i.sec || "").trim(); if (!by[k]) { by[k] = { name: k, items: [] }; out.push(by[k]); } by[k].items.push(i); }); return out;
  }
  /* map letters follow the page's reading order, so they run A, B, C down the page; items at one place share a letter */
  function wsLetters(ws) {
    var out = [], by = {};
    wsSecs(ws).forEach(function (s) { s.items.forEach(function (i) {
      if (!i.map || i.la == null || i.lo == null) return; var k = i.la.toFixed(2) + "," + i.lo.toFixed(2);
      if (!by[k]) { if (out.length >= WS_LIM.letters) return; by[k] = { L: String.fromCharCode(65 + out.length), la: i.la, lo: i.lo, item: i, ids: [] }; out.push(by[k]); }
      by[k].ids.push(i.id);
    }); });
    return out;
  }
  function wsTl(ws) { return ws.tl.slice().sort(function (a, b) { var x = (a.at || "9") + (a.hm || ""), y = (b.at || "9") + (b.hm || ""); return x < y ? -1 : x > y ? 1 : 0; }); }
  /* an earlier SITREP's timeline, its ticks kept: those sources were opened when it was made. Lines already here (same link) stay one */
  function wsCarry(ws, old) {
    var have = {}, n = 0; ws.tl.forEach(function (t) { t.srcs.forEach(function (s) { if (s.url) have[t.at + s.url] = 1; }); });
    wsTl(old).forEach(function (t) { if (ws.tl.length >= WS_LIM.tl || t.srcs.some(function (s) { return have[t.at + s.url]; })) return; ws.n++; n++; var x = JSON.parse(JSON.stringify(t)); x.id = "T" + ws.n; x.old = true; ws.tl.push(x); });
    return n;
  }
  var WS_CITE = /\[(K\d{1,4}(?:\s*[,;]\s*K\d{1,4})*)\]/g;
  function wsCites(text) { var out = []; String(text || "").replace(WS_CITE, function (m, g) { g.split(/\s*[,;]\s*/).forEach(function (r) { out.push(r); }); return m; }); return out; }
  var WS_REL = /\b(today|yesterday|tomorrow|tonight|overnight(?! (?:into|to|on) \d)|last night|this morning|this week|last week|recently|currently|(?:on|last|next) (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;
  var WS_HYPE = /\b(breaking|exclusive|fastest|first to report|shocking|massive|unprecedented)\b/i;
  var WS_COUNT = /\b\d[\d,.]*\s*(?:people|civilians|soldiers|troops|personnel|drones|missiles|rockets|aircraft|tanks|strikes|attacks|clashes|killed|dead|injured|wounded|%|percent)/i;
  var WS_SAID = /\b(say|says|said|according to|claims?|claimed|report(?:s|ed)?|counts?|counted|announced|states?|stated|told|wrote|writes|puts?)\b/i;
  function qcWeekly(p, now) {
    var out = [], ws = p.ws || { items: [], tl: [], stats: [] }, b = p.blocks || {}, by = {};
    function add(sev, id, where, msg) { out.push({ sev: sev, id: id, where: where, msg: msg }); }
    function t(k) { return String((b[k] && b[k].text) || "").trim(); }
    ws.items.forEach(function (x) { by[x.id] = x; });
    if (!String(p.title || "").trim()) add("block", "H1", "Header", "Give the SITREP a title.");
    if (!/^OSAP-[A-Z]{2}-\d{8}-\d{2,}$/.test(p.no || "")) add("block", "H2", "Header", "The product number is missing or malformed.");
    if (!isFinite(p.asOf) || !p.asOf) add("block", "H3", "Header", "Set the as-of time.");
    else if (p.asOf > now + 5 * 60e3) add("block", "H3", "Header", "The as-of time is in the future.");
    if (!isFinite(ws.from) || !isFinite(ws.to) || ws.from >= ws.to) add("block", "H7", "Period", "The period needs a start before its end.");
    else if (p.asOf && ws.to > p.asOf) add("warn", "H8", "Period", "The period ends after the as-of time.");
    if (!t("bluf")) add("block", "A1", "BLUF", "Write the bottom line: what was reported, by whom.");
    else { if (t("bluf").length > LIMITS.bluf) add("warn", "A2", "BLUF", "The BLUF runs " + t("bluf").length + " characters; keep it under " + LIMITS.bluf + "."); if (!wsCites(t("bluf")).length) add("warn", "A3", "BLUF", "The BLUF cites no item. Add a number from the list, such as [K1]."); }
    if (!t("gaps")) add("warn", "A8", "Gaps", "Say what is not known.");
    if (!ws.items.length) add("block", "P1", "Key events", "Add at least one report from the list.");
    function srcs(w, x) {
      var ok = x.srcs.filter(function (s) { return s.ok; }).length, link = x.srcs.filter(function (s) { return safeUrl(s.url); }).length;
      if (!x.srcs.length || !link) add("block", "S2", w, "No source link.");
      else if (!ok) add("block", "S7", w, "No source has been opened and ticked. Open one, and tick it only if it says this.");
      else if (ok < x.srcs.length) add("warn", "S8", w, pl(x.srcs.length - ok, "more source") + " not opened: " + (x.srcs.length - ok === 1 ? "it is" : "they are") + " left off the page.");
      if (ok && x.srcs.every(function (s) { return !s.ok || /^State/.test(s.st); }) && !WS_SAID.test(x.t)) add("warn", "S9", w, "Only a state or military account backs this. Say whose claim it is.");
    }
    ws.items.forEach(function (x) {
      var w = x.id, tx = String(x.t || "").trim();
      if (!tx) add("block", "P2", w, "The text is empty.");
      srcs(w, x);
      if (x.srcs.some(function (s) { return s.t0 === tx; })) add("warn", "P3", w, "This is still the outlet’s headline. Write what the article says, in your own words.");
      if (WS_COUNT.test(tx) && !WS_SAID.test(tx)) add("warn", "S5", w, "A figure without saying whose it is. Figures from governments and militaries are claims.");
      if (!String(x.sec || "").trim()) add("warn", "P4", w, "No area heading.");
      if (x.map && x.la == null) add("block", "M1", w, "It is ticked for the map but has no position.");
      else if (x.map && !(Math.abs(x.la) <= 90 && Math.abs(x.lo) <= 180)) add("block", "M1", w, "Its map position is not a real latitude and longitude.");
      if (x.map && x.la != null && !String(x.place || "").trim()) add("warn", "M2", w, "Its map callout has no place name.");
      if (x.srcs.length && x.srcs.every(function (s) { return s.pub && (s.pub < ws.from || s.pub > ws.to); })) add("warn", "P5", w, "Every source is dated outside the period.");
    });
    ws.tl.forEach(function (x) {
      var w = "Timeline " + x.id;
      if (!String(x.t || "").trim()) add("block", "P2", w, "The text is empty.");
      if (!/^\d{4}-\d\d-\d\d$/.test(x.at || "") || !isFinite(Date.parse(x.at))) add("block", "L1", w, "Set the day it happened.");
      srcs(w, x);
    });
    if (!ws.tl.length) add("warn", "L2", "Timeline", "The timeline is empty. A SITREP on a running conflict ends with one.");
    ws.stats.forEach(function (s, i) { if (!String(s.b || "").trim() || !String(s.s || "").trim()) add("block", "N1", "Figure " + (i + 1), "Give the number and what it counts, or remove it."); else if (!s.auto && !wsCites(s.s).length) add("warn", "N2", "Figure " + (i + 1), "It cites no item. Add a number such as [K1]."); });
    var typed = [["BLUF", t("bluf")], ["Key observations", t("obs")], ["Gaps", t("gaps")], ["Map caption", String(ws.cap || "")]].concat(ws.items.map(function (x) { return [x.id, String(x.t || "")]; }), ws.tl.map(function (x) { return ["Timeline " + x.id, String(x.t || "")]; }), ws.stats.map(function (s, i) { return ["Figure " + (i + 1), String(s.s || "")]; }));
    typed.forEach(function (x) {
      wsCites(x[1]).forEach(function (r) { if (!by[r]) add("block", "S1", x[0], "[" + r + "] is not in this SITREP."); });
      var m = x[1].match(JUDGE) || (x[1].replace(/[“"][^”"]*[”"]/g, "").match(LIK_WORDS) || null);
      if (m) add("warn", "J1", x[0], "“" + m[0] + "” reads as a judgment. A SITREP carries information only; say who said it, or take it out.");
      m = x[1].match(WS_REL); if (m) add("warn", "J2", x[0], "“" + m[0] + "” goes stale. Give the date.");
      m = x[1].match(WS_HYPE); if (m) add("warn", "J3", x[0], "“" + m[0] + "” is a selling word. Take it out.");
    });
    if (Object.keys(b).some(function (k) { return b[k] && b[k].origin === "ai" && !b[k].approved && t(k); })) add("block", "A11", "Text", "AI-drafted text not yet approved by the analyst.");
    if (ws.pages > 3) add("warn", "G1", "Length", "It runs to " + ws.pages + " pages. Two is the aim.");
    return out;
  }

  /* ---------- the product QC check ---------- */
  function qc(p, clipsById, now) {
    if (p.tpl === "dataset") return qcDataset(p, now);
    if (p.tpl === "weekly") return qcWeekly(p, now);
    var out = [], T = TEMPLATES[p.tpl] || TEMPLATES.sitrep, refs = refMap(p, clipsById), used = {};
    function add(sev, id, where, msg) { out.push({ sev: sev, id: id, where: where, msg: msg }); }
    function trim(s) { return String(s || "").trim(); }
    function sentences(s) { return trim(s) ? trim(s).split(/(?<=[.!?])\s+(?=[A-Z0-9"(])/).length : 0; }
    function checkCites(text, where) {
      cites(text).forEach(function (r) { used[r] = 1; if (/^F\d+\./.test(r)) used[r.split(".")[0]] = 1; if (!refs[r]) add("block", "S1", where, "Citation [" + r + "] does not match any source or figure item in this product."); });
    }
    /* header */
    if (!trim(p.title)) add("block", "H1", "Header", "Give the product a title.");
    if (!/^OSAP-[A-Z]{2}-\d{8}-\d{2,}$/.test(p.no || "")) add("block", "H2", "Header", "The product number is missing or malformed.");
    if (!isFinite(p.asOf) || !p.asOf) add("block", "H3", "Header", "Set the as-of date-time group.");
    else if (p.asOf > now + 5 * 60e3) add("block", "H3", "Header", "The as-of time is in the future.");
    if (!trim(p.handling)) add("block", "H4", "Header", "Add the handling line.");
    if (!trim(p.aoi)) add("warn", "H5", "Header", "Name the area or country of interest.");
    if (!trim(p.author)) add("warn", "H6", "Header", "Add the author or call sign, so readers know whose judgments these are.");
    /* bottom line */
    var b = p.blocks || {}, bl = trim(b.bluf && b.bluf.text);
    if (!bl) add("block", "A1", T.sections[0][1], "Write the bottom line up front: what happened, why it matters, what comes next.");
    else {
      if (bl.length > LIMITS.bluf || sentences(bl) > 4) add("warn", "A2", T.sections[0][1], "The BLUF runs " + sentences(bl) + " sentences and " + bl.length + " characters; keep it to 4 sentences and " + LIMITS.bluf + " characters.");
      if (!cites(bl).length) add("warn", "A3", T.sections[0][1], "The BLUF cites no source. Add [S1] or [F1.I2] style references.");
      checkCites(bl, T.sections[0][1]);
    }
    /* situation: figures need sources */
    var sit = trim(b.situation && b.situation.text);
    if (!sit) add("warn", "A10", "Situation", "The situation section is empty.");
    else {
      if (sit.length > LIMITS.situation) add("warn", "L2", "Situation", "The situation runs " + sit.length + " characters; a SITREP should read in two minutes.");
      sit.split(/\n\s*\n|\n/).forEach(function (para, i) {
        if (/\b\d[\d,.]*\s*(killed|dead|injured|wounded|missing|displaced|arrested|people|troops|soldiers|civilians|%|percent|aircraft|vessels|drones|missiles|rockets)\b/i.test(para) && !cites(para).length)
          add("warn", "S5", "Situation, paragraph " + (i + 1), "A figure without a citation. Say whose figure it is: government figures are claims.");
      });
      checkCites(sit, "Situation");
    }
    /* key judgments */
    var kjs = p.kjs || [];
    if (!kjs.length) add("block", "A4", "Key judgments", "Add at least one key judgment.");
    if (kjs.length > LIMITS.kjs) add("warn", "A4", "Key judgments", "More than " + LIMITS.kjs + " key judgments; keep the ones that change a decision.");
    kjs.forEach(function (k, i) {
      var w = "Key judgment " + (i + 1), t = trim(k.text);
      if (!t) { add("block", "A5", w, "The judgment is empty."); return; }
      if (!lik(k.lik)) add("block", "A5", w, "Pick a likelihood word (ICD 203 scale).");
      if (!conf(k.conf)) add("block", "A5", w, "Pick a confidence level: low, moderate or high.");
      if (!cites(t).length) add("block", "A5", w, "Cite the sources the judgment rests on.");
      var said = (t.match(LIK_WORDS) || []).map(function (x) { return x.toLowerCase(); });
      var picked = lik(k.lik) ? lik(k.lik)[1].toLowerCase() : "";
      var clash = said.filter(function (x) { return picked && !new RegExp("(^|\\s)" + x + "$").test(picked); });
      if (clash.length) add("warn", "A6", w, "The text says \"" + clash[0] + "\" but the likelihood picked is \"" + lik(k.lik)[1] + "\". Use one.");
      if (VAGUE.test(t)) add("warn", "A6", w, "\"" + t.match(VAGUE)[0] + "\" hedges without saying how likely. The likelihood word does that job.");
      if (t.length > LIMITS.kj) add("warn", "A7", w, "Long judgment (" + t.length + " characters). State it, then support it in the situation.");
      checkCites(t, w);
    });
    if (!trim(b.gaps && b.gaps.text)) add("warn", "A8", "Intelligence gaps", "Say what is not known and what would change the judgments.");
    else checkCites(b.gaps.text, "Intelligence gaps");
    if (!trim(b.outlook && b.outlook.text)) add("warn", "A9", "Outlook", "Name the indicators to watch.");
    else checkCites(b.outlook.text, "Outlook");
    /* AI authority: no AI text leaves unapproved */
    Object.keys(b).forEach(function (k) { if (b[k] && b[k].origin === "ai" && !b[k].approved && trim(b[k].text)) add("block", "A11", k, "AI-drafted text not yet approved by the analyst."); });
    kjs.forEach(function (k, i) { if (k.origin === "ai" && !k.approved) add("block", "A11", "Key judgment " + (i + 1), "AI-drafted judgment not yet approved by the analyst."); });
    /* figures */
    var figs = p.figs || [];
    if (figs.length > LIMITS.figs) add("warn", "F7", "Maps and figures", "More than " + LIMITS.figs + " figures.");
    figs.forEach(function (f, i) {
      var w = "Figure " + (i + 1), c = clipsById[f.clip];
      if (!c) { add("block", "F0", w, "The snip this figure shows is no longer in the sandbox."); return; }
      if (!trim(f.caption || c.caption)) add("block", "F1", w, "Write a caption: what the map shows and why it is here.");
      if (!c.P || c.P.length < 3) add("block", "F1", w, "The snip has no area.");
      if (!trim(c.baseAttr)) add("block", "F2", w, "Base map credit missing.");
      if (!c.captured) add("block", "F3", w, "Capture time missing.");
      /* the legend must list exactly the symbols on the map */
      var shown = {}; c.marks.forEach(function (m) { if (m.sym) shown[m.sym] = 1; });
      var extra = (c.legend || []).filter(function (k) { return !shown[k]; }), missing = Object.keys(shown).filter(function (k) { return (c.legend || []).indexOf(k) < 0; });
      if (extra.length) add("block", "F4", w, "The legend lists symbols the map does not show (" + extra.join(", ") + "). Re-render the snip.");
      if (missing.length) add("block", "F4", w, "Symbols on the map are missing from the legend (" + missing.join(", ") + "). Re-render the snip.");
      if (c.marks.length > LIMITS.crowded) add("warn", "F5", w, c.marks.length + " marks: the map will be hard to read. Snip a smaller area or a shorter period.");
      if (c.dropped) add("warn", "F5", w, c.dropped + " items inside the area did not fit on this snip (" + LIMITS.snipItems + " at most). Snip a smaller area or a shorter period.");
      if (!c.marks.length) add("warn", "F6", w, "The map shows no marks.");
      if (p.asOf && c.captured && p.asOf - c.captured > LIMITS.staleH * 3600e3) add("warn", "F8", w, "Snipped " + Math.round((p.asOf - c.captured) / 3600e3) + " h before the product's as-of time. Re-render it to bring it up to date.");
      var noFp = c.items.filter(function (it) { return !it.fp; }).length;
      if (noFp) add("warn", "S3", w, noFp + " item" + (noFp === 1 ? "" : "s") + " without a SHA-256 fingerprint.");
      var noLink = c.items.filter(function (it) { return !it.url; }).length;
      if (noLink) add("warn", "S3", w, noLink + " item" + (noLink === 1 ? "" : "s") + " without a source link (listed as such).");
      if (!c.digest) add("warn", "S3", w, "The snip has no SHA-256 digest (this browser could not compute one).");
    });
    /* standalone sources */
    (p.srcs || []).forEach(function (s, i) {
      var w = "Source S" + (i + 1);
      if (!trim(s.title)) add("block", "S2", w, "Source title missing.");
      if (!safeUrl(s.url) && !trim(s.nolink)) add("warn", "S3", w, "No link. Say where the source can be found.");
      if (!srcType(s.stype)) add("warn", "S4", w, "Mark the source type (official, media, state media, wire, independent, social, open data, sensor).");
      if (!s.pub) add("warn", "S3", w, "Publish time unknown.");
      if (!s.fp) add("warn", "S3", w, "No SHA-256 fingerprint.");
      if (!used["S" + (i + 1)]) add("warn", "S6", w, "Listed but never cited.");
    });
    /* data balance: a product that leans on one source, or mostly on official claims, says so */
    var st = stats(p, clipsById);
    if (st.n >= 5 && st.topShare > 0.5) add("warn", "D1", "Data statistics", Math.round(st.topShare * 100) + "% of the items come from one source (" + st.top[0][0] + "). Say so in the judgments, or add independent sources.");
    if (st.n >= 5 && (st.official + st.state) / st.n > 0.5) add("warn", "D2", "Data statistics", "Most items are official or state-media claims (" + (st.official + st.state) + " of " + st.n + "). Treat the picture as the government's account.");
    figs.forEach(function (f, i) { if (!used["F" + (i + 1)]) add("warn", "F9", "Figure " + (i + 1), "Not referred to in the text. Cite [F" + (i + 1) + "] or an item on it."); });
    return out;
  }
  function qcSummary(list) {
    var b = list.filter(function (x) { return x.sev === "block"; }).length, w = list.length - b;
    return { blocks: b, warns: w, pass: b === 0 };
  }

  /* ---------- release ---------- */
  /* what a release's digest covers: the product content and the digests of the snips it shows */
  function releaseInput(p, clipsById) {
    var o = { tpl: p.tpl, no: p.no, title: p.title, handling: p.handling, aoi: p.aoi, author: p.author, asOf: p.asOf,
      blocks: p.blocks, kjs: p.kjs, srcs: p.srcs,
      figs: (p.figs || []).map(function (f) { var c = clipsById[f.clip]; return { caption: f.caption || (c && c.caption) || "", grid: f.grid === "mgrs" ? "mgrs" : "ll", snip: c ? c.digest || snipDigestInput(c) : "" }; }) };
    /* the page count is a layout reading, not content */
    if (p.ds) { o.ds = {}; Object.keys(p.ds).forEach(function (k) { if (k !== "pages" && k !== "order" && k !== "fit") o.ds[k] = p.ds[k]; }); }
    if (p.ws) { o.ws = {}; Object.keys(p.ws).forEach(function (k) { if (k !== "pages") o.ws[k] = p.ws[k]; }); }
    return canon(o);
  }
  /* returns the release record, or { error } when the QC check blocks and no override reason is given */
  function release(p, clipsById, opts, now) {
    opts = opts || {};
    var list = qc(p, clipsById, now), s = qcSummary(list), reason = String(opts.override || "").trim();
    /* unapproved AI text is never released, override or not: the analyst approves it or deletes it */
    if (list.some(function (x) { return x.id === "A11"; })) return { error: "ai-unapproved", qc: list };
    if (!s.pass && reason.length < 10) return { error: "blocked", qc: list };
    if (s.warns && !opts.ackWarnings) return { error: "unacknowledged", qc: list };
    var v = (p.releases || []).reduce(function (x, r) { return Math.max(x, r.v || 0); }, 0) + 1;
    return { rec: { v: v, at: now, by: str(opts.actor || p.author || "", 60), digest: opts.digest || "", blocks: s.blocks, warns: s.warns,
      override: s.pass ? null : reason.slice(0, 400), findings: list.map(function (x) { return x.sev + " " + x.id + " " + x.where + ": " + x.msg; }).slice(0, 80) }, qc: list };
  }

  return { SCHEMA: SCHEMA, LIKELIHOOD: LIKELIHOOD, CONFIDENCE: CONFIDENCE, SRC_TYPES: SRC_TYPES, TEMPLATES: TEMPLATES, LIMITS: LIMITS,
    lik: lik, conf: conf, srcType: srcType, dtg: dtg, canon: canon, safeUrl: safeUrl, emptyStore: emptyStore, normStore: normStore,
    newProduct: newProduct, newKj: newKj, block: block, makeSnip: makeSnip, snipDigestInput: snipDigestInput, refMap: refMap, cites: cites,
    qc: qc, qcSummary: qcSummary, stats: stats, releaseInput: releaseInput, release: release,
    makeDs: makeDs, dsOwnerOnly: ownerOnly, dsLines: dsLines, dsCounts: dsCounts, dsCites: dsCites, dsAutoText: dsAutoText, dsLetters: dsLetters, dsOutlet: dsOutlet, dsWord: dsWord, dayTxt: dayTxt,
    newWs: newWs, wsCandidates: wsCandidates, wsGroups: wsGroups, wsAdd: wsAdd, wsSrc: wsSrc, wsSecs: wsSecs, wsLetters: wsLetters, wsTl: wsTl, wsCarry: wsCarry, wsCites: wsCites, WS_LIM: WS_LIM };
});
