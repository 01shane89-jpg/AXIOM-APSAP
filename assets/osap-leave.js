/* AXIOM OSAP: a "Leaving OSAP" card before a higher-risk site opens (owner 18 Dec 2026, "How are we protecting users from opening
   dangerous web pages like .cn and others?", go on both fixes).
   OSAP links to every outlet it reads, state media of hostile governments included. Opening one shows that site, and through it
   that government, the reader's address and browser. Before any link or window to such a site opens, this card names the site and
   why it is flagged, and offers:
   - Open archived copy (the default): the Internet Archive's Wayback Machine copy, so the site itself never sees the reader. It may
     be older than the live page, or missing, and the Archive says so.
   - Open site anyway: the link as it was, in a new tab with no referrer.
   - Cancel.
   Flagged (one list, said on the card itself; a judgment of who can see the visit, never of the reporting):
   - any site under the country web endings of China (.cn), Russia (.ru, .su, .рф), Iran (.ir), North Korea (.kp), Belarus (.by)
     and Syria (.sy), the governments that most watch and use who visits their sites;
   - state outlets and big platforms of those countries that sit on other endings (HOSTS below), e.g. TASS, RT, CGTN, Press TV.
   The card is a speed bump, not a wall: the reader always decides. It cannot stop "open in new tab" from the browser's own
   right-click menu, and it cannot make a page that is opened safe; that is the browser's job.
   Catches: every click (and middle click) on a link to an outside site, and window.open, so every link OSAP draws is covered.
   window.OSAP_LEAVE {risk(url), archived(url), open(url), ask(url) -> Promise<"archive"|"site"|"cancel">}; module.exports = core
   (tests/leave.test.mjs, tests/leave_smoke.mjs). */
