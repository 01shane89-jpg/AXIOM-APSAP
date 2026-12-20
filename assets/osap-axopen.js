/* AXIOM OSAP · open at a section when the Analyst Workstation asks (owner 19 Dec 2026: "In AWS- I want inside 'collect' tab- I want one
   tab for each 'INT' ... have those tabs open the OSAP feature"). The workstation's Collect tab has one tab per intelligence discipline;
   the ones OSAP covers open OSAP with ?ax=<section>:
     today  -> Today (news, claims and reports)          (OSINT)
     geoint -> Map overlays                              (GEOINT)
     imint  -> Satellite before/after (OSAP_SAT)         (IMINT)
     elint  -> the ELINT section (OSAP_RADARHUB.elint)   (SIGINT)
     masint -> the MASINT section (OSAP_RADARHUB)        (MASINT)
   Locked sections stay locked: ELINT and MASINT live in assets/osap-radarhub.js, which the server sends only to the owner and named
   grants (netlify/edge-functions/osap-locked.js) and 404s for everyone else. This file only presses what already loaded; for an
   account without the grant nothing opens and nothing says the section exists (the map shows as usual).
   Any other value is ignored. The parameter is taken out of the address at once so a reload or a shared link does not repeat it.
   API: window.OSAP_AXOPEN { last } (the section opened, for tests) */
(function () {
  "use strict";
  var W = window, D = document;
  var q; try { q = new URLSearchParams(location.search); } catch (e) { return; }
  var want = String(q.get("ax") || "").toLowerCase();
  if (!want) return;
  q.delete("ax");
  try { history.replaceState(history.state, "", location.pathname + (String(q) ? "?" + q : "") + location.hash); } catch (e) {}
  var map = function () { return W.__asapMap; };
  var STEPS = {
    today: { ready: function () { return !!W.OSAP_TODAY; }, run: function () { W.OSAP_TODAY.show(); } },
    geoint: {
      ready: function () { return !!map() && (!!(W.OSAP_ATAK && W.OSAP_ATAK.overlays) || !!D.querySelector("#map .mlbtn[aria-controls='ml-panel']")); },
      run: function () {
        if (W.OSAP_TODAY && W.OSAP_TODAY.isOpen()) W.OSAP_TODAY.hide();
        if (W.OSAP_ATAK && W.OSAP_ATAK.overlays && D.documentElement.classList.contains("atak")) W.OSAP_ATAK.overlays("overlays");
        else { var b = D.querySelector("#map .mlctl:not(.rhctl):not(.elctl) .mlbtn[aria-controls='ml-panel']"); if (b && b.getAttribute("aria-expanded") !== "true") b.click(); }
      }
    },
    imint: { ready: function () { return !!map() && !!(W.OSAP_SAT && W.OSAP_SAT.open); }, run: function () { if (W.OSAP_TODAY && W.OSAP_TODAY.isOpen()) W.OSAP_TODAY.hide(); W.OSAP_SAT.open(); } },
    elint: { locked: true, ready: function () { return !!map() && !!(W.OSAP_RADARHUB && W.OSAP_RADARHUB.elint); }, run: function () { if (W.OSAP_TODAY && W.OSAP_TODAY.isOpen()) W.OSAP_TODAY.hide(); W.OSAP_RADARHUB.elint.open(); } },
    masint: { locked: true, ready: function () { return !!map() && !!W.OSAP_RADARHUB; }, run: function () { if (W.OSAP_TODAY && W.OSAP_TODAY.isOpen()) W.OSAP_TODAY.hide(); W.OSAP_RADARHUB.open(); } }
  };
  var step = Object.prototype.hasOwnProperty.call(STEPS, want) ? STEPS[want] : null;
  W.OSAP_AXOPEN = { last: null };
  if (!step) return;
  /* the page and the locked files load on their own time: wait for the section's own code, give up quietly after 45 s (a locked
     section that was never sent is never ready, and nothing is shown) */
  var t0 = Date.now();
  (function poll() {
    var ok = false; try { ok = step.ready(); } catch (e) {}
    if (ok) { setTimeout(function () { try { step.run(); W.OSAP_AXOPEN.last = want; } catch (e) {} }, 400); return; }
    if (Date.now() - t0 < 45000) setTimeout(poll, 300);
  })();
})();
