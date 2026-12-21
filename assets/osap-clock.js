/* Time zone indicator. A small live clock in the map header (after the data badge) and on the Today screen's date line, so the
   reader always knows which zones the page's times are in: Zulu first, then the open area's local time and its UTC offset,
   24-hour, for example "0607Z · 13:07 ICT · UTC+7". Local is the zone every "Zulu / local" time on the page uses
   (OSAP_TIME.zone(): the country's main zone, or the U.S. state's). Tapping it shows the dates, the zone name and that rule.
   It ticks on the minute and again whenever the page comes back into view. Every element with data-tzc is kept current:
   data-tzc="date" adds the Zulu date (Today's date line). */
(function () {
  if (window.OSAP_CLOCK || /[?&]watchscan=1/.test(location.search)) return;
  var css = document.createElement("style");
  css.textContent =
    ".tzw{position:relative;align-self:center;display:inline-flex;vertical-align:middle}" +
    ".tzb{display:inline-flex;align-items:center;gap:6px;font:600 11px/1 'IBM Plex Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums;color:var(--ink);" +
    "background:none;border:1px solid var(--line);border-radius:999px;padding:4px 8px;cursor:pointer;min-height:24px;white-space:nowrap}" +
    ".tzb .tzo{color:var(--accent,#1F5F8B)}.tzb .tzs{color:var(--muted)}" +
    ".tzp{position:absolute;z-index:1200;top:calc(100% + 6px);left:0;width:min(320px,calc(100vw - 32px));background:var(--surface);color:var(--ink);" +
    "border:1px solid var(--line);border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.25);padding:10px 12px;font:400 12.5px/1.45 'IBM Plex Sans',system-ui,sans-serif;text-align:left;white-space:normal}" +
    ".tzp table{border-collapse:collapse;margin:2px 0 6px}.tzp th{text-align:left;font-weight:600;padding:2px 10px 2px 0;vertical-align:top}" +
    ".tzp td{padding:2px 0;font-family:'IBM Plex Mono',ui-monospace,monospace;font-variant-numeric:tabular-nums}.tzp p{margin:4px 0;color:var(--muted);font-size:11.5px}" +
    "@media (max-width:700px){#tzind .tzab{display:none}}";
  document.head.appendChild(css);

  function T() { return window.OSAP_TIME || null; }
  function zone() { var t = T(); return t ? t.zone() : "UTC"; }
  var FMT = {};
  function parts(ms, tz) {
    var f = FMT[tz];
    if (!f) {
      var o = { timeZone: tz, hourCycle: "h23", year: "numeric", month: "short", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" };
      try { f = new Intl.DateTimeFormat("en-GB", o); } catch (e) { o.timeZone = "UTC"; f = new Intl.DateTimeFormat("en-GB", o); }
      FMT[tz] = f;
    }
    var p = {}; f.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    p.hour = ("0" + (+p.hour % 24)).slice(-2);
    return p;
  }
  var MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Sept: 8, Oct: 9, Nov: 10, Dec: 11 };
  /* minutes the zone is ahead of UTC at that moment (negative west of Greenwich), daylight saving included */
  function offsetMin(tz, ms) {
    var p = parts(ms, tz), m = MON[p.month];
    if (m == null) return 0;
    return Math.round((Date.UTC(+p.year, m, +p.day, +p.hour, +p.minute) - Math.floor(ms / 6e4) * 6e4) / 6e4);
  }
  /* 420 -> "UTC+7", -300 -> "UTC-5", 330 -> "UTC+5:30", 0 -> "UTC+0" */
  function offsetTxt(min) {
    var a = Math.abs(min), h = Math.floor(a / 60), r = a % 60;
    return "UTC" + (min < 0 ? "-" : "+") + h + (r ? ":" + ("0" + r).slice(-2) : "");
  }
  /* the short zone name the page's times use ("ICT", "EDT"), or "" when the page would only show an offset there */
  function abbrOf(tz, ms) {
    var t = T(), a = t && t.abbr ? t.abbr(tz, ms) : "";
    return !a || a === tz || /^(UTC|GMT)([+-]|$)/.test(a) ? "" : a;
  }
  function areaName() {
    var S = window.OSAP_SUB; if (S && S.name) return S.name;
    var cc = (window.TSAP && window.TSAP.country) || (location.hash.replace(/^#/, "").split("/")[0]) || "th";
    var w = (window.ASAP_WORLD || []).filter(function (x) { return x.id === cc; })[0];
    if (w && w.name) return w.name;
    if (cc === "oki") return "Okinawa";
    try { return new Intl.DisplayNames(["en"], { type: "region" }).of(cc.toUpperCase()); } catch (e) { return cc.toUpperCase(); }
  }
  function now() {
    var ms = Date.now(), tz = zone(), z = parts(ms, "UTC"), l = parts(ms, tz), off = tz === "UTC" || tz === "Etc/UTC" ? 0 : offsetMin(tz, ms);
    return { ms: ms, tz: tz, z: z, l: l, off: off, offTxt: offsetTxt(off), abbr: abbrOf(tz, ms), area: areaName() };
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function label(n) {
    return "Times are Zulu (UTC) first, then " + n.area + " local time, " + (n.abbr ? n.abbr + ", " : "") + n.offTxt + " (" + n.tz + "), 24-hour. Now " +
      n.z.hour + n.z.minute + "Z, " + n.l.hour + ":" + n.l.minute + " local.";
  }
  /* "0607Z · 13:07 ICT · UTC+7"; with date: "21 Oct 2026 0607Z · 13:07 ICT · UTC+7" */
  function html(n, withDate) {
    var d = withDate ? esc(n.z.day + " " + n.z.month + " " + n.z.year) + " " : "";
    var loc = n.tz === "UTC" ? "" : '<span class="tzs">·</span> <span class="tzl">' + n.l.hour + ":" + n.l.minute + (n.abbr ? '<span class="tzab"> ' + esc(n.abbr) + "</span>" : "") + "</span> ";
    return d + '<span class="tzz">' + n.z.hour + n.z.minute + "Z</span> " + loc + '<span class="tzs">·</span> <span class="tzo">' + esc(n.offTxt) + "</span>";
  }
  function panelHtml(n) {
    function row(h, p, extra) { return "<tr><th>" + esc(h) + "</th><td>" + esc(p.weekday + " " + p.day + " " + p.month + " " + p.year + " " + p.hour + ":" + p.minute) + (extra ? " " + esc(extra) : "") + "</td></tr>"; }
    return "<table>" + row("Zulu", n.z, "Z (UTC+0)") + (n.tz === "UTC" ? "" : row(n.area, n.l, (n.abbr ? n.abbr + ", " : "") + n.offTxt)) + "</table>" +
      "<p>Zone: " + esc(n.tz) + ". Every time in the app is 24-hour, Zulu first and then this local time.</p>" +
      "<p>A country with more than one zone uses its main one here; the Weather panel's sun and moon tables use the zone at the map centre.</p>";
  }

  var panel = null;
  function chip() {
    var w = document.createElement("span"); w.className = "tzw"; w.id = "tzind";
    w.innerHTML = '<button type="button" class="tzb" data-tzc aria-expanded="false" aria-haspopup="dialog"></button>';
    w.firstChild.addEventListener("click", function (e) { e.stopPropagation(); toggle(w); });
    return w;
  }
  function toggle(w) {
    var b = w.firstChild;
    if (panel && panel.parentNode === w) { close(); return; }
    close();
    panel = document.createElement("div"); panel.className = "tzp"; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Time zones");
    panel.innerHTML = panelHtml(now()); w.appendChild(panel); b.setAttribute("aria-expanded", "true");
  }
  function close() {
    if (!panel) return;
    var b = panel.parentNode && panel.parentNode.firstChild; if (b && b.setAttribute) b.setAttribute("aria-expanded", "false");
    panel.remove(); panel = null;
  }
  document.addEventListener("click", function (e) { if (panel && !panel.contains(e.target)) close(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });

  /* in the map header right after the data badge (or the OSAP name before the badge has mounted) */
  function mount() {
    var hdr = document.querySelector("header"); if (!hdr || document.getElementById("tzind")) return;
    var after = document.getElementById("osap-health") || hdr.querySelector(".brand"), c = chip();
    if (after && after.parentNode === hdr) hdr.insertBefore(c, after.nextSibling); else hdr.insertBefore(c, hdr.firstChild);
  }
  function draw() {
    mount();
    var n = now(), lab = label(n);
    Array.prototype.forEach.call(document.querySelectorAll("[data-tzc]"), function (el) {
      el.innerHTML = html(n, el.getAttribute("data-tzc") === "date"); el.classList.add("tzd");
      el.title = lab; el.setAttribute("aria-label", lab);
    });
    if (panel) panel.innerHTML = panelHtml(n);
  }
  /* tick on the minute boundary, so the clock never runs a minute behind */
  var timer = 0;
  function schedule() { clearTimeout(timer); timer = setTimeout(function () { draw(); schedule(); }, 60000 - Date.now() % 60000 + 50); }
  window.OSAP_CLOCK = { draw: draw, now: now, offsetTxt: offsetTxt, offsetMin: offsetMin };
  draw(); schedule();
  window.addEventListener("hashchange", function () { setTimeout(draw, 50); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { draw(); schedule(); } });
  /* Today redraws its date line: fill a fresh data-tzc span (only one not yet drawn, so this never loops) */
  if (window.MutationObserver) new MutationObserver(function () {
    if (document.querySelector("[data-tzc]:not(.tzd)") || !document.getElementById("tzind")) draw();
  }).observe(document.body, { childList: true, subtree: true });
})();
