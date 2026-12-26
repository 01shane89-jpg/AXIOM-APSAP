/* AXIOM OSAP: one question, asked once: "What did you come here to do?" (owner 2026-12-25). Only on the Netlify site, signed in,
   and only when the server says so: it holds the words, the off switch and who has been asked (tools/why_ask.mjs,
   netlify/functions/osap-why.mjs). While it is switched off this file asks the server once a visit and draws nothing.
   - A small card at the foot of the screen, never over an open window or tool, never while the person is working (5 s with no
     tap or key first). The map stays usable behind it.
   - The server is told just before the card is drawn, so it appears once per account: not again after Skip, Escape, a closed
     page, or on another device.
   - The owner reads the answers in Settings > Users. */
(function () {
  "use strict";
  var W = window, D = document, API = "api/osap-why";
  var ASK = null, CARD = null, shown = false, claiming = false, started = Date.now(), lastInput = 0, timer = 0, CSS = false, LIST = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function T() { return W.OSAP_TIER; }
  function api(body) {
    return T().token().then(function (a) {
      if (!a) throw new Error("Sign in first.");
      var h = { "content-type": "application/json", authorization: "Bearer " + a };
      return fetch(API, body ? { method: "POST", headers: h, body: JSON.stringify(body), cache: "no-store" } : { headers: h, cache: "no-store" });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ""); e.status = r.status; throw e; } return j; });
    });
  }

  /* ---------- the card ---------- */
  function busy() {
    var t = D.activeElement;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return true;
    return !!(D.getElementById("rvask") || D.getElementById("protoffer")) || !W.OSAP_REVIEWS || W.OSAP_REVIEWS.busy();
  }
  function off() { if (CARD) { CARD.remove(); CARD = null; } }
  function skip() { off(); api({ skip: true }).catch(function () { /* already noted as shown, so it stays away either way */ }); }
  function note(t) { var n = CARD && CARD.querySelector(".whymsg"); if (n) { n.textContent = t; n.hidden = !t; } }
  function draw() {
    css();
    var w = ASK.words;
    CARD = D.createElement("div"); CARD.id = "whyask"; CARD.setAttribute("role", "region"); CARD.setAttribute("aria-labelledby", "why-h");
    CARD.innerHTML = '<form><h2 id="why-h">' + esc(w.title) + '</h2><p id="why-i">' + esc(w.intro) + "</p>" +
      '<textarea name="why" rows="2" maxlength="' + ASK.max + '" aria-labelledby="why-h" aria-describedby="why-i why-n"></textarea>' +
      '<p class="whymsg" role="alert" hidden></p>' +
      '<div class="whybtns"><button type="submit" class="refresh primary">' + esc(w.send) + '</button><button type="button" class="refresh" data-why="skip">' + esc(w.skip) + "</button></div>" +
      '<p class="whynote" id="why-n">' + esc(w.note) + ' <a href="privacy.html" target="_blank" rel="noopener noreferrer">' + esc(w.privacy) + "</a></p></form>";
    CARD.addEventListener("click", function (e) { if (e.target.closest('[data-why="skip"]')) skip(); });
    CARD.addEventListener("keydown", function (e) { e.stopPropagation(); if (e.key === "Escape") skip(); }); /* map shortcuts stay out of the box */
    CARD.addEventListener("submit", function (e) {
      e.preventDefault();
      var ta = CARD.querySelector("textarea"), go = CARD.querySelector('[type="submit"]'), text = ta.value.trim(), card = CARD;
      if (go.disabled) return;
      if (!text) { note(w.empty); ta.focus(); return; }
      go.disabled = true; note("");
      api({ answer: text }).then(function () {
        if (CARD !== card) return;
        card.innerHTML = '<p class="whydone" role="status">' + esc(w.thanks) + "</p>";
        setTimeout(function () { if (CARD === card) off(); }, 4000);
      }, function (err) { if (CARD !== card) return; go.disabled = false; note(err && err.status === 400 && err.message ? err.message : w.failed); });
    });
    D.body.appendChild(CARD);
  }
  function tick(soon) {
    if (!ASK || shown || claiming) return;
    var now = Date.now();
    if ((!soon && (now - started < ASK.wait * 1000 || now - lastInput < 5e3)) || busy()) return;
    claiming = true;
    api({ shown: true }).then(function (j) {
      shown = true; clearInterval(timer);
      if (j.ok) draw(); /* false: another tab or device asked first */
    }, function () { claiming = false; ASK = null; clearInterval(timer); }); /* not reached: asked on a later visit */
  }

  /* ---------- the owner's list, in Settings > Users (assets/osap-tier.js draws the empty box each time) ---------- */
  function listHtml(j) {
    var h = "<h3>What people came to do</h3>";
    if (!j) return h + '<p class="obs">Loading the answers…</p>';
    if (j.error) return h + '<p class="obs">' + esc(j.error) + "</p>";
    h += '<p class="obs">' + (j.on ? "The question is on." : "The question is switched off: nobody is being asked.") + " Asked: " + j.asked + ". Answered: " + j.answers.length + ". Skipped: " + j.skipped + ".</p>";
    if (!j.answers.length) return h + '<p class="obs">No answers yet.</p>';
    return h + '<ul class="whylist">' + j.answers.map(function (r) {
      return "<li><p>" + esc(r.text) + '</p><div><span class="obs">' + esc(r.email) + " · " + esc(String(r.at).slice(0, 10)) + '</span> <button type="button" class="refresh" data-why-del="' + esc(r.id) + '">Delete</button></div></li>';
    }).join("") + "</ul>";
  }
  function list(el) {
    if (!el) return;
    css();
    el.innerHTML = listHtml(LIST);
    function load() {
      return api().then(function (j) { LIST = j; }, function (e) { LIST = { error: (e && e.message) || "The answers did not load. Open Users again to retry." }; })
        .then(function () { var now = D.getElementById("tr-why"); if (now) now.innerHTML = listHtml(LIST); });
    }
    el.onclick = function (e) {
      var b = e.target.closest("[data-why-del]"); if (!b) return;
      var q = "Delete this answer for good?";
      (W.OSAP_HOLD ? W.OSAP_HOLD.ask(q, { go: "Delete" }) : Promise.resolve(W.confirm(q))).then(function (yes) {
        if (!yes) return;
        b.disabled = true;
        api({ remove: b.getAttribute("data-why-del") }).then(load, function () { b.disabled = false; b.textContent = "Not deleted. Try again"; });
      });
    };
    load();
  }

  function css() {
    if (CSS) return; CSS = true;
    var s = D.createElement("style");
    s.textContent = "#whyask{position:fixed;z-index:9000;left:50%;transform:translateX(-50%);bottom:max(16px,env(safe-area-inset-bottom));width:min(440px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;box-sizing:border-box;" +
      "background:var(--surface);color:var(--ink);border:1px solid var(--line,rgba(127,127,127,.35));border-radius:8px;padding:14px 16px;box-shadow:0 4px 18px rgba(0,0,0,.25);font-size:14px;line-height:1.45}" +
      "#whyask h2{margin:0 0 2px;font-size:17px;line-height:1.3}#whyask p{margin:0}" +
      "#whyask textarea{font:inherit;font-size:16px;width:100%;box-sizing:border-box;margin:10px 0 0;padding:8px;resize:vertical;min-height:60px}" +
      "#whyask .whymsg{margin-top:6px;font-weight:600}#whyask .whybtns{display:flex;gap:8px;margin:10px 0}" +
      "#whyask button.refresh{font-size:14px;padding:8px 18px;min-height:44px;border-radius:6px}" +
      "#whyask .whynote{font-size:12px;color:var(--muted)}#whyask .whynote a{color:inherit;text-decoration:underline}" +
      ".whylist{list-style:none;margin:6px 0 0;padding:0}.whylist li{border-top:1px solid var(--line,rgba(127,127,127,.35));padding:8px 0}" +
      ".whylist p{margin:0 0 4px;white-space:pre-wrap;overflow-wrap:anywhere}.whylist div{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}";
    D.head.appendChild(s);
  }

  W.OSAP_WHY = {
    list: list,
    /* the question came up this visit: the review ask waits for another one (assets/osap-reviews.js) */
    asked: function () { return shown; },
    /* tests: the check that runs every 5 s, without the waits */
    check: function () { tick(true); },
  };
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(function (k) { D.addEventListener(k, function () { lastInput = Date.now(); }, { capture: true, passive: true }); });
  function start() {
    var t = T(); if (!t || !t.ready) return;
    t.ready.then(function () {
      if (!t.on() || !t.signedIn() || t.owner()) return; /* GitHub Pages, signed out, or the owner: nobody to ask */
      setTimeout(function () {
        api().then(function (j) { if (j.ask) { ASK = j.ask; timer = setInterval(tick, 5e3); } }, function () { /* asked on a later visit */ });
      }, 12e3); /* after the first screen has loaded */
    });
  }
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", start); else start();
})();
