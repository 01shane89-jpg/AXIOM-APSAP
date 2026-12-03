/* AXIOM OSAP · Attention gap (Today card "What the news is missing"), rules attn-v1.
   Ranks the countries with a UN humanitarian plan by how few headlines they get for how many people need aid:
   - People in need: data/live/needs.js (window.ASAP_NEEDS, tools/refresh_more.mjs + tools/attention_lib.mjs, once a day) from the
     year's UN humanitarian plans (OCHA HPC Tools). The UN country team's planning estimate, a claim, shown with its plan and link.
   - Headlines: data/live/spikes.js (window.OSAP_SPIKES, tools/news_spikes.mjs): headlines in OSAP's news pool filed under each
     country in the last 14 daily windows.
   - Gap: headlines per million people in need, lowest first. Beside it, the countries with the most headlines in the same days,
     for scale.
   What it is not: a measure of the world's press. OSAP reads about 1,700 outlets and reads some countries far more closely than
   others (many outlets in Korea and Europe, few inside Sudan), so the counts are what OSAP's pool holds. A low count is a prompt
   to look for what is missing, never a ruling on any outlet.
   API: window.OSAP_ATTNQ { mount(el, cc, name) }; window.OSAP_ATTN_CORE { rank(spikes, needs, days), RULES } (pure, for tests). */
