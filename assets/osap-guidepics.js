/* AXIOM OSAP: the website's step-by-step guides with pictures, inside the User guide (owner 1 Jan 2027: "let's have the website guides be
   available on the app also").
   - One source. Words, pictures and plan labels are read from the company website's own pages when they are opened, through OSAP's
     address (netlify.toml: /guides/list, /guides/page/<group>.html, /guides/img/<picture>). Nothing is copied into this repository, so
     a guide changed on the website changes here too.
   - Nothing loads at start: the list when the User guide opens, a guide's page when it is tapped, a picture when it scrolls into view.
   - sw.js keeps what was opened on this device ("osap-guides"), so that much opens again with no signal. The rest says it needs one.
   - What comes back is rebuilt tag by tag from a short list of plain tags: no script, style, form, address or handler is carried over.
   Loaded by assets/osap-guide.js. window.OSAP_GUIDEPICS { mount(guide, showPage), back(), print(), filter(words), isOpen() }.
   tests/guidepics_smoke.mjs */
(function () {
  "use strict";
  var W = window, D = document, BASE = "guides/", SITE = "https://axiom-intelligence-systems.com";
  var box = null, body = null, view = null, slot = null, big = null, list = null, pages = {}, want = "", words = [], keepTop = 0, from = null;
  var TAGS = /^(P|B|I|EM|STRONG|UL|OL|LI|H3|H4|DETAILS|SUMMARY|SPAN|BR|CODE|TABLE|TBODY|THEAD|TR|TD|TH)$/;

  function el(tag, cls, text) { var e = D.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, fn) { var b = el("button", cls, text); b.type = "button"; b.addEventListener("click", fn); return b; }
  function get(path) {
    return fetch(BASE + path, { credentials: "omit" }).then(function (r) { if (!r.ok) throw new Error("guide " + r.status); return r.text(); })
      .then(function (t) { return new DOMParser().parseFromString(t, "text/html"); });
  }
  function txt(n, sel) { var x = n.querySelector(sel); return x ? x.textContent.replace(/\s+/g, " ").trim() : ""; }
  function plans(n, sel) { return [].map.call(n.querySelectorAll(sel), function (x) { return x.textContent.trim(); }).filter(function (x) { return /^(Free|Full|Team)$/.test(x); }); }
  function pills(to, names) { names.forEach(function (p) { to.appendChild(D.createTextNode(" ")); to.appendChild(el("span", "gpp gpp-" + p.toLowerCase(), p)); }); }
  /* "/osap-guide/today.html#world-view" */
  function spot(href) { var m = /^(?:https:\/\/axiom-intelligence-systems\.com)?\/osap-guide\/([a-z0-9-]+)\.html#([a-z0-9-]+)$/.exec(href || ""); return m ? { k: m[1], id: m[2] } : null; }

  /* ---------- the list ---------- */
  function readList(d) {
    var out = [].map.call(d.querySelectorAll("#features .ft-g"), function (g) {
      return { t: txt(g, "summary h3"), d: txt(g, ".ft-d"), f: [].map.call(g.querySelectorAll("li"), function (li) {
        var b = li.querySelector(".ft-t"), at = b && spot(b.getAttribute("data-u")); if (!at) return null;
        return { k: at.k, id: at.id, t: txt(b, "b"), plans: plans(b, ".ft-p"), line: txt(li, "p"), all: (g.querySelector("h3").textContent + " " + li.textContent).toLowerCase() };
      }).filter(Boolean) };
    }).filter(function (g) { return g.t && g.f.length; });
    if (!out.length) throw new Error("guide list empty");
    return out;
  }
  function need(to, what, again) {
    to.textContent = "";
    var p = el("p", "gpneed", what); p.setAttribute("role", "status"); to.appendChild(p); to.appendChild(btn("gshow", "Try again", again));
  }
  function load() {
    if (list) { draw(); return; }
    slot.textContent = ""; slot.appendChild(el("p", "gpneed", "Loading the list of guides…"));
    get("list").then(readList).then(function (l) { list = l; draw(); }, function () {
      need(slot, "The guides with pictures could not load. They need a connection. The rest of this User guide works without one.", load);
    });
  }
  function draw() {
    var n = 0; slot.textContent = "";
    list.forEach(function (g) {
      var hits = g.f.filter(function (f) { return words.every(function (w) { return f.all.indexOf(w) >= 0; }); }); if (!hits.length) return;
      n += hits.length;
      var d = el("details", "gpg"), s = el("summary"); d.open = words.length > 0;
      s.appendChild(el("b", "", g.t)); s.appendChild(el("span", "gpn", String(hits.length))); s.appendChild(el("span", "gpd", g.d)); d.appendChild(s);
      var ul = el("ul");
      hits.forEach(function (f) {
        var li = el("li"), b = btn("gpf", "", function () { from = b; open(f.k, f.id); }); b.setAttribute("data-gp", f.k + "#" + f.id);
        var t = el("span", "gpt"); t.appendChild(el("b", "", f.t)); pills(t, f.plans); b.appendChild(t); b.appendChild(el("span", "gpl", f.line));
        li.appendChild(b); ul.appendChild(li);
      });
      d.appendChild(ul); slot.appendChild(d);
    });
    return n;
  }

  /* ---------- one guide ---------- */
  function copy(src, to) {
    [].forEach.call(src.childNodes, function (n) {
      if (n.nodeType === 3) { to.appendChild(D.createTextNode(n.nodeValue)); return; }
      if (n.nodeType !== 1) return;
      var tag = n.tagName, e;
      if (tag === "IMG") {
        var m = /^\/img\/osap-guide\/([A-Za-z0-9_-]+\.(?:webp|png|jpe?g)(?:\?v=[A-Za-z0-9_-]+)?)$/.exec(n.getAttribute("src") || ""); if (!m) return;
        to.appendChild(picture(BASE + "img/" + m[1], +n.getAttribute("width") || 0, +n.getAttribute("height") || 0)); return;
      }
      if (tag === "A") {
        if (n.querySelector("img")) { copy(n, to); return; }
        var h = n.getAttribute("href") || "", at = spot(h);
        if (at) { e = btn("gplink", "", function () { open(at.k, at.id); }); }
        else if (/^(https:\/\/|\/(?!\/))/.test(h)) { e = el("a"); e.href = h.charAt(0) === "/" ? SITE + h : h; e.target = "_blank"; e.rel = "noopener"; }
        else { copy(n, to); return; }
      }
      else if (tag === "DIV" || tag === "SECTION") { copy(n, to); return; }
      else if (!TAGS.test(tag)) return;
      else if (tag === "I" && /\bft-p\b/.test(n.className)) { pills(to, [n.textContent.trim()].filter(function (x) { return /^(Free|Full|Team)$/.test(x); })); return; }
      else {
        e = el(tag); if (/\bfg-w\b/.test(n.className)) e.className = "gpw";
        if (tag === "OL" && /\bhs\b/.test(n.className)) e.className = "gpsteps";
        if (tag === "DETAILS" && /^[a-z0-9-]+$/.test(n.id)) e.setAttribute("data-gpid", n.id);
      }
      copy(n, e); to.appendChild(e);
    });
  }
  function picture(src, w, h) {
    var b = btn("gpimg", "", function () { larger(src, b); }), im = el("img");
    b.setAttribute("aria-label", "See this picture larger"); im.alt = "OSAP screen for this step"; im.loading = "lazy"; im.decoding = "async";
    if (w && h) { im.width = w; im.height = h; }
    im.addEventListener("error", function () { var p = el("p", "gpneed", "This picture needs a connection."); if (b.parentNode) b.parentNode.replaceChild(p, b); });
    im.src = src; b.appendChild(im); return b;
  }
  function larger(src, b) {
    big = el("div", "gpbig"); big.setAttribute("role", "dialog"); big.setAttribute("aria-modal", "true"); big.setAttribute("aria-label", "Larger picture");
    var x = btn("gpx", "×", shut), s = el("div", "gpscroll"), im = el("img"); x.setAttribute("aria-label", "Close the picture");
    im.src = src; im.alt = "OSAP screen for this step, larger"; s.appendChild(im); big.appendChild(x); big.appendChild(s); box.appendChild(big);
    big.addEventListener("keydown", function (e) { if (e.key === "Tab") { e.preventDefault(); x.focus(); } });
    big._from = b; x.focus({ preventScroll: true });
  }
  function shut() { if (!big) return; var b = big._from; big.remove(); big = null; if (b && b.isConnected) b.focus({ preventScroll: true }); }

  function open(k, id) {
    var key = k + "#" + id; want = key;
    if (view.hidden) keepTop = body.scrollTop;
    view.hidden = false; body.hidden = true; box.classList.add("gpon");
    view.textContent = ""; view.scrollTop = 0;
    var top = btn("gshow gpback", "Back to the guide", leave), in_ = el("div", "gpin"); in_.appendChild(top); view.appendChild(in_);
    var wait = el("p", "gpneed", "Loading the guide…"); wait.setAttribute("role", "status"); in_.appendChild(wait); top.focus({ preventScroll: true });
    pages[k] = pages[k] || get("page/" + k + ".html");
    pages[k].then(function (d) {
      if (want !== key) return;
      var at = d.getElementById(id), sec = at && at.closest("section.fg"); if (!sec) throw new Error("guide not there");
      var h = sec.querySelector("h2"), t = el("h2", "gph"), name = h.cloneNode(true); [].forEach.call(name.querySelectorAll("i"), function (i) { i.remove(); });
      t.textContent = name.textContent.trim(); pills(t, plans(h, ".ft-p")); t.tabIndex = -1;
      wait.remove(); in_.appendChild(t);
      var w = txt(sec, ".fg-w"); if (w) in_.appendChild(el("p", "gpw", w));
      var note = txt(d, ".fg-main > p.muted"); if (note) in_.appendChild(el("p", "gpnote", note));
      copy(sec.querySelector(".fg-b"), in_);
      in_.appendChild(btn("gshow gpback", "Back to the guide", leave));
      var part = at !== sec && in_.querySelector('[data-gpid="' + id + '"]');
      if (part) { part.open = true; part.scrollIntoView(); } else t.focus({ preventScroll: true });
    }).catch(function () {
      delete pages[k]; if (want !== key) return;
      var b = el("div"); wait.remove(); in_.appendChild(b);
      need(b, "This guide could not load. It needs a connection. A guide you have opened before on this device opens again without one.", function () { open(k, id); });
    });
  }
  function leave() {
    want = ""; view.hidden = true; view.textContent = ""; body.hidden = false; box.classList.remove("gpon"); body.scrollTop = keepTop;
    if (from && from.isConnected) from.focus({ preventScroll: true });
  }
  /* Esc: the larger picture first, then the guide, then the User guide itself (false) */
  function back() { if (big) { shut(); return true; } if (view && !view.hidden) { leave(); return true; } return false; }
  /* Export PDF while a guide is open prints that guide, once its pictures are in */
  function print() {
    if (!view || view.hidden) return false;
    var ims = [].slice.call(view.querySelectorAll(".gpimg img")), h = view.querySelector(".gph"), t = h ? h.firstChild.nodeValue : "guide";
    var one = function (im) { im.loading = "eager"; return im.complete ? null : new Promise(function (ok) { im.addEventListener("load", ok); im.addEventListener("error", ok); }); };
    Promise.race([Promise.all(ims.map(one)), new Promise(function (ok) { setTimeout(ok, 8000); })]).then(function () { W.OSAP_PDF.print({ title: "AXIOM OSAP guide: " + t, root: view }); });
    return true;
  }
  function filter(w) { words = w; return list ? draw() : 0; }
  function mount(guide) {
    if (box !== guide) {
      box = guide; body = box.querySelector(".gbody"); slot = box.querySelector("[data-gpics]");
      view = el("div", "gview"); view.hidden = true; body.parentNode.insertBefore(view, body.nextSibling); style();
    }
    load();
  }
  function style() {
    if (D.getElementById("guidepics-css")) return;
    var c = D.createElement("style"), G = "#guidedlg "; c.id = "guidepics-css";
    c.textContent = G + ".gbody[hidden]," + G + ".gview[hidden]{display:none}" +
      G + ".gview{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 16px 40px;font-size:16px;line-height:1.5}" + G + ".gpin{max-width:860px;margin:0 auto}" +
      G + ".gpneed{color:var(--muted,#56626F);margin:8px 0}" +
      G + ".gpg{border:1px solid var(--line,#C9D1DA);border-radius:10px;margin:8px 0;background:var(--surface2,#E7EBF0)}" +
      G + ".gpg>summary{font-size:16px;color:var(--ink,#1A2129);display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;min-height:44px;padding:8px 12px;cursor:pointer;box-sizing:border-box;list-style:none}" + G + ".gpg>summary::-webkit-details-marker{display:none}" +
      G + ".gpg>summary::before{content:'\\25B8';color:var(--muted,#56626F)}" + G + ".gpg[open]>summary::before{content:'\\25BE'}" +
      G + ".gpn{font-size:13px;color:var(--muted,#56626F)}" + G + ".gpd{flex-basis:100%;font-size:14px;color:var(--muted,#56626F)}" +
      G + ".gpg ul{list-style:none;margin:0;padding:0 8px 8px}" + G + ".gpg li{margin:4px 0}" +
      G + ".gpf{display:block;width:100%;min-height:44px;padding:8px 10px;text-align:left;font:inherit;color:inherit;border:1px solid var(--line,#C9D1DA);border-radius:8px;background:var(--surface,#fff);cursor:pointer}" +
      G + ".gpt{display:block}" + G + ".gpl{display:block;font-size:14px;color:var(--muted,#56626F)}" +
      G + ".gpp{display:inline-block;padding:0 7px;border:1px solid var(--line,#C9D1DA);border-radius:999px;font-size:12px;font-weight:600;line-height:18px;vertical-align:middle;color:var(--ink,#1A2129)}" + G + ".gpp-full," + G + ".gpp-team{background:var(--accent,#1D5A86);border-color:var(--accent,#1D5A86);color:var(--on-accent,#fff)}" +
      G + ".gph{font-size:22px;margin:10px 0 4px;outline:none}" + G + ".gpw{color:var(--muted,#56626F);margin:0 0 8px}" + G + ".gpnote{font-size:14px;color:var(--muted,#56626F)}" +
      G + ".gpsteps{padding-left:24px}" + G + ".gpsteps>li{margin:0 0 20px}" + G + ".gpsteps p{margin:0 0 6px}" +
      G + ".gpimg{display:block;max-width:100%;padding:0;border:1px solid var(--line,#C9D1DA);border-radius:8px;overflow:hidden;background:none;cursor:zoom-in}" + G + ".gpimg img{display:block;max-width:100%;height:auto}" +
      G + ".gplink{padding:0;border:none;background:none;font:inherit;color:var(--accent,#1D5A86);text-decoration:underline;cursor:pointer}" +
      G + ".gpin details{border-top:1px solid var(--line,#C9D1DA);padding:4px 0}" + G + ".gpin summary{font-size:16px;color:var(--ink,#1A2129);min-height:44px;padding:8px 0;cursor:pointer;box-sizing:border-box}" + G + ".gpin summary>span:not(.gpp){display:block;font-size:14px;color:var(--muted,#56626F)}" +
      G + ".gpback{margin:4px 0 8px}" +
      G + ".gpbig{position:absolute;inset:0;z-index:2;background:#0B0F14;display:flex;flex-direction:column}" + G + ".gpx{align-self:flex-end;min-width:48px;min-height:48px;border:none;background:none;color:#fff;font-size:30px;line-height:1;cursor:pointer}" +
      G + ".gpscroll{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;display:flex}" + G + ".gpscroll img{margin:auto;flex:none;max-width:none}" +
      "@media print{" + G + ".gpback," + G + ".gpbig," + G + "[data-gpics]{display:none!important}" + G + ".gview{overflow:visible;padding:0;font-size:11pt}" + G + ".gpsteps>li{break-inside:avoid}" + G + ".gpimg{border-radius:0}" + G + ".gpimg img{max-height:105mm;width:auto}}";
    D.head.appendChild(c);
  }
  W.OSAP_GUIDEPICS = { mount: mount, back: back, print: print, filter: filter, open: open, isOpen: function () { return !!view && !view.hidden; } };
})();
