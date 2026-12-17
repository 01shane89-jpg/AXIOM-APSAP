// Rainbow reference database (Shane 16 Dec 2026: "create a database of the rainbow reading matched to the actual aircraft. This
// will enhance identifying type of AC"). Each row: one aircraft the rainbow detector found in a Sentinel-2 pass while it was
// broadcasting its position (ADS-B), with the detector's measurements and what the aircraft said about itself. OWNER ONLY:
// netlify/functions/osap-planeref.mjs answers every other account "Not found." (404), and the page scripts are locked assets
// (tools/locked.mjs "planeref").
//
// What it is and is not:
//   - Rows come from two places: the calibration bench (sealed seed file data/locked/planeref-seed.json, built by
//     tools/planeref_seed.mjs) and "Check this pass", where the owner adds finds the matcher tied to a broadcast. A row is a
//     measured find beside a broadcast, never a claim about an aircraft that was not broadcasting.
//   - Nothing here identifies anything by itself: the lookup (assets/osap-planeref-lib.js likely()) proposes look-alike
//     classes for a find, and a person decides.
//   - Pass summaries record, per searched pass, which broadcasting aircraft were found and which were missed, so the hit rate
//     by size, colour and height can be recomputed in OSAP at any time (docs/S2PLANES_CALIBRATION.md).
//
// Every change is a command with an op id (sending the same op again changes nothing) and leaves a decision record: actor,
// authority ("owner"), target, action, reason, version before and after, time. Rows are appended to monthly chunks with an
// etag-guarded write; setting a row aside (or back) writes its own record, so nothing is ever deleted.
//
// Records in the Netlify Blobs store "osap-planeref":
//   c/<yyyy-mm>       { rows: [...] } rows added that month (by the owner), each with its add decision
//   a/<row id>        { id, status: "aside" | "in", version, last } plus l/<row id>/<ver> decision records
//   p/<item id>       a pass summary: rules, sensor, time, heard aircraft found / missed
//   o/<op hash>       an op already done
export const SCHEMA = "osap-planeref/1", DECISION = "osap-planeref-decision/1", ROW = "planeref-v1";
export const MAX_ROWS = 20000, MAX_PASSES = 3000, MAX_HEARD = 400, MAX_REASON = 500, LOG_MAX = 100;
const OP_ID = /^[A-Za-z0-9_-]{8,64}$/;
export class RefError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new RefError(400, m);
const txt = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const num = (x, lo, hi, d = 3) => (typeof x === "number" && isFinite(x) && x >= lo && x <= hi ? +x.toFixed(d) : null);
const arr4 = (a, lo, hi) => (Array.isArray(a) && a.length === 4 ? a.map((v) => (v == null ? null : num(v, lo, hi))) : null);
const T_ISO = /^20[0-9]{2}-[01][0-9]-[0-3][0-9]T[0-9:.]{5,15}Z$/;
const TYPE = /^[A-Z0-9]{2,4}$/, HEX = /^[0-9a-f]{6}$/;

