/* AXIOM OSAP: which entities a report names (rules entname-v1). Pure functions, no page access: the report page
   (assets/osap-entities.js), the hourly index (tools/refresh_entities.mjs), the catalogue builder (tools/build_entities.mjs) and
   the tests all use this one copy, so the list on a report and the count beside each name come from the same rule.
   - compile(catalogue).find(text, ccs): the catalogue's entities named in a text, by exact name or a listed other name. Longest
     name first ("South China Sea" is not also "China"). Latin names keep their capitals ("Hamas", never "hamas"), or the
     whole word in capitals. No guessing, no spelling distance: a wrong link between reports is worse than a missed one.
   - suggest(text, found): names the catalogue does not hold, only where the words themselves say what they are (Ministry of ...,
     President ..., MV ..., F-16, ... Province). They are proposals. A name with no such word may be a private person: it is counted
     in "left" and never listed.
   Being named is not a finding about the entity: a report that names a group says only that its words include the name. */
(function (root) {
  "use strict";
  var RULES = "entname-v1";
  var KINDS = [["person", "People in public office"], ["armed", "Armed forces and groups"], ["org", "Organizations"], ["place", "Places"], ["ship", "Ships"], ["aircraft", "Aircraft and weapons"]];
  /* written without spaces between words: matched anywhere in the text */
  var SOLID = /[\u0e00-\u0e7f\u1000-\u109f\u3040-\u30ff\u3400-\u9fff]/;
  var WORD = /[\p{L}\p{M}\p{N}]+/gu;
  function fold(s) { return String(s || "").replace(/[\u00c0-\u024f\u1e00-\u1eff]/g, function (c) { return c.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""); }); }
  function words(s) {
    var t = fold(s), out = [], m, off = 0; WORD.lastIndex = 0;
    /* folding a letter can only keep or grow its length by nothing: one letter in, one out, except ligatures, which are not names */
    while ((m = WORD.exec(t))) out.push({ w: m[0], a: m.index + off, b: m.index + m[0].length + off });
    return out;
  }
  function same(t, a) { return t === a || (a.length > 3 && t === a.toUpperCase()); }

  function compile(cat) {
    var first = new Map(), solid = new Map(), byId = new Map(), hangul = /^[\uac00-\ud7a3]+$/;
    (cat.entities || []).forEach(function (e) {
      byId.set(e.id, e);
      var loc = e.local || [];
      [e.name].concat(e.aliases || []).concat(loc.filter(function (n) { return n !== e.name; })).forEach(function (n) {
        var own = loc.indexOf(n) >= 0;
        if (SOLID.test(n)) { var k = n.slice(0, 2); if (n.length < 2) return; (solid.get(k) || solid.set(k, []).get(k)).push({ e: e, n: n, own: own }); return; }
        var ws = words(n).map(function (x) { return x.w; }); if (!ws.length) return;
        var key = ws[0].toLowerCase(); (first.get(key) || first.set(key, []).get(key)).push({ e: e, n: n, ws: ws, own: own });
      });
    });
    first.forEach(function (l) { l.sort(function (a, b) { return b.ws.length - a.ws.length; }); });
    solid.forEach(function (l) { l.sort(function (a, b) { return b.n.length - a.n.length; }); });
    /* ccs: the countries the report is filed under. An ambiguous name (Jordan, Georgia, "Congress") counts only in its own country's reports. */
    function allowed(c, ccs) {
      /* "EU" in a Spanish headline is Estados Unidos: a name listed as another word in these countries' reports is not read there */
      var no = c.e.not && c.e.not[c.n]; if (no && (ccs || []).some(function (x) { return no.indexOf(x) >= 0; })) return false;
      return !c.own || (c.e.cc || []).some(function (c) { return (ccs || []).indexOf(c) >= 0; });
    }
    function find(text, ccs) {
      text = String(text || ""); var hits = new Map(), spans = [], W = words(text), caps = text === text.toUpperCase(), i, j, k, l, c, no;
      function hit(c, a, b) { spans.push([a, b]); if (!hits.has(c.e.id)) hits.set(c.e.id, { id: c.e.id, as: c.n, at: a }); }
      /* word n is one of the listed words, with nothing but a space or a hyphen between word b and the one before it */
      function beside(no, n, b) { return b > 0 && b < W.length && no.indexOf(W[n].w) >= 0 && /^[\s\-\u2010-\u2014]{1,3}$/.test(text.slice(W[b - 1].b, W[b].a)); }
      for (i = 0; i < W.length; i++) {
        l = first.get(W[i].w.toLowerCase()); if (!l) continue;
        for (j = 0; j < l.length; j++) {
          c = l[j]; if (i + c.ws.length > W.length) continue;
          if (caps && c.n.length < 4 && c.ws.length === 1) continue;   /* "US" in a text all in capitals may be "us" */
          for (k = 0; k < c.ws.length; k++) {
            if (!same(W[i + k].w, c.ws[k])) break;
            /* the words of a name stand together: "in Iran. Air strikes" is not Iran Air */
            if (k && !/^[\s\-\u2010-\u2014.'\u2019&/]{1,3}$/.test(text.slice(W[i + k - 1].b, W[i + k].a) || " ")) break;
            if (k && /[.]\s/.test(text.slice(W[i + k - 1].b, W[i + k].a)) && W[i + k - 1].w.length > 3) break;
          }
          if (k < c.ws.length || !allowed(c, ccs)) continue;
          /* "Arkansas Supreme Court" is not the Supreme Court: a short home name with a name in front of it is some other body */
          if (c.own && i && c.e.name !== c.n && /^\p{Lu}/u.test(W[i - 1].w) && !/^(US|The|A|S|PM|President|Presidente|Premier|Minister)$/.test(W[i - 1].w) && /^\s$/.test(text.slice(W[i - 1].b, W[i].a))) continue;
          /* "Karina Milei" and "Mahama Ayariga" are not the presidents: words listed as meaning somebody else when they stand next to a family name */
          no = c.e.but && c.e.but[c.n]; if (no && (beside(no, i - 1, i) || beside(no, i + c.ws.length, i + c.ws.length))) continue;
          hit(c, W[i].a, W[i + c.ws.length - 1].b); i += c.ws.length - 1; break;
        }
      }
      if (SOLID.test(text)) for (i = 0; i < text.length - 1; i++) {
        l = solid.get(text.substr(i, 2)); if (!l) continue;
        for (j = 0; j < l.length; j++) if (text.startsWith(l[j].n, i) && allowed(l[j], ccs)) { hit(l[j], i, i + l[j].n.length); i += l[j].n.length - 1; break; }
      }
      var out = Array.from(hits.values()); out.spans = spans; return out;
    }
    return { find: find, byId: byId, size: byId.size };
  }

  /* ---------- proposals ---------- */
  var ORG = /^(Ministry|Department|Agency|Army|Navy|Command|Brigade|Battalion|Regiment|Division|Corps|Police|Guard|Guards|Council|Committee|Commission|Authority|Bureau|Office|University|Institute|Bank|Corporation|Corp|Company|Group|Party|Front|Movement|Union|Association|Federation|Foundation|Parliament|Senate|Congress|Court|Administration|Service|Forces|Force|Directorate|Organization|Organisation|Hospital|Airlines|Shipping|Industries)$/;
  var PLACE = /^(Province|District|City|County|Governorate|Oblast|Region|River|Strait|Island|Islands|Airport|Port|Harbor|Harbour|Base|Village|Valley|Mountain|Mountains|Peninsula|Lake|Bay|Gulf|Border|Crossing|Dam|Refinery|Terminal|Canal)$/;
  var ROLE = /^(President|Premier|Chancellor|Minister|Secretary|Governor|Mayor|Senator|Ambassador|General|Gen|Admiral|Adm|Colonel|Col|Commander|Spokesman|Spokeswoman|Spokesperson|Speaker|King|Queen|Prince|Emir|Sultan|Ayatollah|Envoy)$/;
  var SHIP = /(?:^|[^\p{L}])((?:MV|MT|M\/V|M\/T|USS|USNS|USCGC|HMS|RFA|INS|BRP|JS|HMAS|HMCS)\s+[A-Z][\p{L}\d-]+(?:\s+(?:[A-Z][\p{L}\d-]+|\d{1,3}|[IVX]+)){0,2})/gu;
  var CRAFT = /(?:^|[^\p{L}\d-])((?:F|A|B|C|E|P|U|KC|RC|EA|MQ|RQ|AH|UH|CH|MH|Su|MiG|Tu|Il|An|Ka|Mi|J|JF|KJ)-\d{1,3}[A-Z]{0,2})(?![\p{L}\d-])/gu;
  var NOTORG = /^(BREAKING|VIDEO|WATCH|LIVE|NEWS|UPDATE|GMT|UTC|EST|EDT|PST|USD|EUR|GBP|CEO|CFO|COVID|HIV|AIDS|GDP|FAQ|PDF|SUV|ATM|PHOTOS|AND|THE|FOR|WAR|NOT|MPH|KMH|III|VII|VIII|DNA|GPS|SOS|TNT|IED|IEDS|UAV|UAVS|LNG|LPG|USA|CCTV|SMS|DUI|MVP|NBA|NFL|FIFA|JUST|NEW|SAYS|ONE|TWO|MAN|TOP)$/;
  var LEAD = /^(The|A|An|In|On|At|As|But|And|After|Before|When|While|If|It|He|She|They|We|This|That|These|Those|For|From|With|By|To|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|More|Most|Many|Some|All|No|New|Why|How|What|Who|Where|His|Her|Their|Its|Our|One|Several|Police|Breaking|Video|Watch|Live|Exclusive|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December)$/;
  function titleCase(s) { var w = (s.match(/\b[A-Za-z]{4,}\b/g) || []); return w.length >= 5 && w.filter(function (x) { return /^[A-Z]/.test(x); }).length / w.length > 0.85; }
  function suggest(text, found) {
    var out = new Map(), left = new Set(), taken = ((found && found.spans) || []).slice();
    text = String(text || "");
    function free(a, b) { return !taken.some(function (s) { return a < s[1] && b > s[0]; }); }
    function put(kind, name, a, b, why) { name = name.replace(/\s+/g, " ").trim(); taken.push([a, b]); var k = kind + ":" + name.toLowerCase(); if (!out.has(k) && name.length > 2 && name.length <= 80) out.set(k, { kind: kind, name: name, why: why }); }
    [[SHIP, "ship", "a ship's prefix"], [CRAFT, "aircraft", "a type number"]].forEach(function (p) {
      var m; p[0].lastIndex = 0;
      while ((m = p[0].exec(text))) { var b = m.index + m[0].length, a = b - m[1].length; if (free(a, b)) put(p[1], m[1], a, b, p[2]); }
    });
    var m, AC = /(?:^|[^\p{L}\d-])([A-Z]{3,6})(?![\p{L}\d-])/gu;
    /* one sentence at a time, so a headline in capitals says nothing about the text under it */
    text.replace(/[^.!?\n]+(?:\.(?=\S)[^.!?\n]*)*[.!?\n]*/g, function (s, off) {
      if (titleCase(s) || s === s.toUpperCase()) return s;
      AC.lastIndex = 0;
      while ((m = AC.exec(s))) { var e = off + m.index + m[0].length, st = e - m[1].length; if (!NOTORG.test(m[1]) && free(st, e)) put("org", m[1], st, e, "initials"); }
      var CAP = /[\p{Lu}][\p{L}\p{M}'\u2019-]*(?:\s+(?:(?:of|for|and|de|del|al|bin|the)\s+){0,2}[\p{Lu}][\p{L}\p{M}'\u2019-]*)*/gu, c;
      while ((c = CAP.exec(s))) {
        var ws = c[0].split(/\s+/), a0 = off + c.index;
        while (ws.length && LEAD.test(ws[0]) && !(ws[0] === "Police" && ws.length > 1)) { a0 += ws[0].length + 1; ws.shift(); }
        while (ws.length && /^(of|for|and|de|the)$/.test(ws[0])) { a0 += ws[0].length + 1; ws.shift(); }
        if (!ws.length) continue;
        var nm = ws.join(" ").replace(/['\u2019]s$/, ""), bare = ws.map(function (w) { return w.replace(/['\u2019]s?$/, ""); });
        /* "President Ali Hassan": the office is the word, the name is what follows it */
        var ri = -1; bare.forEach(function (w, i) { if (ROLE.test(w)) ri = i; });
        if (ri >= 0 && ri < ws.length - 1) {
          var pn = ws.slice(ri + 1).join(" ").replace(/['\u2019]s$/, ""), pa = a0 + c[0].slice(c.index + 0 - c.index).indexOf(ws[ri + 1]);
          pa = text.indexOf(ws[ri + 1], a0); if (free(pa, pa + pn.length) && !ORG.test(bare[ri + 1]) && !PLACE.test(bare[bare.length - 1])) { put("person", pn, pa, pa + pn.length, "the office " + bare[ri] + " before it"); continue; }
        }
        if (ws.length < 2) continue;
        /* a name that only wraps one already listed ("Iran Navy Command") is still its own organization, so only a full overlap stops it */
        var inside = taken.some(function (t) { return t[0] <= a0 && t[1] >= a0 + nm.length; }); if (inside) continue;
        /* "Iran and the Revolutionary Guard", "Iran's Revolutionary Guard": nothing in them but names already found */
        if (!words(nm).some(function (w) { return !/^(s|and|of|the|for)$/i.test(w.w) && free(a0 + w.a, a0 + w.b); })) continue;
        if (bare.some(function (w) { return ORG.test(w); })) { put("org", nm, a0, a0 + nm.length, "an organization word in the name"); continue; }
        if (PLACE.test(bare[bare.length - 1]) || /^(Port|Gulf|Strait|Bay|Lake|Mount) /.test(nm)) { put("place", nm, a0, a0 + nm.length, "a place word in the name"); continue; }
        if (free(a0, a0 + nm.length) && bare.filter(function (w) { return !LEAD.test(w); }).length >= 2) left.add(nm.toLowerCase());
      }
      return s;
    });
    return { names: Array.from(out.values()), left: left.size };
  }
  function shard(id) { var h = 0; for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return ("0" + (h % 64).toString(16)).slice(-2); }
  var api = { RULES: RULES, KINDS: KINDS, compile: compile, suggest: suggest, fold: fold, words: words, shard: shard, SOLID: SOLID };
  if (typeof module === "object" && module.exports) module.exports = api; else root.OSAP_ENTITY_LIB = api;
})(typeof window !== "undefined" ? window : this);
