// Dark fleet register (Shane 16 Dec 2026: "a repository of planes and ships to watch that have gone dark", "All restricted to
// me of course"). The owner's own list of aircraft and ships he has decided to watch, each with the gone-quiet events he
// attached to it and his own grade for each. OWNER ONLY: netlify/functions/osap-darkfleet.mjs answers every other account
// "Not found." (the same as for nothing there), and the page script is a locked asset (tools/locked.mjs "darkfleet").
//
// What it is and is not:
//   - An entry exists only because the owner added it. Nothing here is added, graded or closed by the sweeps or by any AI:
//     the sweeps' grades (tools/airdark_assess.mjs, ships' dark-v2) arrive as PROPOSED inside the event snapshot, and the
//     owner's own grade is a separate field with its reason.
//   - An event snapshot is a copy of the flag as the owner saw it (the sealed files keep events for 24 hours, so the register
//     keeps its own copy), with where it came from: file, rules, when that file was built, and when it was recorded here.
//     Only listed fields are kept (never a registration, never anything else the page sends).
//
// Every change is a command that writes one decision record: actor, authority ("owner"), target, action, reason, the entry's
// version before and after, and when. The entry record carries its newest decision in the same single write (its own outbox);
// the copy at l/<key>/<version> is written straight after, and again by the next change or read if a crash missed it. A command
// carries an op id: sending the same op again changes nothing and returns the same answer.
//
// Records in the Netlify Blobs store "osap-darkfleet":
//   r/<kind>:<id>          the entry: kind ("air" / "sea"), id (ICAO hex / MMSI), imo, label, note, status ("watching" /
//                          "closed"), events, version, last (decision)
//   l/<kind>:<id>/<ver>    each decision record, append-only
//   o/<op hash>            an op already done: { key, version }
//   x                      the list of entry keys (a lookup only; rebuilt from r/ records when it drifts)
export const SCHEMA = "osap-darkfleet/1", DECISION = "osap-darkfleet-decision/1";
export const MAX_ENTRIES = 500, MAX_EVENTS = 200, MAX_REASON = 500, MAX_NOTE = 2000, MAX_LABEL = 80, LOG_MAX = 200;
export const GRADES = ["High", "Moderate", "Low", "Not dark"];
const OP_ID = /^[A-Za-z0-9_-]{8,64}$/;
export class FleetError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new FleetError(400, m);
const ID = { air: /^[0-9a-f]{6}$/, sea: /^[0-9]{9}$/ };

export function keyOf(kind, id) {
  kind = String(kind || ""); id = String(id || "").trim().toLowerCase();
  if (!ID[kind]) throw bad("Kind is air or sea.");
  if (!ID[kind].test(id)) throw bad(kind === "air" ? "An aircraft is added by its 6-character ICAO address (hex)." : "A ship is added by its 9-digit MMSI.");
  return kind + ":" + id;
}
const txt = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const num = (x, lo, hi) => (typeof x === "number" && isFinite(x) && x >= lo && x <= hi ? x : null);
const ll = (p) => (Array.isArray(p) && num(p[0], -90, 90) != null && num(p[1], -180, 180) != null ? [+p[0].toFixed(4), +p[1].toFixed(4)] : null);
const T_LO = 1.5e9, T_HI = 4e9;
const STATES = ["pass", "fail", "unknown"];

