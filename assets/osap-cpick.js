/* AXIOM OSAP: type to find a country in the country picker (owner 2026-12-09: "I want to be able to type in a country here so
   I don't have to scroll through all of them").
   The header's country drop-down (#ph-country, built in index.html and added to by assets/osap-tidy.js and osap-conflicts.js)
   stays in the page as the one source of truth: every script that reads it, translates it or listens to its "change" goes on
   working. On screen it is covered by a button naming the same choice; tapping that button opens a search box with the
   keyboard up and the whole list under it. Typing narrows the list at once, by:
   - any part of the name ("kor" finds North and South Korea, "ivoire" finds Côte d'Ivoire), accents and case ignored;
   - the start of each word, in any order ("south ko", "ko south");
   - codes: two- and three-letter country codes ("gb", "gbr") and US state codes ("tx");
   - common other names ("UK", "Burma", "Ivory Coast", "DRC", "Turkey", "Swaziland", "DC").
   Picking an entry sets the drop-down and fires its own "change", so a pick does exactly what choosing it in the drop-down
   did: a country or state opens, a conflict opens its tab, "Add a country to this map" opens the compare bar.
   Matching runs on this device only; nothing typed is sent anywhere or kept.
   The Today screen's country drop-down (#td-cc, assets/osap-today.js; owner 2026-12-18: "the country drop down on the today
   page needs a type it in box like on the map page") gets the same search through attach(); Today draws its header again
   now and then, so each new #td-cc is attached in turn and a panel left behind by an old one is removed.
   window.OSAP_CPICK = { open(), close(), isOpen(), match(q) -> [{ v, name, grp }], attach(select, opts) -> { open, close, isOpen } }
   (open/close/isOpen/match are the header's picker) */
