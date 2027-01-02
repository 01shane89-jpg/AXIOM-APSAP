/* AXIOM OSAP: a 360° street picture you can turn (asked for by a daily geolocator, 31 Dec 2026: "is the panorama layer working now?";
   owner the same day). Opened from a 360° picture of the Street pictures layer (assets/osap-streetpics.js), as a panel along the
   bottom of the map, so the map stays in view above it. Drag, or use the arrow keys, to look round; scroll, pinch, + and - zoom.
   - The picture is drawn on the inside of a ball with WebGL: no library, and nothing new leaves the page but the picture's own address.
   - The smaller size shows first and the source's full size replaces it when it arrives, kept to what the device can draw.
   - Mapillary works out how each camera was tilted: with that the horizon is level and the direction is the picture's own. The other
     sources give only a direction (or none, and then the panel says so and draws nothing on the map).
   - A picture that is not a full turn, or a browser that cannot draw it, is said, with the flat picture as a link.
   window.OSAP_PANO { open(o), close(), state() }; o = { urls: [small, full], hd (degrees or null), rot (Mapillary's rotation or null),
   title, credit, flat, page, pageName, host (element), turned(hd or null, fov), closed() }; module.exports = core (tests/pano.test.mjs). */
(function (root) {
  "use strict";
  var RAD = Math.PI / 180, FMIN = 20, FMAX = 100;
  function wrap(d) { return ((d % 360) + 360) % 360; }
  /* rows: the camera's right, down and forward, as east, north and up. From Mapillary's axis-angle rotation, or level and facing hd */
  function camera(hd, rot) {
    if (rot && rot.length === 3 && rot.every(function (v) { return isFinite(v); })) {
      var t = Math.sqrt(rot[0] * rot[0] + rot[1] * rot[1] + rot[2] * rot[2]);
      if (t > 1e-6) {
        var x = rot[0] / t, y = rot[1] / t, z = rot[2] / t, c = Math.cos(t), s = Math.sin(t), k = 1 - c;
        return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
      }
    }
    var h = (hd || 0) * RAD; return [Math.cos(h), -Math.sin(h), 0, 0, 0, -1, Math.sin(h), Math.cos(h), 0];
  }
  /* the direction (east, north, up) through a point of the screen: px, py from -1 to 1 (right, up) */
  function ray(yaw, pitch, fov, aspect, px, py) {
    var t = Math.tan(fov * RAD / 2), sy = Math.sin(yaw * RAD), cy = Math.cos(yaw * RAD), sp = Math.sin(pitch * RAD), cp = Math.cos(pitch * RAD), a = px * t, b = py * t / aspect;
    return [sy * cp + a * cy - b * sy * sp, cy * cp - a * sy - b * cy * sp, sp + b * cp];
  }
  /* where that direction falls in the picture: u, v from 0 to 1 (left, top); tall = the picture's own height as part of a full 2:1 one */
  function uv(M, d, tall) {
    var x = M[0] * d[0] + M[1] * d[1] + M[2] * d[2], y = M[3] * d[0] + M[4] * d[1] + M[5] * d[2], z = M[6] * d[0] + M[7] * d[1] + M[8] * d[2], n = Math.sqrt(x * x + y * y + z * z);
    return [0.5 + Math.atan2(x, z) / (2 * Math.PI), 0.5 + Math.asin(Math.max(-1, Math.min(1, y / n))) / Math.PI / (tall || 1)];
  }
  /* a full turn is twice as wide as high, or wider when the sky and ground are cut off; anything narrower is not a full turn */
  function tallOf(w, h) { var r = w / h; return r >= 1.9 && r <= 8 ? Math.min(1, 2 / r) : 0; }
  var core = { camera: camera, ray: ray, uv: uv, tallOf: tallOf, wrap: wrap };
  if (typeof module === "object" && module.exports) { module.exports = core; return; }
  var W = root, D = W.document, NAME = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"], el = null, S = null;
  function sh(gl, type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("shader"); return s; }
  function setup(cv) {
    var gl = cv.getContext("webgl", { antialias: false, alpha: false }); if (!gl) return null;
    var hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT); if (!hp || !hp.precision) return null;
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl, gl.VERTEX_SHADER, "attribute vec2 a;varying vec2 q;void main(){q=a;gl_Position=vec4(a,0.,1.);}"));
    /* the same sums as ray() and uv() */
    gl.attachShader(p, sh(gl, gl.FRAGMENT_SHADER, "precision highp float;varying vec2 q;uniform sampler2D t;uniform vec3 F,X,Y,r,d,f;uniform float tall;" +
      "void main(){vec3 w=normalize(F+q.x*X+q.y*Y);vec3 c=vec3(dot(r,w),dot(d,w),dot(f,w));" +
      "vec2 u=vec2(.5+atan(c.x,c.z)/6.283185307,.5+asin(clamp(c.y,-1.,1.))/3.141592654/tall);" +
      "gl_FragColor=u.y<0.||u.y>1.?vec4(.07,.09,.11,1.):vec4(texture2D(t,u).rgb,1.);}"));
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null; gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var a = gl.getAttribLocation(p, "a"); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(function (x) { gl.texParameteri(gl.TEXTURE_2D, x[0], x[1]); });
    var U = {}; ["F", "X", "Y", "r", "d", "f", "tall"].forEach(function (n) { U[n] = gl.getUniformLocation(p, n); });
    return { gl: gl, U: U };
  }
  function phone() { return W.matchMedia && W.matchMedia("(pointer:coarse)").matches; }
  /* the picture as a texture, made smaller when it is more than the device should hold */
  function upload(im) {
    var gl = S.g.gl, w = im.naturalWidth, h = im.naturalHeight, cap = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), phone() ? 4096 : 8192), src = im;
    if (w > cap) { src = D.createElement("canvas"); src.width = cap; src.height = Math.round(h * cap / w); src.getContext("2d").drawImage(im, 0, 0, src.width, src.height); }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
    if (src !== im) src.width = src.height = 1;   /* hands the memory back at once */
    if (gl.getError()) throw new Error("texture");
  }
  function msg(t, flat) {
    var m = el.querySelector(".pn-msg"); m.textContent = t; m.hidden = !t;
    if (t && flat && S.o.flat) { var a = D.createElement("a"); a.href = S.o.flat; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = "Open the flat picture"; m.appendChild(D.createTextNode(" ")); m.appendChild(a); }
  }
  function load(i) {
    var me = S, urls = S.o.urls, im = new Image(); im.crossOrigin = "anonymous"; im.referrerPolicy = "no-referrer"; me.im = im;
    function next(why) {
      if (me !== S) return;
      if (i + 1 < urls.length) { load(i + 1); return; }
      me.busy = false; if (me.w) note(why === "small" ? "" : "Full size did not load"); else msg(why === "part" ? "This picture is not a full turn, so it cannot be looked round in." : "The picture did not load.", true);
    }
    im.onload = function () {
      if (me !== S) return;
      var tall = tallOf(im.naturalWidth, im.naturalHeight); if (!tall) { next("part"); return; }
      try { upload(im); } catch (e) { next("draw"); return; }
      me.w = im.naturalWidth; me.tall = tall; me.im = null; msg(""); draw();
      if (i + 1 < urls.length) { note("Loading full size…"); load(i + 1); } else { me.busy = false; note(""); }
    };
    im.onerror = function () { next("net"); };
    im.src = urls[i];
  }
  function note(t) { var n = el.querySelector(".pn-note"); n.textContent = t; n.hidden = !t; }
  function draw() { if (S && !S.raf) S.raf = W.requestAnimationFrame(paint); }
  function paint() {
    if (!S) return; S.raf = 0;
    var cv = el.querySelector("canvas"), r = Math.min(2, W.devicePixelRatio || 1), w = Math.round(cv.clientWidth * r), h = Math.round(cv.clientHeight * r), hd = S.o.hd == null ? null : wrap(S.yaw);
    el.querySelector(".pn-hd").textContent = hd == null ? "Direction not given" : "Looking " + NAME[Math.round(hd / 45) % 8] + " " + Math.round(hd) % 360 + "°";
    if (S.o.turned) S.o.turned(hd, S.fov);
    if (!w || !h || !S.w) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    var gl = S.g.gl, U = S.g.U, asp = w / h, c = ray(S.yaw, S.pitch, S.fov, asp, 0, 0), x = ray(S.yaw, S.pitch, S.fov, asp, 1, 0), y = ray(S.yaw, S.pitch, S.fov, asp, 0, 1), M = S.M;
    gl.viewport(0, 0, w, h);
    gl.uniform3f(U.F, c[0], c[1], c[2]); gl.uniform3f(U.X, x[0] - c[0], x[1] - c[1], x[2] - c[2]); gl.uniform3f(U.Y, y[0] - c[0], y[1] - c[1], y[2] - c[2]);
    gl.uniform3f(U.r, M[0], M[1], M[2]); gl.uniform3f(U.d, M[3], M[4], M[5]); gl.uniform3f(U.f, M[6], M[7], M[8]); gl.uniform1f(U.tall, S.tall);
    gl.drawArrays(gl.TRIANGLES, 0, 3); S.drawn = (S.drawn || 0) + 1;
  }
  function look(dy, dp, z) { if (!S) return; S.yaw = wrap(S.yaw + dy); S.pitch = Math.max(-85, Math.min(85, S.pitch + dp)); if (z) S.fov = Math.max(FMIN, Math.min(FMAX, S.fov * z)); draw(); }
  function build() {
    el = D.createElement("section"); el.id = "osap-pano"; el.className = "leaflet-control";   /* the map leaves taps on its controls alone (index.html, clicks on map dots) */
    el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "360° street picture");
    el.innerHTML = '<div class="pn-top"><span class="pn-t"><b class="pn-title"></b><span class="pn-hd"></span></span><span class="pn-note" role="status" hidden></span><span class="pn-btns">' +
      '<button type="button" data-pn="big" aria-pressed="false">Larger</button><button type="button" data-pn="x" aria-label="Close the 360° picture" title="Close (Esc)">×</button></span></div>' +
      '<canvas tabindex="0" role="img" aria-label="360° street picture. Use the arrow keys to look round, plus and minus to zoom."></canvas><span class="pn-zoom"><button type="button" data-pn="in" aria-label="Zoom in" title="Zoom in (+)">+</button><button type="button" data-pn="out" aria-label="Zoom out" title="Zoom out (-)">−</button></span><p class="pn-msg" role="status"></p><p class="pn-cred"></p>';
    ["click", "dblclick", "mousedown", "mouseup", "mousemove", "mouseover", "mouseout", "pointerdown", "pointermove", "pointerup", "touchstart", "touchmove", "touchend", "wheel", "contextmenu", "keypress"].forEach(function (t) { el.addEventListener(t, function (e) { e.stopPropagation(); }, { passive: true }); });
    el.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-pn]"), k = b && b.getAttribute("data-pn"); if (!k) return;
      if (k === "x") close(); else if (k === "in") look(0, 0, 0.8); else if (k === "out") look(0, 0, 1.25);
      else { var on = el.classList.toggle("big"); b.setAttribute("aria-pressed", on); b.textContent = on ? "Smaller" : "Larger"; draw(); }
    });
    var cv = el.querySelector("canvas"), pt = {}, gap = 0;
    function many() { return Object.keys(pt); }
    function apart() { var k = many(); return Math.hypot(pt[k[0]][0] - pt[k[1]][0], pt[k[0]][1] - pt[k[1]][1]); }
    cv.addEventListener("pointerdown", function (e) { pt[e.pointerId] = [e.clientX, e.clientY]; try { cv.setPointerCapture(e.pointerId); } catch (x) {} if (many().length === 2) gap = apart(); });
    cv.addEventListener("pointermove", function (e) {
      var o = pt[e.pointerId]; if (!o || !S) return; var k = many().length, dx = e.clientX - o[0], dy = e.clientY - o[1]; pt[e.pointerId] = [e.clientX, e.clientY];
      if (k === 1) { var f = S.fov / (cv.clientWidth || 640); look(-dx * f, dy * f); } else if (k === 2) { var g = apart(); if (g > 10 && gap > 10) look(0, 0, gap / g); gap = g; }
    });
    ["pointerup", "pointercancel"].forEach(function (t) { cv.addEventListener(t, function (e) { delete pt[e.pointerId]; }); });
    cv.addEventListener("wheel", function (e) { e.preventDefault(); look(0, 0, Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.003)); }, { passive: false });
    el.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      var s = S ? S.fov / 8 : 0, k = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s], "+": [0, 0, 0.8], "=": [0, 0, 0.8], "-": [0, 0, 1.25] }[e.key];
      if (e.key === "Escape") close(); else if (k) look(k[0], k[1], k[2]); else return;
      e.preventDefault(); e.stopPropagation();
    });
    cv.addEventListener("webglcontextlost", function (e) { e.preventDefault(); if (!S) return; S.w = 0; if (S.im) { S.im.onload = S.im.onerror = null; S.im = null; } S.busy = false; el.querySelector(".pn-note").hidden = true; msg("This device ran short of memory for the picture. Close it and open it again.", true); });
    if (W.ResizeObserver) new W.ResizeObserver(draw).observe(cv);
    var css = D.createElement("style");
    css.textContent = "#osap-pano{position:absolute;float:none;margin:0;z-index:1002;left:8px;right:8px;bottom:0;height:min(52%,560px);display:flex;flex-direction:column;background:#121920;color:#fff;border-radius:10px 10px 0 0;overflow:hidden;box-shadow:0 -4px 18px rgba(0,0,0,.45);font:14px/1.35 'IBM Plex Sans',system-ui,sans-serif;cursor:default}" +
      "#osap-pano.big{height:100%;left:0;right:0;border-radius:0}#osap-pano[hidden]{display:none}#osap-pano .pn-top{display:flex;align-items:center;gap:12px;padding:4px 6px 4px 12px}#osap-pano .pn-t{display:flex;flex-wrap:wrap;gap:0 12px}#osap-pano .pn-zoom{position:absolute;right:10px;bottom:44px;display:flex;flex-direction:column;gap:4px}#osap-pano .pn-hd{font-variant-numeric:tabular-nums}#osap-pano .pn-note{color:#b8c4cc}" +
      "#osap-pano .pn-btns{margin-left:auto;display:flex;gap:4px}#osap-pano button{min-width:36px;height:36px;padding:0 10px;border:1px solid #4a5a68;border-radius:6px;background:#1f2a34;color:#fff;font:600 14px/1 inherit;cursor:pointer}#osap-pano button:hover{background:#2b3945}" +
      "#osap-pano button:focus-visible,#osap-pano canvas:focus-visible{outline:2px solid #7cc4f5;outline-offset:-2px}#osap-pano canvas{flex:1 1 0;min-height:0;width:100%;display:block;cursor:grab;touch-action:none}#osap-pano canvas:active{cursor:grabbing}" +
      "#osap-pano .pn-msg{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(90%,420px);margin:0;padding:10px 14px;border-radius:6px;background:#1f2a34;text-align:center}#osap-pano .pn-msg[hidden]{display:none}#osap-pano a{color:#9ad4ff}" +
      "#osap-pano .pn-cred{margin:0;padding:4px 12px 6px;font-size:12.5px;color:#cfd8de}@media (max-width:600px){#osap-pano .pn-zoom{bottom:72px}}@media (pointer:coarse){#osap-pano button{min-width:44px;height:44px}}";
    D.head.appendChild(css);
  }
  function close() {
    if (!S) return; var o = S.o, g = S.g; if (S.raf) W.cancelAnimationFrame(S.raf); if (S.im) { S.im.onload = S.im.onerror = null; S.im.src = ""; }
    S = null; if (g) { var x = g.gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }
    el.remove(); el = null; if (o.closed) o.closed();
  }
  function open(o) {
    close(); build(); (o.host || D.body).appendChild(el);
    var g = null; try { g = setup(el.querySelector("canvas")); } catch (e) {}
    var M = camera(o.hd, o.rot);
    S = { o: o, g: g, M: M, yaw: o.hd == null ? 0 : wrap(o.hd), pitch: 0, fov: 80, w: 0, tall: 1, busy: true, raf: 0 };
    el.querySelector(".pn-title").textContent = o.title || "360° picture";
    var cr = el.querySelector(".pn-cred"); cr.textContent = o.credit || "";
    if (o.page) { var a = D.createElement("a"); a.href = o.page; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = "Open on " + o.pageName; cr.appendChild(D.createTextNode(" · ")); cr.appendChild(a); }
    if (!g) { S.busy = false; msg("This browser cannot turn 360° pictures.", true); } else { msg("Loading the 360° picture…"); load(0); }
    draw(); try { el.querySelector("canvas").focus({ preventScroll: true }); } catch (e) {}
  }
  W.OSAP_PANO = { open: open, close: close, core: core, state: function () { return S ? { yaw: S.yaw, pitch: S.pitch, fov: S.fov, w: S.w, busy: S.busy, drawn: S.drawn || 0, level: !!S.o.rot } : null; } };
})(typeof window === "undefined" ? globalThis : window);