(function (root) {
  "use strict";
  var ADJ = { China: "Chinese", Russia: "Russian", Iran: "Iranian", "North Korea": "North Korean", Belarus: "Belarusian", Syria: "Syrian" };
  var ENDINGS = { cn: "China", ru: "Russia", su: "Russia", "xn--p1ai": "Russia", ir: "Iran", kp: "North Korea", by: "Belarus", sy: "Syria" };
  /* host (and every name under it) -> [country, what it is]. Only names on other endings: .cn, .ru and the rest are caught above */
  var HOSTS = {
    "tass.com": ["Russia", "a Russian state news agency"], "rt.com": ["Russia", "Russian state media"], "sputniknews.com": ["Russia", "Russian state media"],
    "sputnikglobe.com": ["Russia", "Russian state media"], "vk.com": ["Russia", "a Russian platform"], "yandex.com": ["Russia", "a Russian platform"], "2gis.com": ["Russia", "a Russian map service"], "2gis.ae": ["Russia", "a Russian map service"], "2gis.kz": ["Russia", "a Russian map service"],
    "cgtn.com": ["China", "Chinese state media"], "xinhuanet.com": ["China", "a Chinese state news agency"], "chinadailyhk.com": ["China", "Chinese state media"],
    "sixthtone.com": ["China", "Chinese state media"], "cctv.com": ["China", "Chinese state media"], "rthk.hk": ["China", "Hong Kong's government broadcaster"],
    "weibo.com": ["China", "a Chinese platform"], "baidu.com": ["China", "a Chinese platform"], "qq.com": ["China", "a Chinese platform"],
    "sohu.com": ["China", "a Chinese platform"], "163.com": ["China", "a Chinese platform"], "bilibili.com": ["China", "a Chinese platform"],
    "douyin.com": ["China", "a Chinese platform"], "toutiao.com": ["China", "a Chinese platform"], "xiaohongshu.com": ["China", "a Chinese platform"],
    "zhihu.com": ["China", "a Chinese platform"], "ifeng.com": ["China", "a Chinese platform"],
    "presstv.com": ["Iran", "Iranian state media"], "hispantv.com": ["Iran", "Iranian state media"], "tehrantimes.com": ["Iran", "Iranian state media"],
    "mehrnews.com": ["Iran", "an Iranian state news agency"], "tasnimnews.com": ["Iran", "an Iranian state-linked news agency"], "ifpnews.com": ["Iran", "an Iranian state-linked outlet"],
    "uriminzokkiri.com": ["North Korea", "North Korean state media"]
  };

  function hostOf(u) {
    var url; try { url = new URL(String(u)); } catch (e) { return ""; }
    if (!/^https?:$/.test(url.protocol)) return "";
    return url.hostname.toLowerCase().replace(/\.$/, "");
  }
  /** Why a web address is flagged, or null: { host, country, why }. */
  function risk(u) {
    var h = hostOf(u); if (!h) return null;
    var parts = h.split(".");
    for (var i = 0; i < parts.length - 1; i++) {
      var tail = parts.slice(i).join(".");
      if (HOSTS[tail]) return { host: h, country: HOSTS[tail][0], why: HOSTS[tail][1] };
    }
    var end = parts[parts.length - 1];
    if (ENDINGS[end]) return { host: h, country: ENDINGS[end], why: "a " + ADJ[ENDINGS[end]] + " website (a ." + (end === "xn--p1ai" ? "рф" : end) + " address)" };
    return null;
  }
  /** A live map opened at a spot (assets/osap-mapkeys.js): there is no useful archived copy of it, and the site is sent the spot. */
  function liveMap(u) { return /^https:\/\/(yandex\.com\/maps\/|2gis\.(com|ae|kz|ru)\/)\?/.test(String(u)); }
  /** The Wayback Machine address that shows its newest copy of a page (the Archive says when it has none). */
  function archived(u) { return "https://web.archive.org/web/" + String(u); }
  var CORE = { liveMap: liveMap, risk: risk, archived: archived, hostOf: hostOf, ENDINGS: ENDINGS, HOSTS: HOSTS };
  if (typeof module !== "undefined" && module.exports) module.exports = CORE;
  var W = root, D = W.document;
  if (!D || !D.addEventListener) return;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  var CSS = "#leavedlg{position:fixed;inset:0;z-index:100001;background:rgba(10,14,20,.6);display:flex;align-items:center;justify-content:center;padding:16px}" +
    "#leavedlg[hidden]{display:none}#leavedlg .lp{background:#fff;color:#15202b;max-width:460px;width:100%;max-height:calc(100vh - 32px);overflow:auto;border-radius:10px;padding:16px 18px;box-shadow:0 10px 40px rgba(0,0,0,.35);font:14px/1.45 'IBM Plex Sans',system-ui,sans-serif}" +
    "#leavedlg h2{margin:0 0 8px;font-size:18px}#leavedlg p{margin:0 0 8px}#leavedlg .lh{word-break:break-all;font-weight:600}" +
    "#leavedlg .lw{border-left:3px solid #c92a2a;padding:2px 0 2px 10px;margin:8px 0 10px}#leavedlg .lq{display:flex;gap:8px;align-items:center;min-height:32px;cursor:pointer}#leavedlg .ln{color:#5b6673;font-size:12.5px}" +
    "#leavedlg .lb{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px}" +
    "#leavedlg button{font:inherit;font-weight:600;border-radius:6px;padding:8px 14px;border:1px solid #c3ccd6;background:#f3f5f8;color:#15202b;cursor:pointer;min-height:44px}" +
    "#leavedlg button.lpri{background:#1c4f8a;border-color:#1c4f8a;color:#fff}#leavedlg button:focus-visible{outline:3px solid #6ea8fe;outline-offset:2px}" +
    "@media (prefers-color-scheme:dark){#leavedlg .lp{background:#1b2027;color:#e6ebf1}#leavedlg .ln{color:#9aa6b3}#leavedlg .lw{border-color:#ff8787}" +
    "#leavedlg button{background:#262d36;border-color:#3a4450;color:#e6ebf1}#leavedlg button.lpri{background:#3d7bd9;border-color:#3d7bd9;color:#fff}}" +
    "@media (max-width:420px){#leavedlg .lb{flex-direction:column-reverse}#leavedlg .lb button{width:100%}}";

  var box = null, pending = null, back = null;
  /* map sites the reader chose not to be asked about again, until OSAP is closed or reloaded; never kept longer */
  var quiet = {};
  var openWin = W.open ? W.open.bind(W) : null;
  function go(u) { if (openWin) openWin(u, "_blank", "noopener,noreferrer"); }
  function build() {
    if (box) return box;
    var st = D.createElement("style"); st.textContent = CSS; D.head.appendChild(st);
    box = D.createElement("div"); box.id = "leavedlg"; box.hidden = true;
    box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-labelledby", "leave-h"); box.setAttribute("aria-describedby", "leave-d");
    box.innerHTML = '<div class="lp"></div>';
    D.body.appendChild(box);
    box.addEventListener("click", function (e) {
      if (e.target === box) return done("cancel");
      var b = e.target.closest && e.target.closest("[data-leave]"); if (b) done(b.getAttribute("data-leave"));
    });
    box.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); done("cancel"); return; }
      if (e.key !== "Tab") return;
      var bs = box.querySelectorAll("button,input"), first = bs[0], last = bs[bs.length - 1];
      if (e.shiftKey && D.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && D.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    return box;
  }
  function done(how) {
    if (!pending) return;
    var p = pending; pending = null; box.hidden = true;
    if (back && back.focus) try { back.focus(); } catch (e) { /* gone */ }
    var q0 = box.querySelector("[data-leave-quiet]"); if (how === "site" && q0 && q0.checked) quiet[hostOf(p.url)] = 1;
    if (how === "archive") go(archived(p.url)); else if (how === "site") go(p.url);
    p.resolve(how === "archive" || how === "site" ? how : "cancel");
  }
  /** Shows the card for a flagged address; resolves with what the reader chose (and has already opened it). */
  function ask(u) {
    var r = risk(u);
    var live = !!r && liveMap(u);
    if (!r || (live && quiet[r.host])) { go(u); return Promise.resolve("site"); }
    if (pending) done("cancel");
    build(); back = D.activeElement;
    box.querySelector(".lp").innerHTML = '<h2 id="leave-h">Leaving OSAP</h2>' +
      '<p>You are about to open <span class="lh">' + esc(r.host) + "</span>.</p>" +
      '<p class="lw" id="leave-d">This is ' + esc(r.why) + ". Opening it shows the site, and possibly " + esc(r.country) + "'s government, your internet address and browser" + (live ? ", <b>and the exact spot you are looking at</b>" : "") + ".</p>" +
      (live ? '<p><label class="lq"><input type="checkbox" data-leave-quiet> Do not ask again for ' + esc(r.host) + " maps until I close OSAP</label></p>" :
      "<p><b>Open archived copy</b> shows the Internet Archive's saved copy instead, so the site never sees you. It may be older than the live page, or not saved yet.</p>") +
      '<p class="ln">Using a VPN or Tor Browser hides your address either way (Settings, Staying hidden online).</p>' +
      '<div class="lb"><button type="button" data-leave="cancel">Cancel</button><button type="button" data-leave="site">' + (live ? "Open the map" : "Open site anyway") + "</button>" +
      (live ? "" : '<button type="button" class="lpri" data-leave="archive">Open archived copy</button>') + "</div>";
    box.hidden = false;
    var a = box.querySelector('[data-leave="archive"]') || box.querySelector('[data-leave="cancel"]'); if (a) a.focus();
    return new Promise(function (res) { pending = { url: String(u), resolve: res }; });
  }
  function open(u) { return ask(u); }

  /* every click or middle click on a link to a flagged site, wherever OSAP drew it, before the browser follows it */
  function onLink(e) {
    if (e.defaultPrevented || (e.type === "auxclick" && e.button !== 1) || (e.type === "click" && e.button !== 0)) return;
    var a = e.target && e.target.closest && e.target.closest("a[href]"); if (!a || a.hasAttribute("download")) return;
    var href = a.href; if (!risk(href)) return;
    e.preventDefault(); e.stopPropagation();
    ask(href);
  }
  D.addEventListener("click", onLink, true);
  D.addEventListener("auxclick", onLink, true);
  /* scripts that open a window themselves (osap-et.js, osap-ds-review.js, the record view) */
  if (openWin) W.open = function (u) {
    var abs = ""; try { abs = u == null ? "" : new URL(String(u), W.location.href).href; } catch (e) { abs = ""; }
    if (abs && risk(abs)) { ask(abs); return null; }
    return openWin.apply(W, arguments);
  };
  W.OSAP_LEAVE = { risk: risk, archived: archived, ask: ask, open: open, core: CORE };
})(typeof window !== "undefined" ? window : globalThis);
