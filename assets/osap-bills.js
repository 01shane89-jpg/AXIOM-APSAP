/* AXIOM OSAP · Bills in Congress (owner 2026-11-27, "So now OSAP can track all the bills going through congress?" ... "Yes add
   it"). Every bill and resolution of the current U.S. Congress, found by number, name or initials, with the steps it has taken.
   Data: the Library of Congress bill status files on govinfo (U.S. Government work, keyless), read every two hours by
   tools/refresh_congress.mjs into data/live/congress/<congress>/:
     index.js   window.OSAP_BILLS_IX = { asof, congress, rows: [[id, number, name, popular name, stage, last step date, latest action]] }
     <type>-<hundreds>.json   the full record of up to 100 bills: titles, sponsor, cosponsor count, committees, steps, law number
   The index (about 0.6 MB compressed) loads only when it is needed: when Bills is opened, or when what is typed in Search looks
   like a bill ("H.R. 1653", "S 12", "Public Law 119-21", "NDAA", or the word act, bill, congress or legislation).
   Found by:
   - number: "hr1653", "H.R. 1653", "s.12", "hjres 5", "h con res 14", "sres 9"; a public law: "PL 119-21", "public law 119 21";
   - name: the official name and the popular name, words in any order, each word matching the start of a word;
   - initials: "ndaa" finds the National Defense Authorization Act, "gaap", "chips" and the like (the first letters of the name's
     main words).
   The money trail on each card (subjects always; lobbying reports that name the bill and committee money to its sponsor and
   cosponsors after one tap, from data/live/congress/<congress>/lobby.json and data/live/congress/money.json): linked public
   records, never cause, organizations only, the same for every member and party; each part says what it does not show.
   Doctrine, said on the card: this is the official record of a bill's steps. It never says what a bill would do, who it helps or
   whether it is good. The sponsor is shown as the record names them, the same way for every party.
   API: window.OSAP_BILLS { open(id?), close(), isOpen(), load() -> Promise, ready(), find(text, max) -> [{ id, n, name, stage, ... score }],
        items(text, max) -> Search rows (assets/osap-findall.js), want(text) -> true when text looks like a bill, STAGES }
   module.exports = { core } for tests. */
