/* AXIOM OSAP: reads the text in a photo, off the page's thread (used by assets/osap-photocheck.js, "Read the text in this photo").
   The page sends { script, bitmap }; this answers { step } while it works, then { lines: [{ text, conf, box }], ms } or { err }.
   The reader (ppu-paddle-ocr on ONNX Runtime, assets/vendor/ocr/) and its letter files come from this site only: every file is
   passed in as data, so the library's own download addresses are never used. The picture never leaves the device.
   Letter files: PP-OCR by PaddlePaddle. See NOTICE.md. */
"use strict";
var DIR = "vendor/ocr/", svc = null;
var FILES = { /* script: its letter file (.onnx) and list of characters (.txt) */
  latin: "rec-latin-v5", cjk: "rec-cjk-v6-tiny", cyrillic: "rec-cyrillic-v5", arabic: "rec-arabic-v5", korean: "rec-korean-v5", thai: "rec-thai-v5", devanagari: "rec-devanagari-v5"
};
function get(f, tally) {
  return fetch(DIR + f).then(function (r) {
    if (!r.ok) throw new Error("load");
    if (!r.body || !r.body.getReader) return r.arrayBuffer();
    var rd = r.body.getReader(), parts = [], n = 0;
    return (function next() {
      return rd.read().then(function (x) {
        if (x.done) { var u = new Uint8Array(n), o = 0; parts.forEach(function (p) { u.set(p, o); o += p.length; }); return u.buffer; }
        parts.push(x.value); n += x.value.length; tally(x.value.length); return next();
      });
    })();
  });
}
function gunzip(b) {
  var u = new Uint8Array(b, 0, 2);
  /* some servers unpack .gz on the way: gzip starts 1f 8b */
  return u[0] === 0x1f && u[1] === 0x8b ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : b;
}
function start(script) {
  var f = FILES[script]; if (!f) return Promise.reject(new Error("script"));
  var got = 0, last = -1;
  function tally(n) { got += n; var mb = Math.round(got / 1048576); if (mb !== last) { last = mb; postMessage({ step: "Loading the reader: " + mb + " MB" }); } }
  try { importScripts(DIR + "ppu-paddle-ocr-6.12.0.js"); } catch (e) { return Promise.reject(new Error("load")); }
  return Promise.all([get("ort-1.31.1.wasm.gz", tally).then(gunzip), get("det-v5-mobile.onnx", tally), get(f + ".onnx", tally), get(f + ".txt", tally)]).then(function (p) {
    var env = OCR.ort.env;
    env.wasm.wasmPaths = undefined; env.wasm.wasmBinary = p[0]; env.wasm.numThreads = 1; env.logLevel = "error";
    var s = new OCR.PaddleOcrService({ model: { detection: p[1], recognition: p[2], charactersDictionary: p[3] }, session: { executionProviders: ["wasm"] },
      detection: { paddingVertical: 0.6, paddingHorizontal: 0.6 } }); /* wider cuts than the default: tight ones lose the dots of Ї and Ü on capitals */
    return s.initialize().then(function () { return s; });
  });
}
/* pieces of one row that stand close together at the same height are one line (a town and its distance), so they are read as one */
function joinRow(boxes) {
  var out = [];
  boxes.map(function (b) { return { x: b.x, y: b.y, width: b.width, height: b.height }; }).sort(function (a, b) { return a.x - b.x; }).forEach(function (b) {
    var L = out.filter(function (L) {
      var low = Math.min(L.height, b.height), gap = b.x - (L.x + L.width);
      return Math.max(L.height, b.height) <= 1.6 * low && gap <= 0.5 * low && gap >= -1.2 * low && Math.abs(L.y + L.height / 2 - b.y - b.height / 2) <= 0.2 * low;
    })[0];
    if (!L) { out.push(b); return; }
    var X = Math.max(L.x + L.width, b.x + b.width), Y = Math.max(L.y + L.height, b.y + b.height);
    L.y = Math.min(L.y, b.y); L.width = X - L.x; L.height = Y - L.y;
  });
  return out;
}
/* one line cut out for reading: in grey (the reader looks at the red channel alone, where white on red is faint) and widened with
   mid grey to the shape the reader was trained on. Without that, short words and numbers are misread. */
function cut(c, b) {
  var x = Math.max(0, Math.round(b.x)), y = Math.max(0, Math.round(b.y)), w = Math.min(c.width - x, Math.round(b.width)), h = Math.min(c.height - y, Math.round(b.height));
  if (w < 2 || h < 2) return null;
  var W = h > 1.5 * w ? w : Math.max(w, Math.round(h * 6.7)), k = new OffscreenCanvas(W, h), g = k.getContext("2d", { willReadFrequently: true });
  g.drawImage(c, x, y, w, h, 0, 0, w, h);
  var im = g.getImageData(0, 0, w, h), d = im.data;
  for (var i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
  if (W > w) { g.fillStyle = "rgb(127,127,127)"; g.fillRect(0, 0, W, h); }
  g.putImageData(im, 0, 0);
  return k;
}
function readAll(s, c) {
  return s.detect(c).then(function (d) {
    var boxes = joinRow(d.boxes), out = [], i = 0;
    return (function next() {
      if (i >= boxes.length) return out;
      var b = boxes[i++], k = cut(c, b);
      if (boxes.length > 1) postMessage({ step: "Reading " + i + " of " + boxes.length });
      if (!k) return next();
      return s.recognizeBoxes(k, [{ x: 0, y: 0, width: k.width, height: k.height }]).then(function (r) {
        if (r[0] && r[0].text) out.push({ text: r[0].text, conf: r[0].confidence, box: b });
        return next();
      });
    })();
  });
}
if (typeof module === "object" && module.exports) module.exports = { joinRow: joinRow };
else onmessage = function (e) {
  var m = e.data, t0;
  if (!svc) svc = start(m.script); /* the page ends this worker after any error, so a retry starts clean */
  svc.then(function (s) {
    postMessage({ step: "Reading" }); t0 = performance.now();
    var c = new OffscreenCanvas(m.bitmap.width, m.bitmap.height); c.getContext("2d", { willReadFrequently: true }).drawImage(m.bitmap, 0, 0); m.bitmap.close();
    return readAll(s, c);
  }).then(function (r) {
    postMessage({ ms: Math.round(performance.now() - t0), lines: r });
  }, function (x) {
    postMessage({ err: t0 === undefined ? "The reader could not be loaded. Check your connection and try again." : "This picture could not be read. Try a smaller picture, or a crop of the sign." });
  });
};
