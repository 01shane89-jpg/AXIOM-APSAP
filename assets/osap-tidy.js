/* AXIOM OSAP: a tidier screen (owner 2026-09-29: "remove any redundancy").
   - One place to choose what to see: the Overlays panel (Tools column). The tab menu at the top (phone) and the tab row
     (desktop) are gone from sight; they stay in the page because the rest of the app presses them. The header title names
     the open view (a plain label since 2026-12-21; the Data sets button opens Data sets).
   - One country picker on every screen size: the phone's grouped menu replaces the desktop's rows of region buttons, and
     "Add a country to this map" is its last entry. The activity-dot explanation moves into the picker's tooltip.
   - Reports is one menu listing every report OSAP makes (assets/osap-reports.js), in place of a row of buttons. Settings is a
     gear holding device preferences only (see below). On a phone there is no More/Less (owner 2026-09-29 12:04Z): the
     period chip and the gear sit beside the country picker, and Reports is a map tool.
   - One data freshness badge: the flood line under the header is gone on every view (the Flood panel keeps its own
     time, Live/Snapshot badge and Refresh now), and the list's own "Data ... / Refresh now" moves into the badge's panel.
   - On a phone the map credits fold to a small "i" (tap to read them).
   Nothing here changes a record, a filter or what the map draws. */
