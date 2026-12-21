/* Time zone indicator on the Today screen's date line: Zulu first, then the open area's local time and its UTC offset,
   24-hour, for example "21 Dec 2026 0106Z · 08:06 ICT · UTC+7" (owner 21 Oct: a time zone indicator, "UTC +/- also").
   Local is the zone every "Zulu / local" time on the page uses (OSAP_TIME.zone(): the country's main zone, or the U.S.
   state's). On the map the clock is the readout strip's (assets/osap-atak.js: local time at the grid with its zone letter
   and UTC offset, then Zulu); the map header has no clock of its own, as it has no room on laptops or phones.
   It ticks on the minute and again whenever the page comes back into view. Every element with data-tzc is kept current;
   data-tzc="date" adds the Zulu date. */
(function () {
  if (window.OSAP_CLOCK || /[?&]watchscan=1/.test(location.search)) return;
  var css = document.createElement("style");
  css.textContent = "[data-tzc] .tzo{color:var(--accent,#1F5F8B);font-weight:600}[data-tzc] .tzs{color:var(--muted)}";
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
  function draw() {
    var n = now(), lab = label(n);
    Array.prototype.forEach.call(document.querySelectorAll("[data-tzc]"), function (el) {
      el.innerHTML = html(n, el.getAttribute("data-tzc") === "date"); el.classList.add("tzd");
      el.title = lab; el.setAttribute("aria-label", lab);
    });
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
    if (document.querySelector("[data-tzc]:not(.tzd)")) draw();
  }).observe(document.body, { childList: true, subtree: true });
})();