/** The copy of one gone-quiet event kept in an entry: listed fields only, checked and bounded. */
export function snapshot(kind, ev, src, nowMs) {
  if (!ev || typeof ev !== "object") throw bad("No event.");
  const last = num(ev.last_t, T_LO, T_HI); if (last == null) throw bad("The event has no time it was last heard.");
  const at = ll([ev.lat, ev.lon]); if (!at) throw bad("The event has no position.");
  const s = { k: kind, last_t: last, lat: at[0], lon: at[1] };
  for (const [f, lo, hi] of [["alt", -2000, 80000], ["gs", 0, 2000], ["trk", 0, 360], ["t", T_LO, T_HI], ["field_nm", 0, 5000], ["misses", 0, 1000]]) { const v = num(ev[f], lo, hi); if (v != null) s[f] = v; }
  for (const f of ["cs", "type", "desc", "box", "sqk", "name", "flag"]) if (ev[f] != null && ev[f] !== "") s[f] = txt(ev[f], 60);
  if (ev.mil === true) s.mil = true;
  const dr = ll(ev.dr); if (dr) s.dr = dr;
  const b = ev.back;
  if (b && typeof b === "object" && num(b.t, T_LO, T_HI) != null && ll([b.lat, b.lon])) {
    s.back = { t: b.t, lat: +b.lat.toFixed(4), lon: +b.lon.toFixed(4) };
    for (const [f, lo, hi] of [["alt", -2000, 80000], ["gap_min", 0, 100000], ["nm", 0, 30000], ["gs", 0, 2000]]) { const v = num(b[f], lo, hi); if (v != null) s.back[f] = v; }
    for (const f of ["cs", "sqk"]) if (b[f]) s.back[f] = txt(b[f], 20);
    if (b.mlat === true) s.back.mlat = true;
  }
  const c = ev.chk0 || ev.chk;
  if (c && typeof c === "object" && typeof c.state === "string") s.chk = { state: txt(c.state, 20), t: num(c.t, T_LO, T_HI) };
  const a = ev.assess;
  if (a && typeof a === "object") {
    const tests = {};
    for (const [k, v] of Object.entries(a.tests || {}).slice(0, 12)) if (/^[a-z]{2,10}$/.test(k) && Array.isArray(v) && STATES.includes(v[0])) tests[k] = [v[0], txt(v[1], 200)];
    const ar = a.area && typeof a.area === "object" ? a.area : null, poly = (x) => (Array.isArray(x) ? x.slice(0, 48).map(ll).filter(Boolean) : []);
    s.proposed = { v: txt(a.v, 40), grade: GRADES.includes(a.grade) ? a.grade : null, quiet_min: num(a.quiet_min, 0, 100000), tests,
      extras: (Array.isArray(a.extras) ? a.extras : []).slice(0, 8).map((x) => txt(x, 200)),
      area: ar ? { kind: txt(ar.kind, 12), poly: poly(ar.poly), likely_poly: poly(ar.likely_poly), half_width_nm: num(ar.half_width_nm, 0, 30000), likely_half_nm: num(ar.likely_half_nm, 0, 30000), radius_nm: num(ar.radius_nm, 0, 30000) } : null };
  }
  s.source = { file: txt(src && src.file, 80), rules: txt(src && src.rules, 40), built: txt(src && src.built, 40), recorded: new Date(nowMs).toISOString() };
  s.key = kind + "@" + last;
  return s;
}
function view(e) {
  const last = e.events.length ? e.events[e.events.length - 1] : null;
  return { key: e.kind + ":" + e.id, kind: e.kind, id: e.id, imo: e.imo || null, label: e.label || "", note: e.note || "", status: e.status, version: e.version,
    added: e.added, updated: e.updated, events: e.events, last_event_t: last ? last.last_t : null, last_cs: last ? last.cs || last.name || null : null };
}

