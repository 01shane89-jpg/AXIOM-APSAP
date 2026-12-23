// Check this pass, on demand: the request rules shared by the owner-only function (netlify/functions/osap-satpass.mjs) and the
// job (.github/workflows/satpass-request.yml via tools/satpass_adsb.mjs --request). A request is checked in both places: the job
// never trusts what reached it as workflow input.
export class RequestError extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
export const FIRST_DAY = "2023-01-01", MAX_DEG = 3, MAX_ITEMS = 20, KEEP = 40;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

/** {sensor, items: [{id, t, bb?}], bb} -> the same, cleaned, plus day; throws RequestError */
export function checkRequest(b, now = Date.now()) {
  if (!b || typeof b !== "object") throw new RequestError("That is not a request the app makes.");
  const sensor = b.sensor === "landsat" ? "landsat" : b.sensor === "s2" ? "s2" : null;
  if (!sensor) throw new RequestError("Unknown satellite.");
  const its = Array.isArray(b.items) ? b.items : [];
  if (!its.length || its.length > MAX_ITEMS) throw new RequestError("A pass has 1 to " + MAX_ITEMS + " scenes.");
  const okBB = (x) => Array.isArray(x) && x.length === 4 && x.every(Number.isFinite) && x[0] >= -180 && x[2] <= 180 && x[1] >= -90 && x[3] <= 90 && x[2] > x[0] && x[3] > x[1];
  const items = its.map((i) => {
    if (!i || typeof i.id !== "string" || !/^[A-Za-z0-9_.-]{5,80}$/.test(i.id) || !Number.isFinite(i.t)) throw new RequestError("A scene in the request is not valid.");
    const o = { id: i.id, t: Math.round(i.t) };
    if (i.bb !== undefined) { if (!okBB(i.bb)) throw new RequestError("A scene box is not valid."); o.bb = i.bb.map((v) => +(+v).toFixed(4)); }
    return o;
  });
  const d = day(items[0].t);
  if (items.some((i) => day(i.t) !== d)) throw new RequestError("All scenes of a pass are on one day.");
  if (d < FIRST_DAY) throw new RequestError("adsb.lol history starts in 2023.");
  if (d >= day(now)) throw new RequestError("adsb.lol publishes " + d + " the morning after (UTC). Try again then.", 409);
  if (!okBB(b.bb) || b.bb[2] - b.bb[0] > MAX_DEG || b.bb[3] - b.bb[1] > MAX_DEG) throw new RequestError("The area must be a box up to " + MAX_DEG + " degrees across.");
  return { sensor, items, bb: b.bb.map((v) => +(+v).toFixed(4)), day: d };
}

/** satpass-req.json content with one request's result added (newest first, at most KEEP kept) */
export function addResult(prev, rid, r, ac, why, now = Date.now()) {
  const passes = (prev && Array.isArray(prev.passes) ? prev.passes : []).filter((p) => p.rid !== rid);
  const ts = r.items.map((i) => i.t);
  passes.unshift({ rid, key: "req:" + rid, sensor: r.sensor, t0: Math.min(...ts), t1: Math.max(...ts), items: r.items, bb: r.bb, at: new Date(now).toISOString(),
    ...(ac ? { state: "done", ac } : { state: "failed", why: why || "failed" }) });
  return { rules: "satpass-v1", area: "requests", at: new Date(now).toISOString(), credit: "Aircraft positions: adsb.lol (Open Database License)", passes: passes.slice(0, KEEP) };
}