(function (root) {
  "use strict";
  var STAGES = {
    intro: "Introduced", committee: "In committee", reported: "Reported by committee", "passed-h": "Passed the House", "passed-s": "Passed the Senate",
    "passed-both": "Passed both chambers", agreed: "Agreed to", president: "Sent to the President", law: "Became law", vetoed: "Vetoed", failed: "Failed on the floor"
  };
  /* how far a stage is along the road, for ranking matches: a law before a bill still in committee */
  var RANK = { intro: 0, committee: 1, reported: 2, failed: 2, "passed-h": 3, "passed-s": 3, agreed: 4, "passed-both": 4, president: 5, vetoed: 5, law: 6 };
  var LABEL = { hr: "H.R.", s: "S.", hjres: "H.J.Res.", sjres: "S.J.Res.", hconres: "H.Con.Res.", sconres: "S.Con.Res.", hres: "H.Res.", sres: "S.Res." };
  /* what people type for each kind of bill, letters only */
  var ALIAS = { hr: "hr", hb: "hr", house: "hr", housebill: "hr", s: "s", sb: "s", senate: "s", senatebill: "s", hjres: "hjres", hjr: "hjres", hj: "hjres",
    sjres: "sjres", sjr: "sjres", sj: "sjres", hconres: "hconres", hcres: "hconres", hcr: "hconres", hc: "hconres", sconres: "sconres", scres: "sconres", scr: "sconres", sc: "sconres",
    hres: "hres", sres: "sres", sr: "sres" };
  var SMALL = { a: 1, an: 1, and: 1, the: 1, of: 1, for: 1, to: 1, in: 1, on: 1, by: 1, with: 1, from: 1, at: 1, or: 1, act: 0 };

  function fold(s) { s = String(s == null ? "" : s); try { s = s.normalize("NFD").replace(/[̀-ͯ]/g, ""); } catch (e) {} return s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }
  /* the first letters of a name's main words: "National Defense Authorization Act for Fiscal Year 2026" -> "ndaa" */
  function initials(name) {
    var w = fold(String(name || "").replace(/\b(of|for)\s+(fiscal\s+year|fy)\b.*$/i, "").replace(/\bof\s+(19|20)\d\d\b.*$/i, "")).split(" ").filter(function (x) { return x && !/^\d+$/.test(x) && !SMALL[x]; });
    return w.length >= 2 ? w.map(function (x) { return x[0]; }).join("") : "";
  }
  /* "H.R. 1653" -> "hr1653"; "Public Law 119-21" -> "pl:119-21"; anything else -> "" */
  function numberKey(text) {
    var f = fold(text), m = /^(?:public law|pub l|pl|p l)\s*(\d{2,3})\s+(\d{1,4})$/.exec(f);
    if (m) return "pl:" + (+m[1]) + "-" + (+m[2]);
    m = /^([a-z][a-z ]{0,14}?)\s*(\d{1,5})$/.exec(f);
    if (!m) return "";
    var k = ALIAS[m[1].replace(/ /g, "")];
    return k ? k + (+m[2]) : "";
  }
  function prep(X) {
    return (X.rows || []).map(function (r) {
      var e = { id: r[0], n: r[1], t: r[2] || "", p: r[3] || "", stage: r[4] || "intro", d: r[5] || "", la: r[6] || "" };
      e.f = fold(e.p + " " + e.t); e.fp = fold(e.p); e.ft = fold(e.t);
      e.ac = [initials(e.p), initials(e.t)].filter(Boolean);
      var law = /Law No:\s*(\d+)-(\d+)/i.exec(e.la); e.pl = law ? "pl:" + (+law[1]) + "-" + (+law[2]) : "";
      return e;
    });
  }
  function wordsMatch(f, qs) {
    var ws = " " + f;
    return qs.every(function (t) { return ws.indexOf(" " + t) >= 0; });
  }
  /* score one bill against the folded query: 100 the number, 95 a public law, 90 the start of a name, 85 its initials,
     70 every word of the query starting a word of the name, 0 none */
  function scoreOne(e, qq, qs, key) {
    if (key) return e.id === key || e.pl === key ? (e.pl === key ? 95 : 100) : 0;
    if (qq.length < 3) return 0;
    if (e.fp && e.fp.indexOf(qq) === 0) return 92;
    if (e.ft.indexOf(qq) === 0) return 90;
    if (qs.length === 1 && e.ac.indexOf(qq) >= 0) return 85;
    return wordsMatch(e.f, qs) ? 70 : 0;
  }
  function find(ix, text, max) {
    if (!ix) return [];
    var key = numberKey(text), qq = fold(text), qs = qq.split(" ").filter(Boolean), out = [];
    if (!key && qq.length < 3) return [];
    for (var i = 0; i < ix.length; i++) { var s = scoreOne(ix[i], qq, qs, key); if (s) out.push({ e: ix[i], s: s }); }
    /* best match first; then the further a bill has got, then the newest step */
    out.sort(function (a, b) { return b.s - a.s || RANK[b.e.stage] - RANK[a.e.stage] || (b.e.d < a.e.d ? -1 : b.e.d > a.e.d ? 1 : 0); });
    return out.slice(0, max || 50).map(function (x) { return { id: x.e.id, n: x.e.n, name: x.e.p || x.e.t, t: x.e.t, p: x.e.p, stage: x.e.stage, d: x.e.d, la: x.e.la, score: x.s }; });
  }
  /* what typed text makes Search fetch the bill index: a bill or law number, a known act's initials, or the words act/bill/law/congress */
  function want(text) {
    var f = fold(text);
    if (numberKey(text)) return true;
    return /\b(act|acts|bill|bills|congress|resolution|ndaa|legislation)\b/.test(f);
  }
  /* the road a kind of bill travels, and which steps it has done */
  function road(type, stage) {
    var r = RANK[stage] || 0, H = /h/.test(type.charAt(0)) ? "House" : "Senate", O = H === "House" ? "Senate" : "House";
    var doneH = stage === "passed-h" || stage === "passed-both" || stage === "agreed" || r >= 5;
    var doneS = stage === "passed-s" || stage === "passed-both" || stage === "agreed" || r >= 5;
    var mine = H === "House" ? doneH : doneS, other = H === "House" ? doneS : doneH;
    if (type === "hres" || type === "sres") return [["Introduced", true], ["Committee", r >= 1], ["Agreed to in the " + H, stage === "agreed"]];
    if (/conres$/.test(type)) return [["Introduced", true], ["Committee", r >= 1], ["Passed the " + H, mine], ["Passed the " + O, other]];
    return [["Introduced", true], ["Committee", r >= 1], ["Passed the " + H, mine], ["Passed the " + O, other], ["To the President", r >= 5], ["Law", stage === "law"]];
  }
  /* ---------- the money trail (owner 2026-11-28, "Also have a trail of beneficiaries from such a bill") ----------
     Linked public records only, never cause: lobbying reports that name the bill (data/live/congress/<congress>/lobby.json,
     tools/refresh_billlobby.mjs) and committee money to its sponsor and cosponsors this cycle (data/live/congress/money.json,
     tools/refresh_billmoney.mjs). Organizations only: no lobbyist and no individual donor is ever named. Every member is shown
     the same way, whatever the party. */
  var MOVED = { reported: 1, "passed-h": 1, "passed-s": 1, "passed-both": 1, president: 1, law: 1, vetoed: 1, failed: 1 };
  var LOBBY_KINDS = { hr: 1, s: 1, hjres: 1, sjres: 1 };
  var UUID = /^[0-9a-f-]{36}$/, FECID = /^[HSP][0-9A-Z]{8}$/;
  /* what the card says about lobbying: "wait" (the kind of bill is asked but not yet), "never" (not a kind or stage that is asked),
     or the reports, newest first, at most max */
  function lobbyView(b, rec, max) {
    if (!b || !LOBBY_KINDS[b.type] || !MOVED[b.stage]) return { state: "never" };
    if (!rec || !rec.at) return { state: "wait" };
    var rows = (rec.rows || []).filter(function (r) { return r && UUID.test(r[6] || ""); }).slice(0, max || 10).map(function (r) {
      return { client: String(r[0] || ""), firm: String(r[1] || ""), when: r[2] + " " + r[3], amt: typeof r[4] === "number" ? r[4] : null,
        codes: String(r[5] || ""), url: "https://lda.gov/filings/public/filing/" + r[6] + "/print/" };
    });
    return { state: "done", at: String(rec.at).slice(0, 10), nf: rec.nf || 0, nc: rec.nc || 0, rows: rows };
  }
  /* one member as the card shows them: name, (party initial-state), chamber, total, number of committees, top givers */
  function member(m, top) {
    var f = (m.fec || []).filter(function (x) { return FECID.test(x); })[0] || "";
    return { nm: m.nm, tag: (String(m.party || "").charAt(0) || "?") + "-" + (m.st || "?"), ch: m.ch || "", total: m.total || 0, nc: m.nc || 0,
      top: (m.top || []).slice(0, top).map(function (t) { return { nm: t[0], kind: t[1], org: t[2], amt: t[3] }; }),
      url: f ? "https://www.fec.gov/data/candidate/" + f + "/" : "" };
  }
  /* the sponsor (with their top givers) and every current cosponsor (totals only), in the record's order; ids with no money record
     are counted, not guessed */
  function moneyView(b, M, top) {
    var mem = (M && M.members) || {}, sp = b && b.spb && mem[b.spb] ? member(mem[b.spb], top || 5) : null, cos = [], miss = 0;
    (b && b.csb || []).forEach(function (id) { if (mem[id]) cos.push(member(mem[id], 0)); else miss++; });
    return { sponsor: sp, noSponsor: !!(b && b.spb && !sp), cos: cos, miss: miss, cycle: M && M.cycle };
  }
  function usd(n) { return "$" + Math.round(n).toLocaleString("en-US"); }
  var core = { fold: fold, initials: initials, numberKey: numberKey, prep: prep, find: find, want: want, road: road, STAGES: STAGES, LABEL: LABEL, lobbyView: lobbyView, moneyView: moneyView, usd: usd };
  if (typeof module === "object" && module.exports) { module.exports = { core: core }; return; }

  var W = root, D = W.document;
  if (W.OSAP_BILLS) return;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var DIR = "data/live/congress/";
  /* the Congress sitting now: the 119th from 3 Jan 2025, a new one every two years on 3 January */
  function sitting() { var d = new Date(), y = d.getUTCFullYear(); if (y % 2 === 1 && d.getUTCMonth() === 0 && d.getUTCDate() < 3) y--; return Math.floor((y - 1789) / 2) + 1; }
  var S = { ix: null, asof: "", cong: sitting(), loading: null, el: null, open: false, q: "", id: "", rec: {}, run: 0, show: {}, lobby: null, money: null, tl: null };

  function load() {
    if (S.ix) return Promise.resolve(S.ix);
    if (S.loading) return S.loading;
    S.loading = new Promise(function (res, rej) {
      function tryOne(c, left) {
        var s = D.createElement("script"); s.async = true; s.src = DIR + c + "/index.js";
        s.onload = function () {
          var X = W.OSAP_BILLS_IX; W.OSAP_BILLS_IX = null;
          if (!X || !X.rows || !X.rows.length) { S.loading = null; rej(new Error("empty")); return; }
          S.cong = X.congress || c; S.asof = X.asof || ""; S.ix = prep(X); res(S.ix);
          fire();
        };
        /* in the first weeks of a new Congress its files may not be there yet: the one before is still the record */
        s.onerror = function () { s.remove(); if (left > 0) tryOne(c - 1, left - 1); else { S.loading = null; rej(new Error("not reachable")); } };
        D.head.appendChild(s);
      }
      tryOne(S.cong, 1);
    });
    return S.loading;
  }
  /* when the index arrives while Search is open, Search lists the bills it now knows */
  function fire() {
    var a = D.activeElement;
    if (a && (a.id === "srch-q" || a.id === "nq-q")) a.dispatchEvent(new Event("input", { bubbles: true }));
    if (S.open && !S.id) paint();
  }
  function record(id) {
    if (S.rec[id]) return Promise.resolve(S.rec[id]);
    var m = /^([a-z]+)(\d+)$/.exec(id); if (!m) return Promise.reject(new Error("bad id"));
    /* the list says which Congress is on file: a new one has no files at first */
    return load().then(null, function () {}).then(function () { return fetch(DIR + S.cong + "/" + m[1] + "-" + Math.floor(+m[2] / 100) + ".json"); }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { var b = j && j[id]; if (!b) throw new Error("not in the file"); S.rec[id] = b; return b; });
  }

  /* the two trail files, fetched once when someone asks for them on a card (money.json is about 0.9 MB) */
  function trailLoad() {
    if (S.lobby && S.money) return Promise.resolve();
    if (S.tl) return S.tl;
    function get(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
    S.tl = Promise.all([S.lobby ? S.lobby : get(DIR + S.cong + "/lobby.json"), S.money ? S.money : get(DIR + "money.json")])
      .then(function (a) { S.lobby = a[0]; S.money = a[1]; S.tl = null; }, function (e) { S.tl = null; throw e; });
    return S.tl;
  }

  /* ---------- Search rows ---------- */
  function items(text, max) {
    if (!S.ix) { if (want(text)) load().catch(function () {}); return []; }
    return find(S.ix, text, max || 4).map(function (b) {
      return { k: "bill", grp: "Bills", id: b.id, name: b.n + " · " + b.name, sub: STAGES[b.stage] + (b.d ? " · " + b.d : ""), score: b.score, words: [] };
    });
  }

  /* ---------- the Bills window ---------- */
  function paint() {
    if (!S.el) return;
    var main = S.el.querySelector(".bil-main"), head = S.el.querySelector(".bil-head h2"), back = S.el.querySelector("[data-bil=back]"), sb = S.el.querySelector(".bil-sbox");
    back.hidden = !S.id; sb.hidden = !!S.id;
    head.textContent = S.id ? "Bill" : "Bills in Congress";
    if (S.id) { bill(main); return; }
    if (!S.ix) { main.innerHTML = '<p class="bil-st" role="status">Loading every bill of the ' + S.cong + "th Congress…</p>"; return; }
    var q = S.q.trim(), r = q ? find(S.ix, q, 50) : recent();
    main.innerHTML = (q ? (r.length ? '<p class="bil-st" role="status">' + (r.length >= 50 ? "First 50 matches" : r.length + " match" + (r.length === 1 ? "" : "es")) + "</p>" : '<p class="bil-st" role="status">No bill matches "' + esc(q) + '". Try the number (H.R. 1653), a word of its name, or its initials (NDAA).</p>')
        : '<p class="bil-st">' + S.ix.length.toLocaleString("en-US") + " bills and resolutions of the " + S.cong + "th Congress. Latest steps first.</p>") +
      (r.length ? '<ul class="bil-list">' + r.map(row).join("") + "</ul>" : "");
  }
  function recent() {
    return S.ix.slice().sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : RANK[b.stage] - RANK[a.stage]; }).slice(0, 30)
      .map(function (e) { return { id: e.id, n: e.n, name: e.p || e.t, stage: e.stage, d: e.d, la: e.la }; });
  }
  function chip(stage) { return '<span class="bil-chip bil-' + esc(stage) + '">' + esc(STAGES[stage] || stage) + "</span>"; }
  function row(b) {
    return '<li><button type="button" data-bil-id="' + esc(b.id) + '"><span class="bil-n">' + esc(b.n) + "</span>" + chip(b.stage) +
      '<b>' + esc(b.name) + "</b>" + (b.la ? '<span class="bil-la">' + (b.d ? esc(b.d) + ": " : "") + esc(b.la) + "</span>" : "") + "</button></li>";
  }
  function bill(main) {
    var id = S.id, b = S.rec[id], n = ++S.run;
    if (!b) {
      main.innerHTML = '<p class="bil-st" role="status">Loading ' + esc(id) + "…</p>";
      record(id).then(function () { if (n === S.run && S.id === id) paint(); }, function () {
        if (n !== S.run || S.id !== id) return;
        main.innerHTML = '<p class="bil-err" role="alert">This bill\'s record could not be loaded. Check the connection and try again.</p><p><button type="button" class="bil-b" data-bil=retry>Try again</button></p>';
      });
      return;
    }
    var steps = (b.steps || []).slice().reverse(), rd = road(b.type, b.stage);
    var also = (b.st || []).filter(function (t) { return t && t !== b.p; });
    main.innerHTML =
      '<div class="bil-top"><p class="bil-num">' + esc(b.n) + " · " + esc(S.cong) + "th Congress</p>" + chip(b.stage) + "</div>" +
      "<h3>" + esc(b.p || b.t) + "</h3>" + (b.p && b.t !== b.p ? '<p class="bil-off">Official name: ' + esc(b.t) + "</p>" : "") +
      (also.length ? '<p class="bil-off">Also called: ' + also.map(esc).join("; ") + "</p>" : "") +
      (b.law ? '<p class="bil-law">' + esc(b.law) + "</p>" : "") +
      '<ol class="bil-road" aria-label="Steps a bill of this kind takes">' + rd.map(function (s) { return '<li class="' + (s[1] ? "done" : "") + '"><span aria-hidden="true"></span>' + esc(s[0]) + (s[1] ? '<i class="bil-sr"> (done)</i>' : "") + "</li>"; }).join("") + "</ol>" +
      (b.stage === "vetoed" ? '<p class="bil-note">The President vetoed it. Congress can still override the veto.</p>' : b.stage === "failed" ? '<p class="bil-note">It failed a floor vote.</p>' : "") +
      '<dl class="bil-facts">' +
        "<dt>Introduced</dt><dd>" + esc(b.i || "Not given") + "</dd>" +
        "<dt>Sponsor</dt><dd>" + esc(b.sp || "Not given") + (b.cs ? " and " + b.cs + " cosponsor" + (b.cs === 1 ? "" : "s") : "") + "</dd>" +
        (b.cm && b.cm.length ? "<dt>Committees</dt><dd>" + b.cm.map(esc).join("; ") + "</dd>" : "") +
        (b.pa ? "<dt>Policy area</dt><dd>" + esc(b.pa) + "</dd>" : "") +
        (b.la && b.la[1] ? "<dt>Latest action</dt><dd>" + esc(b.la[0]) + ": " + esc(b.la[1]) + "</dd>" : "") +
      "</dl>" +
      "<h4>Steps so far</h4>" + (steps.length ? '<ol class="bil-steps">' + steps.map(function (s) { return '<li><span class="bil-d">' + esc(s[0]) + "</span> " + esc(s[1]) + "</li>"; }).join("") + "</ol>" : "<p>No steps yet.</p>") +
      trail(b) +
      '<p class="bil-btns"><a class="bil-b" href="' + esc(b.u) + '" target="_blank" rel="noopener noreferrer">Open on Congress.gov</a><a class="bil-b" href="' + esc(b.u) + '/text" target="_blank" rel="noopener noreferrer">Read the text</a></p>';
  }
  /* the money trail on a card: subjects always; lobbying and committee money after one tap */
  function trail(b) {
    var sj = b.sj || [], h = "";
    if (sj.length) h += "<h4>Subjects</h4>" + '<p class="bil-sj">' + sj.slice(0, 24).map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("") +
      (sj.length > 24 ? '<span class="bil-more">and ' + (sj.length - 24) + " more</span>" : "") + "</p>";
    h += '<h4>Lobbying and committee money</h4><p class="bil-off">Public records linked to this bill and the members behind it. They show connections, not cause: none of them says why anyone voted or what the bill would do.</p>';
    var st = S.show[b.id];
    if (!st) return h + '<p><button type="button" class="bil-b" data-bil=trail>Show lobbying reports and committee money</button></p>';
    if (st === "load") return h + '<p class="bil-st" role="status">Loading the records…</p>';
    if (st === "err") return h + '<p class="bil-err" role="alert">The records could not be loaded. Check the connection and try again.</p><p><button type="button" class="bil-b" data-bil=trail>Try again</button></p>';
    var L = lobbyView(b, S.lobby && S.lobby.bills && S.lobby.bills[b.id], 10), M = moneyView(b, S.money, 5);
    h += '<h5>Lobbying reports that name it</h5>';
    if (L.state === "never") h += '<p class="bil-off">OSAP checks lobbying reports for House and Senate bills and joint resolutions once they move past committee. This one has not, so it has not been checked.</p>';
    else if (L.state === "wait") h += '<p class="bil-off">Not checked yet. OSAP asks lda.gov about a few bills each hour; this one is in the queue.</p>';
    else if (!L.nf) h += "<p>No lobbying report filed since the " + esc(S.cong) + "th Congress began names this bill (checked " + esc(L.at) + ").</p>";
    else h += "<p>" + L.nf + " report" + (L.nf === 1 ? "" : "s") + " from " + L.nc + " client" + (L.nc === 1 ? "" : "s") + " name this bill (checked " + esc(L.at) + ")" + (L.nf > L.rows.length ? "; the newest " + L.rows.length + " are shown" : "") + ".</p>" +
      '<ul class="bil-tr">' + L.rows.map(function (r) {
        return "<li><b>" + esc(r.client) + "</b>" + (r.firm && r.firm !== r.client ? ", through " + esc(r.firm) : r.firm ? " (in-house)" : "") +
          '<span class="bil-trm">' + esc(r.when) + (r.amt != null ? " · " + usd(r.amt) + " for the whole report" : " · under the reporting threshold") +
          ' · <a href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer">The report</a></span></li>';
      }).join("") + "</ul>" +
      '<p class="bil-off">A report\'s amount covers every issue on it that quarter, not this bill alone, and a report does not say whether the lobbying was for or against. Lobbyists\' own names are left out.</p>';
    h += "<h5>Committee money to its sponsor and cosponsors" + (M.cycle ? ", " + (M.cycle - 1) + "-" + String(M.cycle).slice(2) : "") + "</h5>";
    if (M.sponsor) {
      var p = M.sponsor;
      h += '<p><b>Sponsor: ' + esc(p.nm) + "</b> (" + esc(p.tag) + ") received " + usd(p.total) + " from " + p.nc + " committee" + (p.nc === 1 ? "" : "s") + " this cycle." +
        (p.url ? ' <a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer">On FEC.gov</a>' : "") + "</p>" +
        (p.top.length ? '<ul class="bil-tr">' + p.top.map(function (t) { return "<li><b>" + esc(t.nm) + "</b>" + (t.org && t.org !== t.nm ? ", of " + esc(t.org) : "") + '<span class="bil-trm">' + esc(t.kind) + " · " + usd(t.amt) + "</span></li>"; }).join("") + "</ul>" : "");
    } else h += '<p class="bil-off">' + (M.noSponsor ? "The sponsor has no committee money on file this cycle." : "This bill's record does not carry the members' ids yet, so their committee money cannot be matched. It arrives with the next bill status update.") + "</p>";
    if (M.cos.length) h += '<p class="bil-cos-h">' + M.cos.length + " current cosponsor" + (M.cos.length === 1 ? "" : "s") + ", committee money received this cycle:</p>" +
      '<ul class="bil-cos">' + M.cos.map(function (c) { return "<li>" + (c.url ? '<a href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer">' + esc(c.nm) + "</a>" : esc(c.nm)) + " (" + esc(c.tag) + ") " + usd(c.total) + "</li>"; }).join("") + "</ul>";
    if (M.miss) h += '<p class="bil-off">' + M.miss + " cosponsor" + (M.miss === 1 ? " has" : "s have") + " no committee money on file this cycle.</p>";
    return h + '<p class="bil-off">Direct gifts from PACs, party and other committees, from FEC filings. They are not tied to this or any bill, and money from individual people is not included.</p>';
  }
  function build() {
    if (S.el) return S.el;
    style();
    var el = S.el = D.createElement("div"); el.id = "bil"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "bil-h");
    el.innerHTML = '<div class="bil-box"><div class="bil-head"><button type="button" class="bil-x" data-bil=back aria-label="Back to the list" hidden>&lsaquo;</button><h2 id="bil-h">Bills in Congress</h2><button type="button" class="bil-x" data-bil=x aria-label="Close">&times;</button></div>' +
      '<form class="bil-sbox" role="search"><input type="search" id="bil-q" autocomplete="off" spellcheck="false" enterkeyhint="search" placeholder="H.R. 1, NDAA, or words of a name" aria-label="Find a bill by number, name or initials"></form>' +
      '<div class="bil-main" aria-live="polite"></div>' +
      '<p class="bil-foot">The official record of each bill\'s steps, from the Library of Congress bill status files (govinfo), refreshed every two hours<span class="bil-asof"></span>. It never says what a bill would do, who it helps or whether it is good.</p></div>';
    D.body.appendChild(el);
    var inp = el.querySelector("#bil-q"), t = 0;
    inp.addEventListener("input", function () { clearTimeout(t); t = setTimeout(function () { S.q = inp.value; paint(); }, 120); });
    el.querySelector(".bil-sbox").addEventListener("submit", function (e) { e.preventDefault(); S.q = inp.value; paint(); var f = el.querySelector("[data-bil-id]"); if (f && find(S.ix, S.q, 2).length === 1) f.click(); });
    el.addEventListener("click", function (e) {
      if (e.target === el) { close(); return; }
      var b = e.target.closest && e.target.closest("[data-bil-id],[data-bil]"); if (!b) return;
      var k = b.getAttribute("data-bil");
      if (k === "x") close();
      else if (k === "back") { S.id = ""; paint(); inp.focus({ preventScroll: true }); }
      else if (k === "retry") paint();
      else if (k === "trail") { var id = S.id; S.show[id] = "load"; paint(); trailLoad().then(function () { S.show[id] = "ok"; if (S.id === id) paint(); }, function () { S.show[id] = "err"; if (S.id === id) paint(); }); }
      else if (b.hasAttribute("data-bil-id")) { S.id = b.getAttribute("data-bil-id"); paint(); el.querySelector(".bil-box").scrollTop = 0; el.scrollTop = 0; var x = el.querySelector("[data-bil=back]"); if (x) x.focus({ preventScroll: true }); }
    });
    el.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (S.id) { S.id = ""; paint(); inp.focus(); } else close(); } });
    return el;
  }
  /* open(): the list; open("hr1653"): that bill */
  function open(id) {
    var el = build();
    if (W.OSAP_TODAY && W.OSAP_TODAY.isOpen && W.OSAP_TODAY.isOpen()) W.OSAP_TODAY.hide();
    if (W.OSAP_SEARCH && W.OSAP_SEARCH.isOpen && W.OSAP_SEARCH.isOpen() && W.OSAP_SEARCH.close) W.OSAP_SEARCH.close();
    S.open = true; S.id = id || ""; el.hidden = false; paint();
    load().then(function () { var a = el.querySelector(".bil-asof"); if (a && S.asof) a.textContent = " (as of " + S.asof + ")"; if (!S.id) paint(); }, function () {
      if (!S.id) el.querySelector(".bil-main").innerHTML = '<p class="bil-err" role="alert">The bill list could not be loaded. Check the connection and try again.</p><p><button type="button" class="bil-b" data-bil=retry>Try again</button></p>';
    });
    var f = el.querySelector(S.id ? "[data-bil=back]" : "#bil-q"); if (f) f.focus({ preventScroll: true });
  }
  function close() { if (!S.el) return; S.open = false; S.run++; S.el.hidden = true; }
  W.addEventListener("hashchange", function () { if (S.open) close(); });

  var styled = false;
  function style() {
    if (styled) return; styled = true;
    var s = D.createElement("style");
    s.textContent =
      "#bil{--bil-ac:#0b7285;--bil-ok:#2b8a3e;--bil-no:#c92a2a}html[data-map=dark] #bil{--bil-ac:#4fc3d6;--bil-ok:#69db7c;--bil-no:#ff8787}" +
      "#bil:not([hidden]){position:fixed;inset:0;z-index:4000;background:rgba(0,0,0,.45);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px 12px}" +
      "#bil .bil-box{background:var(--surface,#fff);color:var(--ink,#1d2329);width:min(640px,100%);border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.35);padding:0 16px 16px;font-size:14px;line-height:1.5;box-sizing:border-box}" +
      "#bil .bil-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:4px;background:var(--surface,#fff);padding:10px 0 6px}" +
      "#bil h2{flex:1;margin:0;font-size:20px}#bil .bil-x{width:44px;height:44px;border:0;background:none;color:inherit;font-size:26px;line-height:1;cursor:pointer;border-radius:6px}#bil .bil-x:focus:not(:focus-visible){outline:none}#bil .bil-x[hidden]{display:none}" +
      "#bil .bil-sbox{margin:0 0 8px}#bil .bil-sbox[hidden]{display:none}#bil #bil-q{width:100%;box-sizing:border-box;min-height:44px;padding:0 12px;font:inherit;font-size:16px;border:1px solid var(--line,#c9d0d8);border-radius:8px;background:var(--paper,#fff);color:var(--ink,#1d2329)}" +
      "#bil .bil-st{color:var(--muted,#56626f);font-size:13px;margin:6px 0}#bil .bil-err{color:var(--bil-no);font-weight:600}" +
      "#bil .bil-list{list-style:none;margin:0;padding:0}#bil .bil-list li{margin:0 0 6px}" +
      "#bil .bil-list button{display:grid;grid-template-columns:auto 1fr;gap:2px 8px;align-items:center;width:100%;min-height:44px;padding:8px 10px;text-align:left;font:inherit;color:inherit;background:var(--paper,#fff);border:1px solid var(--line,#c9d0d8);border-radius:8px;cursor:pointer}" +
      "#bil .bil-list button:hover,#bil .bil-list button:focus-visible{border-color:var(--bil-ac)}" +
      "#bil .bil-list b{grid-column:1/-1;font-weight:600;overflow-wrap:anywhere}#bil .bil-n{font-weight:700;font-variant-numeric:tabular-nums}#bil .bil-list .bil-chip{justify-self:start}" +
      "#bil .bil-la{grid-column:1/-1;color:var(--muted,#56626f);font-size:12.5px;overflow-wrap:anywhere}" +
      "#bil .bil-chip{display:inline-block;font-size:11.5px;font-weight:700;padding:1px 8px;border-radius:999px;border:1px solid var(--line,#c9d0d8);color:var(--muted,#56626f);white-space:nowrap}" +
      "#bil .bil-law,#bil .bil-chip.bil-law{border-color:var(--bil-ok);color:var(--bil-ok)}#bil .bil-chip.bil-vetoed,#bil .bil-chip.bil-failed{border-color:var(--bil-no);color:var(--bil-no)}" +
      "#bil .bil-chip.bil-president,#bil .bil-chip.bil-passed-both,#bil .bil-chip.bil-agreed,#bil .bil-chip.bil-passed-h,#bil .bil-chip.bil-passed-s{border-color:var(--bil-ac);color:var(--bil-ac)}" +
      "#bil .bil-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px 0 0}#bil .bil-num{margin:0;font-weight:700;font-variant-numeric:tabular-nums}" +
      "#bil h3{margin:6px 0 4px;font-size:18px;line-height:1.3;overflow-wrap:anywhere}#bil h4{margin:14px 0 4px;font-size:15px}" +
      "#bil .bil-off{margin:2px 0;color:var(--muted,#56626f);font-size:13px;overflow-wrap:anywhere}#bil p.bil-law{margin:6px 0;font-weight:700}" +
      "#bil .bil-road{display:flex;flex-wrap:wrap;gap:6px 16px;list-style:none;margin:12px 0 4px;padding:0}" +
      "#bil .bil-road li{display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--muted,#56626f)}" +
      "#bil .bil-road li span{width:12px;height:12px;border-radius:50%;border:2px solid var(--line,#c9d0d8);box-sizing:border-box;flex:none}" +
      "#bil .bil-road li.done{color:var(--ink,#1d2329);font-weight:600}#bil .bil-road li.done span{background:var(--bil-ac);border-color:var(--bil-ac)}" +
      "#bil .bil-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}" +
      "#bil .bil-note{margin:6px 0;font-weight:600}" +
      "#bil .bil-facts{display:grid;grid-template-columns:max-content 1fr;gap:4px 12px;margin:10px 0 0}#bil .bil-facts dt{color:var(--muted,#56626f)}#bil .bil-facts dd{margin:0;overflow-wrap:anywhere}" +
      "#bil .bil-steps{margin:4px 0;padding-left:0;list-style:none}#bil .bil-steps li{margin:0;padding:6px 0;border-top:1px solid var(--line-soft,#d8dfe6);overflow-wrap:anywhere}#bil .bil-d{font-weight:700;font-variant-numeric:tabular-nums;margin-right:4px}" +
      "#bil h5{margin:12px 0 4px;font-size:14px}#bil .bil-sj{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}#bil .bil-sj span{font-size:12.5px;padding:1px 8px;border-radius:999px;border:1px solid var(--line,#c9d0d8)}#bil .bil-sj .bil-more{border:0;color:var(--muted,#56626f)}" +
      "#bil .bil-tr{list-style:none;margin:4px 0;padding:0}#bil .bil-tr li{padding:6px 0;border-top:1px solid var(--line-soft,#d8dfe6);overflow-wrap:anywhere}#bil .bil-trm{display:block;color:var(--muted,#56626f);font-size:12.5px}" +
      "#bil .bil-cos-h{margin:8px 0 2px}#bil .bil-cos{margin:0;padding-left:18px;columns:2 220px;font-size:13px}#bil .bil-cos li{break-inside:avoid;margin:0 0 2px}#bil a{color:var(--bil-ac)}" +
      "#bil .bil-btns{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}" +
      "#bil .bil-b{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 14px;border:1px solid var(--line,#c9d0d8);border-radius:6px;background:var(--paper,#fff);color:var(--ink,#1d2329);font:600 13.5px system-ui,-apple-system,sans-serif;cursor:pointer;text-decoration:none;box-sizing:border-box}" +
      "#bil .bil-foot{color:var(--muted,#56626f);font-size:12px;border-top:1px solid var(--line,#d5dbe1);margin:14px 0 0;padding-top:8px}" +
      "@media (max-width:700px){#bil:not([hidden]){padding:0}#bil .bil-box{border-radius:0;min-height:100%}#bil .bil-facts{gap:6px 10px}}";
    D.head.appendChild(s);
  }

  W.OSAP_BILLS = { open: open, close: close, isOpen: function () { return S.open; }, load: load, ready: function () { return !!S.ix; },
    find: function (text, max) { return find(S.ix, text, max); }, items: items, want: want, STAGES: STAGES, core: core };
})(typeof window !== "undefined" ? window : this);