(function () {
  "use strict";
  var W = typeof window !== "undefined" ? window : globalThis, RULES = "attn-v1", DAYS = 14, SHOWN = 6;

  /* spikes: OSAP_SPIKES { countries: { cc: { d: [daily counts, oldest first] } }, totals: [...] }; needs: ASAP_NEEDS { by: { cc: { pin } } } */
  function rank(spikes, needs, days) {
    days = days || DAYS;
    if (!spikes || !spikes.countries || !needs || !needs.by) return null;
    var sum = function (a) { return (a || []).slice(-days).reduce(function (x, v) { return x + (+v || 0); }, 0); };
    var ok = function (c) { return c && Array.isArray(c.d) && c.d.length >= days; };
    var total = sum(spikes.totals), rows = [], pinAll = 0;
    Object.keys(needs.by).forEach(function (cc) {
      var n = needs.by[cc], c = spikes.countries[cc];
      if (!n || !(n.pin > 0) || !ok(c)) return;
      var h = sum(c.d); pinAll += n.pin;
      rows.push({ cc: cc, pin: n.pin, h: h, per: h / (n.pin / 1e6), plan: n.plan, url: n.url, year: n.year });
    });
    rows.forEach(function (r) { r.needShare = pinAll ? r.pin / pinAll : 0; r.newsShare = total ? r.h / total : 0; });
    rows.sort(function (a, b) { return a.per - b.per || b.pin - a.pin; });
    var top = Object.keys(spikes.countries).filter(function (cc) { return ok(spikes.countries[cc]); })
      .map(function (cc) { return { cc: cc, h: sum(spikes.countries[cc].d), pin: needs.by[cc] ? needs.by[cc].pin : 0 }; })
      .sort(function (a, b) { return b.h - a.h; }).slice(0, 3);
    return { days: days, total: total, pinAll: pinAll, rows: rows, top: top };
  }
  W.OSAP_ATTN_CORE = { rank: rank, RULES: RULES };
  if (!W.document) return;

  var D = W.document, el = null, CC = "", NAME = "", state = 0;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function mil(n) { return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + " million" : Math.round(n / 1e3) + " thousand"; }
  function milS(n) { return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : Math.round(n / 1e3) + "k"; }
  function two(l, sh) { return '<span class="atl">' + l + '</span><span class="ats">' + sh + "</span>"; }
  function num(n) { return Math.round(n).toLocaleString("en-US"); }
  function name(cc) {
    try { var c = [].concat(W.OSAP_COUNTRIES || [], W.ASAP_WORLD || []).find(function (x) { return x && x.id === cc; }); if (c && c.name) return c.name; } catch (e) {}
    return String(cc).toUpperCase();
  }
  var CSS = ".tdattn .athead{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}.tdattn h2{margin:0}.tdattn .atsub{font-size:12px;color:var(--muted)}" +
    ".tdattn .atlead{margin:8px 0 6px;font-size:15px;line-height:1.45}.tdattn .atlead b{font-variant-numeric:tabular-nums}" +
    ".tdattn table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}.tdattn th{font-size:11.5px;font-weight:600;color:var(--muted);text-align:right;padding:4px 6px;border-bottom:1px solid var(--line)}" +
    ".tdattn th:first-child,.tdattn td:first-child{text-align:left}.tdattn td{padding:5px 6px;text-align:right;border-bottom:1px solid var(--line-soft,var(--line))}" +
    ".tdattn .atw{overflow-x:auto}.tdattn button.atgo{font:inherit;font-weight:600;background:none;border:0;padding:0;color:var(--accent,#0b6e5b);cursor:pointer;text-align:left;min-height:28px}" +
    ".tdattn .atbar{display:inline-block;height:6px;border-radius:3px;background:#c2410c;vertical-align:middle;margin-left:6px}.tdattn .atfoot{font-size:11.5px;color:var(--muted);margin:8px 0 0}" +
    ".tdattn .atme td{background:var(--accent-soft,rgba(11,110,91,.08))}.tdattn .ats{display:none}" +
    "@media (max-width:560px){.tdattn .atl{display:none}.tdattn .ats{display:inline}.tdattn .atbar{display:none}.tdattn table{font-size:12.5px}.tdattn th,.tdattn td{padding:5px 4px}}";
  function head() { return '<div class="athead"><h2>What the news is missing</h2><span class="atsub">People who need aid, against the headlines their country gets</span></div>'; }
  function render() {
    if (!el) return;
    var R = rank(W.OSAP_SPIKES, W.ASAP_NEEDS, DAYS);
    if (!R || !R.rows.length) {
      el.innerHTML = head() + '<p class="atfoot">' + (state < 2 ? "Counting…" : "The counts could not be read just now.") + "</p>"; el.hidden = state < 2; return;
    }
    var a = R.rows[0], t = R.top[0], N = W.ASAP_NEEDS, mine = R.rows.filter(function (r) { return r.cc === CC; })[0];
    var list = R.rows.slice(0, SHOWN); if (mine && list.indexOf(mine) < 0) list.push(mine);
    var maxPer = Math.max.apply(null, list.map(function (r) { return r.per; }).concat([1]));
    var h = head() + '<p class="atlead"><b>' + esc(name(a.cc)) + "</b>: " + esc(mil(a.pin)) + " people need aid, and <b>" + esc(num(a.h)) + "</b> headline" + (a.h === 1 ? "" : "s") + " in the last " + R.days + " days." +
      (t && t.cc !== a.cc ? " For scale, <b>" + esc(name(t.cc)) + "</b>: <b>" + esc(num(t.h)) + "</b>." : "") + "</p>";
    h += '<div class="atw"><table><thead><tr><th scope="col">Country</th><th scope="col">' + two("People in need", "In need") + '</th><th scope="col">' + two("Headlines, " + R.days + " d", "Headlines") + '</th><th scope="col">' + two("Per million in need", "Per million") + '</th></tr></thead><tbody>' +
      list.map(function (r) {
        return '<tr class="' + (r.cc === CC ? "atme" : "") + '"><td><button type="button" class="atgo" data-atgo="' + esc(r.cc) + '">' + esc(name(r.cc)) + "</button></td><td>" + two(esc(mil(r.pin)), esc(milS(r.pin))) +
          "</td><td>" + esc(num(r.h)) + "</td><td>" + esc(r.per < 10 ? r.per.toFixed(1) : num(r.per)) + '<span class="atbar" style="width:' + Math.max(2, Math.round((r.per / maxPer) * 48)) + 'px" aria-hidden="true"></span></td></tr>';
      }).join("") + "</tbody></table></div>";
    h += '<p class="atfoot">Most headlines in the same days: ' + R.top.map(function (x) { return esc(name(x.cc)) + " " + esc(num(x.h)); }).join(", ") + ". " +
      "Countries with a UN humanitarian plan only: " + esc(R.rows.length) + " countries, " + esc(mil(R.pinAll)) + " people in need.</p>" +
      '<p class="atfoot">People in need: the UN\'s ' + esc(N.year || "") + ' humanitarian plans (' + (safeUrl(N.src) ? '<a href="' + esc(safeUrl(N.src)) + '" target="_blank" rel="noopener noreferrer">OCHA</a>' : "OCHA") +
      "), the country teams' own estimates, often built with government figures. Headlines: what OSAP's pool of about 1,700 outlets filed under each country. OSAP reads some countries far more closely than others, so this is the news OSAP reads, not all the world's press. A low count is a prompt to look for what is missing, never a ruling on any outlet. Rules " + RULES + ".</p>";
    el.innerHTML = h; el.hidden = false;
  }
  function loadScript(src, ready) {
    if (ready()) return Promise.resolve();
    return new Promise(function (res) { var s = D.createElement("script"); s.src = src + "?t=" + Math.floor(Date.now() / 6e5); s.async = true; s.onload = s.onerror = function () { s.remove(); res(); }; D.head.appendChild(s); });
  }
  function load() {
    if (state) return; state = 1;
    Promise.all([loadScript("data/live/spikes.js", function () { return W.OSAP_SPIKES && W.OSAP_SPIKES.countries; }), loadScript("data/live/needs.js", function () { return W.ASAP_NEEDS && W.ASAP_NEEDS.by; })])
      .then(function () { state = 2; render(); });
  }
  function openCountry(id) {
    if (W.OSAP_MYCC && W.OSAP_MYCC.go) { W.OSAP_MYCC.go(id); return; }
    try { sessionStorage.setItem("osap-today", "1"); } catch (e) {}
    location.hash = (id === "th" ? "" : id + "/") + "timeline"; location.reload();
  }
  function mount(box, cc, nm) {
    if (!box) return;
    el = box; CC = cc || ""; NAME = nm || cc; el.classList.add("tdattn");
    if (!D.getElementById("attn-css")) { var st = D.createElement("style"); st.id = "attn-css"; st.textContent = CSS; D.head.appendChild(st); }
    el.addEventListener("click", function (e) { var t = e.target.closest && e.target.closest("[data-atgo]"); if (t) openCountry(t.getAttribute("data-atgo")); });
    render(); load();
  }
  W.OSAP_ATTNQ = { mount: mount };
})();
