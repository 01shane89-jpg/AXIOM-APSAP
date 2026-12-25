/* AXIOM OSAP: opening a link someone shared (assets/osap-share.js makes them; owner 2026-12-23: "I sent this link to [a teammate] and it
   doesn't work"). Signed out, the server gives out no data, so the page found no story and said it had "dropped out of OSAP's
   current feed", which was not true. Now:
   - signed out: the story's headline, outlet, date and a button to the original stand above the sign-in form, and the story
     opens in OSAP after signing in (also when a new account is confirmed from an email in another tab);
   - signed in, but the story has left the feed: the same card, with the original one tap away.
   The card's words come from the server's own news records (api/shared-story, tools/shared_story_lib.mjs), never from the link.
   Runs on the sign-in-only start too (the list in index.html), so it needs nothing from the rest of the page. */
(function () {
  "use strict";
  var W = window, D = document, K = "osap-shared-link", KEEP_MS = 2 * 3600e3;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function get() { try { return JSON.parse(localStorage.getItem(K) || "null"); } catch (e) { return null; } }
  function set(v) { try { if (v) localStorage.setItem(K, JSON.stringify(v)); else localStorage.removeItem(K); } catch (e) { /* no storage: the address still carries it */ } }
  function parse(search, hash) {
    var q = new URLSearchParams(search), v = function (k, re) { var x = q.get(k) || ""; return re.test(x) ? x : ""; }, H = /^[a-z0-9]{2,20}$/;
    var k = v("wopen", /^[a-z0-9]{2,40}$/), m = /^#([a-z]{2,3})\//.exec(hash || "");
    return k && q.get("s") === "1" ? { k: k, t: v("t", H), u: v("u", H), d: v("d", /^\d{4}-\d{2}-\d{2}$/), e: q.get("e") === "1" ? 1 : 0, cc: m ? m[1] : "th" } : null;
  }
  function address(l) {
    return location.pathname + "?wopen=" + l.k + (l.t ? "&t=" + l.t : "") + (l.u ? "&u=" + l.u : "") + (l.d ? "&d=" + l.d : "") + (l.e ? "&e=1" : "") + "&s=1#" + (l.cc === "th" ? "" : l.cc + "/") + "timeline";
  }
  var L = null, authed = false;
  try { L = parse(location.search, location.hash); authed = !!localStorage.getItem("osap-auth"); } catch (e) { /* old browser: no card */ }
  /* signed in from another tab (a new account's confirmation email): go to the story that was being opened */
  if (!L && authed && !location.search && W.top === W) {
    var was = get();
    if (was) {
      set(null);
      var ok = was.l && Date.now() - was.at < KEEP_MS && Date.now() >= was.at && parse(address(was.l).replace(/^[^?]*/, "").replace(/#.*/, ""), "#" + address(was.l).split("#")[1]);
      if (ok) { location.replace(address(ok)); return; }
    }
  }

  var askP = null;
  function ask() {
    if (!askP) askP = !L || (!L.t && !L.u) ? Promise.resolve({ found: false, checked: false })
      : fetch("api/shared-story?cc=" + L.cc + (L.t ? "&t=" + L.t : "") + (L.u ? "&u=" + L.u : "") + (L.d ? "&d=" + L.d : ""))
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .catch(function () { return { found: false, checked: false }; });
    return askP;
  }
  function when(d) {
    var t = new Date(String(d || "").length > 10 ? d + "Z" : d + "T00:00Z");
    return isFinite(t) ? t.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "";
  }
  function story(s) {
    return '<p class="shst">' + esc(s.title) + "</p>" + '<p class="obs">' + esc([s.outlet, when(s.date)].filter(Boolean).join(" · ")) + (s.state ? " · State media" : "") + "</p>" +
      '<p class="obs">Reported, not verified.' + (s.mt ? " Headline translated by machine." : "") + (L.e ? " One of the reports in the event you were sent." : "") + "</p>" +
      (/^https?:\/\//i.test(s.link || "") ? '<a class="shgo" href="' + esc(s.link) + '" target="_blank" rel="noopener noreferrer">Read the original</a>' : "");
  }
  css();
  /* the card above the sign-in form (assets/osap-tier.js draws the form again on every step) */
  function wall(el) {
    if (!el || !L) return;
    set({ at: Date.now(), l: L });
    el.innerHTML = '<section class="shcard" aria-label="Shared story"><h3>A story was shared with you</h3><div class="shb" role="status"><p class="obs">Finding the story…</p></div></section>';
    ask().then(function (j) {
      el.querySelector(".shb").innerHTML = (j.found ? story(j.story) + '<p class="obs">Sign in or create a free account to see it in OSAP.</p>'
        : "<p>Sign in or create a free account to open it in OSAP. The message you were sent may also link to the original.</p>");
    });
  }
  /* signed in, and the page does not hold the story (assets/osap-share.js) */
  function missing() {
    var old = D.querySelector(".oshgone"); if (old) old.remove();
    var n = D.createElement("div"); n.className = "oshgone shcard"; n.setAttribute("role", "status");
    n.innerHTML = '<button type="button" class="shx" aria-label="Close">&times;</button><h3>This shared story is not in the current feed</h3><div class="shb"><p class="obs">Finding the original…</p></div>';
    D.body.appendChild(n);
    n.querySelector(".shx").addEventListener("click", function () { n.remove(); });
    ask().then(function (j) {
      n.querySelector(".shb").innerHTML = j.found ? story(j.story)
        : j.checked ? "<p>OSAP's news records do not list it either. The message you were sent may link to the original.</p>"
          : "<p>OSAP could not look it up. The message you were sent may link to the original.</p>";
    });
  }
  function css() {
    if (!L) return;
    var st = D.createElement("style");
    st.textContent = ".shcard h3,#tierdlg .shcard h3{margin:0 0 6px;padding:0;border:0;font-size:14px}.shcard p{margin:4px 0}.shcard .shst{font-size:17px;line-height:1.3;font-weight:700;overflow-wrap:anywhere}" +
      ".shcard .obs{font-size:13px;color:var(--muted,#56626f)}" +
      ".shcard .shgo{display:flex;align-items:center;justify-content:center;min-height:44px;margin:10px 0 8px;padding:0 14px;border-radius:6px;background:var(--accent,#1d5a86);color:#fff;font-weight:600;text-decoration:none}" +
      "#tierdlg .shcard{border:1px solid var(--line,#c5ced8);border-radius:6px;padding:12px 12px 10px;margin:0 0 20px;background:var(--surface,#fff)}" +
      ".oshgone.shcard{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:100003;box-sizing:border-box;width:min(480px,calc(100vw - 24px));max-height:70vh;overflow:auto;background:var(--surface,#fff);color:var(--ink,#141b23);padding:14px 16px;border-radius:8px;border:1px solid var(--line,#c5ced8);box-shadow:0 6px 24px rgba(0,0,0,.35)}" +
      ".oshgone .shx{float:right;margin:-10px -12px 0 4px;width:44px;height:44px;background:none;border:0;color:inherit;font-size:22px;line-height:1;cursor:pointer}";
    D.head.appendChild(st);
  }
  W.OSAP_SHARED = { wall: wall, missing: missing, opened: function () { set(null); } };
  /* the sign-in screen may already be up */
  var w = D.getElementById("tr-shared"); if (w && !w.firstChild) wall(w);
})();
