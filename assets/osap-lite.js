/* AXIOM OSAP: Light mode for slow or restricted networks (owner, 2 Jan 2027: the app was "super slow, like unusable" on an office
   network, "the map and everything"). Such a network checks every file before it lets it through, so each one waits, a few at a time.
   While it is on:
     1. the map asks for pictures once it has come to rest, not all along a drag or a zoom (Leaflet's updateWhenIdle), and a wheel or
        + / - zoom goes straight to its level instead of through every frame between (index.html "smooth zoom" reads on());
     2. the whole offline copy (several hundred files) is not fetched in the background; Settings > Offline maps and data still
        saves it when the person asks;
     3. moving and blurred decoration is off.
   Nothing is left out of what OSAP shows, and nothing here goes round a network's own rules: it only asks for less.
   Auto (the default) turns it on when this device's requests to OSAP wait SLOW ms or more before an answer starts, and off again
   under FAST. The figure is taken once per open, after the page has loaded, and decides the next open too. On and Off are kept as set.
   localStorage "osap-lite": "on" | "off" (absent = Auto); "osap-lite-seen": the last automatic answer, 1 or 0. Nothing is sent anywhere.
   Loaded right after Leaflet, before the map and its layers are made.
   window.OSAP_LITE = { on(), mode(), set("auto" | "on" | "off"), judge(ms), check() -> Promise of the figures, open() } */
