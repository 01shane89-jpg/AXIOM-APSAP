/* AXIOM OSAP: the weekly Easter egg hunt, on every plan (owner 1 Jan 2027: "weekly on osap and its always available to every account. users
   will be graded on how quickly they find the answers and which tools they use. their account will keep their score and badges earned", "the
   hunt begins when the user clicks on that egg", "we use real news and evidence"). The rules, the cases and the score: tools/hunt.mjs and
   /api/osap-hunt. This file only draws them: it holds no case, no answer and no score.
   - Nothing is invented and nothing is planted: no record, story, layer or count in OSAP is added or changed for the game.
   - It never opens by itself: no push, no email, no pop-up. Doors: User guide > Easter egg hunt, Search, and a link with ?hunt=1. It stays on
     screen only in a visit where the player opened it.
   - Opening an egg starts its clock, on the server. While a case that is not solved is on screen, this file notes which of seven OSAP
     tools are used (TOOLS below), and sends that list with the answers. Nothing else the player does is noted.
   - Kept on this device ("osap-hunt"): what was typed and the tools used, for cases not solved yet. Sent besides: two plain totals,
     "use.hunt" (opened) and "use.huntdone" (a case solved).
   Loaded by assets/osap-guide.js only when the hunt is opened. window.OSAP_HUNT { open(), close(), isOpen() }; tests/hunt_smoke.mjs */
