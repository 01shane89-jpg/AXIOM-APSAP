/* AXIOM OSAP · Planes in satellite pictures: runs the detector (assets/osap-planes-lib.js) off the page's thread, so the map
   and the window stay usable while a 30 x 30 km area (four 3,000 x 3,000 bands) is searched. One message in, one out:
   in { id, b02, b08, b03, b04, w, h, off }  ->  out { id, res } or { id, error }.
   Landsat 8 and 9: in { id, kind: "landsat", blue, coastal, nir08, red, green, swir22, swir16, w, h } (rules l89planes-v1). */
importScripts("osap-planes-lib.js");
self.onmessage = function (e) {
  var m = e.data || {};
  try { var LB = self.OSAP_PLANES_LIB; self.postMessage({ id: m.id, res: m.kind === "landsat" ? LB.landsat.detect(m) : LB.detect(m) }); }
  catch (err) { self.postMessage({ id: m.id, error: String(err && err.message || err) }); }
};