/* ---------- store helpers (Netlify Blobs: get, getWithMetadata, setJSON with onlyIfNew / onlyIfMatch) ---------- */
const rKey = (k) => "r/" + k, lKey = (k, v) => "l/" + k + "/" + String(v).padStart(8, "0");
async function readEntry(store, k) { const r = await store.getWithMetadata(rKey(k), { type: "json" }); return r && r.data ? { e: r.data, etag: r.etag } : null; }
async function flush(store, d) { await store.setJSON(lKey(d.target, d.version), d, { onlyIfNew: true }); }
async function addKey(store, k) {
  for (let i = 0; i < 4; i++) {
    const r = await store.getWithMetadata("x", { type: "json" }), keys = (r && r.data && r.data.keys) || [];
    if (keys.includes(k)) return;
    const w = await store.setJSON("x", { keys: [...keys, k] }, r ? { onlyIfMatch: r.etag } : { onlyIfNew: true });
    if (w.modified !== false) return;
  }
}
async function hash(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

/** Every entry (owner only; the function checks that before calling). Rebuilds the key list from r/ when it drifts. */
export async function list(store) {
  let keys = ((await store.get("x", { type: "json" })) || {}).keys || [];
  if (store.list) {
    const all = ((await store.list({ prefix: "r/" })).blobs || []).map((b) => b.key.slice(2));
    if (all.length !== keys.length || all.some((k) => !keys.includes(k))) { keys = all; await store.setJSON("x", { keys }); }
  }
  const out = [];
  for (const k of keys.slice(0, MAX_ENTRIES)) { const r = await readEntry(store, k); if (r) { if (r.e.last) await flush(store, r.e.last); out.push(view(r.e)); } }
  out.sort((a, b) => (b.last_event_t || 0) - (a.last_event_t || 0) || String(a.key).localeCompare(b.key));
  return { schema: SCHEMA, entries: out };
}
/** An entry's decision records, newest first. */
export async function readLog(store, key, limit = 100) {
  const r = await readEntry(store, key); if (!r) throw new FleetError(404, "Not found.");
  if (r.e.last) await flush(store, r.e.last);
  const n = Math.min(Math.max(1, limit | 0), LOG_MAX), out = [];
  for (let v = r.e.version; v >= 1 && out.length < n; v--) { const d = await store.get(lKey(key, v), { type: "json" }); if (d) out.push(d); }
  return out;
}

/** One owner command. actor: { uid } of the signed-in OWNER (the caller checked). body: { cmd, op, ... }. */
export async function run(store, actor, body, opts = {}) {
  if (!actor || !actor.uid) throw new FleetError(404, "Not found.");
  const b = body && typeof body === "object" ? body : {}, op = String(b.op || "");
  if (!OP_ID.test(op)) throw bad("Each change needs an op id.");
  const now = opts.now || Date.now(), opKey = "o/" + (await hash("osap-darkfleet-o:" + actor.uid + ":" + op));
  const done = await store.get(opKey, { type: "json" });
  if (done) { const r = await readEntry(store, done.key); return { entry: r ? view(r.e) : null, decision: await store.get(lKey(done.key, done.version), { type: "json" }), repeat: true }; }
  const cmd = String(b.cmd || ""), reason = txt(b.reason, MAX_REASON);
  const key = cmd === "add" ? keyOf(b.kind, b.id) : String(b.key || "");
  if (cmd !== "add" && !/^(air|sea):[0-9a-f]{6,9}$/.test(key)) throw bad("Which entry?");
  if (["add", "attach", "judge", "close", "reopen"].includes(cmd) && !reason) throw bad("Say why (one line is enough): it goes in the decision record.");
  for (let i = 0; i < 4; i++) {
    const prev = await readEntry(store, key);
    let e, action = cmd, detail = {};
    if (cmd === "add") {
      if (prev) throw new FleetError(409, prev.e.status === "closed" ? "Already in the register, closed: reopen it." : "Already in the register.");
      const n = (((await store.get("x", { type: "json" })) || {}).keys || []).length;
      if (n >= MAX_ENTRIES) throw bad("The register holds " + MAX_ENTRIES + " entries already.");
      const [kind, id] = key.split(":");
      e = { schema: SCHEMA, kind, id, imo: kind === "sea" && /^[0-9]{7}$/.test(String(b.imo || "")) ? String(b.imo) : null, label: txt(b.label, MAX_LABEL), note: txt(b.note, MAX_NOTE),
        status: "watching", events: [], added: new Date(now).toISOString(), version: 0 };
      if (b.event) { const s = snapshot(kind, b.event, b.source, now); e.events.push(s); detail.event = s.key; }
    } else {
      if (!prev) throw new FleetError(404, "Not found.");
      e = JSON.parse(JSON.stringify(prev.e));
      if (cmd === "attach") {
        const s = snapshot(e.kind, b.event, b.source, now);
        if (e.events.some((x) => x.key === s.key)) throw new FleetError(409, "That event is in this entry already.");
        if (e.events.length >= MAX_EVENTS) throw bad("This entry holds " + MAX_EVENTS + " events already.");
        e.events.push(s); e.events.sort((x, y) => x.last_t - y.last_t); detail.event = s.key;
      } else if (cmd === "judge") {
        const ev = e.events.find((x) => x.key === String(b.event_key || "")); if (!ev) throw bad("Which event?");
        if (!GRADES.includes(b.grade)) throw bad("Grade is High, Moderate, Low or Not dark.");
        detail = { event: ev.key, from: ev.judged ? ev.judged.grade : null, to: b.grade, proposed: ev.proposed ? ev.proposed.grade : null };
        ev.judged = { grade: b.grade, reason, at: new Date(now).toISOString(), by: actor.uid };
      } else if (cmd === "note") {
        if (b.label != null) e.label = txt(b.label, MAX_LABEL);
        if (b.note != null) e.note = txt(b.note, MAX_NOTE);
      } else if (cmd === "close" || cmd === "reopen") {
        const to = cmd === "close" ? "closed" : "watching"; if (e.status === to) throw new FleetError(409, "It is " + to + " already.");
        detail = { from: e.status, to }; e.status = to;
      } else throw bad("That is not a command the register knows.");
    }
    const version = (prev ? prev.e.version : 0) + 1;
    e.version = version; e.updated = new Date(now).toISOString();
    const decision = { schema: DECISION, id: key + ":" + version, target: key, action, actor: actor.uid, authority: "owner", detail, reason, prev: version - 1, version, at: e.updated, op };
    if (prev && prev.e.last) await flush(store, prev.e.last);
    e.last = decision;
    const w = await store.setJSON(rKey(key), e, prev ? { onlyIfMatch: prev.etag } : { onlyIfNew: true });
    if (w.modified === false) continue; // changed underneath: read again, check again
    await flush(store, decision);
    await store.setJSON(opKey, { key, version });
    if (!prev) await addKey(store, key);
    return { entry: view(e), decision };
  }
  throw new FleetError(409, "The register is busy. Try again.");
}
