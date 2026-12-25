/* AXIOM OSAP · Where this picture ran before (owner 14 Dec 2026, Claim Trail gap 8: "A picture on a report is decoration until
   you know where and when it was taken ... can we make that an OSAP feature?"). Under a news report's picture, two checks:
   - Earlier uses: the hourly print job (tools/refresh_prints.mjs + tools/prints_reuse.mjs, rules reuse-v1) groups the stories
     OSAP holds whose pictures match at "near-identical" or "very close" (prints-v1, assets/osap-seenit.js). This file reads the
     story's group from the live-prints branch (u/k/<xx>.json, then u/g/<yy>.json) and says when OSAP first holds the picture,
     in which outlet and story, and lists the other uses with their headlines.
   - The file's date: many outlets file pictures under a dated web address (/2019/06/17/, /2026-07-23/, WordPress
     /uploads/2023/05/, Reuters' 2026-12-02T070925Z_ names). That date is the outlet's upload or filing date, not when the
     picture was taken, but a file filed long before the story is worth a look.
   Doctrine, said on the screen: OSAP never says a picture is fake, real or misused. "Earliest use OSAP holds" is only the earliest
   story in OSAP's own archive (pictures from 27 Nov 2026), never "first use". Nothing is shown when there is nothing to say, and
   an outlet's standard picture (a logo or placeholder on most of its stories) is never listed. Display only: nothing is stored.
   API: window.OSAP_PICORIGIN { fill(el, { link, img, date }), core }; module.exports = core (tests/picorigin.test.mjs). */