(function () {
  "use strict";
  var W = window, D = document, root = D.documentElement;
  var hdr = D.querySelector("header"); if (!hdr) return;
  root.classList.add("tidy");
  function q(s) { return D.querySelector(s); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function phone() { return root.classList.contains("phone"); }
  function press(sel) { var b = q(sel); if (b) { b.click(); return true; } return false; }

  /* ---------- the view's name ---------- */
  /* The header title is a plain label naming the open view (owner 2026-12-21: it was also a tap target with a caret that
     opened Data sets, the same panel the Data sets toolbar button opens; one door is enough). The view's source line
     folds into the title's tooltip, so the header stays one row on a desktop. */
  var title = q("#hdr-title");
  if (title) {
    var src = q("#hdr-src");
    var tip = function () { var t = src ? src.textContent.trim() : ""; if (t) title.title = "Sources: " + t; else title.removeAttribute("title"); };
    tip(); if (src && W.MutationObserver) new MutationObserver(tip).observe(src, { childList: true, characterData: true, subtree: true });
  }

  /* ---------- one country picker ---------- */
  var cs = q("#ph-country"), xa = q("#xa-bar");
  function xaOpen(on) {
    if (!xa) return;
    xa.classList.toggle("xa-open", on);
    if (on) { var s = xa.querySelector("#xa-add"); if (s) { s.focus(); try { if (s.showPicker) s.showPicker(); } catch (e) {} } }
  }
  if (cs) {
    var key = q("#country-seg .actkey"); if (key) cs.title = key.textContent.trim();
    if (xa) {
      var g = D.createElement("optgroup"); g.label = "Compare"; g.className = "tdxa";
      var o = D.createElement("option"); o.value = "@xa"; o.textContent = "+ Add a country to this map…"; g.appendChild(o); cs.appendChild(g);
      var last = cs.value;
      cs.addEventListener("focus", function () { last = cs.value; });
      cs.addEventListener("change", function (e) {
        if (cs.value !== "@xa") { last = cs.value; return; }
        e.stopImmediatePropagation(); cs.value = last; xaOpen(true);
      }, true);
      xa.addEventListener("change", function () { setTimeout(function () { xaOpen(false); }, 0); });
      D.addEventListener("pointerdown", function (e) { if (xa.classList.contains("xa-open") && !xa.contains(e.target) && e.target !== cs) xaOpen(false); }, true);
    }
  }

  /* ---------- Reports, Period and Settings ----------
     Settings (the gear) holds only preferences for this device, the same on every screen: map colours, grid format, distance
     units, Use my location, and Credits (owner 2026-09-30: "be more deliberate on what needs to go in the settings button").
     The period is a filter, not a setting: on a phone it is a small chip beside the gear that always names the period in
     force. Reports are actions: a Reports button in the header on a wider screen, a Reports tool in the map toolbar on a phone. */
  var pop = D.createElement("div"); pop.id = "tidy-pop"; pop.hidden = true; pop.setAttribute("role", "menu"); D.body.appendChild(pop);
  var theme = q("#theme-seg");
  function mk(id, label, t, kind) {
    var b = D.createElement("button"); b.type = "button"; b.id = id; b.className = "refresh tidybtn"; b.textContent = label; b.title = t;
    b.setAttribute("data-tidy", kind); b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false"); return b;
  }
  var rep = mk("tidy-rep", "Reports", "Every report OSAP makes: country, weather, timeline, area, route and more", "rep");
  var set = mk("tidy-set", "", "Settings: map colors, grid format, units, my location, offline maps, moving to another device, the user guide and credits", "set");
  var perChip = mk("tidy-per", "", "Reporting period", "per");
  set.setAttribute("aria-label", "Settings");
  set.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  set.classList.add("tidygear");
  var anchor = q("#credits-btn") || q("#hdr-src");
  if (anchor) { anchor.parentNode.insertBefore(rep, anchor); anchor.parentNode.insertBefore(set, anchor); } else { hdr.appendChild(rep); hdr.appendChild(set); }
  /* phone: Reports as a map tool, just above Layout (which a phone does not show) */
  var repTool = D.createElement("button"); repTool.type = "button"; repTool.id = "tidy-reptool"; repTool.setAttribute("data-tidy", "rep");
  repTool.title = "Every report OSAP makes: country, weather, timeline, area, route and more"; repTool.setAttribute("aria-label", "Reports"); repTool.setAttribute("aria-haspopup", "menu"); repTool.setAttribute("aria-expanded", "false");
  repTool.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h6"/></svg><span class="atk-l">Reports</span>';
  function toolPlace() {
    var list = q("#atk-tools .atk-list"); if (!list || repTool.parentNode === list) return;
    list.insertBefore(repTool, list.querySelector('[data-atk="layout"]') || null);
  }
  toolPlace();
  /* who is signed in and the plan, beside the gear (owner 2026-12-07: "i need the top bar to say the user signed in and what plan
     they are on"). A tap opens Plan and sign-in, where the upgrade is; signed out it reads Sign in. Only where there are plans
     (the Netlify site, assets/osap-tier.js); the same chip is at the top of Today (assets/osap-today.js). */
  var acct = D.createElement("button"); acct.type = "button"; acct.id = "tidy-acct"; acct.hidden = true;
  set.parentNode.insertBefore(acct, set.nextSibling);
  function acctDraw() {
    var T = W.OSAP_TIER, a = T && T.on && T.on() && T.account ? T.account() : null;
    if (!a) { acct.hidden = true; return; }
    acct.hidden = false;
    if (!a.signedIn) { acct.className = "tdacct out"; acct.innerHTML = '<span class="tdau">Sign in</span>'; acct.title = "Sign in or create an account"; acct.setAttribute("aria-label", "Sign in"); return; }
    acct.className = "tdacct" + (a.top ? "" : " canup");
    acct.innerHTML = '<span class="tdau">' + esc(a.user) + '</span><span class="tdat">' + esc(a.tierName) + "</span>" + (a.top ? "" : '<span class="tdup">Upgrade</span>');
    acct.title = "Signed in as " + a.email + ". " + a.tierName + " plan. " + (a.top ? "Tap for your plan and account" : "Tap to see the plans and upgrade");
    acct.setAttribute("aria-label", "Signed in as " + a.user + ", " + a.tierName + " plan" + (a.top ? "" : ". Upgrade"));
  }
  acct.addEventListener("click", function () { if (W.OSAP_TIER) W.OSAP_TIER.open(); });
  W.addEventListener("osap-plan", acctDraw); acctDraw();
  /* phone: the period chip and the gear sit beside the country picker (the gear goes back beside Reports on a wider screen) */
  var setHome = D.createComment("tidy-set"); set.parentNode.insertBefore(setHome, set);
  var per = q("#period-seg"), perHome = D.createComment("period-seg"); if (per) per.parentNode.insertBefore(perHome, per);
  function place() {
    var nav = q("#phone-nav"), more = q("#ph-more");
    if (phone() && nav) { if (set.parentNode !== nav) nav.insertBefore(set, more || null); if (per && perChip.parentNode !== nav) nav.insertBefore(perChip, set); if (acct.nextSibling !== set) nav.insertBefore(acct, set); }
    else if (set.parentNode !== setHome.parentNode) setHome.parentNode.insertBefore(set, setHome.nextSibling);
    if (!(phone() && nav) && acct.previousSibling !== set) set.parentNode.insertBefore(acct, set.nextSibling);
    toolPlace();
  }
  function perBack() { if (per && per.parentNode !== perHome.parentNode) perHome.parentNode.insertBefore(per, perHome.nextSibling); }
  function perLabel() {
    var b = per && per.querySelector("button[aria-pressed=true]");
    perChip.textContent = b ? b.textContent.trim() : "Period";
    perChip.title = "Reporting period: " + (per && per.title ? per.title.replace(/^Showing /, "") : "tap to change");
    perChip.setAttribute("aria-label", "Reporting period, " + perChip.textContent);
  }
  place(); perLabel();
  if (per && W.MutationObserver) new MutationObserver(perLabel).observe(per, { attributes: true, subtree: true });
  W.addEventListener("resize", place);
  if (root.classList.contains("hdr-open")) press("#ph-more");

  /* the Settings panel, drawn fresh each time it opens so it shows what is set now */
  function seg(k, label, opts, cur) {
    return '<div class="tplbl">' + esc(label) + '</div><div class="tpseg" role="group" aria-label="' + esc(label) + '">' + opts.map(function (o) {
      return '<button type="button" data-tset="' + k + ":" + o[0] + '" aria-pressed="' + (o[0] === cur) + '">' + esc(o[1]) + "</button>";
    }).join("") + "</div>";
  }
  function setPanel() {
    var A = W.OSAP_ATAK, M = W.OSAP_MEASURE, LOC = W.OSAP_LOC;
    var box = D.createElement("div"); box.className = "tpset";
    /* four headed groups (2026-11-01, thread "Make hidden features easier to find"): the list was 20 items with no headings */
    var hd = function (t) { return '<div class="tphd" role="presentation">' + esc(t) + "</div>"; };
    var h = hd("Display") + '<div class="tplbl">Map colors</div><div class="tptheme"></div>';
    if (A && A.posFmt) h += seg("fmt", "Grid format", [["mgrs", "MGRS"], ["dd", "Lat/long"], ["dms", "DMS"]], A.posFmt());
    if (M && M.prefs) h += seg("unit", "Distance units", [["km", "km"], ["mi", "miles"], ["nm", "nautical mi"]], M.prefs().unit);
    if (LOC || W.OSAP_PROTECT) h += hd("Location and privacy");
    if (LOC) h += '<label class="tpchk"><input type="checkbox" data-tset="loc"' + (LOC.on() ? " checked" : "") + '> Use my location<span>Kept on this device only</span></label>';
    /* protected mode: the page contacts no outside service itself; maps, weather and search go through OSAP (assets/osap-protect.js) */
    if (W.OSAP_PROTECT) h += '<label class="tpchk"><input type="checkbox" data-tset="protect"' + (W.OSAP_PROTECT.on() ? " checked" : "") + '> Protected mode<span>' +
      "Outside services never see this device: maps, weather and search go through OSAP. Cameras, sync, push alerts and AI download stop (push has to be set up again after). Reloads OSAP</span></label>";
    /* what is protected by default, what Protected mode adds, what OSAP keeps and what it cannot hide (assets/osap-safety.js) */
    if (W.OSAP_SAFETY && W.OSAP_SAFETY.identity) h += '<button type="button" role="menuitem" data-tp="@identity">How OSAP protects your identity</button>';
    /* saving maps and data on this device for use with no signal (assets/osap-offline.js) */
    if (W.OSAP_OFFLINE || W.OSAP_MOVE || W.OSAP_VAULT || W.OSAP_SYNC || W.OSAP_AI) h += hd("Data and devices");
    if (W.OSAP_OFFLINE) h += '<button type="button" role="menuitem" data-tp="@off">Offline maps and data</button>';
    /* carrying saved data to another device in a passphrase-locked file, no account (assets/osap-move.js) */
    if (W.OSAP_MOVE) h += '<button type="button" role="menuitem" data-tp="@move">Move to another device</button>';
    /* saved work kept encrypted on this device while OSAP is locked (assets/osap-vault.js) */
    if (W.OSAP_VAULT) h += '<button type="button" role="menuitem" data-tp="@vault">Lock my saved work</button>';
    /* keeping saved data the same on the analyst's own devices, encrypted, no account (assets/osap-sync.js) */
    if (W.OSAP_SYNC) h += '<button type="button" role="menuitem" data-tp="@sync">Sync my devices</button>';
    /* the AI model the AI summaries use where the browser has none of its own (assets/osap-ai.js) */
    if (W.OSAP_AI) h += '<button type="button" role="menuitem" data-tp="@ai">On-device AI</button>';
    /* pinned countries, role and the first-run setup again (assets/osap-mycountries.js) */
    h += hd("Setup, help and safety");
    if (W.OSAP_MYCC) h += '<button type="button" role="menuitem" data-tp="@mycc">My countries and setup</button>';
    /* installing OSAP as an app on this device, hidden once it is (assets/osap-install.js) */
    if (W.OSAP_INSTALL && !W.OSAP_INSTALL.installed()) h += '<button type="button" role="menuitem" data-tp="@install">Install OSAP as an app</button>';
    /* the user guide, offline and printable (assets/osap-guide.js) */
    if (W.OSAP_GUIDE) h += '<button type="button" role="menuitem" data-tp="@guide">User guide</button>';
    /* tips that suggest a tool now and then, and the tour of the toolbar (assets/osap-tips.js) */
    if (W.OSAP_TIPS) h += '<label class="tpchk"><input type="checkbox" data-tset="tips"' + (W.OSAP_TIPS.on() ? " checked" : "") + '> Show tips<span>Suggests a tool now and then</span></label>' +
      tourItem();
    /* areas hidden from everyone but the owner, unlocked with Face ID (assets/osap-lock.js); listed only while an area is hidden
       (none since 18 Oct 2026; owner 2026-12-23: "we dont need this do we?") */
    if (W.OSAP_LOCK && W.OSAP_LOCK.list().length) h += '<button type="button" role="menuitem" data-tp="@lock">Hidden areas</button>';
    /* the paywall's plans and sign-in, only on the Netlify site (assets/osap-tier.js) */
    if (W.OSAP_TIER && W.OSAP_TIER.on()) {
      /* who is signed in and the plan, so the way to upgrade is plain here too (owner 2026-12-06) */
      var ac = W.OSAP_TIER.account ? W.OSAP_TIER.account() : null;
      h += '<button type="button" role="menuitem" data-tp="@plan">Plan and sign-in' + (ac && ac.signedIn ? "<span>" + esc(ac.user) + " · " + esc(ac.tierName) + " plan" +
        (ac.top ? "" : ". Upgrade") + "</span>" : "") + "</button>";
    }
    /* the accounts that use OSAP, for the owner's account only (assets/osap-tier.js) */
    if (W.OSAP_TIER && W.OSAP_TIER.owner && W.OSAP_TIER.owner()) h += '<button type="button" role="menuitem" data-tp="@users">Users</button>';
    /* helping a user with their account, for the owner and support staff (assets/osap-tier.js, netlify/functions/osap-admin.mjs) */
    if (W.OSAP_TIER && W.OSAP_TIER.staff && W.OSAP_TIER.staff()) h += '<button type="button" role="menuitem" data-tp="@support">Support</button>';
    /* a note to the private QA log, for staff testers (assets/osap-tier.js qaNote, netlify/functions/osap-qa.mjs) */
    if (W.OSAP_TIER && W.OSAP_TIER.qa && W.OSAP_TIER.qa()) h += '<button type="button" role="menuitem" data-tp="@qa">QA note</button>';
    /* reviews of OSAP: read them, leave one (assets/osap-reviews.js, Netlify site only) */
    if (W.OSAP_REVIEWS && W.OSAP_REVIEWS.on()) h += '<button type="button" role="menuitem" data-tp="@reviews">Reviews</button>';
    /* a commissioned Claim Trail Report: the buyer's questions, reviewed before any invoice (assets/osap-commission.js) */
    if (W.OSAP_COMMISSION && W.OSAP_COMMISSION.on()) h += '<button type="button" role="menuitem" data-tp="@commission">Commission a report</button>';
    /* our newsletter on Substack, a plain link that opens in a new tab (owner 2026-12-31; also on Today, assets/osap-today.js) */
    h += '<a role="menuitem" data-tp="@newsletter" href="https://claimtrail.substack.com/?utm_source=osap" target="_blank" rel="noopener noreferrer">Claim Trail newsletter<span>Free, on Substack. Opens in a new tab</span></a>';
    /* how to stay hidden while using OSAP, and where OSAP's server sees this device connecting from (assets/osap-safety.js) */
    if (W.OSAP_SAFETY) h += '<button type="button" role="menuitem" data-tp="@safe">Staying hidden online</button>';
    h += '<button type="button" role="menuitem" data-tp="#credits-btn">Credits and data sources</button>';
    /* panic wipe: erases everything OSAP keeps on this device, after one confirm (assets/osap-wipe.js) */
    if (W.OSAP_WIPE) h += '<button type="button" role="menuitem" data-tp="@wipe" class="tpwipe">Erase this device</button>';
    box.innerHTML = h;
    if (theme) box.querySelector(".tptheme").appendChild(theme);
    return box;
  }
  /* Take the tour, with how far the user got: it resumes at the first step not seen (the guide's "Your tour" lists them all) */
  function tourItem() {
    var P = W.OSAP_TIPS.progress ? W.OSAP_TIPS.progress() : null, sub = "";
    if (P && P.seen && P.next) sub = "<span>Seen " + P.seen + " of " + P.total + ". Resumes at " + P.steps[P.next - 1].name.replace(/[&<>"]/g, "") + "</span>";
    else if (P && P.seen) sub = "<span>All " + P.total + " steps seen. Starts again</span>";
    return '<button type="button" role="menuitem" data-tp="@tour">Take the tour' + sub + "</button>";
  }
  var popFor = null;
  function popClose() {
    if (!popFor) return;
    popFor.setAttribute("aria-expanded", "false"); popFor = null; pop.hidden = true; perBack();
  }
  function popOpen(btn) {
    popClose();
    var kind = btn.getAttribute("data-tidy");
    pop.innerHTML = ""; pop.classList.remove("tprep");
    if (kind === "rep" && W.OSAP_REPORTS) { pop.innerHTML = '<div class="tpcols">' + W.OSAP_REPORTS.menuHtml() + "</div>"; pop.classList.add("tprep"); }
    else if (kind === "rep") {
      var items = [["#brief-btn", "Country brief", "One page to print or save as PDF"], ["#report-btn", "Country report", "PMESII summary and threat assessment (AI draft)"], ["#tlrep-btn", "Timeline report", "The timeline as it is filtered now"]];
      pop.innerHTML = items.filter(function (it) { var b = q(it[0]); return b && !b.hidden; }).map(function (it) {
        return '<button type="button" role="menuitem" data-tp="' + it[0] + '"><b>' + esc(it[1]) + "</b><span>" + esc(it[2]) + "</span></button>";
      }).join("") || '<p class="tpnone">No reports for this view.</p>';
    } else if (kind === "per") {
      var pl = D.createElement("div"); pl.className = "tplbl"; pl.textContent = "Reporting period"; pop.appendChild(pl);
      if (per) pop.appendChild(per);
    } else pop.appendChild(setPanel());
    pop.style.maxHeight = "";
    pop.hidden = false; popFor = btn; btn.setAttribute("aria-expanded", "true");
    var r = btn.getBoundingClientRect(), w = pop.offsetWidth, ph = pop.offsetHeight;
    if (btn === repTool) {
      /* beside the toolbar, not over it */
      pop.style.top = Math.round(Math.max(8, Math.min(r.top, W.innerHeight - ph - 8))) + "px";
      pop.style.left = Math.round(Math.max(8, r.left - w - 6)) + "px";
    } else {
      pop.style.top = Math.round(r.bottom + 4) + "px";
      pop.style.left = Math.round(Math.max(8, Math.min(r.left, W.innerWidth - w - 8))) + "px";
      /* a long menu (Reports) scrolls inside the space below the button */
      /* iPhone Safari: innerHeight runs under the bottom bar, the visual viewport does not */
      var vh = Math.min(W.innerHeight, (W.visualViewport && W.visualViewport.height) || W.innerHeight);
      if (r.bottom + 4 + ph > vh - 8) pop.style.maxHeight = Math.max(160, Math.round(vh - r.bottom - 12)) + "px";
    }
    /* parts of the panel (the theme buttons, Plan and sign-in) can grow it after it was placed: keep it on the screen,
       scrolling inside when it is taller than the space below the button */
    (W.requestAnimationFrame || setTimeout)(function () {
      if (pop.hidden) return;
      var pr = pop.getBoundingClientRect(), vh2 = Math.min(W.innerHeight, (W.visualViewport && W.visualViewport.height) || W.innerHeight);
      if (pr.right > W.innerWidth - 8) pop.style.left = Math.round(Math.max(8, W.innerWidth - pr.width - 8)) + "px";
      if (pr.bottom > vh2 - 8) pop.style.maxHeight = Math.max(160, Math.round(vh2 - pr.top - 8)) + "px";
    });
  }
  [rep, set, perChip, repTool].forEach(function (b) { b.addEventListener("click", function (e) { e.stopPropagation(); if (popFor === b) popClose(); else popOpen(b); }); });
  pop.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-tset]");
    if (t && t.tagName === "BUTTON") {
      var kv = t.getAttribute("data-tset").split(":");
      if (kv[0] === "fmt") {
        if (W.OSAP_ATAK && W.OSAP_ATAK.posFmt) W.OSAP_ATAK.posFmt(kv[1]);
        if (W.OSAP_MEASURE && W.OSAP_MEASURE.prefs) W.OSAP_MEASURE.prefs({ fmt: kv[1] === "dd" ? "dec" : kv[1] });
      } else if (kv[0] === "unit" && W.OSAP_MEASURE && W.OSAP_MEASURE.prefs) W.OSAP_MEASURE.prefs({ unit: kv[1] });
      Array.prototype.forEach.call(t.parentNode.children, function (x) { x.setAttribute("aria-pressed", String(x === t)); });
      return;
    }
    var b = e.target.closest && e.target.closest("[data-tp]"); if (!b) return;
    var sel = b.getAttribute("data-tp"); popClose();
    if (sel.indexOf("@rep:") === 0) { if (W.OSAP_REPORTS) W.OSAP_REPORTS.run(sel.slice(5)); }
    else if (sel === "@off") { if (W.OSAP_OFFLINE) W.OSAP_OFFLINE.open(); }
    else if (sel === "@move") { if (W.OSAP_MOVE) W.OSAP_MOVE.open(); }
    else if (sel === "@vault") { if (W.OSAP_VAULT) W.OSAP_VAULT.open(); }
    else if (sel === "@safe") { if (W.OSAP_SAFETY) W.OSAP_SAFETY.open(); }
    else if (sel === "@identity") { if (W.OSAP_SAFETY) W.OSAP_SAFETY.identity(); }
    else if (sel === "@wipe") { if (W.OSAP_WIPE) W.OSAP_WIPE.open(); }
    else if (sel === "@sync") { if (W.OSAP_SYNC) W.OSAP_SYNC.open(); }
    else if (sel === "@ai") { if (W.OSAP_AI) W.OSAP_AI.open(); }
    else if (sel === "@mycc") { if (W.OSAP_MYCC) W.OSAP_MYCC.openSetup(); }
    else if (sel === "@install") { if (W.OSAP_INSTALL) W.OSAP_INSTALL.open(); }
    else if (sel === "@guide") { if (W.OSAP_GUIDE) W.OSAP_GUIDE.open(); }
    else if (sel === "@tour") { if (W.OSAP_TIPS) W.OSAP_TIPS.tour("resume"); }
    else if (sel === "@lock") { if (W.OSAP_LOCK) W.OSAP_LOCK.open(); }
    else if (sel === "@plan") { if (W.OSAP_TIER) W.OSAP_TIER.open(); }
    else if (sel === "@reviews") { if (W.OSAP_REVIEWS) W.OSAP_REVIEWS.open(); }
    else if (sel === "@commission") { if (W.OSAP_COMMISSION) W.OSAP_COMMISSION.open(); }
    else if (sel === "@users") { if (W.OSAP_TIER && W.OSAP_TIER.users) W.OSAP_TIER.users(); }
    else if (sel === "@support") { if (W.OSAP_TIER && W.OSAP_TIER.support) W.OSAP_TIER.support(); }
    else if (sel === "@qa") { if (W.OSAP_TIER && W.OSAP_TIER.qaNote) W.OSAP_TIER.qaNote(); }
    else if (sel === "@newsletter") return;   /* a link: the browser opens it */
    else press(sel);
  });
  pop.addEventListener("change", function (e) {
    var c = e.target;
    if (c.getAttribute("data-tset") === "protect" && W.OSAP_PROTECT) { W.OSAP_PROTECT.set(c.checked); return; }
    if (c.getAttribute("data-tset") === "tips" && W.OSAP_TIPS) { W.OSAP_TIPS.set(c.checked); return; }
    if (c.getAttribute("data-tset") !== "loc" || !W.OSAP_LOC) return;
    if (c.checked) { popClose(); W.OSAP_LOC.use(); } else W.OSAP_LOC.off();
  });
  /* picking a period closes its menu so the map shows the new set of points (Custom stays open for its dates) */
  if (per) per.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button[data-p]");
    if (b && per.parentNode === pop && b.getAttribute("data-p") !== "custom") setTimeout(popClose, 0);
  });
  D.addEventListener("pointerdown", function (e) { if (popFor && !pop.contains(e.target) && !popFor.contains(e.target)) popClose(); }, true);
  D.addEventListener("keydown", function (e) { if (e.key === "Escape" && popFor) { var b = popFor; popClose(); e.preventDefault(); if (b.isConnected) b.focus(); } });
  /* Settings from another screen (the gear on Today, assets/osap-today.js): the same panel, placed under that screen's button */
  W.OSAP_TIDY = { settings: function (btn) { if (!btn) return; btn.setAttribute("data-tidy", "set"); if (popFor === btn) popClose(); else popOpen(btn); }, isOpen: function () { return !!popFor; } };
  W.addEventListener("resize", function () { if (popFor && popFor.getBoundingClientRect().width === 0) popClose(); });

  /* ---------- one freshness badge: the list's own read time and Refresh now live in its panel ---------- */
  function asof() { var a = q("#rv-asof"); return a ? a.textContent.trim() : ""; }
  function addRefresh(panel) {
    if (!panel || panel.querySelector(".tpref") || !q("#rv-refresh")) return;
    var d = D.createElement("div"); d.className = "tpref";
    d.innerHTML = '<button type="button" class="refresh">Refresh now</button><span class="obs"></span>';
    d.lastChild.textContent = asof() ? "Reports: " + asof() : "";
    d.firstChild.addEventListener("click", function (e) {
      e.stopPropagation(); var b = e.currentTarget; b.disabled = true; b.textContent = "Refreshing…";
      press("#rv-refresh");
      setTimeout(function () { b.disabled = false; b.textContent = "Refresh now"; d.lastChild.textContent = asof() ? "Reports: " + asof() : ""; if (W.OSAP_HEALTH_UI) W.OSAP_HEALTH_UI.reload(); }, 6000);
    });
    panel.insertBefore(d, panel.firstChild.nextSibling);
    /* each feed and when it was read: a status list, folded by default, kept here beside Refresh now (the Reports panel's own
       copy has its toggle hidden in this layout, so it never opens there) */
    if (W.OSAP_FEEDS && W.OSAP_FEEDS.html) {
      var f = D.createElement("details"); f.className = "tpfeeds"; f.open = feedsOpen;
      f.innerHTML = "<summary>Each feed and when it was read</summary><div></div>";
      var fill = function () { if (f.open) { try { f.lastChild.innerHTML = W.OSAP_FEEDS.html(); } catch (e) { f.lastChild.textContent = "Feed list not available."; } } };
      f.addEventListener("toggle", function () { feedsOpen = f.open; fill(); });
      fill();
      d.parentNode.insertBefore(f, d.nextSibling);
    }
  }
  var feedsOpen = false;
  /* the health panel opens from either badge and redraws itself: put the row back each time */
  D.addEventListener("click", function (e) {
    if (!(e.target.closest && e.target.closest(".ohb"))) return;
    setTimeout(function () {
      var p = q(".ohp"); if (!p) return;
      addRefresh(p);
      if (!p.__tidy && W.MutationObserver) { p.__tidy = 1; new MutationObserver(function () { addRefresh(p); }).observe(p, { childList: true }); }
    }, 0);
  });

  /* the flood line under the header is gone: the Flood panel names its gauge time beside its own Refresh now */
  var fa = q("#hdr-asof"), fm = q("#refresh-msg");
  if (fa && fm) {
    var fl = D.createElement("p"); fl.className = "obs"; fl.id = "tidy-flasof"; fl.style.margin = "8px 0 0";
    fm.parentNode.insertBefore(fl, fm);
    var fput = function () { var t = fa.textContent.trim(); fl.textContent = t && t !== "\u2014" ? "Gauge data as of " + t : ""; };
    fput(); if (W.MutationObserver) new MutationObserver(fput).observe(fa, { childList: true, characterData: true, subtree: true });
  }

  /* ---------- phone: the map credits fold to an "i" ---------- */
  function attr() {
    var a = q("#map .leaflet-control-attribution"); if (!a || a.__tidy) return; a.__tidy = 1;
    a.setAttribute("title", "Map credits");
    a.addEventListener("click", function (e) {
      if (!phone() || a.classList.contains("open")) return;
      e.preventDefault(); e.stopPropagation(); a.classList.add("open");
    }, true);
    D.addEventListener("pointerdown", function (e) { if (a.classList.contains("open") && !a.contains(e.target)) a.classList.remove("open"); }, true);
  }
  attr();

  var st = D.createElement("style");
  st.textContent =
    /* the tab pickers stay in the page (the app presses them) but are not shown */
    "html.tidy #view-seg,html.tidy #ph-view,html.tidy #hdr-src,html.tidy #country-seg,html.tidy #credits-btn,html.tidy #brief-btn,html.tidy #report-btn,html.tidy #tlrep-btn{display:none!important}" +
    /* the data sets note (top of the list sheet): thumb-sized buttons */
    "html.phone.tidy .dshint button{min-height:40px}html.phone.tidy .dshint .dsx{min-width:40px}" +
    /* no flood line under the header; the list header loses its own read time and refresh */
    "html.tidy #hdr-live{display:none!important}html.tidy .rvhead .rvfresh{display:none!important}" +
    /* one country picker on the desktop too */
    /* it starts small (9em) so it and the Pin sit on the header's one row on a laptop, then grows into the space left over.
       The header's widths depend on the font each computer falls back to (14em fitted 1280 px with Inter but not on the CI
       runner's font), so the start size leaves room to spare */
    "html.tidy:not(.phone) #phone-nav{display:flex;order:9;flex:1 1 9em;max-width:24em;min-width:0;gap:6px}html.tidy:not(.phone) #phone-nav #ph-more{display:none}" +
    "html.tidy:not(.phone) #ph-country{font:inherit;font-size:14px;font-weight:600;min-height:34px;width:100%;min-width:8em;max-width:24em;padding:3px 8px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink)}" +
    "html.tidy header .xabar:not(.xa-open) select{display:none!important}html.tidy header .xabar.xaempty:not(.xa-open){display:none!important}" +
    "html.tidy header .xabar.xa-open{display:flex!important}html.tidy header .xabar.xa-open select{display:inline-block!important}" +
    "html.tidy:not(.phone) header .xabar{flex:0 1 auto}" +
    /* under 1600 px the Light/Gray/Dark buttons pushed the country picker and Pin onto a second header row (about 40 px less
       map on every laptop); they are in Settings > Display too, so the header copy shows only on wide screens */
    "@media (max-width:1599px){html.tidy:not(.phone) header>#theme-seg{display:none}}" +
    /* Reports and Settings */
    "html.phone.tidy #ph-more,html.phone.tidy #tidy-rep{display:none!important}html:not(.phone) #tidy-per,html:not(.phone) #tidy-reptool{display:none!important}" +
    "html.phone.tidy #phone-nav #tidy-per{flex:0 0 auto;min-height:40px;min-width:48px;padding:4px 8px;font:inherit;font-size:14px;font-weight:600;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);white-space:nowrap}" +
    "html.phone.tidy #phone-nav #tidy-per[aria-expanded=true]{background:var(--ink);color:var(--surface)}" +
    "#tidy-pop .tpseg{display:flex;margin:0 10px 4px;border:1px solid var(--line);border-radius:6px;overflow:hidden}#tidy-pop .tpseg button{flex:1 1 0;font:inherit;font-size:13px;min-height:36px;padding:4px 6px;border:0;border-right:1px solid var(--line);background:none;color:var(--ink);cursor:pointer}#tidy-pop .tpseg button:last-child{border-right:0}#tidy-pop .tpseg button[aria-pressed=true]{background:var(--accent,#1f5c8a);color:var(--on-accent,#fff)}" +
    "#tidy-pop .tptheme{margin:0 0 4px}#tidy-pop .tpchk{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin:6px 10px 2px;font-size:14px;min-height:36px;cursor:pointer}#tidy-pop .tpchk input{width:18px;height:18px;margin:0}#tidy-pop .tpchk span{flex:1 1 100%;font-size:12px;color:var(--muted);padding-left:26px}" +
    ".tidygear{display:inline-flex;align-items:center;justify-content:center;padding:4px 8px;min-width:36px}.tidygear svg{display:block}" +
    "html.phone.tidy #phone-nav .tidygear{flex:0 0 auto;min-width:44px;min-height:40px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink)}" +
    "html.phone.tidy #phone-nav .tidygear[aria-expanded=true]{background:var(--ink);color:var(--surface)}" +
    /* the account chip: name, plan, and an orange Upgrade below the top plan; on a phone it sits at the end of the title row,
       name and plan only, the plan orange when there is one to upgrade to */
    "#tidy-acct{font:inherit;font-size:13px;cursor:pointer;border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:6px;min-height:36px;padding:3px 8px;display:inline-flex;align-items:center;gap:6px;flex:0 1 auto;min-width:0;max-width:240px;box-sizing:border-box;white-space:nowrap}#tidy-acct[hidden]{display:none!important}" +
    "#tidy-acct:hover,#tidy-acct:focus-visible{border-color:var(--accent)}#tidy-acct .tdau{font-weight:600;min-width:0;max-width:12ch;overflow:hidden;text-overflow:ellipsis}#tidy-acct.out .tdau{max-width:none}" +
    "#tidy-acct .tdat{flex:none;font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:9px;padding:0 6px;line-height:17px}#tidy-acct .tdup{flex:none;font-size:11px;font-weight:700;border-radius:9px;padding:0 7px;line-height:19px;background:#c2410c;color:#fff}" +
    /* narrower laptops and phones: the Upgrade pill folds into an orange plan pill so the header stays one row (with a wide fallback
       font too); on a phone the chip sits in the picker row before the gear, as the title row has no room */
    "@media (max-width:1439px){#tidy-acct .tdup{display:none}#tidy-acct.canup .tdat{background:#c2410c;border-color:#c2410c;color:#fff;font-weight:700}#tidy-acct .tdau{max-width:8ch}html.tidy:not(.phone) header>#period-seg .plbl{display:none}html.tidy:not(.phone) header>#period-seg button{padding:3px 6px}}" +
    "html.phone.tidy #phone-nav #tidy-acct{flex:0 1 auto;min-height:40px;max-width:34vw;padding:3px 6px;border-radius:8px}html.phone.tidy #tidy-acct .tdup{display:none}html.phone.tidy #tidy-acct.canup .tdat{background:#c2410c;border-color:#c2410c;color:#fff;font-weight:700}" +
    "#tidy-pop #period-seg{display:flex!important;flex-wrap:wrap;gap:4px;margin:0 10px 6px}#tidy-pop #period-seg .plbl{display:none}" +
    /* border-box, so the panel is never wider than the screen; it scrolls inside its max-height (Settings on a phone is taller than the space below the button) */
    "#tidy-pop{position:fixed;z-index:4000;min-width:220px;max-width:calc(100vw - 16px);box-sizing:border-box;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.28);padding:6px;display:flex;flex-direction:column;gap:2px}#tidy-pop>*{flex-shrink:0}#tidy-pop[hidden]{display:none}" +
    /* over Today (z-index 5000) when opened from its gear; the screens Settings opens sit higher still (6000 and up) */
    "html.td-on #tidy-pop{z-index:5100}" +
    /* the Settings panel keeps a readable width: its long notes (Protected mode) stretched it across most of a wide screen */
    "#tidy-pop .tpset{max-width:380px}" +
    "#tidy-pop [data-tp]{display:flex;flex-direction:column;align-items:flex-start;gap:1px;text-align:left;font:inherit;font-size:14px;background:none;border:0;border-radius:6px;padding:8px 10px;color:var(--ink);cursor:pointer;min-height:40px}#tidy-pop a[data-tp]{text-decoration:none}" +
    "#tidy-pop [data-tp]:hover,#tidy-pop [data-tp]:focus-visible{background:var(--accent-soft,rgba(0,0,0,.06))}#tidy-pop [data-tp] span{font-size:12px;color:var(--muted)}" +
    "#tidy-pop .tplbl{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:4px 10px 4px}#tidy-pop .tpset{display:flex;flex-direction:column;gap:6px}#tidy-pop #theme-seg{display:flex!important;margin:0 10px 4px}#tidy-pop{min-width:250px}" +
    "#tidy-pop .tpplan{font:700 11px/1.5 inherit;font-style:normal;border:1px solid var(--line,#ccc);border-radius:8px;padding:0 6px;margin-left:4px;color:var(--muted)}#tidy-pop.tprep{box-sizing:border-box;max-height:calc(100vh - 16px);overflow:auto;display:block}#tidy-pop .tprg{break-inside:avoid;padding-bottom:4px}#tidy-pop .tprg [data-tp],#tidy-pop .tprg .tpoff{width:100%;box-sizing:border-box}" +
    "#tidy-pop .tpoff{display:flex;flex-direction:column;align-items:flex-start;gap:1px;text-align:left;font-size:14px;padding:8px 10px;min-height:40px;border-radius:6px;color:var(--muted)}#tidy-pop .tpoff b{font-weight:600}#tidy-pop .tpoff span{font-size:12px;font-style:italic}" +
    /* a report with several versions: its name and line, then one small button per version */
    "#tidy-pop .tprow{display:flex;flex-direction:column;align-items:flex-start;gap:1px;padding:8px 10px;font-size:14px}#tidy-pop .tprow>b{font-weight:600}#tidy-pop .tprow>span{font-size:12px;color:var(--muted)}#tidy-pop .tpvs{display:flex;flex-wrap:wrap;gap:6px;margin-top:5px}" +
    "#tidy-pop .tprg .tpvs [data-tp]{width:auto;display:inline-flex;flex-direction:row;align-items:center;min-height:32px;padding:4px 10px;font-size:13px;border:1px solid var(--line,#ccc);border-radius:16px;background:var(--surface,#fff);color:inherit}#tidy-pop .tprg .tpvs .tpvoff{color:var(--muted);border-style:dashed}" +
    "@media (pointer:coarse){#tidy-pop .tprg .tpvs [data-tp]{min-height:44px;border-radius:22px;padding:4px 14px}}" +
    /* the two columns sit on an inner block with no height limit: on the capped panel itself the browser laid the rest of the
       list out as more columns off its right edge, so it could not be scrolled down to (tester's note 2026-12-29) */
    "@media (min-width:760px) and (min-height:500px){#tidy-pop.tprep{width:min(620px,calc(100vw - 16px))}#tidy-pop .tpcols{column-count:2;column-gap:8px}}" +
    "#tidy-pop .tphd{font:700 12px/1.2 system-ui,-apple-system,sans-serif;color:var(--ink);padding:10px 10px 2px;margin-top:4px;border-top:1px solid var(--line)}#tidy-pop .tphd:first-child{border-top:0;margin-top:0;padding-top:4px}" +
    "#tidy-pop .tpnone{margin:6px 10px;font-size:13px;color:var(--muted)}" +
    ".ohp .tpref{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:4px 0 8px}.ohp .tpref .obs{font-size:12px}" +
    ".ohp .tpfeeds{margin:0 0 8px}.ohp .tpfeeds[open]{padding-bottom:6px;border-bottom:1px solid var(--line)}.ohp .tpfeeds summary{cursor:pointer;font-size:12.5px;color:var(--muted)}.ohp .tpfeeds>div{font-size:12px;max-height:40vh;overflow-y:auto;margin-top:4px}" +
    /* phone: map credits as an "i" until tapped */
    "html.phone.tidy #map .leaflet-control-attribution:not(.open){font-size:0!important;width:22px;height:22px;padding:0;border-radius:50%;display:flex;align-items:center;justify-content:center;cursor:pointer;margin:0 0 4px 4px;opacity:.85}" +
    "html.phone.tidy #map .leaflet-control-attribution:not(.open)::before{content:'i';font:italic 700 13px/1 Georgia,serif;color:var(--ink)}" +
    "html.phone.tidy #map .leaflet-control-attribution:not(.open) *{display:none}";
  D.head.appendChild(st);
  W.dispatchEvent(new Event("resize"));
})();
