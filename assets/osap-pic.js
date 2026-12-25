/* AXIOM OSAP: outlet pictures through OSAP's own server (owner 18 Dec 2026, "How are we protecting users from opening dangerous web
   pages like .cn and others?"). A news story's picture (the outlet's feed thumbnail or its article's og:image, and YouTube video
   thumbnails) used to load straight from the outlet the moment a list was drawn, so every outlet, state media included, saw the
   reader's address and browser before any click. Every such picture now loads from /api/pic (netlify/edge-functions/osap-pic.js),
   which fetches it with no cookie, referrer or address of the reader's: the outlet sees OSAP's server.
   Off OSAP's own site (the GitHub Pages copy, a saved file) there is no relay, and the picture is simply not shown: the reader is
   never sent to the outlet instead.
   window.OSAP_PIC(address) -> the relay address to put in <img src>, or "" when the address is not an https picture link. */
(function () {
  "use strict";
  var W = window;
  function pic(u) {
    var s = String(u == null ? "" : u).trim();
    if (!/^https:\/\/[^\s"'<>]+$/i.test(s) || s.length > 2000) return "";
    if (!/^https?:$/.test(W.location.protocol)) return "";
    /* v=2 (19 Dec 2026): until PR #1295 the CDN sent one picture for every u, and browsers kept those wrong copies for a day
       under each picture's address. A new address makes every browser ask again; the CDN files pictures by u alone. */
    return W.location.origin + "/api/pic?v=2&u=" + encodeURIComponent(s);
  }
  W.OSAP_PIC = pic;
})();