async function hash(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** A row as it may be stored: listed fields only, checked and bounded. Throws on anything that is not a matched find. */
export async function cleanRow(r) {
  if (!r || typeof r !== "object") throw bad("No row.");
  const m = r.m || {}, ac = r.ac || {}, fit = r.fit || {};
  const t = String(r.t || ""); if (!T_ISO.test(t)) throw bad("The row has no pass time.");
  const lat = num(r.lat, -90, 90), lon = num(r.lon, -180, 180); if (lat == null || lon == null) throw bad("The row has no position.");
  const pv = arr4(m.pv, -1, 5), sum = arr4(m.sum, 0, 100), area = arr4(m.area, 0, 49), bg = arr4(m.bg, -1, 2);
  if (!pv || !sum || !area) throw bad("The row has no measurements (search the pass with the calibrated rules).");
  const type = String(ac.type || "").toUpperCase(), hex = String(ac.hex || "").toLowerCase();
  if (!TYPE.test(type)) throw bad("The broadcast gives no ICAO type, so the row would teach nothing.");
  if (!HEX.test(hex)) throw bad("The row has no ICAO address (hex) from the broadcast.");
  const posErr = num(fit.posErr, 0, 5000, 0), vErr = num(fit.vErr, 0, 200, 1);
  if (posErr == null || vErr == null) throw bad("Only finds matched to a broadcast (with their position and speed differences) go in.");
  const out = { v: ROW, by: r.by === "bench" ? "bench" : "panel", sensor: txt(r.sensor, 20), item: txt(r.item || r.tile, 60), t, lat: +lat.toFixed(3), lon: +lon.toFixed(3),
    rules: txt(r.rules, 30), sunEl: num(r.sunEl, -90, 90, 1), zen: num(r.zen, 0, 30, 1), det: num(r.det, 1, 12, 0),
    m: { pv, sum, area, bg, rms: num(m.rms, 0, 5, 2), bands: m.bands === 3 ? 3 : 4, app: num(m.app, 0, 1000, 1), contrail: [1, -1].includes(m.contrail) ? m.contrail : 0, scl: num(m.scl, 0, 11, 0) },
    ac: { hex, call: txt(ac.call, 10), op: ["airline", "military", "private/other"].includes(ac.op) ? ac.op : (ac.mil ? "military" : /^[A-Z]{3}[0-9]/.test(String(ac.call || "")) ? "airline" : "private/other"),
      type, mil: ac.mil ? 1 : 0, alt: num(ac.alt, -2000, 80000, 0), gs: num(ac.gs, 0, 2000, 0), trk: num(ac.trk, 0, 360, 0) },
    fit: { posErr, vErr, grade: txt(fit.grade, 20) } };
  out.id = (await hash(ROW + "|" + out.item + "|" + hex + "|" + t.slice(0, 16))).slice(0, 16);
  return out;
}
function cleanPass(p) {
  if (!p || typeof p !== "object") throw bad("No pass.");
  const item = txt(p.item, 60), t = String(p.t || "");
  if (!item || !T_ISO.test(t)) throw bad("Which pass?");
  const heard = (Array.isArray(p.heard) ? p.heard : []).slice(0, MAX_HEARD).map((h) => ({ type: TYPE.test(String(h.type || "").toUpperCase()) ? String(h.type).toUpperCase() : "",
    mil: h.mil ? 1 : 0, alt: num(h.alt, -2000, 80000, 0), found: h.found ? 1 : 0, scl: num(h.scl, 0, 11, 0) }));
  return { item, t, sensor: txt(p.sensor, 20), rules: txt(p.rules, 30), heard, extra: num(p.extra, 0, 100000, 0) };
}

/* ---------- reading ---------- */
/** Everything the owner's page needs: added rows, set-aside marks, pass summaries. */
export async function list(store) {
  const rows = [], aside = {}, passes = [];
  const ls = async (prefix) => (store.list ? ((await store.list({ prefix })).blobs || []).map((b) => b.key) : []);
  for (const k of (await ls("c/")).sort()) { const c = await store.get(k, { type: "json" }); if (c && Array.isArray(c.rows)) rows.push(...c.rows); }
  for (const k of await ls("a/")) { const a = await store.get(k, { type: "json" }); if (a && a.status === "aside") aside[a.id] = { reason: a.last && a.last.reason, at: a.last && a.last.at, version: a.version }; }
  for (const k of (await ls("p/")).slice(-MAX_PASSES)) { const p = await store.get(k, { type: "json" }); if (p) passes.push(p); }
  return { schema: SCHEMA, rows, aside, passes };
}
export async function readLog(store, id, limit = 50) {
  const a = await store.get("a/" + id, { type: "json" }); if (!a) return [];
  const out = []; for (let v = a.version; v >= 1 && out.length < Math.min(limit, LOG_MAX); v--) { const d = await store.get("l/" + id + "/" + String(v).padStart(6, "0"), { type: "json" }); if (d) out.push(d); }
  return out;
}

/* ---------- commands ---------- */
/** One owner command. actor: { uid } of the signed-in OWNER (the caller checked). body: { cmd, op, ... } */
export async function run(store, actor, body, opts = {}) {
  if (!actor || !actor.uid) throw new RefError(404, "Not found.");
  const b = body && typeof body === "object" ? body : {}, op = String(b.op || "");
  if (!OP_ID.test(op)) throw bad("Each change needs an op id.");
  const now = opts.now || Date.now(), at = new Date(now).toISOString(), opKey = "o/" + (await hash("osap-planeref-o:" + actor.uid + ":" + op)).slice(0, 40);
  const done = await store.get(opKey, { type: "json" });
  if (done) return Object.assign({}, done, { repeat: true });
  const cmd = String(b.cmd || ""), reason = txt(b.reason, MAX_REASON);
  let out;
  if (cmd === "add") {
    const rows = (Array.isArray(b.rows) ? b.rows : [b.row]).slice(0, 200);
    if (!reason) throw bad("Say why (one line is enough): it goes in each row's decision record.");
    const clean = []; for (const r of rows) clean.push(await cleanRow(r));
    const month = at.slice(0, 7), key = "c/" + month;
    for (let i = 0; i < 5; i++) {
      const cur = await store.getWithMetadata(key, { type: "json" }), have = (cur && cur.data && cur.data.rows) || [];
      const all = await list(store); const ids = new Set(all.rows.map((r) => r.id));
      if (all.rows.length + clean.length > MAX_ROWS) throw bad("The database holds " + MAX_ROWS + " rows already.");
      const fresh = clean.filter((r) => !ids.has(r.id)).map((r) => Object.assign(r, { added: { schema: DECISION, action: "add", actor: actor.uid, authority: "owner", reason, at, op } }));
      if (!fresh.length) { out = { added: 0, already: clean.length }; break; }
      const w = await store.setJSON(key, { rows: [...have, ...fresh] }, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
      if (w.modified === false) continue;
      out = { added: fresh.length, already: clean.length - fresh.length, ids: fresh.map((r) => r.id) }; break;
    }
    if (!out) throw new RefError(409, "The database is busy. Try again.");
  } else if (cmd === "aside" || cmd === "restore") {
    const id = String(b.id || ""); if (!/^[0-9a-f]{16}$/.test(id)) throw bad("Which row?");
    if (!reason) throw bad("Say why (one line is enough): it goes in the decision record.");
    const to = cmd === "aside" ? "aside" : "in";
    for (let i = 0; i < 4 && !out; i++) {
      const cur = await store.getWithMetadata("a/" + id, { type: "json" }), prev = cur && cur.data;
      if ((prev ? prev.status : "in") === to) throw new RefError(409, to === "aside" ? "That row is set aside already." : "That row is in use already.");
      const version = (prev ? prev.version : 0) + 1;
      const decision = { schema: DECISION, id: id + ":" + version, target: id, action: cmd, actor: actor.uid, authority: "owner", detail: { from: prev ? prev.status : "in", to }, reason, prev: version - 1, version, at, op };
      const w = await store.setJSON("a/" + id, { id, status: to, version, last: decision }, cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
      if (w.modified === false) continue;
      await store.setJSON("l/" + id + "/" + String(version).padStart(6, "0"), decision, { onlyIfNew: true });
      out = { decision };
    }
    if (!out) throw new RefError(409, "The database is busy. Try again.");
  } else if (cmd === "pass") {
    const p = cleanPass(b.pass); p.recorded = { actor: actor.uid, authority: "owner", at, op };
    await store.setJSON("p/" + p.item, p);
    out = { pass: p.item, heard: p.heard.length };
  } else throw bad("That is not a command the database knows.");
  await store.setJSON(opKey, out);
  return out;
}