(function () {
  "use strict";
  var W = window, D = document, root = D.documentElement;
  if (W.OSAP_CPICK) return;

  /* other names people type, by the drop-down's value (a country code, or "st:" and a US state code) */
  var ALIAS = {
    ww: "world,global,everywhere,all countries",
    us: "usa,america,united states of america,u s,u s a,states", "st:": "usa,all states,whole country,united states",
    gb: "uk,u k,britain,great britain,england,scotland,wales,northern ireland", kr: "korea,rok,republic of korea",
    kp: "korea,dprk,democratic peoples republic of korea", cn: "prc,peoples republic of china,mainland china",
    tw: "roc,republic of china,formosa", ru: "russian federation", ae: "uae,emirates,dubai,abu dhabi",
    cd: "drc,congo,congo kinshasa,democratic republic of the congo,zaire", cg: "congo,congo brazzaville",
    tl: "east timor,timor", cz: "czech republic", tr: "turkey,turkiye", mk: "macedonia", sz: "swaziland", mm: "burma",
    ci: "ivory coast,cote divoire", cv: "cape verde", nl: "holland", va: "vatican,holy see", fm: "federated states of micronesia",
    ps: "gaza,west bank,palestinian territories", la: "lao", vn: "viet nam", ir: "persia", th: "siam", lk: "ceylon",
    kh: "kampuchea", sy: "syrian arab republic", gm: "the gambia", bs: "the bahamas", bn: "brunei darussalam",
    ba: "bosnia,herzegovina", kg: "kirghizia", jp: "nippon,nihon", de: "deutschland", es: "espana", pg: "png",
    sa: "ksa", xk: "kosova", eh: "sahrawi", oki: "ryukyu,ryukyus", md: "moldova", ie: "eire", nz: "aotearoa",
    gu: "guam,saipan,tinian,rota,cnmi,northern mariana islands,northern marianas,marianas,hagatna,andersen",
    "st:DC": "dc,d c,district of columbia,washington dc", "st:WA": "washington state", "st:NY": "new york state"
  };
  var GRP_RANK = { country: 0, state: 1, conflict: 2, action: 3 };

  function fold(s) {
    s = String(s == null ? "" : s);
    try { s = s.normalize("NFD").replace(/[̀-ͯ]/g, ""); } catch (e) {}
    return s.toLowerCase().replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
  }
  /* the activity dot the drop-down puts before a name (🟠, 🔴) is shown, not matched */
  function bare(s) { return String(s || "").replace(/^[^\p{L}\p{N}]+/u, "").trim(); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function phone() { return root.classList.contains("phone"); }
  function english(v) {
    var C = W.OSAP_COUNTRIES || [];
    for (var i = 0; i < C.length; i++) if (C[i] && C[i].id === v) return C[i];
    return null;
  }

  /* ---------- the list, read from the drop-down each time it opens (conflicts and the compare entry join it later) ---------- */
  var EN = new WeakMap();   // each option's first-seen (English) text, so a translated list still finds English names
  function items(cs) {
    var out = [];
    Array.prototype.forEach.call(cs.options, function (o) {
      if (o.disabled && !o.value) return;
      var v = o.value, g = o.parentNode && o.parentNode.tagName === "OPTGROUP" ? o.parentNode : null;
      if (!EN.has(o)) EN.set(o, o.textContent);
      var kind = /^cf:/.test(v) ? "conflict" : /^st:/.test(v) ? "state" : v.charAt(0) === "@" ? "action" : "country";
      var name = bare(o.textContent), en = bare(EN.get(o)), c = kind === "country" ? english(v) : null;
      var terms = [name], codes = [];
      if (en && en !== name) terms.push(en);
      if (c && c.name && terms.indexOf(c.name) < 0) terms.push(c.name);
      if (kind === "country") { codes.push(v); if (c && c.a3) codes.push(String(c.a3).toLowerCase()); }
      if (kind === "state" && v.length > 3) codes.push(v.slice(3).toLowerCase());
      var al = ALIAS[v] ? ALIAS[v].split(",") : [];
      out.push({ v: v, label: o.textContent, name: name, grp: g ? g.label : "", kind: kind, i: out.length,
        terms: terms.map(fold), alias: al.map(fold), codes: codes.map(fold) });
    });
    return out;
  }
  /* how well one text fits what was typed: whole text, its start, the start of each typed word, anywhere in it */
  function fit(t, q, toks) {
    if (!t) return 0;
    if (t === q) return 100;
    if (t.slice(0, q.length) === q) return 80;
    var words = t.split(" ");
    if (toks.every(function (k) { return words.some(function (w) { return w.slice(0, k.length) === k; }); })) return 60;
    if (q.length >= 3 && t.indexOf(q) >= 0) return 30;   // "anywhere in it" waits for a third letter, so "uk" is not Ryukyu
    return 0;
  }
  function score(it, q, toks) {
    var s = 0;
    it.terms.forEach(function (t) { s = Math.max(s, fit(t, q, toks)); });
    it.alias.forEach(function (t) { s = Math.max(s, fit(t, q, toks) - 5); });
    if (it.codes.indexOf(q) >= 0) s = Math.max(s, 95);
    return s;
  }
  function match(raw, list) {
    list = list || [];
    var q = fold(raw); if (!q) return list.slice();
    var toks = q.split(" ");
    return list.map(function (it) { return { it: it, s: score(it, q, toks) }; })
      .filter(function (x) { return x.s > 0 && x.it.kind !== "action"; })
      .sort(function (a, b) { return b.s - a.s || GRP_RANK[a.it.kind] - GRP_RANK[b.it.kind] || a.it.name.localeCompare(b.it.name); })
      .map(function (x) { return x.it; });
  }

  /* ---------- one picker over one drop-down: the button that stands in for it and its search panel ----------
     o.id: the button's id; o.pfx: prefix for the panel's ids; o.cls: extra class on the button (and o.cls + "-pan" on the panel);
     o.hint: the search box's words; o.none: the words before what was typed when nothing matches */
  var LIVE = [];
  function others(me) { LIVE.forEach(function (x) { if (x !== me) x.close(); }); }
  function attach(cs, o) {
  if (!cs || !cs.parentNode) return null;
  for (var j = 0; j < LIVE.length; j++) if (LIVE[j].cs === cs) return LIVE[j];
  /* a drop-down drawn over (Today draws its header again): its picker and panel go with it */
  LIVE = LIVE.filter(function (x) { if (x.cs.isConnected) return true; x.close(); if (x.pan.parentNode) x.pan.parentNode.removeChild(x.pan); return false; });
  o = o || {};
  o.hint = o.hint || "Type a country or US state"; o.none = o.none || "No country or state matches";
  var P = o.pfx || "cpk-";
  /* ---------- the button that stands in for the drop-down ---------- */
  var btn = D.createElement("button");
  btn.type = "button"; if (o.id) btn.id = o.id; btn.className = "cpick" + (o.cls ? " " + o.cls : "");
  btn.setAttribute("aria-haspopup", "dialog"); btn.setAttribute("aria-expanded", "false");
  btn.innerHTML = '<span class="cpk-l"></span><span class="cpk-i" aria-hidden="true"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg></span>';
  cs.parentNode.insertBefore(btn, cs);
  cs.classList.add("cpk-hid"); cs.tabIndex = -1; cs.setAttribute("aria-hidden", "true");
  function label() {
    var o = cs.options[cs.selectedIndex], t = o ? o.textContent : "";
    btn.querySelector(".cpk-l").textContent = t;
    btn.setAttribute("aria-label", "Country: " + (bare(t) || "choose") + ". Tap to search");
    btn.title = (cs.title ? cs.title + " " : "") + o.hint;
  }
  label();
  cs.addEventListener("change", function () { setTimeout(label, 0); });
  if (W.MutationObserver) new MutationObserver(function () { label(); }).observe(cs, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["selected", "title"] });

  /* ---------- the search panel ---------- */
  var pan = D.createElement("div"); pan.id = P + "pan"; pan.className = "cpk-pan" + (o.cls ? " " + o.cls + "-pan" : ""); pan.hidden = true;
  pan.setAttribute("role", "dialog"); pan.setAttribute("aria-label", "Choose a country");
  pan.innerHTML = '<div class="cpk-top"><input id="' + P + 'q" class="cpk-q" type="search" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="' + P + 'list"' +
    ' aria-label="' + esc(o.hint) + '" placeholder="' + esc(o.hint) + '" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">' +
    '<button type="button" class="cpk-x">Cancel</button></div><div class="cpk-n" role="status" aria-live="polite"></div><ul id="' + P + 'list" class="cpk-list" role="listbox" aria-label="Countries"></ul>' +
    /* pinned countries, role and the first-run setup again (assets/osap-mycountries.js) */
    '<button type="button" class="cpk-my">My countries and setup</button>';
  D.body.appendChild(pan);
  var inp = pan.querySelector(".cpk-q"), list = pan.querySelector(".cpk-list"), note = pan.querySelector(".cpk-n");
  var ALL = [], shown = [], act = -1;

  function row(it, k, withGrp) {
    var cur = it.v === cs.value && it.kind !== "action";
    return '<li role="option" id="' + P + 'o' + k + '" data-k="' + k + '" class="' + (it.kind === "action" ? "cpk-act" : "") + (cur ? " cpk-cur" : "") + '" aria-selected="' + (cur ? "true" : "false") + '">' +
      '<span class="cpk-nm">' + esc(it.label) + "</span>" + (withGrp && it.grp ? '<span class="cpk-g">' + esc(it.grp) + "</span>" : "") + "</li>";
  }
  function paint() {
    var raw = inp.value, typed = !!fold(raw), h = "";
    shown = match(raw, ALL);
    if (!typed) {
      /* nothing typed: the whole list in its groups, scrolled so the open country is in view */
      var last = null;
      shown.forEach(function (it, k) {
        if (it.grp !== last) { h += '<li class="cpk-h" role="presentation">' + esc(it.grp || "") + "</li>"; last = it.grp; }
        h += row(it, k, false);
      });
    } else shown.forEach(function (it, k) { h += row(it, k, true); });
    if (typed && !shown.length) h = '<li class="cpk-none" role="presentation">' + esc(o.none) + ' “' + esc(raw.trim()) + "”</li>";
    list.innerHTML = h;
    note.textContent = typed ? (shown.length ? shown.length + (shown.length === 1 ? " match" : " matches") : "No matches") : "";
    setAct(typed && shown.length ? 0 : -1, false);
    if (!typed) {
      var c = list.querySelector(".cpk-cur");
      if (c) list.scrollTop = Math.max(0, c.offsetTop - list.clientHeight / 3); else list.scrollTop = 0;
    } else list.scrollTop = 0;
  }
  function setAct(k, scroll) {
    var old = list.querySelector(".cpk-on"); if (old) old.classList.remove("cpk-on");
    act = k;
    var el = k >= 0 ? list.querySelector('[data-k="' + k + '"]') : null;
    if (el) { el.classList.add("cpk-on"); inp.setAttribute("aria-activedescendant", el.id); if (scroll && el.scrollIntoView) el.scrollIntoView({ block: "nearest" }); }
    else inp.removeAttribute("aria-activedescendant");
  }
  function place() {
    if (phone()) { pan.style.top = pan.style.left = pan.style.width = pan.style.maxHeight = ""; return; }
    var r = btn.getBoundingClientRect(), w = Math.max(r.width, 300);
    pan.style.top = Math.round(r.bottom + 4) + "px";
    pan.style.left = Math.round(Math.max(8, Math.min(r.left, W.innerWidth - w - 8))) + "px";
    pan.style.width = Math.round(w) + "px";
    pan.style.maxHeight = Math.round(Math.max(220, W.innerHeight - r.bottom - 16)) + "px";
  }
  function open() {
    if (!pan.hidden) return;
    others(me);
    ALL = items(cs);
    inp.value = "";
    my.hidden = !W.OSAP_MYCC;
    pan.hidden = false; root.classList.add("cpk-open");
    btn.setAttribute("aria-expanded", "true");
    place(); paint();
    /* focus in the same tap, so an iPhone raises the keyboard */
    try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
  }
  function close(back) {
    if (pan.hidden) return;
    pan.hidden = true; root.classList.remove("cpk-open");
    btn.setAttribute("aria-expanded", "false");
    inp.blur();
    if (back) try { btn.focus({ preventScroll: true }); } catch (e) {}
  }
  function pick(it) {
    close(false);
    if (!it) return;
    if (it.v === cs.value && it.kind !== "action") return;
    cs.value = it.v;
    cs.dispatchEvent(new Event("change", { bubbles: true }));
    label();
  }
  var my = pan.querySelector(".cpk-my");
  my.addEventListener("click", function () { close(false); if (W.OSAP_MYCC) W.OSAP_MYCC.openSetup(); });
  btn.addEventListener("click", function () { if (pan.hidden) open(); else close(true); });
  pan.querySelector(".cpk-x").addEventListener("click", function () { close(true); });
  inp.addEventListener("input", paint);
  inp.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") { e.preventDefault(); if (shown.length) setAct(Math.min(shown.length - 1, act + 1), true); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (shown.length) setAct(Math.max(0, act - 1), true); }
    else if (e.key === "Enter") { e.preventDefault(); var it = shown[act >= 0 ? act : 0]; if (it && (act >= 0 || fold(inp.value))) pick(it); }
    else if (e.key === "Escape") { e.preventDefault(); close(true); }
  });
  list.addEventListener("click", function (e) {
    var li = e.target.closest && e.target.closest("li[data-k]"); if (!li) return;
    pick(shown[+li.getAttribute("data-k")]);
  });
  var me = { cs: cs, pan: pan, btn: btn, place: place, open: open, close: function () { close(false); }, isOpen: function () { return !pan.hidden; }, items: function () { return items(cs); } };
  LIVE.push(me);
  return me;
}


  /* a tap outside a panel (on a wider screen, where the panel is a drop-down) closes it */
  D.addEventListener("pointerdown", function (e) { LIVE.forEach(function (x) { if (!x.pan.hidden && !x.pan.contains(e.target) && !x.btn.contains(e.target)) x.close(); }); }, true);
  W.addEventListener("resize", function () { LIVE.forEach(function (x) { if (!x.pan.hidden) x.place(); }); });

  var st = D.createElement("style");
  st.textContent =
    "select.cpk-hid{display:none!important}" +
    ".cpick{display:flex;align-items:center;gap:6px;flex:1 1 0;width:0;min-width:0;min-height:40px;font:inherit;font-size:15px;font-weight:600;padding:4px 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);text-align:left;cursor:pointer}" +
    "html.tidy:not(.phone) #ph-cpick{font-size:14px;min-height:34px;width:100%;min-width:8em;max-width:24em;padding:3px 8px;border-radius:6px}" +
    ".tdcc .cpick.tdcpk{flex:none;width:auto;min-width:12em;max-width:60vw;font-size:15px;font-weight:400;min-height:40px;padding:4px 8px;border-radius:6px}" +
    "@media (max-width:560px){.tdcc .cpick.tdcpk{width:100%;max-width:none;min-width:0}}" +
    ".cpick .cpk-l{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".cpick .cpk-i{flex:0 0 auto;display:flex;color:var(--muted)}" +
    ".cpick[aria-expanded=true]{border-color:var(--accent)}" +
    ".cpk-pan{position:fixed;z-index:4000;display:flex;flex-direction:column;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.28);overflow:hidden}" +
    ".cpk-pan[hidden]{display:none}" +
    ".cpk-pan.tdcpk-pan{z-index:5100}" +
    "html.phone .cpk-pan{inset:0;border:0;border-radius:0;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}" +
    ".cpk-pan .cpk-top{display:flex;gap:8px;align-items:center;padding:10px;border-bottom:1px solid var(--line)}" +
    ".cpk-q{flex:1 1 auto;min-width:0;font:inherit;font-size:16px;min-height:42px;padding:6px 12px;border:1px solid var(--line);border-radius:8px;background:var(--bg,var(--surface));color:var(--ink);-webkit-appearance:none;appearance:none}" +
    ".cpk-q:focus{outline:2px solid var(--accent);outline-offset:0}" +
    ".cpk-pan .cpk-x{flex:0 0 auto;min-height:42px;padding:0 6px;font:inherit;font-size:15px;font-weight:600;border:0;background:none;color:var(--accent);cursor:pointer}" +
    ".cpk-pan .cpk-n{font-size:12px;color:var(--muted);padding:0 14px}.cpk-pan .cpk-n:empty{display:none}.cpk-pan .cpk-n:not(:empty){padding:6px 14px 2px}" +
    ".cpk-list{list-style:none;margin:0;padding:0 0 8px;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;flex:1 1 auto;min-height:0}" +
    ".cpk-my{flex:0 0 auto;min-height:44px;padding:8px 14px;font:inherit;font-size:14px;font-weight:600;text-align:left;border:0;border-top:1px solid var(--line);background:none;color:var(--accent);cursor:pointer}.cpk-my[hidden]{display:none}" +
    ".cpk-list li[data-k]{display:flex;align-items:baseline;gap:8px;min-height:44px;box-sizing:border-box;padding:11px 14px;font-size:16px;cursor:pointer;border-bottom:1px solid var(--line)}" +
    "html:not(.phone) .cpk-list li[data-k]{min-height:34px;padding:7px 12px;font-size:14px}" +
    ".cpk-list .cpk-nm{flex:1 1 auto;min-width:0}" +
    ".cpk-list .cpk-g{flex:0 1 auto;font-size:12px;color:var(--muted);text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:45%}" +
    ".cpk-list .cpk-h{position:sticky;top:0;z-index:1;padding:8px 14px 4px;font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);background:var(--surface)}" +
    ".cpk-list .cpk-h:empty{display:none}" +
    ".cpk-list li.cpk-on{background:var(--accent-soft)}" +
    "@media (hover:hover){.cpk-list li[data-k]:hover{background:var(--accent-soft)}}" +
    ".cpk-list li.cpk-cur{font-weight:700}.cpk-list li.cpk-cur .cpk-nm::after{content:'  \\2713';color:var(--accent)}" +
    ".cpk-list li.cpk-act{color:var(--accent)}" +
    ".cpk-list .cpk-none{padding:18px 14px;color:var(--muted);font-size:15px}";
  D.head.appendChild(st);

  var head = attach(D.getElementById("ph-country"), { id: "ph-cpick", pfx: "cpk-" });
  /* Today's country (assets/osap-today.js draws #td-cc; it calls attach again each time it draws a new one) */
  var TD = { id: "td-cpick", pfx: "tdcpk-", cls: "tdcpk", hint: "Type a country", none: "No country matches" };
  function today() { var t = D.getElementById("td-cc"); return t ? attach(t, TD) : null; }
  today();

  W.OSAP_CPICK = {
    open: function () { if (head) head.open(); }, close: function () { if (head) head.close(); }, isOpen: function () { return !!head && head.isOpen(); },
    match: function (q) { return match(q, head ? head.items() : []).map(function (it) { return { v: it.v, name: it.name, grp: it.grp }; }); },
    attach: attach, today: today
  };
})();