(function () {
  "use strict";
  var W = window, D = document, KEY = "osap-lite", SEEN = "osap-lite-seen", SLOW = 450, FAST = 250;
  if (W.OSAP_LITE) return;
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  var mode = get(KEY); if (mode !== "on" && mode !== "off") mode = "auto";
  var auto = get(SEEN) === "1", held = null;
  function on() { return mode === "on" || (mode === "auto" && auto); }

  function apply() {
    var v = on(); D.documentElement.classList.toggle("osap-lite", v);
    var G = W.L && W.L.GridLayer && W.L.GridLayer.prototype.options; if (!G) return;
    if (!held) held = { i: G.updateWhenIdle, z: G.updateWhenZooming };
    /* layers already on the map follow from the next open; every layer made from now on follows at once */
    G.updateWhenIdle = v ? true : held.i; G.updateWhenZooming = v ? false : held.z;
  }
  function set(m) { mode = m === "on" || m === "off" ? m : "auto"; put(KEY, mode === "auto" ? null : mode); apply(); }
  /* between the two figures the last answer stands, so a borderline network does not switch back and forth */
  function judge(ms) {
    if (!(ms >= 0)) return on();
    if (ms >= SLOW) auto = true; else if (ms < FAST) auto = false;
    put(SEEN, auto ? "1" : "0"); apply(); return on();
  }

  function mid(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? Math.round(a[a.length >> 1]) : null; }
  function timings() { try { return performance.getEntriesByType("resource"); } catch (e) { return []; } }
  /* the wait before each of OSAP's own app files began to arrive: files that came over the network only, not saved copies */
  function waits() {
    return timings().filter(function (e) {
      return e.name.indexOf(location.origin + "/") === 0 && /\/assets\//.test(e.name) && e.transferSize > 0 && !e.workerStart && e.requestStart > 0 && e.responseStart > e.requestStart;
    }).map(function (e) { return e.responseStart - e.requestStart; });
  }
  /* on a device that opens from its saved copy there is nothing to read from: three tiny questions, one after another */
  function ask(n) {
    var got = [];
    function one() {
      if (got.length >= n) return Promise.resolve(got);
      var t = performance.now();
      return fetch("manifest.webmanifest", { method: "HEAD", cache: "no-store", credentials: "same-origin" }).then(function () { got.push(performance.now() - t); return one(); });
    }
    return one().catch(function () { return got; });
  }
  function measure() {
    var w = waits();
    return (w.length >= 5 ? Promise.resolve(w) : ask(3)).then(mid);
  }

  function graphics() {
    try {
      var c = D.createElement("canvas"), g = c.getContext("webgl"); if (!g) return { name: "none", soft: true };
      var x = g.getExtension("WEBGL_debug_renderer_info"), n = String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER) || "");
      var l = g.getExtension("WEBGL_lose_context"); if (l) l.loseContext();
      return { name: n.slice(0, 120), soft: /swiftshader|llvmpipe|software|basic render/i.test(n) };
    } catch (e) { return { name: "unknown", soft: false }; }
  }
  function check() {
    var nav = null; try { nav = performance.getEntriesByType("navigation")[0]; } catch (e) {}
    var all = timings(), own = all.filter(function (e) { return e.name.indexOf(location.origin + "/") === 0; });
    var out = all.filter(function (e) { return e.initiatorType === "img" && e.name.indexOf(location.origin + "/") !== 0 && e.duration > 0; }).map(function (e) { return e.duration; });
    return ask(5).then(function (a) {
      var g = graphics();
      return { wait: mid(a), load: nav && nav.loadEventEnd ? Math.round(nav.loadEventEnd) : null, files: own.length, pictures: mid(out), protocol: (nav && nav.nextHopProtocol) || "", saved: !!(navigator.serviceWorker && navigator.serviceWorker.controller), graphics: g.name, soft: g.soft, on: on(), mode: mode };
    });
  }

  function secs(ms) { return ms == null ? "not measured" : ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(1) + " s"; }
  function open() {
    var old = D.getElementById("litedlg"); if (old) old.remove();
    var d = D.createElement("dialog"); d.id = "litedlg"; d.setAttribute("aria-labelledby", "litedlg-h");
    var h = D.createElement("h2"); h.id = "litedlg-h"; h.textContent = "Speed on this network"; d.appendChild(h);
    var b = D.createElement("div"); b.setAttribute("role", "status"); b.textContent = "Checking…"; d.appendChild(b);
    var x = D.createElement("button"); x.type = "button"; x.textContent = "Close"; x.onclick = function () { d.close(); }; d.appendChild(x);
    d.addEventListener("close", function () { d.remove(); });
    D.body.appendChild(d); d.showModal();
    return check().then(function (r) {
      b.textContent = "";
      var p = D.createElement("p");
      p.textContent = r.wait == null ? "OSAP could not be reached just now." :
        r.wait >= SLOW ? "This network is slow to answer. Light mode helps here." :
        r.soft ? "The network answers quickly, but this browser draws without a graphics card, which makes the map slow." : "This network answers quickly.";
      b.appendChild(p);
      var l = D.createElement("dl");
      [["Wait for each file", secs(r.wait)], ["Last full open", secs(r.load)], ["Files asked for", String(r.files)], ["Wait for each map picture", secs(r.pictures)],
        ["Connection type", r.protocol || "not given"], ["Opens from a saved copy", r.saved ? "yes" : "no"], ["Graphics", r.graphics], ["Light mode", (r.on ? "on" : "off") + (r.mode === "auto" ? " (automatic)" : "")]].forEach(function (q) {
        var t = D.createElement("dt"), v = D.createElement("dd"); t.textContent = q[0]; v.textContent = q[1]; l.appendChild(t); l.appendChild(v);
      });
      b.appendChild(l);
      var n = D.createElement("p"); n.className = "liten"; n.textContent = "These figures stay on this device."; b.appendChild(n);
      return r;
    });
  }

  var css = D.createElement("style");
  css.textContent = "html.osap-lite *,html.osap-lite *::before,html.osap-lite *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}" +
    "#litedlg{box-sizing:border-box;width:min(440px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;border:1px solid var(--line,#C9D1DA);border-radius:10px;padding:16px;background:var(--surface,#fff);color:var(--ink,#1A2129);font:14px/1.45 system-ui,-apple-system,sans-serif}" +
    "#litedlg::backdrop{background:rgba(0,0,0,.45)}#litedlg h2{font-size:17px;margin:0 0 8px}#litedlg p{margin:0 0 10px}#litedlg dl{display:grid;grid-template-columns:auto 1fr;gap:5px 14px;margin:0 0 10px}#litedlg dt{color:var(--muted,#55606C)}#litedlg dd{margin:0;overflow-wrap:anywhere}" +
    "#litedlg .liten{font-size:12px;color:var(--muted,#55606C)}#litedlg button{font:inherit;min-height:40px;padding:6px 16px;border:1px solid var(--line,#C9D1DA);border-radius:8px;background:none;color:inherit;cursor:pointer}";
  D.head.appendChild(css);
  W.OSAP_LITE = { on: on, mode: function () { return mode; }, set: set, judge: judge, check: check, open: open };
  apply();
  if (/[?&]watchscan=1(&|$)/.test(location.search)) return;
  W.addEventListener("load", function () { setTimeout(function () { if (navigator.onLine !== false) measure().then(judge); }, 1500); });
})();
