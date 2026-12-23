/* AXIOM OSAP · Home vs abroad (Today card), rules hva-v2 (tools/homeabroad_lib.mjs, built by tools/home_abroad.mjs into
   data/live/homeabroad.js, window.OSAP_HOMEABROAD). For each outlet OSAP reads in its home language and in English, the countries
   and subjects that take a clearly bigger share of one edition than the other over the days both editions cover (up to 7), with each side's newest headlines
   linked to the outlet. Home headlines are read through OSAP's machine translation; the original is shown beside each one.
   A difference is a prompt to read both editions, never a finding that an outlet hid or misled anyone.
   API: window.OSAP_HVAQ { mount(el, cc, name) }. */
(function () {
  "use strict";
  var W = window, D = document, el = null, CC = "", state = 0, pick = "";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function num(n) { return Math.round(n).toLocaleString("en-US"); }
  function pct(x) { x = x * 100; return (x > 0 && x < 1 ? "<1" : x < 10 ? x.toFixed(1).replace(/\.0$/, "") : Math.round(x)) + "%"; }
  var CSS = ".tdhva .hvhead{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.tdhva h2{margin:0}.tdhva .hvsub{font-size:12px;color:var(--muted)}" +
    ".tdhva .hvpick{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.tdhva .hvpick button{font:inherit;font-size:12.5px;min-height:32px;padding:4px 10px;border-radius:16px;border:1px solid var(--line);background:var(--panel,transparent);color:inherit;cursor:pointer}" +
    ".tdhva .hvpick button[aria-pressed=true]{border-color:var(--accent,#0b6e5b);color:var(--accent,#0b6e5b);font-weight:600}.tdhva .hvpick button.wait{opacity:.7}" +
    ".tdhva .hvlead{margin:6px 0;font-size:14px;line-height:1.45}.tdhva h3{font-size:13px;margin:12px 0 4px}.tdhva ul{list-style:none;margin:0;padding:0}" +
    ".tdhva li.hvrow{border-top:1px solid var(--line-soft,var(--line));padding:6px 0}.tdhva .hvl{font-weight:600}.tdhva .hvn{font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums}" +
    ".tdhva details summary{cursor:pointer;font-size:12.5px;color:var(--accent,#0b6e5b);min-height:28px;display:flex;align-items:center}.tdhva .hvex{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:4px 0 2px}" +
    ".tdhva .hvex h4{font-size:11.5px;margin:0 0 3px;color:var(--muted);font-weight:600}.tdhva .hvex li{font-size:12.5px;line-height:1.4;margin:0 0 6px;overflow-wrap:anywhere}.tdhva .hvex a{color:inherit}" +
    ".tdhva .hvo{display:block;font-size:11.5px;color:var(--muted)}.tdhva .hvmt{font-size:10.5px;color:var(--muted)}.tdhva .hvfoot{font-size:11.5px;color:var(--muted);margin:8px 0 0}" +
    "@media (max-width:560px){.tdhva .hvex{grid-template-columns:1fr}}";
  function head() { return '<div class="hvhead"><h2>Home vs abroad</h2><span class="hvsub">What an outlet tells its own country, against its English edition</span></div>'; }
  function exList(title, l, home) {
    if (!l || !l.length) return '<div><h4>' + esc(title) + '</h4><p class="hvn">None in these days.</p></div>';
    return '<div><h4>' + esc(title) + "</h4><ul>" + l.map(function (e) {
      var u = safeUrl(e[1]), t = esc(e[0]);
      return "<li>" + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + t + "</a>" : t) + (home && e[3] ? ' <span class="hvmt">machine translated</span><span class="hvo" lang="">' + esc(e[3]) + "</span>" : "") + (window.OSAP_FOLLOW ? " " + window.OSAP_FOLLOW.btn({ u: u, t: e[0] }) : "") + "</li>";
    }).join("") + "</ul></div>";
  }
  function rowsHtml(p, H, list, side) {
    return "<ul>" + list.map(function (x) {
      var lab = (H.labels && H.labels[x.f]) || x.f.slice(2);
      return '<li class="hvrow"><span class="hvl">' + esc(lab) + '</span> <span class="hvn">' + esc(pct(x.hs)) + " of home headlines (" + esc(num(x.h)) + "), " + esc(pct(x.as)) + " in English (" + esc(num(x.a)) + ")</span>" +
        "<details><summary>Newest headlines on each side</summary><div class=\"hvex\">" + exList("Home edition, in " + p.lang, x.eh, true) + exList("English edition", x.ea, false) + "</div></details></li>";
    }).join("") + "</ul>";
  }
  function render() {
    if (!el) return;
    var H = W.OSAP_HOMEABROAD, P = H && Array.isArray(H.pairs) ? H.pairs : null;
    if (!P || !P.length) { el.innerHTML = head() + '<p class="hvfoot">' + (state < 2 ? "Loading…" : "The comparison could not be read just now.") + "</p>"; el.hidden = state < 2; return; }
    var mine = P.filter(function (p) { return p.cc === CC; });
    if (!pick || !P.some(function (p) { return p.id === pick; })) {
      var ready = P.filter(function (p) { return p.ready; }).sort(function (a, b) { return (b.more_home.length + b.more_abroad.length) - (a.more_home.length + a.more_abroad.length); });
      pick = (mine.filter(function (p) { return p.ready; })[0] || mine[0] || ready[0] || P[0]).id;
    }
    var p = P.filter(function (x) { return x.id === pick; })[0], L = H.limits || {};
    /* hva-v2: counts cover only the days both editions have headlines (a feed that just started is not weighed against a week) */
    function spanTxt(p, H) {
      var s = p.span;
      if (!s) return "last " + esc(H.days) + " days";
      if (!s.days) return "no day both editions cover yet";
      var MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      var d = function (x) { var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(x || "")); return m ? +m[2] + " " + MO[+m[1] - 1] : ""; };
      return esc(s.days) + (s.days === 1 ? " day" : " days") + " both editions cover" + (d(s.from) ? " (" + esc(s.from === s.to ? d(s.from) : d(s.from) + " to " + d(s.to)) + ")" : "");
    }
    var h = head() + '<div class="hvpick" role="group" aria-label="Outlet">' + P.map(function (x) {
      return '<button type="button" data-hvpick="' + esc(x.id) + '" aria-pressed="' + (x.id === pick) + '" class="' + (x.ready ? "" : "wait") + '">' + esc(x.name) + "</button>";
    }).join("") + "</div>";
    var who = p.kind === "state" ? "a state outlet: what it says is its government's claim" : "a public outlet with its own editorial charter";
    h += '<p class="hvlead"><b>' + esc(p.name) + "</b> (" + esc(who) + "), " + spanTxt(p, H) + ": <b>" + esc(num(p.home.n)) + "</b> home headlines in " + esc(p.lang) + " read" +
      (p.home.unread ? " (" + esc(num(p.home.unread)) + " more not translated yet)" : "") + ", <b>" + esc(num(p.abroad.n)) + "</b> in English.</p>";
    if (!p.ready) {
      h += '<p class="hvn">Still collecting. The editions are only compared over days both of them cover: that takes ' + esc(L.min_days || 5) + " such days, " + esc(L.min_n || 40) + " readable headlines in each edition, and most of the home edition translated.</p>";
    } else if (!p.more_home.length && !p.more_abroad.length) {
      h += '<p class="hvn">No country or subject takes a clearly bigger share of one edition than the other in these days.</p>';
    } else {
      if (p.more_home.length) h += "<h3>Bigger at home</h3>" + rowsHtml(p, H, p.more_home, "home");
      if (p.more_abroad.length) h += "<h3>Bigger in English</h3>" + rowsHtml(p, H, p.more_abroad, "abroad");
    }
    h += '<p class="hvfoot">Shares of each edition\'s own headlines, never counts, since a home edition often files far more. A difference shows only when one share is at least ' + esc(L.ratio || 2) +
      " times the other and unlikely to be chance (z ≥ " + esc(L.z || 3) + "). Both editions are counted only on the days both of them cover. Countries named and OSAP's report subjects are read from the English edition's headlines and from OSAP's machine translation of the home ones, so a translation's wording can move a headline. Editions serve different readers and carry different local news: a difference is a prompt to read both, never a finding that an outlet hid or misled anyone. Rules " + esc(H.rules || "hva-v2") + ", built " + esc(H.asof || "") + ".</p>";
    el.innerHTML = h; el.hidden = false;
  }
  function load() {
    if (state) return; state = 1;
    if (W.OSAP_HOMEABROAD && W.OSAP_HOMEABROAD.pairs) { state = 2; render(); return; }
    var s = D.createElement("script"); s.src = "data/live/homeabroad.js?t=" + Math.floor(Date.now() / 6e5); s.async = true;
    s.onload = s.onerror = function () { s.remove(); state = 2; render(); }; D.head.appendChild(s);
  }
  function mount(box, cc) {
    if (!box) return;
    el = box; CC = cc || ""; pick = ""; el.classList.add("tdhva");
    if (!D.getElementById("hva-css")) { var st = D.createElement("style"); st.id = "hva-css"; st.textContent = CSS; D.head.appendChild(st); }
    if (!el.__hva) { el.__hva = 1; el.addEventListener("click", function (e) { var t = e.target.closest && e.target.closest("[data-hvpick]"); if (t) { pick = t.getAttribute("data-hvpick"); render(); } }); }
    render(); load();
  }
  W.OSAP_HVAQ = { mount: mount };
})();
