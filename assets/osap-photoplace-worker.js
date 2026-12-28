/* AXIOM OSAP · Find the place in a photo: runs the matcher (assets/osap-photoplace-lib.js) off the page's thread.
   in { id, kind: "coarse" | "fine", job } -> out { id, p } (progress 0..1), then { id, res } or { id, error }. OWNER-ONLY. */
importScripts("osap-photoplace-lib.js");
self.onmessage = function (e) {
  var m = e.data || {}, last = 0;
  function tick(p) { if (p - last > 0.02) { last = p; self.postMessage({ id: m.id, p: p }); } }
  try { self.postMessage({ id: m.id, res: self.OSAP_PHOTOPLACE_LIB[m.kind === "fine" ? "fine" : "coarse"](m.job, tick) }); }
  catch (err) { self.postMessage({ id: m.id, error: String(err && err.message || err) }); }
};
