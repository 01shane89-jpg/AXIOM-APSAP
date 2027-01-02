/* AXIOM OSAP · background on a place: long-press the map (right-click with a mouse), History.
   owner, 2 Jan 2027: "How difficult would it be to add the history behind locations?"
   - Lists the English Wikipedia articles whose subject stands within 10 km of the spot (100 km where there is none), nearest first:
     title, distance and direction, the article's opening lines, a link, and on request the sources the article cites, by section.
   - Background, not evidence. It says so at the top; nothing here makes a report, a claim or a pin in a data set, and no AI is used.
   - Asked through OSAP's server (/api/place-history, netlify/edge-functions/osap-placehist.js), so Wikipedia never sees the user.
     The spot goes in the request body, rounded to about 100 m. Distances are worked out here from the exact spot.
   - The list fills the Details panel (assets/osap-railfeat.js; on a phone the drag-up sheet). Where that panel is not on screen
     (a conflict tab hides it) the same list opens in a box over the map.
   Awareness tool on every plan, not locked. API: window.OSAP_PLACEHIST { open(lat, lon), close(), state() } */
(function () {
  "use strict";
  var W = window, D = document, ID = "placehist", API = "/api/place-history", FIRST = 6, WP = "https://en.wikipedia.org/wiki/";
  var S = null, ask = 0, box = null, mark = null, reg = false, tick = 0;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safe(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function link(u, t) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + t + "</a>"; }
  function post(body) {
    var ctl = W.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
    return fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", credentials: "same-origin", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json().then(function (j) { return { s: r.status, j: j }; }, function () { return { s: r.status, j: null }; }); }, function () { return { s: 0, j: null }; })
      .then(function (a) { clearTimeout(t); return a; });
  }
  function why(o) { return W.OSAP_EMPTY ? W.OSAP_EMPTY.why(o) : '<p class="ph-no">' + esc(o.cant || "") + "</p>"; }
  /* what went wrong, in words; until: when asking again makes sense */
  function trouble(a) {
    if (a.j && a.j.error === "busy") return { t: "Wikipedia is taking no more requests from OSAP for the moment.", until: Date.now() + Math.max(1, +a.j.wait || 30) * 1000 };
    if (a.s === 401) return { t: "Sign in to see the background on a place." };
    if (a.s === 0) return { t: navigator.onLine === false ? "No connection. Background needs one." : "Could not reach OSAP's server. Check the connection." };
    return { t: "Wikipedia did not answer. This says nothing about the place." };
  }
  function far(a) {
    var G = W.OSAP_GEO, v = G && G.inverse ? G.inverse([S.lat, S.lon], [a.lat, a.lon]) : null, m = v ? v.m : 0, az = v ? v.b1 : null;
    a.m = m; a.dir = az == null || m < 50 ? "" : ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(az / 45) % 8];
  }
  function dist(a) { return (a.m < 50 ? "at this spot" : (a.m < 950 ? Math.round(a.m / 10) * 10 + " m" : (a.m / 1000).toFixed(a.m < 9950 ? 1 : 0) + " km") + (a.dir ? " " + a.dir : "")); }

  /* ---------- what is shown ---------- */
  function again(what, e) {
    var s = e.until ? Math.ceil((e.until - Date.now()) / 1000) : 0;
    return '<div role="status">' + why({ topic: "Background", cant: e.t }) + '</div><p><button type="button" class="mlbtn2" data-ph="' + what + '"' + (s > 0 ? " disabled" : "") + ">" + (s > 0 ? "Try again in " + s + " s" : "Try again") + "</button></p>";
  }
  function srcRow(x) {
    var u = safe(x.url), c = safe(x.copy), more = [x.by, x.from, x.date].filter(Boolean).join(" · ");
    return "<li value=\"" + (+x.n || 1) + "\">" + (u ? link(u, esc(x.title)) : esc(x.title)) + (more ? ' <span class="obs">' + esc(more) + "</span>" : "") + (c ? " " + link(c, "Archived copy") : "") + (!u && !c ? ' <span class="obs">Not linked in the article</span>' : "") + "</li>";
  }
  function srcHtml(a) {
    var s = a.src;
    if (s.busy) return '<p class="obs" role="status">Reading the article\'s sources…</p>';
    if (s.err) return again("src:" + a.id, s.err);
    var h = "", sec = null, d = s.d;
    if (!d.sources.length) h = '<p class="ph-no">This article cites no sources that OSAP can read. Treat what it says as unsupported.</p>';
    d.sources.forEach(function (x) {
      if (x.section !== sec) { h += (sec === null ? "" : "</ol>") + "<h4>" + (x.section ? link(WP + encodeURIComponent(d.title.replace(/ /g, "_")) + "#" + encodeURIComponent(x.section.replace(/ /g, "_")), esc(x.section)) : "Opening section") + "</h4><ol>"; sec = x.section; }
      h += srcRow(x);
    });
    if (sec !== null) h += "</ol>";
    return h + '<p class="obs">' + (d.total > d.sources.length ? "The first " + d.sources.length + " of " + d.total + " sources. " : "") + "From " + link(d.versionUrl, "the version edited " + esc(String(d.edited || "").slice(0, 10))) + ". OSAP has not checked these sources.</p>";
  }
  function item(a) {
    return '<article class="ph-a"><h3>' + link(a.url, esc(a.title)) + '</h3><p class="obs">' + esc(dist(a)) + (a.about ? " · " + esc(a.about) : "") + "</p><p>" + esc(a.text) + "</p>" +
      '<div class="ph-b"><button type="button" class="mlbtn2" data-ph="src:' + a.id + '" aria-expanded="' + !!(a.src && a.open) + '">' + (a.src && a.open ? "Hide sources" : "Sources it cites") + '</button><button type="button" class="mlbtn2" data-ph="map:' + a.id + '">Show on map</button></div>' +
      (a.src && a.open ? '<div class="ph-s">' + srcHtml(a) + "</div>" : "") + "</article>";
  }
  function html() {
    var h = '<p class="ph-top"><span class="chip">Background, not evidence</span> ' + esc(S.grid) + "</p>", L = S.list;
    if (S.busy) return h + '<p class="obs" role="status">Looking for articles near this spot…</p>';
    if (S.err) return h + again("again", S.err);
    if (!L.length) return h + why({ topic: "Background", what: "English Wikipedia article placed within 100 km of this spot", src: [{ name: "English Wikipedia", asof: S.at }], note: "That does not mean nothing happened here." });
    h += '<p class="obs">' + (S.km > 10 ? "No article within 10 km. These are within about 100 km." : "English Wikipedia articles placed within 10 km, nearest first.") + " Anyone can edit Wikipedia, so open the sources an article cites before you rely on it.</p>";
    h += L.slice(0, S.all ? L.length : FIRST).map(item).join("");
    if (!S.all && L.length > FIRST) h += '<p><button type="button" class="mlbtn2" data-ph="all">Show ' + (L.length - FIRST) + " more</button></p>";
    return h + '<p class="obs ph-c">Text: Wikipedia contributors, ' + link("https://creativecommons.org/licenses/by-sa/4.0/", "CC BY-SA 4.0") + ", shortened to the opening lines. Distances are to the point Wikipedia gives, which for a town or province is its middle. OSAP's server asked Wikipedia for you, so Wikipedia does not see you.</p>";
  }
  function render(el) { el.innerHTML = '<div class="ph">' + (S ? html() : "") + "</div>"; }
  function paint() {
    clearTimeout(tick); if (!S) return;
    var at = D.activeElement && D.activeElement.getAttribute && D.activeElement.getAttribute("data-ph");
    if (box && !box.hidden) render(box.querySelector(".ph-body")); else if (W.OSAP_RAILFEAT && W.OSAP_RAILFEAT.active() === ID) W.OSAP_RAILFEAT.refresh(ID);
    /* the button that was pressed keeps the keyboard's place after the list is drawn again */
    if (at) { var b = D.querySelector('.ph [data-ph="' + at + '"]'); if (b && !b.disabled) b.focus({ preventScroll: true }); }
    var wait = [S.err].concat((S.list || []).map(function (a) { return a.open && a.src && a.src.err; })).some(function (e) { return e && e.until && e.until > Date.now() - 1000; });
    if (wait) tick = setTimeout(paint, 1000);
  }

  /* ---------- where it is shown ---------- */
  function seen(el) { if (!el) return false; var r = el.getBoundingClientRect(); return r.width > 60 && r.height > 20 && getComputedStyle(el).visibility !== "hidden"; }
  function phone() { return W.ASAP_PHONE && W.ASAP_PHONE.on && W.ASAP_PHONE.on(); }
  function place() {
    var R = W.OSAP_RAILFEAT, sh = D.querySelector(".shell");
    if (box) box.hidden = true;
    if (R && !reg) { reg = true; R.register(ID, { title: "Background on this place", render: render, hidden: gone }); }
    if (R) {
      if (!phone() && sh && sh.classList.contains("rail-col") && W.OSAP_COL) W.OSAP_COL("rail", false, true);
      if (R.show(ID)) {
        if (phone() && W.ASAP_PHONE.setSheet && D.documentElement.getAttribute("data-sheet") !== "full") W.ASAP_PHONE.setSheet("half");
        if (seen(D.getElementById("rail-feat"))) return;
        moving = true; R.hide(ID); moving = false;
      }
    }
    if (!box) {
      box = D.createElement("section"); box.id = "placehist"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Background on this place");
      box.innerHTML = '<div class="ph-h"><h2>Background on this place</h2><button type="button" class="mlbtn2" data-ph="close">Close</button></div><div class="ph-body"></div>';
      D.body.appendChild(box);
    }
    box.hidden = false; render(box.querySelector(".ph-body")); box.querySelector('[data-ph="close"]').focus({ preventScroll: true });
  }
  var moving = false;
  function unmark() { if (mark && W.__asapMap) W.__asapMap.removeLayer(mark); mark = null; }
  function gone() { if (moving) return; ask++; clearTimeout(tick); S = null; unmark(); }
  function close() { if (box && !box.hidden) { box.hidden = true; gone(); } else if (W.OSAP_RAILFEAT) W.OSAP_RAILFEAT.hide(ID); }

  function load() {
    var me = ++ask; S.busy = true; S.err = null; paint();
    post({ lat: +S.lat.toFixed(3), lon: +S.lon.toFixed(3) }).then(function (a) {
      if (me !== ask || !S) return;
      S.busy = false;
      if (a.s === 200 && a.j && Array.isArray(a.j.articles)) {
        S.km = a.j.km; S.at = new Date().toISOString(); S.list = a.j.articles.filter(function (x) { return x && safe(x.url); });
        S.list.forEach(far); S.list.sort(function (x, y) { return x.m - y.m; });
      } else S.err = trouble(a);
      paint();
    });
  }
  function loadSrc(a) {
    var of = S; a.src = { busy: true }; a.open = true; paint();
    post({ page: a.id }).then(function (r) {
      a.src = r.s === 200 && r.j && Array.isArray(r.j.sources) ? { d: r.j } : { err: trouble(r) };
      if (S === of) paint();
    });
  }
  function open(lat, lon) {
    unmark();
    var G = W.OSAP_GEO, g = ""; try { g = G && G.mgrs ? G.mgrs(lat, lon) || "" : ""; } catch (e) { g = ""; }
    if (!g || typeof g !== "string") g = lat.toFixed(4) + ", " + lon.toFixed(4);
    S = { lat: lat, lon: lon, grid: g, list: [], km: 10, all: false, busy: true, err: null };
    place(); load();
    if (W.OSAP_USE) W.OSAP_USE("use.placehist");
  }
  D.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest(".ph [data-ph], #placehist [data-ph]"); if (!b || b.disabled) return;
    var k = b.getAttribute("data-ph").split(":");
    if (k[0] === "close") { close(); return; }
    if (!S) return;
    if (k[0] === "again") { load(); return; }
    if (k[0] === "all") { S.all = true; paint(); return; }
    var a = S.list.filter(function (x) { return String(x.id) === k[1]; })[0]; if (!a) return;
    if (k[0] === "src") { if (!a.src || a.src.err) loadSrc(a); else { a.open = !a.open; paint(); } return; }
    if (k[0] === "map") {
      var m = W.__asapMap, L = W.L; if (!m || !L) return;
      unmark();
      mark = L.circleMarker([a.lat, a.lon], { radius: 9, color: "#fff", weight: 3, fillColor: "#0b7285", fillOpacity: 1, interactive: false }).addTo(m);
      mark.bindTooltip(esc(a.title), { permanent: true, direction: "top", offset: [0, -8] }).openTooltip();
      if (phone() && W.ASAP_PHONE.setSheet) W.ASAP_PHONE.setSheet("bar");
      m.setView([a.lat, a.lon], Math.max(m.getZoom(), 13));
    }
  });
  D.addEventListener("keydown", function (e) { if (e.key === "Escape" && box && !box.hidden) close(); });

  var css = D.createElement("style");
  css.textContent = ".ph{font-size:13px;line-height:1.45;overflow-wrap:anywhere}.ph p{margin:6px 0}.ph-no{font-weight:600}" +
    ".ph-a{border-top:1px solid var(--line,#ccc);padding:10px 0 8px}#rail-feat .ph-a h3,.ph .ph-a h3{font-size:14px;letter-spacing:0;text-transform:none;margin:0;color:inherit}" +
    ".ph-b{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}html.phone .ph .mlbtn2{min-height:44px}" +
    ".ph-s{margin-top:8px}.ph-s h4{font-size:12.5px;margin:10px 0 2px}.ph-s ol{margin:0;padding-left:28px}.ph-s li{margin:5px 0}.ph-c{border-top:1px solid var(--line,#ccc);padding-top:8px}" +
    "#placehist[hidden]{display:none}#placehist{position:fixed;right:12px;bottom:12px;width:min(400px,calc(100vw - 24px));max-height:min(70vh,640px);overflow:auto;z-index:2500;background:var(--surface,#fff);color:var(--ink,#111);border:1px solid var(--line,#ccc);border-radius:8px;padding:0 14px 12px;box-shadow:0 8px 30px rgba(0,0,0,.3)}" +
    "#placehist .ph-h{display:flex;align-items:center;justify-content:space-between;gap:8px;position:sticky;top:0;background:inherit;padding:10px 0 6px}#placehist h2{font-size:15px;margin:0}@media(min-width:701px){#placehist{right:72px;bottom:40px}}";
  D.head.appendChild(css);
  W.OSAP_PLACEHIST = { open: open, close: close, state: function () { return S; } };
})();
