/* AXIOM OSAP: your own map points with a name, a note and photos.
   - opens from the Point tool on the map toolbar, from Point on the long-press menu, from a point's "Edit, photos" button,
     and from the pencil beside a point in the Overlay Manager (assets/osap-atak.js owns the points themselves);
   - photos are taken with the camera or picked from the library and stay on this device only, in IndexedDB "osap-points";
     nothing is uploaded anywhere;
   - each photo is kept byte for byte as it came from the camera or library (the original), with its SHA-256 fingerprint,
     its size and type, the camera clock time read from the photo when it has one, the file time, and when it was added;
   - a photo from the OSAP camera also gets a second, marked copy with grid, azimuth, position, time and tilt drawn on it
     (r.marked: a derivative made from the original, with its own SHA-256 and the original's SHA-256 as its parent);
   - a point's name and note live with the point (localStorage "osap-atak-pts"); its photo count is kept there too so the
     map label can show it without opening the photo store.
   Points and photos are the analyst's own notes, not reports and not evidence. */
(function () {
  "use strict";
  var W = window, D = document, A = W.OSAP_ATAK, map = W.__asapMap, L = W.L;
  if (!A || !A.pts || !map || !L) return;
  var P = A.pts, mapEl = map.getContainer();
  var MAX_PHOTOS = 24, MAX_BYTES = 30 * 1024 * 1024;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function toast(t) { if (A.toast) A.toast(t); }
  function iso(ms) { return new Date(ms).toISOString().slice(0, 19).replace("T", " ") + "Z"; }
  function kb(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }

  /* ---------- photo store: IndexedDB, originals kept as the bytes that came in ---------- */
  var dbp = null;
  function db() {
    if (!dbp) {
      dbp = new Promise(function (res, rej) {
        if (!W.indexedDB) { rej(new Error("This browser cannot keep photos (no IndexedDB).")); return; }
        var r = W.indexedDB.open("osap-points", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("photos", { keyPath: "id" }).createIndex("pid", "pid"); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error || new Error("Photo store would not open.")); };
        r.onblocked = function () { rej(new Error("Photo store is busy in another tab.")); };
      });
      dbp.catch(function () { dbp = null; });
    }
    return dbp;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction("photos", mode), out = fn(t.objectStore("photos"));
        t.oncomplete = function () { res(out && "result" in out ? out.result : out); };
        t.onerror = t.onabort = function () { rej(t.error || new Error("Photo store error.")); };
      });
    });
  }
  function photosOf(pid) { return tx("readonly", function (s) { return s.index("pid").getAll(pid); }).then(function (a) { return (a || []).sort(function (x, y) { return x.added - y.added; }); }); }
  function photo(id) { return tx("readonly", function (s) { return s.get(id); }); }
  function forget(pid) { return tx("readwrite", function (s) { var r = s.index("pid").openKeyCursor(IDBKeyRange.only(pid)); r.onsuccess = function () { var c = r.result; if (c) { s.delete(c.primaryKey); c.continue(); } }; }).catch(function () {}); }
  function hex(b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join(""); }
  function sha256(buf) { try { return W.crypto.subtle.digest("SHA-256", buf).then(hex, function () { return ""; }); } catch (e) { return Promise.resolve(""); } }
  function blobOf(r) { return new Blob([r.buf], { type: r.type }); }
  function markedOf(r) { return new Blob([r.marked.buf], { type: r.marked.type }); }

  /* the camera's own clock, read from the photo's EXIF block (JPEG only); left blank when the photo has none */
  function exifTime(buf) {
    try {
      var v = new DataView(buf), o = 2;
      if (v.getUint16(0) !== 0xFFD8) return "";
      while (o + 10 < v.byteLength) {
        var m = v.getUint16(o), len = v.getUint16(o + 2);
        if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) return "";
        if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return tiffTime(v, o + 10);
        o += 2 + len;
      }
    } catch (e) {}
    return "";
  }
  function tiffTime(v, t) {
    var le = v.getUint16(t) === 0x4949;
    function u16(p) { return v.getUint16(p, le); }
    function u32(p) { return v.getUint32(p, le); }
    function find(p, tag) { for (var i = 0, n = u16(p); i < n && i < 400; i++) { var e = p + 2 + i * 12; if (u16(e) === tag) return e; } return 0; }
    function str(e) { var n = u32(e + 4), off = n > 4 ? t + u32(e + 8) : e + 8, s = ""; for (var i = 0; i < n - 1 && i < 40; i++) s += String.fromCharCode(v.getUint8(off + i)); return s.replace(/\0.*$/, ""); }
    var i0 = t + u32(t + 4), ex = find(i0, 0x8769), dt = "", tz = "";
    if (ex) { var ep = t + u32(ex + 8), e1 = find(ep, 0x9003), e2 = find(ep, 0x9011); if (e1) dt = str(e1); if (e2) tz = str(e2); }
    if (!dt) { var e3 = find(i0, 0x0132); if (e3) dt = str(e3); }
    var mm = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/.exec(dt);
    return mm ? mm[1] + "-" + mm[2] + "-" + mm[3] + " " + mm[4] + (/^[+-]\d\d:\d\d$/.test(tz) ? " UTC" + tz : " camera local time") : "";
  }

  /* GPS block a camera may have written into the photo itself (many phone browsers strip it): { lat, lon, dir, dirRef } */
  function exifGps(buf) {
    try {
      var v = new DataView(buf), o = 2;
      if (v.getUint16(0) !== 0xFFD8) return null;
      while (o + 10 < v.byteLength) {
        var m = v.getUint16(o), len = v.getUint16(o + 2);
        if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) return null;
        if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return tiffGps(v, o + 10);
        o += 2 + len;
      }
    } catch (e) {}
    return null;
  }
  function tiffGps(v, t) {
    var le = v.getUint16(t) === 0x4949;
    function u16(p) { return v.getUint16(p, le); }
    function u32(p) { return v.getUint32(p, le); }
    function find(p, tag) { for (var i = 0, n = u16(p); i < n && i < 400; i++) { var e = p + 2 + i * 12; if (u16(e) === tag) return e; } return 0; }
    function rat(e, k) { var off = t + u32(e + 8) + k * 8, d = u32(off + 4); return d ? u32(off) / d : NaN; }
    function ch(e) { return String.fromCharCode(v.getUint8(e + 8)); }
    var i0 = t + u32(t + 4), g = find(i0, 0x8825); if (!g) return null;
    var gp = t + u32(g + 8), la = find(gp, 2), lo = find(gp, 4), lr = find(gp, 1), or = find(gp, 3), dr = find(gp, 17), drr = find(gp, 16);
    if (!la || !lo) return null;
    function dms(e) { return rat(e, 0) + rat(e, 1) / 60 + rat(e, 2) / 3600; }
    var lat = dms(la) * (lr && ch(lr) === "S" ? -1 : 1), lon = dms(lo) * (or && ch(or) === "W" ? -1 : 1);
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    var out = { lat: +lat.toFixed(6), lon: +lon.toFixed(6) };
    if (dr) { var d = rat(dr, 0); if (isFinite(d)) { out.dir = +d.toFixed(1); out.dirRef = drr && ch(drr) === "T" ? "true" : drr && ch(drr) === "M" ? "magnetic" : "unstated"; } }
    return out;
  }

  function addFiles(pid, files, geo, mark) {
    var list = Array.prototype.slice.call(files || []), pt = find(pid);
    if (!pt || !list.length) return Promise.resolve(0);
    var room = MAX_PHOTOS - (pt.ph || 0), done = 0, skipped = [];
    if (W.navigator.storage && W.navigator.storage.persist) W.navigator.storage.persist().catch(function () {});
    return list.reduce(function (chain, f) {
      return chain.then(function () {
        if (!/^image\/(jpeg|png|webp|gif|heic|heif|avif)$/i.test(f.type || "")) { skipped.push(f.name + " (not a photo)"); return; }
        if (f.size > MAX_BYTES) { skipped.push(f.name + " (over 30 MB)"); return; }
        if (done >= room) { skipped.push(f.name + " (" + MAX_PHOTOS + " photos per point)"); return; }
        return f.arrayBuffer().then(function (buf) {
          return sha256(buf).then(function (h) {
            var r = { id: "ph" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), pid: pid, buf: buf, type: f.type, size: buf.byteLength,
              name: String(f.name || "photo").slice(0, 120), sha256: h, camera: exifTime(buf), file: f.lastModified ? iso(f.lastModified) : "", added: Date.now() };
            /* where and which way the photo was taken (Photo to map): kept beside the original, never written into it */
            if (geo) r.geo = geo;
            var xg = exifGps(buf); if (xg) r.exifGps = xg;
            /* the marked copy (data drawn on it) is made from the original's bytes; the original record is not touched */
            var mk = typeof mark === "function" ? Promise.resolve().then(function () { return mark(new Blob([buf], { type: f.type }), h); }).then(function (m) {
              if (!m || !m.blob) return;
              return m.blob.arrayBuffer().then(function (mb) {
                return sha256(mb).then(function (mh) {
                  r.marked = { buf: mb, type: m.blob.type || "image/jpeg", size: mb.byteLength, sha256: mh, parent: h, made: iso(Date.now()), tool: m.tool || "OSAP data overlay", what: m.what || "" };
                });
              });
            }).catch(function (e) { r.markErr = String(e && e.message || "marked copy not made").slice(0, 120); }) : Promise.resolve();
            return mk.then(function () { return tx("readwrite", function (s) { s.add(r); }); }).then(function () { done++; });
          });
        });
      });
    }, Promise.resolve()).then(function () {
      return photosOf(pid).then(function (a) { setPt(pid, { ph: a.length }); });
    }).then(function () {
      if (skipped.length) toast("Not added: " + skipped.join(", "));
      else if (done) toast(done === 1 ? "Photo added" : done + " photos added");
      return done;
    }, function (e) {
      toast(/quota/i.test(e && e.name + e.message) ? "Not enough room on this device for that photo" : "Photo not saved: " + (e && e.message || "error"));
      return photosOf(pid).then(function (a) { setPt(pid, { ph: a.length }); return done; }, function () { return done; });
    });
  }
  function dropPhoto(pid, id) {
    return tx("readwrite", function (s) { s.delete(id); }).then(function () { return photosOf(pid); }).then(function (a) { setPt(pid, { ph: a.length }); });
  }

  /* ---------- the point record (owned by osap-atak.js) ---------- */
  function find(id) { return P.all().filter(function (p) { return p.id === id; })[0] || null; }
  function setPt(id, ch) {
    var a = P.all(), hit = false;
    a.forEach(function (p) { if (p.id === id) { for (var k in ch) { if (ch[k] === "" || ch[k] === 0) delete p[k]; else p[k] = ch[k]; } p.u = Date.now(); hit = true; } });
    if (hit) { if (P.save(a) === false) toast(P.fail || "Not saved: this browser's storage is full."); P.draw(); P.paint(); }
  }

  /* ---------- thumbnails: object URLs, let go of when their holder is redrawn or closed ---------- */
  function revoke(el) { (el && el._urls || []).forEach(function (u) { URL.revokeObjectURL(u); }); if (el) el._urls = []; }
  function thumbs(el, pid, withDel) {
    if (!el) return Promise.resolve();
    return photosOf(pid).then(function (a) {
      revoke(el); el._urls = [];
      el.innerHTML = a.map(function (r) {
        var u = URL.createObjectURL(r.marked ? markedOf(r) : blobOf(r)); el._urls.push(u);
        return '<span class="pt-th"><button type="button" data-ph="' + esc(r.id) + '" title="' + esc(r.name) + (r.marked ? " (with data)" : "") + '"><img alt="Photo ' + esc(r.name) + '" src="' + u + '"></button>' +
          (withDel ? '<button type="button" class="pt-thx" data-phx="' + esc(r.id) + '" aria-label="Delete this photo">\u00d7</button>' : "") + "</span>";
      }).join("");
      el.setAttribute("data-pid", pid);
    }, function (e) { el.innerHTML = '<p class="obs">' + esc(e && e.message || "Photos are not available in this browser.") + "</p>"; });
  }
  map.on("popupclose", function (e) { var el = e.popup.getElement && e.popup.getElement(); if (el) Array.prototype.forEach.call(el.querySelectorAll(".atk-pph"), revoke); });
  D.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".atk-pph [data-ph]"); if (!b) return;
    e.preventDefault(); e.stopPropagation(); view(b.getAttribute("data-ph"));
  }, true);

  /* ---------- the editor: a side sheet on wide screens, a bottom sheet on phones ---------- */
  var ed = D.createElement("aside"); ed.id = "pt-ed"; ed.className = "leaflet-control"; ed.hidden = true;
  ed.setAttribute("role", "dialog"); ed.setAttribute("aria-label", "Point: name, note and photos");
  ed.innerHTML = '<div class="pt-h"><h2>Point</h2><button type="button" class="pt-ic" data-pe="x" aria-label="Close">\u00d7</button></div>' +
    '<div class="pt-b"><label class="pt-f"><span>Name</span><input id="pt-n" maxlength="60" autocomplete="off"></label>' +
    '<div class="pt-f"><span>Icon</span><button type="button" class="pt-icb" data-pe="icon" aria-label="Change icon"><span class="pt-icp"></span><span class="pt-icl"></span><span class="pt-icc">Change</span></button></div>' +
    '<div class="pt-grid"></div>' +
    '<div class="pt-f pt-az" hidden><span>Heading (degrees)</span><div class="pt-azrow"><input id="pt-az" type="number" inputmode="decimal" min="0" max="359.9" step="1"><span class="obs pt-azl"></span></div></div>' +
    '<label class="pt-f"><span>Note</span><textarea id="pt-note" rows="3" maxlength="2000" placeholder="What is here, what you saw"></textarea></label>' +
    '<h3>Photos <span class="obs pt-cnt"></span></h3><div class="pt-phs"></div>' +
    '<div class="pt-add"><button type="button" class="pt-btn pri pt-osc" data-pe="cam">Take photo (data on screen)</button><label class="pt-btn pt-app"><input type="file" accept="image/*" capture="environment" data-pf="cam">Phone camera app</label>' +
    '<label class="pt-btn"><input type="file" accept="image/*" multiple data-pf="lib">Add from library</label></div>' +
    '<p class="obs">Photos stay on this device only and are never uploaded. Each original is kept unchanged with its SHA-256 fingerprint. Clearing this site\'s data in the browser removes them.</p></div>' +
    '<div class="pt-foot"><button type="button" class="pt-btn dng" data-pe="del">Delete point</button><button type="button" class="pt-btn pri" data-pe="x">Done</button></div>';
  L.DomEvent.disableClickPropagation(ed); L.DomEvent.disableScrollPropagation(ed);
  var cur = null, saveT = 0;
  function edPaint() {
    var p = find(cur); if (!p) { edClose(); return; }
    ed.querySelector("h2").textContent = p.n;
    ed.querySelector(".pt-grid").innerHTML = "<code>" + esc(A.fmt(p.lat, p.lon, "mgrs")) + "</code> <code>" + esc(A.fmt(p.lat, p.lon, "dd")) + "</code>";
    ed.querySelector(".pt-cnt").textContent = p.ph ? "(" + p.ph + ")" : "";
    /* a photo point's heading: as the compass read it, or as you corrected it */
    var az = ed.querySelector(".pt-az"); az.hidden = p.src !== "photo";
    if (p.src === "photo") {
      var ai = ed.querySelector("#pt-az"); if (D.activeElement !== ai) ai.value = typeof p.az === "number" ? String(Math.round(p.az)) : "";
      ed.querySelector(".pt-azl").textContent = typeof p.az === "number" ? hdText(p.az, p.azRef) + (p.azEd ? ", corrected by you (the compass reading stays with the photo)" : ", from the device compass") : "No heading was read. Type one to add it.";
    }
    icPaint(p);
    /* no camera inside OSAP (no getUserMedia): the phone camera app is the only way, so it becomes the main button */
    var hasCam = !!(W.navigator.mediaDevices && W.navigator.mediaDevices.getUserMedia);
    ed.querySelector(".pt-osc").hidden = !hasCam; ed.querySelector(".pt-app").classList.toggle("pri", !hasCam);
    thumbs(ed.querySelector(".pt-phs"), p.id, true);
  }
  function edit(id) {
    var p = find(id); if (!p) return;
    flush(); cur = id; map.closePopup();
    ed.querySelector("#pt-n").value = p.n || ""; ed.querySelector("#pt-note").value = p.note || "";
    ed.hidden = false; edPaint();
  }
  /* the point's icon: a military or planning icon, a shape or a pin (assets/osap-milsym.js); none = the teal diamond */
  function icPaint(p) {
    var M = W.OSAP_MSYM, r = M && p.sym ? M.draw(p.sym, 22) : null;
    ed.querySelector(".pt-icp").innerHTML = r ? r.html : '<i class="pt-icd"></i>';
    ed.querySelector(".pt-icl").textContent = M ? M.label(p.sym) : "Default marker";
    ed.querySelector(".pt-icb").hidden = !M;
    if (M && p.sym && !r) M.load().then(function () { if (cur === p.id) icPaint(find(p.id) || p); }, function () {});
  }
  function flush() {
    if (!cur || !saveT) return; clearTimeout(saveT); saveT = 0;
    var n = ed.querySelector("#pt-n").value.trim().slice(0, 60), note = ed.querySelector("#pt-note").value.slice(0, 2000), p = find(cur);
    if (p) setPt(cur, { n: n || p.n, note: note.trim() ? note : "" });
  }
  function edClose() { flush(); if (W.OSAP_MSYM) W.OSAP_MSYM.close(); ed.hidden = true; cur = null; revoke(ed.querySelector(".pt-phs")); ed.querySelector(".pt-phs").innerHTML = ""; }
 ed.addEventListener("change", function (e) {
    if (e.target.id !== "pt-az" || !cur) return;
    var v = String(e.target.value).trim(), n = +v, p = find(cur);
    if (!p) return;
    if (v === "") setPt(cur, { az: "", azEd: 1 });
    else if (isFinite(n) && n >= 0 && n < 360.5) setPt(cur, { az: +(n % 360).toFixed(1), azRef: p.azRef || "magnetic", azEd: 1 });
    else toast("Heading is 0 to 359 degrees");
    edPaint();
  });
  ed.addEventListener("input", function (e) {
    if (e.target.id !== "pt-n" && e.target.id !== "pt-note") return;
    clearTimeout(saveT); saveT = setTimeout(function () { flush(); if (cur) ed.querySelector("h2").textContent = (find(cur) || {}).n || ""; }, 400);
  });
  ed.addEventListener("change", function (e) {
    var f = e.target.getAttribute && e.target.getAttribute("data-pf"); if (!f || !cur) return;
    var id = cur, files = e.target.files; flush();
    addFiles(id, files).then(function () { e.target.value = ""; if (cur === id) edPaint(); });
  });
  ed.addEventListener("click", function (e) {
    var t = e.target, b;
    if ((b = t.closest("[data-phx]"))) { if (W.confirm("Delete this photo from this device?")) { var id = cur; dropPhoto(id, b.getAttribute("data-phx")).then(function () { if (cur === id) edPaint(); }); } return; }
    if ((b = t.closest("[data-ph]"))) { view(b.getAttribute("data-ph")); return; }
    if ((b = t.closest("[data-pe]"))) {
      var k = b.getAttribute("data-pe");
      if (k === "x") edClose();
      else if (k === "cam" && cur) camFor(cur);
      else if (k === "icon" && W.OSAP_MSYM) { flush(); var ip = find(cur), id = cur; if (ip) W.OSAP_MSYM.pick(ip.sym, ip.n, function (sym) { setPt(id, { sym: sym || "" }); if (cur === id) edPaint(); }); }
      else if (k === "del") { var p = find(cur); if (p && W.confirm("Delete " + p.n + (p.ph ? " and its " + p.ph + " photo" + (p.ph > 1 ? "s" : "") : "") + " from this device?")) { var pid = cur; saveT = 0; edClose(); P.del(pid); } }
    }
  });
  D.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (!vw.hidden) viewClose(); else if (!ed.hidden) edClose(); else if (C.open) camClose(); else if (!sn.hidden) snClose(); } });

  /* ---------- the photo viewer: the original, full size, with its fingerprint and times ---------- */
  var vw = D.createElement("div"); vw.id = "pt-view"; vw.hidden = true; vw.setAttribute("role", "dialog"); vw.setAttribute("aria-label", "Photo");
  vw.innerHTML = '<div class="pt-vimg"></div><div class="pt-vmeta"></div><div class="pt-vbar"><button type="button" class="pt-btn" data-pv="flip" hidden>Show original</button><a class="pt-btn" data-pv="savem" download hidden>Save with data</a><a class="pt-btn" data-pv="save" download>Save original</a><button type="button" class="pt-btn" data-pv="check">Check this photo</button><button type="button" class="pt-btn dng" data-pv="del">Delete</button><button type="button" class="pt-btn pri" data-pv="x">Close</button></div>';
  var vwCur = null;
  function view(id) {
    photo(id).then(function (r) {
      if (!r) return;
      viewClose(); vwCur = r;
      var u = URL.createObjectURL(blobOf(r)), um = r.marked ? URL.createObjectURL(markedOf(r)) : ""; vw._urls = um ? [u, um] : [u]; vw._u = { o: u, m: um };
      vwShow(!!um);
      var p = find(r.pid) || {};
      vw.querySelector(".pt-vmeta").innerHTML = "<b>" + esc(p.n || "Point") + "</b> \u00b7 " + esc(r.name) + " \u00b7 " + esc(kb(r.size)) + " \u00b7 " + esc(r.type) +
        "<br>Taken: " + esc(r.camera || "not in the photo") + (r.file ? " \u00b7 File time: " + esc(r.file) : "") + " \u00b7 Added: " + esc(iso(r.added)) +
        '<br>SHA-256 (original): <code>' + esc(r.sha256 || "not available in this browser") + "</code>" +
        (r.marked ? '<br>SHA-256 (copy with data): <code>' + esc(r.marked.sha256 || "not available") + '</code> <span class="obs">made ' + esc(r.marked.made) + " from the original above</span>" : "") + geoHtml(r) +
        '<br><span class="obs">' + (r.marked ? "The copy with data is drawn from the original; the original is kept unchanged beside it. " : "Original, unchanged. ") + "On this device only. Your own photo, not a report.</span>";
      var a = vw.querySelector('[data-pv="save"]'); a.href = u; a.setAttribute("download", r.name || "photo");
      var am = vw.querySelector('[data-pv="savem"]'); am.hidden = !um; vw.querySelector('[data-pv="flip"]').hidden = !um;
      if (um) { am.href = um; am.setAttribute("download", String(r.name || "photo").replace(/\.[a-z0-9]+$/i, "") + "-data.jpg"); }
      vw.hidden = false;
      var x = vw.querySelector('[data-pv="x"]'); if (x) x.focus({ preventScroll: true });
    });
  }
  function geoHtml(r) {
    var g = r.geo, x = r.exifGps, o = "";
    if (g) {
      o += "<br>Taken at: <code>" + esc(g.grid) + "</code> " + esc(g.at) + ' <span class="obs">(' + esc(g.pos.src) + (g.pos.acc != null ? " \u00b1" + g.pos.acc + " m" : "") + ")</span>";
      var h = g.heading;
      if (h) o += "<br>Facing: <b>" + esc(hdText(h.mag != null ? h.mag : h.tru, h.mag != null ? "magnetic" : "true")) + "</b>" + (h.tru != null && h.mag != null ? " (" + deg3(h.tru) + "\u00b0 true, declination " + h.decl + "\u00b0)" : "") +
        ' <span class="obs">(' + esc(h.src) + (h.acc != null ? " \u00b1" + h.acc + "\u00b0" : "") + (h.basis === "top" ? ", phone was flat: top edge" : h.basis === "camera" ? ", camera direction" : "") + (h.turned != null ? "; " + h.turned + "\u00b0 different when the camera closed" : "") + ")</span>";
      else o += '<br>Facing: <span class="obs">no compass reading</span>';
    }
    if (x) o += "<br>GPS written in the photo by the camera: <code>" + esc(A.fmt(x.lat, x.lon, "mgrs")) + "</code>" + (x.dir != null ? ", direction " + deg3(x.dir) + "\u00b0 " + esc(x.dirRef) : "");
    return o;
  }
  /* which picture the viewer shows: the copy with data (default when there is one) or the original */
  function vwShow(m) {
    var r = vwCur; if (!r || !vw._u) return; vw._m = m;
    vw.querySelector(".pt-vimg").innerHTML = '<img alt="' + esc(r.name) + (m ? " with data" : " original") + '" src="' + (m ? vw._u.m : vw._u.o) + '">';
    vw.querySelector('[data-pv="flip"]').textContent = m ? "Show original" : "Show with data";
  }
  function viewClose() { vw.hidden = true; vw._u = null; revoke(vw); vw.querySelector(".pt-vimg").innerHTML = ""; vwCur = null; }
  vw.addEventListener("click", function (e) {
    var b = e.target.closest("[data-pv]");
    if (!b) { if (e.target === vw) viewClose(); return; }
    var k = b.getAttribute("data-pv");
    if (k === "x") viewClose();
    else if (k === "flip") vwShow(!vw._m);
    else if (k === "check" && vwCur && W.OSAP_PHOTOCHECK) { var c = vwCur, cp = find(c.pid) || {}; viewClose(); edClose(); W.OSAP_PHOTOCHECK.open({ blob: blobOf(c), name: c.name, lat: cp.lat, lon: cp.lon, place: cp.n }); }
    else if (k === "del" && vwCur && W.confirm("Delete this photo from this device?")) {
      var r = vwCur; viewClose(); dropPhoto(r.pid, r.id).then(function () { if (cur === r.pid) edPaint(); });
    }
  });

  /* ---------- Photo to map: take a photo and save it at once as a point, with its grid and heading ----------
     Point > "Take a photo here" opens this sheet. It watches the device GPS and (through assets/osap-heading.js, the shared
     compass helper, when it is loaded) the compass while it is open. Pressing Take photo notes the fix and the heading at
     that moment, opens the rear camera, and when the photo comes back saves a new point at that fix with the photo attached.
     The photo is kept byte for byte; grid, heading, their sources and their accuracy are stored beside it, never written into it. */
  var MIL = 6400 / 360;
  function deg3(d) { d = ((Math.round(d) % 360) + 360) % 360; return ("00" + d).slice(-3); }
  function hdText(az, ref) { return deg3(az) + "° " + (ref === "true" ? "true" : ref === "magnetic" ? "magnetic" : "(north not stated)") + " · " + Math.round((((az % 360) + 360) % 360) * MIL) + " mils"; }
  function angDiff(a, b) { var d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
  /* one heading reading from OSAP_HEADING, turned into what a photo needs: the way the camera faced */
  function hdOf(r) {
    if (!r) return null;
    var mag = r.cam != null ? r.cam : r.mag, tru = r.cam != null ? r.camTru : r.tru;
    if (mag == null && tru == null) return null;
    return { mag: mag != null ? +(+mag).toFixed(1) : null, tru: tru != null ? +(+tru).toFixed(1) : null, decl: r.decl != null ? +(+r.decl).toFixed(1) : null,
      acc: r.acc != null && r.acc >= 0 ? Math.round(r.acc) : null, basis: r.basis || (r.cam != null ? "camera" : "unstated"), src: String(r.src || "device compass").slice(0, 60), t: r.t || Date.now() };
  }
  var sn = D.createElement("aside"); sn.id = "pt-snap"; sn.className = "leaflet-control"; sn.hidden = true;
  sn.setAttribute("role", "dialog"); sn.setAttribute("aria-label", "Take a photo and save it to the map");
  sn.innerHTML = '<div class="pt-h"><h2>Photo to map</h2><button type="button" class="pt-ic" data-ps="x" aria-label="Close">×</button></div>' +
    '<div class="pt-b"><dl class="sn-live"><dt>Grid</dt><dd class="sn-grid">Waiting for GPS…</dd><dt>Heading</dt><dd class="sn-hd">Starting compass…</dd></dl>' +
    '<div class="pt-add"><button type="button" class="pt-btn pri sn-take sn-osc" data-ps="osc">Open camera (data on screen)</button>' +
    '<label class="pt-btn sn-take sn-app"><input type="file" accept="image/*" capture="environment" data-ps="cam">Phone camera app</label>' +
    '<button type="button" class="pt-btn sn-allow" data-ps="allow" hidden>Allow compass</button>' +
    '<button type="button" class="pt-btn sn-centre" data-ps="centre" hidden>Use the map center</button></div>' +
    '<p class="obs sn-why"></p>' +
    '<p class="obs">Open camera shows the azimuth, grid, position, time and tilt over the picture while you aim; the readings at the moment you press the shutter are saved with the photo and drawn on a copy of it. Phone camera app uses the readings from when you press it. ' +
    'The original photo is kept unchanged with its SHA-256 fingerprint, on this device only, never uploaded; the copy with data, and where each reading came from and how accurate it was, are saved beside it. <span class="sn-room"></span></p></div>';
  L.DomEvent.disableClickPropagation(sn); L.DomEvent.disableScrollPropagation(sn);
  var S = { fix: null, gerr: "", wid: null, hd: null, hsub: null, centre: false, shot: null };
  function H() { return W.OSAP_HEADING || null; }
  function snPaint() {
    var f = S.fix, g = sn.querySelector(".sn-grid"), h = sn.querySelector(".sn-hd"), why = sn.querySelector(".sn-why"), take = sn.querySelector(".sn-app"), osc = sn.querySelector(".sn-osc");
    if (S.centre) { var c = map.getCenter(); g.innerHTML = "<code>" + esc(A.fmt(c.lat, c.lng, "mgrs")) + '</code> <span class="obs">map center, chosen by you (no GPS)</span>'; }
    else if (f) g.innerHTML = "<code>" + esc(A.fmt(f.lat, f.lon, "mgrs")) + '</code> <span class="obs">device GPS ±' + Math.round(f.acc) + " m, " + Math.max(0, Math.round((Date.now() - f.t) / 1000)) + " s ago</span>";
    else g.textContent = S.gerr || "Waiting for GPS…";
    var hd = S.hd;
    if (hd) h.innerHTML = "<b>" + esc(hdText(hd.mag != null ? hd.mag : hd.tru, hd.mag != null ? "magnetic" : "true")) + "</b>" + (hd.tru != null && hd.mag != null ? ' <span class="obs">(' + deg3(hd.tru) + "° true)</span>" : "") +
      ' <span class="obs">' + esc(hd.src) + (hd.acc != null ? " ±" + hd.acc + "°" : "") + (hd.basis === "top" ? ", phone lying flat: top edge, not the camera" : "") + "</span>";
    else h.textContent = !H() ? "No compass helper on this page: the photo is saved without a heading." : (H().supported && !H().supported()) || (H().status && H().status() === "none") ? "This device has no compass: the photo is saved without a heading." : S.hdeny ? "Compass not allowed: the photo is saved without a heading." : "Starting compass… (turn the phone in a figure of eight if it stays empty)";
    var ready = !!f || S.centre;
    take.classList.toggle("off", !ready); take.querySelector("input").disabled = !ready;
    osc.hidden = !(W.navigator.mediaDevices && W.navigator.mediaDevices.getUserMedia); osc.disabled = false; osc.classList.remove("off");
    if (osc.hidden) take.classList.add("pri");
    camPaint();
    sn.querySelector(".sn-centre").hidden = !!f || S.centre || !S.gerr;
    why.textContent = ready ? "" : S.gerr ? "Turn on location for this site, or place the photo at the map center." : "The camera unlocks when the GPS has a fix.";
  }
  function onHd(r) { var h = hdOf(r); if (h) { S.hd = h; if (!sn.hidden) snPaint(); else camPaint(); } }
  function hdStart() {
    var h = H(); if (!h) return;
    var go = function (st) { if (st === "denied") { S.hdeny = true; sn.querySelector(".sn-allow").hidden = false; snPaint(); return; } if (st === "unsupported") { snPaint(); return; } S.hdeny = false; sn.querySelector(".sn-allow").hidden = true; if (!S.hsub) { S.hsub = onHd; h.start(onHd); } onHd(h.get && h.get()); };
    /* request() must run inside the tap that opened this sheet (iOS asks for motion access then) */
    var answered = false, g0 = go; go = function (st) { answered = true; g0(st); };
    try { var p = h.request ? h.request() : null; if (p && p.then) p.then(go, function () { go("denied"); }); else go("granted"); } catch (e) { go("denied"); }
    /* a browser that never answers (a computer without sensors can leave the question pending): listen anyway, so the
       helper can report that no reading came (status "none") instead of "Starting compass…" for ever */
    setTimeout(function () { if (!answered && !S.hsub && (!sn.hidden || C.open)) { S.hsub = onHd; h.start(onHd); } }, 3000);
  }
  function gpsStart() {
    var g = W.navigator.geolocation;
    if (!g) { S.gerr = "This browser cannot read the GPS."; snPaint(); return; }
    S.gerr = "";
    S.wid = g.watchPosition(function (p) { var c = p.coords; S.fix = { lat: c.latitude, lon: c.longitude, acc: c.accuracy || 0, alt: c.altitude, altAcc: c.altitudeAccuracy, t: p.timestamp || Date.now() }; S.gerr = ""; if (!sn.hidden) snPaint(); else camPaint(); },
      function (e) { S.gerr = e && e.code === 1 ? "Location is not allowed for this site." : "No GPS fix yet (" + (e && e.message || "error") + ")."; if (!sn.hidden) snPaint(); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }
  var tick = 0;
  /* GPS and compass on while the sheet or the camera is open */
  function sensorsOn() {
    S.fix = null; S.hd = null; S.centre = false; S.shot = null; S.hdeny = false;
    gpsStart(); hdStart();
    clearInterval(tick); tick = setInterval(function () { if (!sn.hidden) snPaint(); else camPaint(); }, 1000);
  }
  /* Point > Take a photo here: straight into the OSAP camera with the data on screen when the browser can show it;
     the sheet (with Phone camera app) is behind it, and is what opens when it cannot. opts.sheet = sheet only. */
  function snap(opts) {
    flush(); if (!ed.hidden) edClose(); map.closePopup();
    C.pid = null; sn.hidden = false; sensorsOn(); snPaint();
    if (!(opts && opts.sheet) && W.navigator.mediaDevices && W.navigator.mediaDevices.getUserMedia) camOpen();
    if (W.navigator.storage && W.navigator.storage.estimate) W.navigator.storage.estimate().then(function (e) {
      var free = (e.quota || 0) - (e.usage || 0); sn.querySelector(".sn-room").textContent = e.quota ? "Room left for OSAP on this device: about " + (free >= 1073741824 ? (free / 1073741824).toFixed(1) + " GB" : kb(Math.max(0, free))) + (free < 60 * 1048576 ? " (low: a phone photo is often 2 to 6 MB)." : ".") : "";
    }, function () {});
  }
  function snClose() {
    if (C.open) { C.open = false; cam.hidden = true; camStop(); }
    sn.hidden = true; clearInterval(tick);
    if (S.wid != null && W.navigator.geolocation) W.navigator.geolocation.clearWatch(S.wid); S.wid = null;
    if (S.hsub && H() && H().stop) H().stop(S.hsub); S.hsub = null;
  }
  /* the moment Take photo is pressed: this is the grid and heading saved with the photo */
  sn.addEventListener("click", function (e) {
    var b = e.target.closest("[data-ps]"); if (!b) return;
    var k = b.getAttribute("data-ps");
    if (k === "cam") { if (b.disabled) return; S.shot = { fix: S.centre ? null : S.fix, centre: S.centre ? map.getCenter() : null, hd: S.hd, t: Date.now() }; }
    else if (k === "osc") { if (!b.disabled) camOpen(); }
    else if (k === "x") snClose();
    else if (k === "allow") hdStart();
    else if (k === "centre") { S.centre = true; snPaint(); }
  });
  function shotNow() { return { fix: S.centre ? null : S.fix, centre: S.centre ? map.getCenter() : null, hd: S.hd, tilt: C.open && T.v ? { elev: T.v.elev, roll: T.v.roll } : null, t: Date.now() }; }
  sn.addEventListener("change", function (e) {
    if (e.target.getAttribute("data-ps") !== "cam") return;
    /* copied out first: clearing the input empties its live file list */
    var files = Array.prototype.slice.call(e.target.files || []); e.target.value = ""; if (!files.length) return;
    var shot = S.shot || shotNow();
    snClose();
    savePhoto(files, shot, S.hd, { how: "phone camera app (photo file as the camera made it)", overlay: "readings from when the camera app was opened, drawn on a separate copy; the original is unchanged" }, function (b, geo, h) { return burn(b, geo, h, "readings when the camera app opened"); });
  });
  /* save one photo as a new point at the shot's fix, with grid and heading beside it; after = the heading when the photo came back */
  function savePhoto(files, shot, after, cap, mark) {
    var f = shot.fix, c = shot.centre;
    if (!f && !c) { toast("No GPS fix: photo not saved."); return Promise.resolve(null); }
    var lat = f ? f.lat : c.lat, lon = f ? f.lon : c.lng, hd = shot.hd, d = new Date(shot.t);
    var geo = { lat: +lat.toFixed(6), lon: +lon.toFixed(6), grid: A.fmt(lat, lon, "mgrs"), at: iso(shot.t),
      pos: f ? { src: "device GPS", acc: Math.round(f.acc), fixAt: iso(f.t), alt: f.alt != null ? Math.round(f.alt) : null, altAcc: f.altAcc != null ? Math.round(f.altAcc) : null, altRef: f.alt != null ? "WGS84 ellipsoid (device GPS)" : null } : { src: "map center, chosen by the user (no GPS fix)", acc: null },
      heading: hd ? { mag: hd.mag, tru: hd.tru, decl: hd.decl, acc: hd.acc, basis: hd.basis, src: hd.src, readAt: iso(hd.t) } : null };
    var into = cap && cap.pid ? find(cap.pid) : null;
    if (cap) { geo.capture = { how: cap.how, overlay: cap.overlay }; if (into) geo.capture.addedTo = "existing point"; }
    if (shot.tilt) geo.tilt = { elev: shot.tilt.elev, roll: shot.tilt.roll, src: "device motion sensor" };
    var gz = gridAz(lat, lon, geo.grid, hd); if (gz) geo.heading.grid = gz.az, geo.heading.conv = gz.conv;
    if (hd && after && after !== hd) {
      var a1 = hd.mag != null ? hd.mag : hd.tru, a2 = after.mag != null ? after.mag : after.tru;
      if (a1 != null && a2 != null) geo.heading.after = +a2.toFixed(1), geo.heading.turned = Math.round(angDiff(a1, a2));
    }
    var name = "Photo " + ("0" + d.getUTCHours()).slice(-2) + ("0" + d.getUTCMinutes()).slice(-2) + "Z";
    var az = hd ? (hd.mag != null ? hd.mag : hd.tru) : null;
    if (into) return addFiles(into.id, files, geo, mark ? function (b, h) { return mark(b, geo, h); } : null).then(function (n) { if (cur === into.id) edPaint(); return n ? into : null; });
    var pt = P.add(L.latLng(lat, lon), name);
    if (!pt) return Promise.resolve(null);
    setPt(pt.id, { src: "photo", az: az != null ? az : "", azRef: az != null ? (hd.mag != null ? "magnetic" : "true") : "", azTru: hd && hd.tru != null && hd.mag != null ? hd.tru : "", acc: f ? Math.round(f.acc) : "" });
    return addFiles(pt.id, files, geo, mark ? function (b, h) { return mark(b, geo, h); } : null).then(function (n) {
      if (cur === pt.id) edPaint();
      if (n) toast("Photo saved to the map at " + geo.grid + (az != null ? ", facing " + deg3(az) + "\u00b0" : ", no heading") + (geo.heading && geo.heading.turned > 20 ? ". The phone turned " + geo.heading.turned + "\u00b0 while the camera was open: check the heading." : ""));
      return n ? pt : null;
    });
  }

  /* ---------- OSAP camera: the camera picture inside OSAP with grid, heading and time on screen while aiming ----------
     The data is drawn over the live picture while aiming (heading strip, azimuth magnetic/true/grid with declination, MGRS,
     lat/long, altitude, accuracy, Zulu and local time, tilt and a level line). The original is the camera's own still when
     the browser can take one (ImageCapture.takePhoto), otherwise the full-size video frame, and is kept byte for byte; the
     same readings are then drawn on a separate copy (burn) stored beside it. Readings are those at the shutter press. */
  var cam = D.createElement("div"); cam.id = "pt-cam"; cam.hidden = true; cam.setAttribute("role", "dialog"); cam.setAttribute("aria-label", "OSAP camera");
  cam.innerHTML = '<video playsinline muted autoplay></video>' +
    '<div class="cm-top"><canvas class="cm-tape" width="320" height="34" aria-hidden="true"></canvas><div class="cm-hd">---\u00b0</div><div class="cm-hd2"></div></div>' +
    '<div class="cm-ret" aria-hidden="true"></div><div class="cm-lvl" aria-hidden="true" hidden></div>' +
    '<div class="cm-bot"><div class="cm-grid"></div><div class="cm-ll"></div><div class="cm-time"></div><div class="cm-tilt"></div><div class="cm-msg" aria-live="polite"></div></div>' +
    '<div class="cm-bar"><button type="button" class="cm-x" data-cm="x">Done</button><button type="button" class="cm-shut" data-cm="shut" aria-label="Take photo"></button><span class="cm-n"></span></div>';
  var C = { stream: null, open: false, n: 0, busy: false, pid: null };
  /* tilt: how far the camera points up or down (elev) and how far the picture leans (roll), from the motion sensor.
     The back camera looks along the phone's -z axis; its up component in the earth frame is -cos(beta)cos(gamma). */
  var T = { v: null, on: false };
  function onTilt(e) {
    if (e.beta == null || e.gamma == null || !isFinite(e.beta) || !isFinite(e.gamma)) return;
    var r = Math.PI / 180, b = e.beta * r, g = e.gamma * r;
    var elev = Math.asin(Math.max(-1, Math.min(1, -Math.cos(b) * Math.cos(g)))) / r;
    var so = W.screen && W.screen.orientation && typeof W.screen.orientation.angle === "number" ? W.screen.orientation.angle : (typeof W.orientation === "number" ? W.orientation : 0);
    var roll = Math.atan2(-Math.cos(b) * Math.sin(g), Math.sin(b)) / r - so;
    roll = ((roll + 540) % 360) - 180;
    T.v = { elev: +elev.toFixed(1), roll: +roll.toFixed(1), t: Date.now() };
  }
  function tiltOn() { if (!T.on) { T.on = true; T.v = null; W.addEventListener("deviceorientation", onTilt); } }
  function tiltOff() { if (T.on) { T.on = false; W.removeEventListener("deviceorientation", onTilt); } }
  function sgn(n) { return (n > 0 ? "+" : n < 0 ? "\u2212" : "\u00b1") + Math.abs(Math.round(n)); }
  function tiltText(t) { return t ? "Tilt " + sgn(t.elev) + "\u00b0 " + (Math.round(t.elev) > 0 ? "up" : Math.round(t.elev) < 0 ? "down" : "level") + " \u00b7 roll " + sgn(t.roll) + "\u00b0" : ""; }
  function llText(lat, lon) { return Math.abs(lat).toFixed(6) + "\u00b0 " + (lat < 0 ? "S" : "N") + "  " + Math.abs(lon).toFixed(6) + "\u00b0 " + (lon < 0 ? "W" : "E"); }
  function declText(d) { return d == null ? "" : "decl " + Math.abs(d).toFixed(1) + "\u00b0 " + (d < 0 ? "W" : "E"); }
  function tzText(d) { var o = -d.getTimezoneOffset(), a = Math.abs(o); return "UTC" + (o < 0 ? "\u2212" : "+") + ("0" + Math.floor(a / 60)).slice(-2) + ":" + ("0" + a % 60).slice(-2); }
  function hms(d, utc) { var p = function (n) { return ("0" + n).slice(-2); }; return utc ? p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds()) : p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()); }
  function ymd(d, utc) { var p = function (n) { return ("0" + n).slice(-2); }; return utc ? d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) : d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
  /* grid azimuth: true azimuth minus UTM grid convergence for the zone in the MGRS grid (not in the polar UPS areas) */
  function gridAz(lat, lon, grid, hd) {
    var z = /^(\d{1,2})[C-X]/.exec(String(grid || "")); if (!z || !hd || hd.tru == null || Math.abs(lat) > 84) return null;
    var r = Math.PI / 180, lon0 = +z[1] * 6 - 183, conv = Math.atan(Math.tan((lon - lon0) * r) * Math.sin(lat * r)) / r;
    return { az: +((((hd.tru - conv) % 360) + 360) % 360).toFixed(1), conv: +conv.toFixed(2) };
  }
  /* a heading strip across the top of the picture: ticks every 5 degrees, numbers every 15, the reading under the center mark */
  function tape(cv, a) {
    var w = cv.clientWidth || 320, h = 34, dpr = W.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    var x = cv.getContext("2d"); if (!x) return;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
    if (a == null) return;
    var span = 90, ppd = w / span, lo = Math.floor((a - span / 2) / 5) * 5;
    x.font = "600 11px 'IBM Plex Mono',monospace"; x.textAlign = "center"; x.lineWidth = 1.5; x.shadowColor = "#000"; x.shadowBlur = 2;
    for (var d = lo; d <= a + span / 2; d += 5) {
      var px = w / 2 + (d - a) * ppd, n = ((d % 360) + 360) % 360, big = n % 15 === 0;
      x.strokeStyle = x.fillStyle = "#fff";
      x.beginPath(); x.moveTo(px, h - 1); x.lineTo(px, h - (big ? 12 : 6)); x.stroke();
      if (big) { var lab = { 0: "N", 90: "E", 180: "S", 270: "W" }[n]; if (lab) x.fillStyle = "#ffd43b"; x.fillText(lab || deg3(n), px, h - 15); }
    }
    x.fillStyle = "#ffd43b"; x.beginPath(); x.moveTo(w / 2 - 6, 0); x.lineTo(w / 2 + 6, 0); x.lineTo(w / 2, 8); x.closePath(); x.fill();
  }
  function camPaint() {
    if (!C.open) return;
    var hd = S.hd, f = S.fix, a = hd ? (hd.mag != null ? hd.mag : hd.tru) : null;
    cam.querySelector(".cm-hd").textContent = a != null ? deg3(a) + "\u00b0 " + (hd.mag != null ? "M" : "T") : "No heading";
    var pl = S.centre ? map.getCenter() : null, la = pl ? pl.lat : f ? f.lat : null, lo = pl ? pl.lng : f ? f.lon : null, gr = la != null ? A.fmt(la, lo, "mgrs") : "";
    var gz = la != null ? gridAz(la, lo, gr, hd) : null;
    cam.querySelector(".cm-hd2").textContent = a != null ? Math.round((((a % 360) + 360) % 360) * MIL) + " mils" + (hd.tru != null && hd.mag != null ? " \u00b7 " + deg3(hd.tru) + "\u00b0 T" : "") + (gz ? " \u00b7 " + deg3(gz.az) + "\u00b0 G" : "") + (hd.decl != null && hd.mag != null ? " \u00b7 " + declText(hd.decl) : "") + (hd.acc != null ? " \u00b7 \u00b1" + hd.acc + "\u00b0" : "") + (hd.basis === "top" ? " \u00b7 hold the phone upright" : "") : (S.hdeny ? "compass not allowed" : "no compass reading");
    tape(cam.querySelector(".cm-tape"), a);
    cam.querySelector(".cm-grid").textContent = la == null ? (S.gerr || "Waiting for GPS\u2026") : gr + (pl ? "  map center" : "  \u00b1" + Math.round(f.acc) + " m");
    cam.querySelector(".cm-ll").textContent = la == null ? "" : llText(la, lo) + (f && !pl && f.alt != null ? " \u00b7 alt " + Math.round(f.alt) + " m" + (f.altAcc != null ? " \u00b1" + Math.round(f.altAcc) : "") : "");
    var now = new Date();
    cam.querySelector(".cm-time").textContent = hms(now, true) + "Z \u00b7 " + hms(now, false) + " local (" + tzText(now) + ") \u00b7 " + ymd(now, true);
    var tv = T.v && Date.now() - T.v.t < 3000 ? T.v : null, lv = cam.querySelector(".cm-lvl");
    cam.querySelector(".cm-tilt").textContent = tv ? tiltText(tv) : "";
    lv.hidden = !tv; if (tv) { lv.style.transform = "rotate(" + (-tv.roll) + "deg)"; lv.classList.toggle("ok", Math.abs(tv.roll) < 2); }
    cam.querySelector(".cm-shut").disabled = !(f || S.centre) || C.busy;
    cam.querySelector(".cm-n").textContent = C.n ? C.n + " saved" : "";
  }
  function camOpen() {
    var md = W.navigator.mediaDevices;
    if (!md || !md.getUserMedia) { toast("This browser cannot show the camera inside OSAP. Use Phone camera app."); return; }
    C.n = 0; C.busy = false; C.open = true; sn.hidden = true; cam.hidden = false; tiltOn();
    cam.querySelector(".cm-msg").textContent = "Starting camera\u2026"; camPaint();
    md.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false }).then(function (st) {
      if (!C.open) { st.getTracks().forEach(function (t) { t.stop(); }); return; }
      C.stream = st; var v = cam.querySelector("video"); v.srcObject = st;
      var pl = v.play && v.play(); if (pl && pl.catch) pl.catch(function () {});
      cam.querySelector(".cm-msg").textContent = "";
    }, function (e) {
      cam.querySelector(".cm-msg").textContent = (e && e.name === "NotAllowedError" ? "Camera not allowed for this site." : "Camera would not start (" + (e && (e.name || e.message) || "error") + ").") + " Press Done and use Phone camera app.";
    });
  }
  /* the point editor's Take photo: the OSAP camera, each shot added to that point (not a new point) */
  function camFor(pid) {
    if (!find(pid)) return;
    flush(); C.pid = pid; sn.hidden = true; sensorsOn(); camOpen();
  }
  function camStop() { tiltOff(); if (C.stream) C.stream.getTracks().forEach(function (t) { t.stop(); }); C.stream = null; var v = cam.querySelector("video"); if (v) v.srcObject = null; }
  function camClose() {
    if (!C.open) return;
    C.open = false; cam.hidden = true; camStop();
    if (C.pid) { var pid = C.pid; C.pid = null; snClose(); if (cur === pid) edPaint(); }
    else if (C.n) snClose(); else { sn.hidden = false; snPaint(); }
  }
  /* the still: the camera's own photo when the browser offers it, otherwise the video frame at full size */
  function grab() {
    var tr = C.stream && C.stream.getVideoTracks()[0], v = cam.querySelector("video");
    function frame() {
      return new Promise(function (res, rej) {
        if (!v.videoWidth) { rej(new Error("no picture yet")); return; }
        var cv = D.createElement("canvas"); cv.width = v.videoWidth; cv.height = v.videoHeight;
        cv.getContext("2d").drawImage(v, 0, 0);
        cv.toBlob(function (b) { if (b) res({ blob: b, how: "OSAP camera, video frame " + cv.width + "\u00d7" + cv.height }); else rej(new Error("frame not saved")); }, "image/jpeg", 0.95);
      });
    }
    if (tr && W.ImageCapture) {
      try { var ic = new W.ImageCapture(tr); return ic.takePhoto().then(function (b) { if (!b || !b.size) throw new Error("empty"); return { blob: b, how: "OSAP camera, camera still (takePhoto)" }; }).catch(frame); } catch (e) {}
    }
    return frame();
  }
  /* the copy with data: the original drawn on a canvas with the readings saved beside it (geo), as a new JPEG.
     The text is made only from geo, so the picture and the saved record say the same thing. */
  function picOf(blob) {
    if (W.createImageBitmap) return W.createImageBitmap(blob).catch(function () { return imgOf(blob); });
    return imgOf(blob);
  }
  function imgOf(blob) {
    return new Promise(function (res, rej) { var u = URL.createObjectURL(blob), im = new Image(); im.onload = function () { URL.revokeObjectURL(u); res(im); }; im.onerror = function () { URL.revokeObjectURL(u); rej(new Error("photo would not open")); }; im.src = u; });
  }
  function burnLines(geo, h, when) {
    var hd = geo.heading, pos = geo.pos, d = new Date(Date.parse(geo.at.replace(" ", "T"))), L1 = [];
    if (hd) { var a = hd.mag != null ? hd.mag : hd.tru;
      L1.push(deg3(a) + "\u00b0 " + (hd.mag != null ? "M" : "T") + "  " + Math.round((((a % 360) + 360) % 360) * MIL) + " mils" + (hd.tru != null && hd.mag != null ? "  |  " + deg3(hd.tru) + "\u00b0 T" : "") + (hd.grid != null ? "  |  " + deg3(hd.grid) + "\u00b0 G" : "") + (hd.decl != null && hd.mag != null ? "  |  " + declText(hd.decl) : "") + (hd.acc != null ? "  \u00b1" + hd.acc + "\u00b0" : "") + (hd.basis === "top" ? "  (phone flat: top edge)" : "")); }
    else L1.push("No compass reading");
    L1.push(geo.grid + (pos.acc != null ? "  \u00b1" + pos.acc + " m" : "  map center, no GPS fix"));
    L1.push(llText(geo.lat, geo.lon) + (pos.alt != null ? "  |  alt " + pos.alt + " m" + (pos.altAcc != null ? " \u00b1" + pos.altAcc : "") + " (ellipsoid)" : ""));
    L1.push(ymd(d, true) + " " + hms(d, true) + "Z  |  " + ymd(d, false) + " " + hms(d, false) + " local (" + tzText(d) + ")");
    L1.push((geo.tilt ? tiltText(geo.tilt) + "  |  " : "") + "OSAP " + when + (h ? "  |  original SHA-256 " + h.slice(0, 16) + "\u2026" : ""));
    return L1;
  }
  function burn(blob, geo, h, when) {
    return picOf(blob).then(function (im) {
      var w = im.width || im.naturalWidth, ht = im.height || im.naturalHeight;
      if (!w || !ht) throw new Error("photo has no size");
      var k = Math.min(1, Math.sqrt(16000000 / (w * ht))), cw = Math.round(w * k), ch = Math.round(ht * k);
      var cv = D.createElement("canvas"); cv.width = cw; cv.height = ch;
      var x = cv.getContext("2d"); if (!x) throw new Error("no canvas");
      x.drawImage(im, 0, 0, cw, ch); if (im.close) im.close();
      var lines = burnLines(geo, h, when), u = Math.max(12, Math.round(Math.min(cw, ch) * 0.032)), pad = Math.round(u * 0.6), lh = Math.round(u * 1.3);
      var fam = "'IBM Plex Mono',ui-monospace,Menlo,Consolas,monospace";
      /* shrink the text until the longest line fits the width */
      for (var i = 0; i < 8; i++) { x.font = "600 " + u + "px " + fam; var mx = 0; lines.forEach(function (s) { mx = Math.max(mx, x.measureText(s).width); }); if (mx + pad * 2 <= cw || u <= 10) break; u = Math.max(10, Math.floor(u * (cw - pad * 2) / mx)); lh = Math.round(u * 1.3); }
      var bh = pad * 2 + lh * lines.length;
      x.fillStyle = "rgba(0,0,0,.55)"; x.fillRect(0, ch - bh, cw, bh);
      x.textBaseline = "top"; x.shadowColor = "#000"; x.shadowBlur = Math.max(2, u / 6);
      lines.forEach(function (s, j) { x.font = (j < 2 ? "700 " : "600 ") + u + "px " + fam; x.fillStyle = j === 0 ? "#ffd43b" : "#fff"; x.fillText(s, pad, ch - bh + pad + j * lh); });
      /* the aim mark where the screen reticle was */
      var cx = cw / 2, cy = ch / 2, rr = Math.round(Math.min(cw, ch) * 0.035);
      x.strokeStyle = "rgba(255,255,255,.85)"; x.lineWidth = Math.max(2, rr / 12);
      x.beginPath(); x.arc(cx, cy, rr, 0, Math.PI * 2); x.moveTo(cx - rr * 1.5, cy); x.lineTo(cx + rr * 1.5, cy); x.moveTo(cx, cy - rr * 1.5); x.lineTo(cx, cy + rr * 1.5); x.stroke();
      return new Promise(function (res, rej) { cv.toBlob(function (b) { if (b) res({ blob: b, tool: "OSAP data overlay v1 (canvas, JPEG 0.92)", what: "grid, azimuth, position, time" + (geo.tilt ? ", tilt" : "") + " drawn on a copy of the original" }); else rej(new Error("copy not saved")); }, "image/jpeg", 0.92); });
    });
  }
  cam.addEventListener("click", function (e) {
    var b = e.target.closest("[data-cm]"); if (!b) return;
    var k = b.getAttribute("data-cm");
    if (k === "x") camClose();
    else if (k === "shut" && !b.disabled && !C.busy) {
      var shot = shotNow(); C.busy = true; camPaint();
      cam.classList.add("flash"); setTimeout(function () { cam.classList.remove("flash"); }, 160);
      grab().then(function (g) {
        var tz = new Date(shot.t).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
        var ty = g.blob.type || "image/jpeg", ext = /png/.test(ty) ? ".png" : /webp/.test(ty) ? ".webp" : ".jpg";
        var file = new File([g.blob], "OSAP-" + tz + ext, { type: ty, lastModified: shot.t });
        return savePhoto([file], shot, S.hd, { pid: C.pid, how: g.how, overlay: "grid, azimuth, position, time and tilt shown on screen while aiming and drawn on a separate copy; the original is unchanged" }, function (b, geo, h) { return burn(b, geo, h, "readings at the shutter"); });
      }).then(function (pt) { C.busy = false; if (pt) C.n++; camPaint(); }, function (er) { C.busy = false; cam.querySelector(".cm-msg").textContent = "Photo not taken: " + (er && er.message || "error"); camPaint(); });
    }
  });
  D.addEventListener("visibilitychange", function () { if (D.visibilityState === "hidden" && C.open) camClose(); });

  /* ---------- styles ---------- */
  var st = D.createElement("style");
  st.textContent =
    "#pt-ed{position:absolute;top:0;right:0;bottom:30px;z-index:1005;width:min(360px,92%);display:flex;flex-direction:column;background:var(--surface,#fff);color:var(--ink,#222);box-shadow:-4px 0 18px rgba(0,0,0,.3);font-size:13px}" +
    "#pt-ed[hidden],#pt-view[hidden],#pt-snap[hidden]{display:none!important}" +
    "#pt-snap{position:absolute;top:0;right:0;z-index:1006;width:min(360px,92%);display:flex;flex-direction:column;background:var(--surface,#fff);color:var(--ink,#222);box-shadow:-4px 0 18px rgba(0,0,0,.3);font-size:13px}" +
    "#pt-snap .pt-h{display:flex;align-items:center;justify-content:space-between;padding:6px 8px 6px 14px;border-bottom:1px solid var(--line)}#pt-snap h2{font-size:15px;margin:0}" +
    "#pt-snap .pt-b{padding:10px 14px;overflow:auto}#pt-snap .obs{color:var(--muted);font-size:11.5px}" +
    ".sn-live{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin:0 0 6px}.sn-live dt{font-weight:600;font-size:12px}.sn-live dd{margin:0}.sn-live code{font:13px 'IBM Plex Mono',monospace}" +
    ".sn-take{min-height:52px;font-size:15px;flex:1 1 100%}.sn-app{flex:1 1 auto;min-height:44px;font-size:13px}.sn-take.off{opacity:.45;cursor:not-allowed}.pt-btn[hidden]{display:none}" +
    "#pt-cam{position:fixed;inset:0;z-index:5100;background:#000;color:#fff;font:600 15px/1.3 system-ui,-apple-system,sans-serif;text-shadow:0 1px 3px #000,0 0 2px #000}#pt-cam[hidden]{display:none!important}" +
    "#pt-cam video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}#pt-cam.flash video{opacity:.3}" +
    "#pt-cam .cm-top{position:absolute;top:calc(10px + env(safe-area-inset-top));left:0;right:0;text-align:center}#pt-cam .cm-hd{font:700 30px/1.1 'IBM Plex Mono',monospace}#pt-cam .cm-hd2{font-size:13px;padding:0 8px}" +
    "#pt-cam .cm-tape{display:block;width:min(360px,calc(100% - 32px));height:34px;margin:0 auto 2px}" +
    "#pt-cam .cm-lvl{position:absolute;left:30%;right:30%;top:50%;height:0;border-top:2px dashed rgba(255,255,255,.7);pointer-events:none}#pt-cam .cm-lvl.ok{border-top:2px solid #69db7c}#pt-cam .cm-lvl[hidden]{display:none}" +
    "#pt-cam .cm-ll,#pt-cam .cm-tilt{font:600 13px/1.3 'IBM Plex Mono',monospace}" +
    "#pt-cam .cm-ret{position:absolute;left:50%;top:50%;width:64px;height:64px;margin:-32px 0 0 -32px;border:2px solid rgba(255,255,255,.85);border-radius:50%;box-shadow:0 0 3px #000}" +
    "#pt-cam .cm-ret:before,#pt-cam .cm-ret:after{content:'';position:absolute;background:rgba(255,255,255,.85)}#pt-cam .cm-ret:before{left:50%;top:-14px;bottom:-14px;width:2px;margin-left:-1px}#pt-cam .cm-ret:after{top:50%;left:-14px;right:-14px;height:2px;margin-top:-1px}" +
    "#pt-cam .cm-bot{position:absolute;left:12px;right:12px;bottom:calc(104px + env(safe-area-inset-bottom))}#pt-cam .cm-grid{font:700 20px/1.2 'IBM Plex Mono',monospace}#pt-cam .cm-time{font-size:13px}#pt-cam .cm-msg{font-size:13px;color:#ffd43b}" +
    "#pt-cam .cm-bar{position:absolute;left:0;right:0;bottom:0;height:calc(96px + env(safe-area-inset-bottom));padding-bottom:env(safe-area-inset-bottom);display:flex;align-items:center;justify-content:space-between;padding-left:18px;padding-right:18px;background:rgba(0,0,0,.45)}" +
    "#pt-cam .cm-x{min-width:72px;min-height:44px;border:1px solid #888;border-radius:8px;background:#222;color:#fff;font:600 15px system-ui,sans-serif}" +
    "#pt-cam .cm-shut{width:72px;height:72px;border-radius:50%;border:5px solid #fff;background:#e9ecef;box-shadow:0 0 0 2px #000;cursor:pointer}#pt-cam .cm-shut:disabled{opacity:.35}#pt-cam .cm-n{min-width:72px;text-align:right;font-size:13px}" +
    ".pt-azrow{display:flex;align-items:center;gap:8px}.pt-azrow input{width:90px!important;flex:0 0 auto}.pt-az[hidden]{display:none}" +
    "#pt-ed .pt-h{display:flex;align-items:center;justify-content:space-between;padding:6px 8px 6px 14px;border-bottom:1px solid var(--line)}#pt-ed h2{font-size:15px;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    "#pt-ed .pt-b{flex:1;overflow:auto;padding:10px 14px}#pt-ed h3{font-size:13px;margin:12px 0 6px}#pt-ed .obs{color:var(--muted);font-size:11.5px;font-weight:400}" +
    ".pt-ic{width:36px;height:36px;border:0;border-radius:6px;background:none;color:inherit;font-size:22px;line-height:1;cursor:pointer}" +
    ".pt-f{display:flex;flex-direction:column;gap:3px;margin:0 0 8px}.pt-f span{font-weight:600;font-size:12px}" +
    ".pt-f input,.pt-f textarea{font:inherit;font-size:14px;padding:7px 8px;border:1px solid var(--line);border-radius:5px;background:var(--surface,#fff);color:var(--ink,#222);box-sizing:border-box;width:100%;resize:vertical}" +
    "@media (pointer:coarse){.pt-f input,.pt-f textarea{font-size:16px}}" +
    ".pt-grid code{font:12px/1.5 'IBM Plex Mono',monospace;display:inline-block;margin:0 8px 6px 0}" +
    ".pt-phs,.atk-pph{display:flex;flex-wrap:wrap;gap:6px}.atk-pph{margin:6px 0;min-height:58px}" +
    ".pt-th{position:relative;display:inline-block}.pt-th [data-ph]{display:block;padding:0;border:1px solid var(--line);border-radius:5px;background:#000;cursor:zoom-in;overflow:hidden}" +
    ".pt-th img{display:block;width:76px;height:76px;object-fit:cover}.atk-pph .pt-th img{width:56px;height:56px}" +
    ".pt-thx{position:absolute;top:-6px;right:-6px;width:24px;height:24px;border-radius:50%;border:2px solid #fff;background:#c92a2a;color:#fff;font:700 15px/1 system-ui,sans-serif;cursor:pointer;padding:0}" +
    ".pt-add{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 6px}.pt-osc[hidden]{display:none}" +
    ".pt-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 14px;border:1px solid var(--line);border-radius:6px;background:var(--surface,#fff);color:var(--ink,#222);font:600 13px system-ui,-apple-system,sans-serif;cursor:pointer;text-decoration:none;overflow:hidden}" +
    ".pt-btn.pri{background:#0b7285;border-color:#0b7285;color:#fff}.pt-btn.dng{color:#c92a2a;border-color:#c92a2a}" +
    ".pt-btn input[type=file]{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer;font-size:0}" +
    "#pt-ed .pt-foot{display:flex;justify-content:space-between;gap:8px;padding:8px 14px;border-top:1px solid var(--line)}" +
    "#pt-view{position:fixed;inset:0;z-index:5000;background:rgba(0,0,0,.92);color:#eee;display:flex;flex-direction:column;font:13px/1.45 system-ui,-apple-system,sans-serif}" +
    "#pt-view .pt-vimg{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:8px}#pt-view img{max-width:100%;max-height:100%;object-fit:contain}" +
    "#pt-view .pt-vmeta{padding:6px 14px;word-break:break-all}#pt-view code{font:11.5px 'IBM Plex Mono',monospace;color:#8fd3e0}#pt-view .obs{color:#aaa}" +
    "#pt-view .pt-vbar{display:flex;gap:8px;justify-content:flex-end;padding:8px 14px calc(8px + env(safe-area-inset-bottom))}#pt-view .pt-btn{background:#222;color:#eee;border-color:#555}#pt-view .pt-btn.pri{background:#0b7285;border-color:#0b7285}#pt-view .pt-btn.dng{color:#ff8787;border-color:#ff8787}" +
    ".atk-pt .atk-cam{vertical-align:-1px}" +
    ".pt-icb{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;padding:4px 10px;border:1px solid var(--line);border-radius:6px;background:var(--surface,#fff);color:inherit;font:13px system-ui,-apple-system,sans-serif;text-align:left;cursor:pointer}" +
    ".pt-icb[hidden]{display:none}.pt-icp{flex:0 0 44px;display:flex;align-items:center;justify-content:center}.pt-icp svg{max-width:44px;max-height:40px}.pt-icl{flex:1;min-width:0}.pt-icc{color:#0b7285;font-weight:600}" +
    ".pt-icd{display:block;width:12px;height:12px;background:#15aabf;border:2px solid #fff;transform:rotate(45deg);box-shadow:0 1px 3px rgba(0,0,0,.5)}" +
    "@media (max-width:700px){#pt-snap{left:0;right:0;top:auto;bottom:30px;width:auto;border-radius:12px 12px 0 0;box-shadow:0 -4px 18px rgba(0,0,0,.3)}#pt-ed{left:0;right:0;top:auto;width:auto;max-height:80%;border-radius:12px 12px 0 0;box-shadow:0 -4px 18px rgba(0,0,0,.3)}}";
  D.head.appendChild(st);
  mapEl.appendChild(ed); mapEl.appendChild(sn); D.body.appendChild(vw); D.body.appendChild(cam);
  W.addEventListener("hashchange", function () { if (!ed.hidden) edClose(); if (!sn.hidden) snClose(); });

  W.OSAP_POINTS = { edit: edit, close: edClose, thumbs: function (el, pid) { return thumbs(el, pid, false); }, forget: forget, add: addFiles, photos: photosOf, view: view, snap: snap, snapClose: snClose, camera: camOpen, cameraFor: camFor, cameraClose: camClose };
  /* osap-atak.js drew the points before this file loaded: draw again so their popups get the photo strip and Edit */
  P.draw(); P.paint();
})();