(function (root) {
  "use strict";
  var W = root, DAY = 864e5;
  var OLD_DAYS = 30;       /* a file date at least this many days before the story is called out */
  var SAME_DAYS = 1;       /* other uses within a day of this story are "the same news cycle" (wire pictures), not earlier */
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /* ================= pure core (tests/picorigin.test.mjs) ================= */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function validDay(y, m, d) {
    if (y < 2000 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    var t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  /* the date a picture's web address carries: { date "YYYY-MM-DD" | "YYYY-MM", time "HH:MM" (UTC, Reuters only), how, ms (the
     latest moment the date allows: end of day, or end of month) } or null. Never a date after nowMs. */
  function urlDate(u, nowMs) {
    var s = String(u || ""), m, now = nowMs == null ? Date.now() : nowMs;
    try { s = decodeURI(s); } catch (e) {}
    var p = s.replace(/^https?:\/\/[^\/?#]+/i, "").split(/[?#]/)[0];
    function out(y, mo, d, how, time) {
      y = +y; mo = +mo; d = d == null ? null : +d;
      if (d != null ? !validDay(y, mo, d) : (y < 2000 || mo < 1 || mo > 12)) return null;
      var end = d != null ? Date.UTC(y, mo - 1, d) + DAY - 1 : Date.UTC(y, mo, 1) - 1;
      var start = d != null ? Date.UTC(y, mo - 1, d) : Date.UTC(y, mo - 1, 1);
      if (start > now) return null;
      return { date: y + "-" + pad(mo) + (d != null ? "-" + pad(d) : ""), time: time || "", how: how, ms: end };
    }
    /* Reuters and others: 2026-12-02T070925Z_ in the file name, an exact UTC time */
    if ((m = /(?:^|[\/_-])((?:19|20)\d\d)-(\d\d)-(\d\d)T(\d\d)(\d\d)(\d\d)Z(?=[_.\-]|$)/.exec(p))) { var r = out(m[1], m[2], m[3], "file name", m[4] + ":" + m[5]); if (r) return r; }
    /* /2019/06/17/ */
    if ((m = /\/((?:19|20)\d\d)\/(\d\d)\/(\d\d)(?=\/)/.exec(p))) { var a = out(m[1], m[2], m[3], "folder"); if (a) return a; }
    /* /2026-07-23/ as a whole folder */
    if ((m = /\/((?:19|20)\d\d)-(\d\d)-(\d\d)(?=\/)/.exec(p))) { var b = out(m[1], m[2], m[3], "folder"); if (b) return b; }
    /* /2023/05/ (WordPress uploads and the like): month only */
    if ((m = /\/((?:19|20)\d\d)\/(\d\d)\/(?!\d\d\/)/.exec(p))) { var c = out(m[1], m[2], null, "folder"); if (c) return c; }
    return null;
  }
  /* a story's date ("YYYY-MM-DD" or "YYYY-MM-DDTHH:MM", UTC) in ms, or NaN */
  function storyMs(d) {
    d = String(d || "");
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(d)) return Date.parse(d.slice(0, 16) + "Z");
    if (/^\d{4}-\d\d-\d\d/.test(d)) return Date.parse(d.slice(0, 10) + "T00:00Z");
    return NaN;
  }
  /* the file date against the story: { file (urlDate), days (whole days the file's latest moment is before the story), old } */
  function fileAge(img, story, nowMs) {
    var f = urlDate(img, nowMs); if (!f) return null;
    var sm = storyMs(story), days = isFinite(sm) ? Math.max(0, Math.floor((sm - f.ms) / DAY)) : null; /* a file dated later than the story counts as 0 */
    return { file: f, days: days, old: days != null && days >= OLD_DAYS };
  }
  /* what a story's picture group says about this story. g: { n, o, std, m: [[date, cc, outlet, link, title, img]] } (earliest
     first). Returns null (nothing to say) or { earliest, earlier: [rows before this story by more than a day], others: [all
     other rows], n, o, listed, ownFirst } */
  function summary(g, link, date) {
    if (!g || g.std || !Array.isArray(g.m) || g.n < 2) return null;
    var own = storyMs(date), others = g.m.filter(function (r) { return r && r[3] !== link; });
    if (!others.length) return null;
    var earlier = isFinite(own) ? others.filter(function (r) { var t = storyMs(r[0]); return isFinite(t) && own - t > SAME_DAYS * DAY; }) : [];
    var first = g.m[0];
    return { earliest: first, ownFirst: first[3] === link, earlier: earlier, others: others, all: g.m, n: g.n, o: g.o, listed: g.m.length, dated: isFinite(own) };
  }
  function fmtDay(d) {
    var m = /^(\d{4})-(\d\d)(?:-(\d\d))?/.exec(String(d || "")); if (!m) return "";
    return (m[3] ? +m[3] + " " : "") + MON[+m[2] - 1] + " " + m[1];
  }
  function span(days) {
    if (days < 2) return "1 day";
    if (days < 60) return days + " days";
    if (days < 730) return Math.round(days / 30.44) + " months";
    return Math.floor(days / 365.25) + " years";
  }
  var CORE = { urlDate: urlDate, storyMs: storyMs, fileAge: fileAge, summary: summary, fmtDay: fmtDay, span: span, okUrl: okUrl, OLD_DAYS: OLD_DAYS, SAME_DAYS: SAME_DAYS };
  if (typeof module === "object" && module.exports) module.exports = CORE;
  if (!W || !W.document) return;

  /* ================= the report panel ================= */
  var D = W.document;
  var BRANCH = /[?&]prints=test\b/.test(W.location.search) ? "live-prints-test" : "live-prints";
  var SRC = W.OSAP_PRINTS_URL || "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/" + BRANCH + "/";
  var files = {};
  function esc(x) { return String(x == null ? "" : x).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  /* up to 2,000 characters: a Thai headline in an MSN link is percent-encoded and passes 600, which hid the check (22 Dec 2026) */
  function okUrl(u) { return typeof u === "string" && /^https:\/\/[^\s<>"']{8,2000}$/i.test(u); }
  function host(u) { var m = /^https?:\/\/(?:www\.)?([^\/?#:]+)/i.exec(String(u || "")); return m ? m[1].toLowerCase() : ""; }
  function getJson(p) {
    /* kept for 10 minutes: the job rewrites these files once an hour */
    var f = files[p]; if (f && Date.now() - f.at < 6e5) return f.p;
    var pr = fetch(SRC + p, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    files[p] = { at: Date.now(), p: pr }; pr.catch(function () { delete files[p]; });
    return pr;
  }
  function sha1(s) {
    if (!W.crypto || !W.crypto.subtle || !W.TextEncoder) return Promise.reject(new Error("no hashing here"));
    return W.crypto.subtle.digest("SHA-1", new TextEncoder().encode(s)).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h), function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join("").slice(0, 16);
    });
  }
  /* the story's picture group, or null */
  function group(link) {
    return sha1(link).then(function (k) {
      return getJson("u/k/" + k.slice(0, 2) + ".json").then(function (K) {
        var g = K && K[k]; if (g == null) return null;
        return getJson("u/g/" + (Number(g) % 256).toString(16).padStart(2, "0") + ".json").then(function (G) { return (G && G[g]) || null; });
      });
    });
  }
  function rowHtml(r, link) {
    var out = r[2] || host(r[3]), t = r[4] || "(headline not kept)";
    return '<li' + (r[3] === link ? ' class="poh-own"' : "") + ">" +
      (okUrl(r[5]) && W.OSAP_PIC && W.OSAP_PIC(r[5]) ? '<img src="' + esc(W.OSAP_PIC(r[5])) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">' : "") +
      '<span><span class="poh-when">' + esc(fmtDay(r[0])) + " · " + esc(out) + (r[3] === link ? " · this report" : "") + "</span>" +
      (okUrl(r[3]) ? '<a href="' + esc(r[3]) + '" target="_blank" rel="noopener noreferrer">' + esc(t) + "</a>" : esc(t)) + "</span></li>";
  }
  function reuseHtml(s, link, date) {
    var first = s.earliest, fo = first[2] || host(first[3]);
    var head;
    if (s.earlier.length) {
      var days = Math.floor((storyMs(date) - storyMs(first[0])) / DAY);
      head = '<p class="poh-flag"><b>This picture ran before this report.</b> Earliest use OSAP holds: ' + esc(fmtDay(first[0])) + ", " + esc(fo) +
        (first[4] ? ", “" + esc(first[4]) + "”" : "") + (days >= 1 ? ", " + esc(span(days)) + " before this report" : "") + ".</p>";
    } else if (s.ownFirst) {
      head = '<p class="poh-note">This is the earliest use of this picture OSAP holds. The same picture ran in ' + s.others.length + " other " + (s.others.length === 1 ? "story" : "stories") + " since.</p>";
    } else {
      head = '<p class="poh-note">The same picture ran in ' + s.others.length + " other " + (s.others.length === 1 ? "story" : "stories") +
        (s.dated ? " within a day of this one (often an agency or sister-outlet picture)." : ".") + "</p>";
    }
    return head +
      "<details><summary>Every use OSAP holds (" + s.n + " " + (s.n === 1 ? "story" : "stories") + ", " + s.o + " " + (s.o === 1 ? "outlet" : "outlets") + ")</summary>" +
      '<ol class="poh-list">' + s.all.map(function (r) { return rowHtml(r, link); }).join("") + "</ol>" +
      (s.n > s.listed ? '<p class="poh-small">The earliest ' + s.listed + " are listed.</p>" : "") + "</details>";
  }
  function fileHtml(a) {
    var f = a.file, when = fmtDay(f.date) + (f.time ? " " + f.time + "Z" : "");
    if (a.old) return '<p class="poh-flag"><b>The picture\'s file is dated ' + esc(when) + "</b> in its web address, " + esc(span(a.days)) + " before this report. That is when the outlet filed it, not when it was taken; an older file can be an archive picture.</p>";
    return '<p class="poh-note">The picture\'s file name carries ' + esc(when) + " (when the outlet or agency filed it, not when it was taken).</p>";
  }
  var CAVEAT = '<p class="poh-small">Matched by OSAP\'s picture prints against the news pictures it has read since 27 Nov 2026. The same picture in two stories is a lead to check, not a finding that either story is wrong.</p>';
  function fill(el, o) {
    if (!el || !o) return;
    style();
    var link = String(o.link || ""), a = fileAge(o.img, o.date), token = String(Math.random());
    el.setAttribute("data-po", token);
    /* a file date is shown when it is well before the story, or when it is an exact time (Reuters names); a same-week folder
       date alone says nothing new, so it is left out to keep the panel quiet */
    var fileBit = a && (a.old || a.file.time) ? fileHtml(a) : "";
    function paint(reuse) {
      if (el.getAttribute("data-po") !== token) return; /* another report opened meanwhile */
      var body = (reuse ? reuse + CAVEAT : "") + fileBit;
      el.hidden = !body;
      el.innerHTML = body ? '<h5 class="poh-h">Where this picture ran</h5>' + body : "";
    }
    paint("");
    if (!okUrl(link)) return;
    group(link).then(function (g) { var s = summary(g, link, o.date); if (s) paint(reuseHtml(s, link, o.date)); }).catch(function () {});
  }
  var styled = false;
  function style() {
    if (styled) return; styled = true;
    var s = D.createElement("style");
    s.textContent =
      ".pkgpo{margin:6px 0 0;font-size:12.5px;line-height:1.45}.pkgpo[hidden]{display:none}" +
      ".pkgpo .poh-h{margin:8px 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}" +
      ".pkgpo p{margin:0 0 6px}.pkgpo .poh-flag{border-left:3px solid #b7791f;padding:2px 0 2px 8px}" +
      ".pkgpo .poh-note{color:var(--ink)}.pkgpo .poh-small{font-size:11.5px;color:var(--muted)}" +
      ".pkgpo summary{cursor:pointer;min-height:32px;display:flex;align-items:center}" +
      ".pkgpo .poh-list{list-style:none;margin:4px 0 6px;padding:0;display:grid;gap:6px}" +
      ".pkgpo .poh-list li{display:flex;gap:8px;align-items:flex-start}.pkgpo .poh-list li.poh-own{opacity:.75}" +
      ".pkgpo .poh-list img{width:56px;height:40px;object-fit:cover;border-radius:3px;flex:none;background:var(--surface2)}" +
      ".pkgpo .poh-when{display:block;font-size:11.5px;color:var(--muted)}.pkgpo .poh-list a{word-break:break-word}";
    D.head.appendChild(s);
  }
  W.OSAP_PICORIGIN = { fill: fill, core: CORE, _forget: function () { files = {}; } };
})(typeof window !== "undefined" ? window : globalThis);