(function () {
  "use strict";
  var W = window, D = document, KEY = "osap-hunt", SHOWN = "osap-hunt-open", API = "api/osap-hunt";
  var box = null, ST = null, at = null, small = false, msg = null, res = null, busy = false, back = null, pic = null, L = { v: {}, t: {} };
  try { var o0 = JSON.parse(localStorage.getItem(KEY)) || {}; if (o0.v && typeof o0.v === "object" && o0.t && typeof o0.t === "object") L = { v: o0.v, t: o0.t }; } catch (e) { /* first use */ }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (e) { /* private window: this visit only */ } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function early() { if (W.OSAP_TIER && W.OSAP_TIER.hunt && W.OSAP_TIER.hunt()) return true; try { return sessionStorage.getItem("osap-hunt-early") === "1"; } catch (e) { return false; } }
  function cur() { return ST && at ? ST.cases.filter(function (c) { return c.id === at; })[0] || null : null; }
  function running(c) { return !!(c && c.s && !c.d); }

  /* ---------- the server ---------- */
  var skew = 0;   /* the server's clock less this device's */
  function call(body) {
    var T = W.OSAP_TIER;
    return Promise.resolve(T && T.token ? T.token() : null).then(function (tok) {
      if (!tok) throw new Error("Sign in to OSAP to play. A free account is enough.");
      return fetch(API + (early() ? "?early=1" : ""), { method: body ? "POST" : "GET", headers: { authorization: "Bearer " + tok, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !Array.isArray(j.cases)) throw new Error(j.error || "The hunt could not be reached. Check the connection and try again."); ST = j; skew = j.now - Date.now(); return j; }); },
      function (e) { throw new Error(e && e.name === "TypeError" ? "The hunt could not be reached. Check the connection and try again." : e.message); });
  }
  function ask(body, then) {
    if (busy) return; busy = true; if (box) box.setAttribute("aria-busy", "true");
    call(body).then(function (j) { msg = null; if (then) then(j); }, function (e) { msg = e.message; }).then(function () { busy = false; if (box) { box.removeAttribute("aria-busy"); draw(); focus(); } });
  }

  /* ---------- which tools are used, while a case is open ---------- */
  var TOOLS = {
    search: function () { return !!(W.OSAP_SEARCH && W.OSAP_SEARCH.isOpen && W.OSAP_SEARCH.isOpen()); },
    sat: function () { return !!W.OSAP_BASEMAP && W.OSAP_BASEMAP.get() === "sat"; }, topo: function () { return !!W.OSAP_BASEMAP && W.OSAP_BASEMAP.get() === "topo"; },
    measure: function () { return !!D.querySelector('#atk-tools [data-atk="measure"][aria-pressed="true"]'); },
    heat: function () { return !!(W.OSAP_DISASTERX && W.OSAP_DISASTERX.list().some(function (x) { return x.id === "heat" && x.on; })); },
    photo: function () { return !!(W.OSAP_PHOTOCHECK && W.OSAP_PHOTOCHECK.isOpen()); }, trail: function () { return !!(W.OSAP_THREADSQ && W.OSAP_THREADSQ.isOpen()); }
  };
  function note() {
    var c = cur(); if (!box || !running(c)) return; var t = L.t[c.id] = L.t[c.id] || [], n = t.length;
    Object.keys(TOOLS).forEach(function (k) { if (t.indexOf(k) < 0) try { if (TOOLS[k]()) t.push(k); } catch (e) { /* not loaded yet */ } });
    if (t.length !== n) save(); var k = box.querySelector(".huntclock"); if (k) k.textContent = clock(c);
  }
  function span(ms) { var m = Math.floor(ms / 6e4); return m < 1 ? "under a minute" : m < 60 ? m + " min" : m < 2880 ? Math.floor(m / 60) + " h " + (m % 60 ? m % 60 + " min" : "") : Math.floor(m / 1440) + " days"; }
  function clock(c) { return "Clock running: " + span(Date.now() + skew - c.s).trim(); }

  /* ---------- the buttons that open a tool ---------- */
  function leaveToday() { if (W.OSAP_TODAY && W.OSAP_TODAY.isOpen && W.OSAP_TODAY.isOpen()) W.OSAP_TODAY.hide(); }
  function view(a) { leaveToday(); var m = W.__asapMap; if (m && a) m.setView([a[0], a[1]], a[2], { animate: false }); }
  var heat = false;   /* the heat layer was switched on here, so it is switched off when the player moves on */
  function shut() { if (heat) { heat = false; W.OSAP_DISASTERX.set("heat", false); } if (W.OSAP_PHOTOCHECK && W.OSAP_PHOTOCHECK.close) W.OSAP_PHOTOCHECK.close(); }
  var GO = {
    sat: function (a) { view(a); W.OSAP_BASEMAP.set("sat"); },
    fire: function (a) { view(a); W.OSAP_BASEMAP.set("topo"); /* it names the place, close up */ if (!TOOLS.heat()) heat = true; W.OSAP_DISASTERX.set("heat", true); },
    sun: function () { leaveToday(); var m = W.__asapMap.getCenter(); W.OSAP_PHOTOCHECK.open({ lat: m.lat, lon: m.lng }); },
    trail: function () { W.OSAP_TODAY.show(); }
  };

  /* ---------- the card ---------- */
  function when(t) { return new Date(t).toLocaleString("en-US", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); }
  function note2(s) { return '<p class="huntmsg" role="status">' + esc(s || "") + "</p>"; }
  function lobby() {
    var C = ST.cases, got = ST.badges.filter(function (b) { return b.at; }), W5 = [];
    C.forEach(function (c) { var o = Date.parse(c.open), w = W5.filter(function (x) { return x.o === o; })[0]; if (!w) W5.push(w = { o: o, c: [] }); w.c.push(c); }); W5.sort(function (a, b) { return b.o - a.o; });
    return "<p>Every egg is a real case. <b>Clicking an egg starts its clock.</b> You score for solving it, for speed and for using the right tools. You can search the web as well as OSAP.</p>" +
      W5.map(function (w, n) { var h = '<ul class="hunteggs">' + w.c.map(function (c, i) {
        return '<li><button type="button" data-hunt="egg" data-id="' + esc(c.id) + '"><i class="huntegg' + (c.d ? " d" : c.s ? " r" : "") + '" aria-hidden="true">' + (c.d ? "&#10003;" : i + 1) + "</i><span><b>" + esc(c.t) + "</b>" + (c.d ? c.points.total + " of 100 points" : c.s ? esc(clock(c)) : "Not opened yet") + "</span></button></li>"; }).join("") + "</ul>";
        var t = "Week of " + new Date(w.o).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" }), d = w.c.filter(function (c) { return c.d; }).length;
        return n ? "<details" + (w.c.some(running) ? " open" : "") + "><summary>" + t + ": " + d + " of " + w.c.length + " solved</summary>" + h + "</details>" : "<h3>" + (Date.now() + skew - w.o < 7 * 864e5 ? "This week" : t) + "</h3>" + h; }).join("") +
      (ST.next ? "<p>" + (C.length ? "Five new eggs: " : "The first eggs open on ") + esc(when(ST.next)) + ".</p>" : "") +
      '<h3>Your score: ' + ST.score + "</h3><p>" + ST.solved + " of " + C.length + " solved. Your score and badges are kept on your account.</p>" +
      (ST.board && ST.score ? '<div class="huntb"><button type="button" data-hunt="tell">Share my score</button></div>' : "") +
      '<ul class="huntbadges">' + ST.badges.map(function (b) { return "<li>" + (b.at ? '<button type="button" data-hunt="badge" data-id="' + esc(b.id) + '"><b>&#10003; ' + esc(b.name) + "</b></button>" : "<b>" + esc(b.name) + "</b>") + "<span>" + esc(b.how) + "</span></li>"; }).join("") + "</ul>" +
      (pic ? '<canvas class="huntbadge" width="1200" height="1200" role="img" aria-label="Badge: ' + esc(pic.name) + '"></canvas><div class="huntb"><button type="button" class="pri" data-hunt="save">Save the badge</button><button type="button" data-hunt="share">Share on LinkedIn</button></div><p>Save the picture first, then add it to your post.</p>' : got.length ? "<p>Click a badge to save or share it.</p>" : "") + note2(msg);
  }
  function caseView(c) {
    var h = '<button type="button" class="huntback" data-hunt="all">&lsaquo; All eggs</button><h3 tabindex="-1">' + esc(c.t) + "</h3><p>" + esc(c.q) + "</p>";
    if (c.d) { var p = c.points;
      return h + '<div class="huntwon"><b>Solved in ' + esc(span(c.d - c.s).trim()) + ".</b> " + esc(c.won) + '<p class="huntlearn">' + esc(c.learn) + "</p></div>" +
        (c.src.length ? '<p class="huntsrc">Sources: ' + c.src.map(function (x) { return '<a href="' + esc(x[1]) + '" target="_blank" rel="noopener noreferrer">' + esc(x[0]) + "</a>"; }).join(" · ") + "</p>" : "") +
        '<table class="huntpts"><caption>' + p.total + " of 100 points</caption><tr><th>Solved</th><td>" + p.solved + "</td></tr><tr><th>Speed</th><td>" + p.speed + " of 25</td></tr><tr><th>Tools</th><td>" + p.tools + " of 25</td></tr>" + (p.hints ? "<tr><th>Hints</th><td>&minus;" + -p.hints + "</td></tr>" : "") + "</table>" +
        "<p>Tools this case needs: " + c.tools.map(function (t) { return esc(t[0]) + (t[1] ? " &#10003;" : " (not used)"); }).join(", ") + ".</p>" +
        (res && res.earned && res.earned.length ? "<p><b>New badge: " + esc(res.earned.join(", ")) + ".</b></p>" : "") + '<div class="huntb"><button type="button" class="pri" data-hunt="all">Back to the eggs</button></div>'; }
    var v = L.v[c.id] || {}, no = res && res.no || {}, right = res && res.right || [];
    return h + '<p class="huntclock">' + esc(clock(c)) + '</p><form autocomplete="off">' + c.parts.map(function (p, i) { var bad = no[p.k], good = right.indexOf(p.k) >= 0;
      return '<label class="' + (bad ? "bad" : good ? "good" : "") + '">' + esc(p.ask) + '<input name="' + esc(p.k) + '" type="text" value="' + esc(v[p.k]) + '"' + (/^(number|year|outlets)$/.test(p.kind) ? ' inputmode="decimal"' : "") + (p.kind === "mgrs" ? ' autocapitalize="characters" spellcheck="false"' : "") + ' autocomplete="off" maxlength="80"' + (bad ? ' aria-invalid="true" aria-describedby="hunt-n' + i + '"' : "") + ">" +
        (bad ? '<span id="hunt-n' + i + '">' + esc(bad) + "</span>" : good ? "<span>&#10003; Right</span>" : "") + "</label>"; }).join("") + '<button type="submit" class="pri">Check my answers</button></form>' + note2(msg || res && res.say) +
      c.hints.map(function (x, i) { return '<p class="hunthint" tabindex="-1"><b>Hint ' + (i + 1) + ".</b> " + esc(x) + "</p>"; }).join("") +
      '<div class="huntb">' + (c.go ? '<button type="button" data-hunt="go">' + esc(c.go.label) + "</button>" : "") + (c.left ? '<button type="button" data-hunt="hint">' + (c.hints.length ? "Another hint" : "Give me a hint") + " (costs 5 points)</button>" : "") + "</div>";
  }
  var want = "";   /* where the focus goes after the next drawing */
  function focus() { var s = want; want = ""; if (!s || !box) return; var a = box.querySelectorAll(s), e = a[a.length - 1]; if (e) { e.focus({ preventScroll: true }); e.scrollIntoView({ block: "nearest" }); } }
  function draw() {
    if (!box) return;
    var c = cur(), b0 = box.querySelector(".huntbody"), y = b0 && b0.getAttribute("data-at") === String(at) ? b0.scrollTop : 0;
    box.classList.toggle("small", small); box.classList.toggle("left", !!(c && c.go && c.go.do === "sun"));   /* Photo check opens on the right */
    box.innerHTML = '<div class="hunthead"><b>Easter egg hunt</b><span>' + (ST ? ST.solved + " of " + ST.cases.length : "") + '</span><button type="button" data-hunt="small" aria-expanded="' + !small + '" aria-label="' + (small ? "Show the hunt" : "Make it small") + '">' + (small ? "+" : "&minus;") + '</button><button type="button" data-hunt="close" aria-label="Close the hunt">&times;</button></div>' +
      (small ? "" : '<div class="huntbody" data-at="' + esc(at) + '">' + (!ST ? note2(msg || "Loading the eggs.") + (msg ? '<div class="huntb"><button type="button" data-hunt="again">Try again</button></div>' : "") : c ? caseView(c) : lobby()) + '<p class="huntfoot">Real events and real evidence. Nothing in OSAP was added or changed for this game.</p></div>');
    var b = box.querySelector(".huntbody"); if (b) b.scrollTop = y;
    var cv = box.querySelector("canvas"); if (cv) badge(cv);
  }
  /* what is typed survives a hint, another egg, a small card and a reload */
  function keep() { var f = box && box.querySelector("form"), c = cur(); if (!f || !running(c)) return; var v = L.v[c.id] = {}; c.parts.forEach(function (p) { v[p.k] = f.elements[p.k].value; }); save(); }
  function answer() {
    var c = cur(), T = W.OSAP_THREADSQ; if (!running(c)) return; keep(); note();
    ask({ answer: c.id, v: L.v[c.id] || {}, tools: L.t[c.id] || [], story: T && T.lastAt ? T.lastAt() : undefined }, function (j) {
      res = j.result || null; want = '[aria-invalid="true"]';
      if (res && res.ok) { delete L.v[c.id]; delete L.t[c.id]; save(); shut(); want = ".huntwon"; if (W.OSAP_USE) W.OSAP_USE("use.huntdone"); }
    });
  }
  /* the badge: words and the OSAP mark only, no name and no score, so it claims nothing about the person */
  function badge(cv) {
    var x = cv.getContext("2d"), F = "'IBM Plex Sans',system-ui,sans-serif";
    x.fillStyle = "#0d1b2a"; x.fillRect(0, 0, 1200, 1200); x.strokeStyle = "#3fa7d6"; x.lineWidth = 6; x.strokeRect(48, 48, 1104, 1104);
    x.textAlign = "center"; x.fillStyle = "#fff"; x.font = "700 96px " + F; x.fillText(pic.name, 600, 590);
    x.fillStyle = "#c9d8e6"; x.font = "400 46px " + F; x.fillText(pic.how, 600, 680);
    x.fillStyle = "#3fa7d6"; x.beginPath(); x.ellipse(600, 805, 50, 65, 0, 0, 7); x.fill(); x.strokeStyle = "#0d1b2a"; x.lineWidth = 12; x.beginPath(); x.moveTo(578, 807); x.lineTo(595, 827); x.lineTo(625, 783); x.stroke();
    x.fillStyle = "#fff"; x.font = "600 50px " + F; x.fillText("AXIOM OSAP Easter egg hunt", 600, 985);
    x.fillStyle = "#c9d8e6"; x.font = "400 36px " + F; x.fillText("osap.axiom-intelligence-systems.com", 600, 1050);
    var im = new Image(); im.onload = function () { var s = Math.min(300 / im.width, 300 / im.height); x.drawImage(im, 600 - im.width * s / 2, 290 - im.height * s / 2, im.width * s, im.height * s); }; im.src = "assets/icons/icon-512.png";
  }
  function saveBadge() { var cv = box.querySelector("canvas"); if (cv) cv.toBlob(function (b) { if (!b) return; var a = D.createElement("a"); a.href = URL.createObjectURL(b); a.download = "osap-egg-hunt-" + pic.id + ".png"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); }, "image/png"); }
  function click(e) {
    var b = e.target.closest && e.target.closest("[data-hunt]"); if (!b || busy) return;
    var k = b.getAttribute("data-hunt"), id = b.getAttribute("data-id"), c = cur(); keep();
    if (k === "close") close();
    else if (k === "small") { small = !small; draw(); want = "[data-hunt=small]"; focus(); }
    else if (k === "again") { msg = null; draw(); ask(null); }
    else if (k === "all") { shut(); at = null; res = null; msg = null; pic = null; draw(); want = ".hunteggs button"; var l = box.querySelector(".hunteggs button"); want = ""; if (l) l.focus({ preventScroll: true }); }
    else if (k === "egg") { var g = ST.cases.filter(function (x) { return x.id === id; })[0]; res = null; msg = null; pic = null;
      if (g.s) { at = id; draw(); want = "h3[tabindex]"; focus(); } else ask({ start: id }, function () { at = id; want = "h3[tabindex]"; }); }
    else if (k === "badge") { pic = ST.badges.filter(function (x) { return x.id === id; })[0]; draw(); want = "[data-hunt=save]"; focus(); }
    else if (k === "hint") ask({ hint: c.id }, function () { want = ".hunthint"; });
    else if (k === "go") { try { shut(); GO[c.go.do](c.go.at); if (W.innerWidth < 700) small = true; msg = null; } catch (x) { msg = "That tool is not ready yet. Try again in a moment."; } draw(); }
    else if (k === "save") saveBadge();
    else if (k === "tell") W.open("community.html#share", "_blank", "noopener");   /* the chat board shows the message and asks first (owner 3 Jan 2027) */
    else if (k === "share") W.open("https://www.linkedin.com/sharing/share-offsite/?url=" + encodeURIComponent("https://osap.axiom-intelligence-systems.com/?hunt=1"), "_blank", "noopener");
  }
  function style() {
    if (D.getElementById("hunt-css")) return;
    var s = D.createElement("style"); s.id = "hunt-css";
    s.textContent = "#hunt{position:fixed;right:12px;bottom:84px;z-index:100002;width:min(360px,calc(100vw - 24px));max-height:min(620px,calc(100dvh - 160px));display:flex;flex-direction:column;box-sizing:border-box;background:var(--surface,#fff);color:var(--ink,#1a2129);border:1px solid var(--line,#c9d1da);border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.35);font-size:14px;line-height:1.45}" +
      "#hunt.small{width:auto}@media (min-width:701px){#hunt.left{right:auto;left:12px}}#hunt .hunthead{display:flex;align-items:center;gap:8px;padding:4px 4px 4px 14px}#hunt .hunthead span{flex:1;color:var(--muted,#56626f)}#hunt .hunthead button{width:44px;height:44px;border:0;background:none;color:inherit;font-size:24px;line-height:1;cursor:pointer}" +
      "#hunt .huntbody{overflow:auto;padding:5px 14px 12px}#hunt h3{margin:4px 0 6px;outline:0;font-size:16px}#hunt p{margin:6px 0}" +
      "#hunt ul{list-style:none;margin:8px 0;padding:0}#hunt .hunteggs button{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;margin:0 0 6px;padding:6px 10px;text-align:left;border:1px solid var(--line,#c9d1da);border-radius:10px;background:none;color:inherit;font:inherit;cursor:pointer}#hunt .hunteggs b{display:block}#hunt .hunteggs span{min-width:0;color:var(--muted,#56626f);font-size:13px}#hunt .hunteggs b{color:var(--ink,#1a2129);font-size:14px}" +
      "#hunt .huntegg{flex:none;display:grid;place-items:center;width:34px;height:44px;border-radius:50%/58% 58% 42% 42%;border:2px solid var(--accent,#1d5a86);color:var(--accent,#1d5a86);font-style:normal;font-weight:700}#hunt .huntegg.d{background:var(--accent,#1d5a86);color:var(--on-accent,#fff)}#hunt .huntegg.r{border-style:dashed}" +
      "#hunt .huntbadges li{padding:6px 0;border-top:1px solid var(--line,#c9d1da)}#hunt .huntbadges span{display:block;font-size:13px;color:var(--muted,#56626f)}#hunt .huntbadges button,#hunt .huntback{min-height:44px;padding:0;border:0;background:none;color:var(--accent,#1d5a86);font:inherit;cursor:pointer}#hunt .huntclock{font-variant-numeric:tabular-nums;color:var(--muted,#56626f)}" +
      "#hunt .huntpts{border-collapse:collapse;margin:8px 0;width:100%}#hunt .huntpts caption{text-align:left;font-weight:700;padding:4px 0}#hunt .huntpts th,#hunt .huntpts td{padding:4px 0;text-align:left;font-weight:400;border-top:1px solid var(--line,#c9d1da)}#hunt .huntpts td{text-align:right;font-variant-numeric:tabular-nums}#hunt[aria-busy] .pri{opacity:.6}" +
      "#hunt form{display:grid;gap:8px;margin:8px 0 0}#hunt label{min-width:0;font-weight:600;font-size:13px}#hunt label span{display:block;margin-top:2px}#hunt .good span{color:var(--ok,#1d6b3a)}#hunt .bad input{border-style:dashed;border-width:2px}#hunt input,#hunt select{display:block;width:100%;box-sizing:border-box;min-height:44px;margin-top:3px;padding:6px 10px;font:inherit;font-size:16px;font-weight:400;border:1px solid var(--line,#c9d1da);border-radius:8px;background:var(--surface,#fff);color:inherit}" +
      "#hunt .huntb{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}#hunt .huntb button,#hunt form button{min-height:44px;padding:0 14px;border:1px solid var(--accent,#1d5a86);border-radius:8px;background:none;color:var(--accent,#1d5a86);font:inherit;font-weight:600;cursor:pointer}#hunt button.pri{background:var(--accent,#1d5a86)!important;color:var(--on-accent,#fff)!important}" +
      "#hunt .huntmsg{min-height:20px;font-weight:600}#hunt .hunthint,#hunt .huntwon{background:var(--surface2,#e7ebf0);border-left:3px solid var(--accent,#1d5a86);padding:8px 10px}#hunt .huntlearn{font-weight:600}#hunt .huntsrc a{color:var(--accent,#1d5a86)}#hunt .huntbadge{display:block;width:100%;height:auto;border-radius:8px}#hunt .huntfoot{font-size:12px;color:var(--muted,#56626f)}" +
      "@media (max-width:700px){#hunt{max-height:64dvh}}@media print{html body>#hunt{display:none!important}}";
    D.head.appendChild(s);
  }
  var tick = 0;
  function open() {
    style(); back = D.activeElement;
    if (!box) { box = D.createElement("section"); box.id = "hunt"; box.setAttribute("aria-label", "Easter egg hunt"); box.addEventListener("click", click);
      box.addEventListener("submit", function (e) { e.preventDefault(); if (!busy) answer(); });
      box.addEventListener("input", keep);
      /* typing here never reaches the map's own key shortcuts */
      box.addEventListener("keydown", function (e) { if (e.key !== "Escape") e.stopPropagation(); });
      D.body.appendChild(box); tick = setInterval(note, 1000); if (W.OSAP_USE && !seen()) W.OSAP_USE("use.hunt"); }
    try { sessionStorage.setItem(SHOWN, "1"); } catch (e) { /* this page only */ }
    small = false; at = null; res = null; msg = null; pic = null; draw(); ask(null);
  }
  function seen() { try { return sessionStorage.getItem(SHOWN) === "1"; } catch (e) { return false; } }
  function close() { if (!box) return; shut(); clearInterval(tick); box.remove(); box = null; try { sessionStorage.removeItem(SHOWN); } catch (e) { /* nothing kept */ } if (back && back.focus) try { back.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
  W.OSAP_HUNT = { open: open, close: close, isOpen: function () { return !!box; } };
})();
