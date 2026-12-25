// OSAP receiver network (16 Dec 2026, owner: "let's build our own. Look at how marine traffic works and replicate it").
// Volunteer hosts run a cheap radio receiver near the coast with AIS-catcher (free, GPL 3, github.com/jvde-github/AIS-catcher), which
// posts the ship messages it decodes to OSAP every minute (netlify/functions/osap-ais.mjs, POST /api/ais-ingest). This file holds the
// rules, with no network, so tests can run them:
//   - stations: the owner adds a station (id, label, rough area, optional private position) and gets its key ONCE; only a hash is
//     kept. Revoking or replacing a key is a command with a reason and a decision record. Hosts are people, often at home: a
//     station's position is never returned to anyone but the owner, and the sweep sees only a coarse coverage box around it.
//   - ingest: a station's post is checked (size, message count, valid ship MMSI, real coordinates, a report time that is not stale
//     or from the future) and impossible jumps are dropped. Each station keeps only the newest report of each ship (MarineTraffic's
//     rule: one position per ship, the newest wins) in its own blob, so two stations never write the same record.
//   - health: posts per 10-minute slot for 24 h (uptime), ships heard in the last hour, how far out the station hears, and whether
//     it meets AISHub's member bar (10+ ships, 90%+ uptime), so the first station can earn OSAP the AISHub worldwide feed.
//   - export: for the ship sweep only (tools/refresh_darkships.mjs, source "stations" in tools/ais_sources.mjs): every live station's
//     newest reports merged, newest report of each ship wins across stations, in the same feature shape as the other sources.
// What this is: shore AIS, the same situational awareness every public ship-tracking site shows. What it is not: a dark-ship finding.
// Ships gone quiet, the dark fleet register and any radar match stay locked to the owner where they already are.
// Logs and errors never carry keys, station positions or ship identities.
import crypto from "node:crypto";

export const V = "ais-stations-v1";
export const LIMITS = {
  body: 1_000_000,        // bytes of JSON per post (a busy station sends ~100-300 KB a minute)
  msgs: 6000,              // messages per post
  ships: 5000,             // ships held per station
  minGapS: 15,             // a station may post at most every 15 s (AIS-catcher's default is every 60 s)
  staleMin: 15,            // reports older than this when they arrive are dropped
  heldMin: 60,             // a ship not heard for an hour is dropped from the station's blob
  exportMin: 30,           // the sweep gets reports from the last 30 minutes
  jumpKn: 60,              // two reports of one ship needing more than 60 kn between them: the newer one is dropped
  slots: 144,              // 10-minute slots in 24 h
};
export const AISHUB_BAR = { ships: 10, uptime: 0.9 };
const SLOT_MS = 600e3, MIN = 60e3;

export class StationError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const err = (s, m) => new StationError(s, m);

// ---------- keys
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
export function newKey() { return crypto.randomBytes(24).toString("base64url"); }
export function hashKey(k) { return sha("osap-ais-station:" + k); }
/** constant-time comparison of two strings by their hashes */
export function sameSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  return crypto.timingSafeEqual(Buffer.from(sha(a), "hex"), Buffer.from(sha(b), "hex"));
}
export const ID_RE = /^[a-z0-9][a-z0-9-]{2,31}$/;
/**
 * station credentials from a request's Authorization header: Basic base64(id:key) (AIS-catcher's `userpwd id:key`), or
 * Bearer id.key. Returns { id, key } or null. Never logs.
 */
export function credentials(auth) {
  const a = String(auth || "");
  let id = "", key = "";
  if (/^Basic\s+/i.test(a)) {
    let s = ""; try { s = Buffer.from(a.replace(/^Basic\s+/i, "").trim(), "base64").toString("utf8"); } catch { return null; }
    const i = s.indexOf(":"); if (i < 1) return null;
    id = s.slice(0, i); key = s.slice(i + 1);
  } else if (/^Bearer\s+/i.test(a)) {
    const s = a.replace(/^Bearer\s+/i, "").trim(), i = s.indexOf(".");
    if (i < 1) return null;
    id = s.slice(0, i); key = s.slice(i + 1);
  } else return null;
  if (!ID_RE.test(id) || key.length < 20 || key.length > 200) return null;
  return { id, key };
}
/** the station record for these credentials, or null (unknown, revoked or wrong key look the same) */
export async function authStation(store, cred) {
  if (!cred) return null;
  const s = await store.get("station/" + cred.id, { type: "json" });
  if (!s || s.status !== "active" || !s.keyHash) return null;
  const h = hashKey(cred.key);
  return crypto.timingSafeEqual(Buffer.from(h, "hex"), Buffer.from(s.keyHash, "hex")) ? s : null;
}

// ---------- AIS-catcher's HTTP post (protocol AISCATCHER: { protocol: "jsonaiscatcher", stationid, msgs: [decoded message, ...] })
const num = (x) => (typeof x === "number" && isFinite(x) ? x : null);
const POS_TYPES = new Set([1, 2, 3, 18, 19, 27]);
const STATIC_TYPES = new Set([5, 19, 24]);
/** "20261216132501" (UTC, AIS-catcher's rxtime) -> ms, or null */
export function rxTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(s || ""));
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return isFinite(t) ? t : null;
}
const cleanText = (s, n) => String(s || "").replace(/@+$/g, "").replace(/[^\x20-\x7e]/g, "").trim().slice(0, n);
/**
 * the useful part of one decoded message, or a reason it was refused. Only ships: MMSIs 2xxxxxxxx to 7xxxxxxxx (aids to
 * navigation, coast stations, search-and-rescue aircraft and handhelds are left out). Coordinates must be real (91/181 is AIS's
 * "not available", 0,0 is a common broken GPS). Positions must have been scaled to degrees by AIS-catcher.
 */
export function readMsg(m, now) {
  if (!m || typeof m !== "object") return { bad: "shape" };
  const type = num(m.type), mmsi = num(m.mmsi);
  if (type == null || mmsi == null) return { bad: "shape" };
  if (!Number.isInteger(mmsi) || mmsi < 200000000 || mmsi > 799999999) return { skip: "not a ship" };
  let t = rxTime(m.rxtime);
  if (t == null) t = now;
  if (t > now + 2 * MIN) return { bad: "future" };
  if (t < now - LIMITS.staleMin * MIN) return { bad: "stale" };
  const out = { mmsi: String(mmsi), t };
  if (POS_TYPES.has(type)) {
    if (m.scaled === false) return { bad: "unscaled" };
    const la = num(m.lat), lo = num(m.lon);
    if (la != null && lo != null && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && !(la === 0 && lo === 0)) {
      const sog = num(m.speed), cog = num(m.course), hdg = num(m.heading), nav = num(m.status);
      out.p = { la: Math.round(la * 1e5) / 1e5, lo: Math.round(lo * 1e5) / 1e5, t,
        sog: sog != null && sog >= 0 && sog < 102.2 ? sog : null, cog: cog != null && cog >= 0 && cog < 360 ? cog : null,
        hdg: hdg != null && hdg >= 0 && hdg < 360 ? hdg : null, nav: type <= 3 && nav != null && nav >= 0 && nav < 15 ? nav : null };
    } else if (!STATIC_TYPES.has(type)) return { bad: "position" };
  }
  if (STATIC_TYPES.has(type)) {
    const s = {};
    const name = cleanText(m.shipname, 20), cs = cleanText(m.callsign, 7), st = num(m.shiptype), imo = num(m.imo);
    if (name) s.name = name;
    if (cs) s.cs = cs;
    if (st != null && st > 0 && st < 100) s.type = st;
    if (imo != null && imo >= 1000000 && imo <= 9999999) s.imo = imo;
    if (Object.keys(s).length) out.s = s;
  }
  return out;
}

const R_NM = 3440.065;
export function distNm(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, dla = (la2 - la1) * r, dlo = (lo2 - lo1) * r;
  const a = Math.sin(dla / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dlo / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function emptyLive(id) { return { v: V, id, ships: {}, slots: {}, posts: 0, msgs: 0, kept: 0, refused: {}, first: null, last: null }; }

/**
 * applies one post to a station's live record (in place) and returns counts. `body` is the parsed post. Throws StationError 400
 * when the post is not AIS-catcher's JSON at all.
 */
export function ingest(live, body, now) {
  if (!body || typeof body !== "object" || !Array.isArray(body.msgs)) throw err(400, "Expected AIS-catcher's HTTP output (protocol AISCATCHER).");
  if (body.msgs.length > LIMITS.msgs) throw err(413, "Too many messages in one post. Post more often.");
  const c = { msgs: body.msgs.length, kept: 0, static: 0, skipped: 0, refused: {} };
  const seen = new Set();
  for (const m of body.msgs) {
    const r = readMsg(m, now);
    if (r.skip) { c.skipped++; continue; }
    if (r.bad) { c.refused[r.bad] = (c.refused[r.bad] || 0) + 1; continue; }
    const o = live.ships[r.mmsi] || (live.ships[r.mmsi] = { h: 0 });
    o.h = Math.max(o.h || 0, r.t); // heard: any message from this ship (dark-v2 "still transmitting")
    seen.add(r.mmsi);
    if (r.s) { o.s = { ...(o.s || {}), ...r.s }; c.static++; }
    if (r.p) {
      const prev = o.p;
      if (prev && r.p.t <= prev.t) continue; // older or same report: the newest wins
      if (prev) {
        const hours = (r.p.t - prev.t) / 36e5, d = distNm(prev.la, prev.lo, r.p.la, r.p.lo);
        // an impossible jump (spoofed or shared MMSI, a broken GPS): keep the earlier fix, drop this one
        if (d > 0.5 && (hours <= 0 || d / Math.max(hours, 30 / 3600) > LIMITS.jumpKn)) { c.refused.jump = (c.refused.jump || 0) + 1; continue; }
      }
      o.p = r.p; c.kept++;
    }
  }
  // prune: ships not heard for an hour; then the newest LIMITS.ships
  const cut = now - LIMITS.heldMin * MIN;
  for (const [k, o] of Object.entries(live.ships)) if (!o.h || o.h < cut) delete live.ships[k];
  const keys = Object.keys(live.ships);
  if (keys.length > LIMITS.ships) keys.sort((a, b) => live.ships[b].h - live.ships[a].h).slice(LIMITS.ships).forEach((k) => delete live.ships[k]);
  // health
  const slot = Math.floor(now / SLOT_MS);
  live.slots[slot] = (live.slots[slot] || 0) + 1;
  for (const k of Object.keys(live.slots)) if (+k <= slot - LIMITS.slots) delete live.slots[k];
  live.posts++; live.msgs += c.msgs; live.kept += c.kept;
  for (const [k, n] of Object.entries(c.refused)) live.refused[k] = (live.refused[k] || 0) + n;
  if (!live.first) live.first = now;
  live.last = now;
  c.ships = seen.size;
  return c;
}

/** a station's health from its live record; `st` is the station record (its private position gives the range) */
export function health(live, st, now) {
  if (!live || !live.last) return { live: false, posts: 0, ships_1h: 0, uptime_24h: 0, meets_aishub: false, last: null };
  const slot = Math.floor(now / SLOT_MS);
  const since = Math.max(slot - LIMITS.slots + 1, Math.floor(live.first / SLOT_MS));
  const span = slot - since + 1;
  let up = 0; for (let s = since; s <= slot; s++) if (live.slots[s]) up++;
  // the current slot may not have had its post yet: don't count it against the station
  const uptime = span <= 1 ? (up ? 1 : 0) : (up - (live.slots[slot] ? 1 : 0)) / (span - 1);
  const cut = now - 60 * MIN;
  let ships = 0, range = 0;
  const has = st && typeof st.lat === "number" && typeof st.lon === "number";
  for (const o of Object.values(live.ships || {})) {
    if (!o.p || o.p.t < cut) continue;
    ships++;
    if (has) range = Math.max(range, distNm(st.lat, st.lon, o.p.la, o.p.lo));
  }
  const days = (now - live.first) / 864e5;
  const out = { live: now - live.last < 15 * MIN, last: new Date(live.last).toISOString(), first: new Date(live.first).toISOString(),
    posts: live.posts, msgs: live.msgs, refused: live.refused, ships_1h: ships, uptime_24h: Math.round(Math.max(0, Math.min(1, uptime)) * 1000) / 1000,
    hours_watched: Math.round(Math.min(24, days * 24) * 10) / 10 };
  if (has) out.range_nm = Math.round(range);
  // AISHub's bar: 10+ ships and 90%+ uptime; judged on a full day, so a new station shows "not yet" until it has one
  out.meets_aishub = ships >= AISHUB_BAR.ships && out.uptime_24h >= AISHUB_BAR.uptime && days >= 1;
  return out;
}

/** a coarse box the station covers, for the sweep: its position (rounded to a tenth of a degree) plus its range, at least 20 nm */
export function coverBox(st, h) {
  if (!st || typeof st.lat !== "number" || typeof st.lon !== "number") return null;
  const la = Math.round(st.lat * 10) / 10, lo = Math.round(st.lon * 10) / 10;
  const nm = Math.max(20, Math.min(120, (h && h.range_nm) || 40));
  const dla = nm / 60, dlo = nm / (60 * Math.max(0.2, Math.cos((la * Math.PI) / 180)));
  const r = (x) => Math.round(x * 100) / 100;
  return [r(la - dla), r(lo - dlo), r(la + dla), r(lo + dlo)];
}

/**
 * the sweep's view: live stations' newest reports merged (newest report of each ship wins across stations), as features in the
 * other sources' shape (tools/ais_sources.mjs), with `cover` boxes for the stations that posted in the last 15 minutes.
 * `lives`: [[station, live], ...]. No station ids or positions in the answer.
 */
export function exportFeatures(lives, now) {
  const best = new Map(), cover = [];
  const cut = now - LIMITS.exportMin * MIN;
  let stations = 0;
  for (const [st, live] of lives) {
    if (!st || st.status !== "active" || !live || !live.last) continue;
    const h = health(live, st, now);
    if (h.live) { stations++; const b = coverBox(st, h); if (b) cover.push(b); }
    for (const [mmsi, o] of Object.entries(live.ships || {})) {
      if (!o.p || o.p.t < cut) continue;
      const cur = best.get(mmsi);
      if (cur && cur.p.t >= o.p.t) { if (o.s) cur.s = { ...o.s, ...cur.s }; cur.h = Math.max(cur.h, o.h || 0); continue; }
      best.set(mmsi, { p: o.p, s: { ...((cur && cur.s) || {}), ...(o.s || {}) }, h: Math.max(o.h || 0, (cur && cur.h) || 0) });
    }
  }
  const features = [];
  for (const [mmsi, o] of best) {
    const p = o.p, s = o.s || {};
    features.push({ type: "Feature", geometry: { type: "Point", coordinates: [p.lo, p.la] }, properties: {
      kind: "vessel", mmsi, seen: new Date(p.t).toISOString(), sog: p.sog, cog: p.cog, nav_status: p.nav, type: s.type || 0,
      name: s.name || "", flag: "", imo: s.imo || 0, source: "stations", ...(o.h > p.t ? { id_seen: new Date(o.h).toISOString() } : {}) } });
  }
  return { v: V, built: new Date(now).toISOString(), stations, cover, features };
}

// ---------- owner commands, each with a reason and a decision record; the same op twice answers the same and changes nothing
const OP_RE = /^[A-Za-z0-9_-]{8,64}$/;
const text = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
function publicStation(s) {
  if (!s) return null;
  const { keyHash, ...rest } = s;
  return rest;
}
/**
 * cmd: add { id, label, area, lat?, lon?, reason } -> returns the new key once; rekey { id, reason } -> a new key, the old one
 * stops at once; revoke { id, reason }; restore { id, reason } (needs a rekey before it can post again: its old key is gone).
 * Every command needs `op` (a unique id from the page) and returns { station, decision, key? }.
 */
export async function command(store, actor, body, now = Date.now()) {
  const cmd = String((body && body.cmd) || "");
  if (!["add", "rekey", "revoke", "restore"].includes(cmd)) throw err(400, "Unknown command.");
  const op = String(body.op || "");
  if (!OP_RE.test(op)) throw err(400, "Missing op id.");
  const done = await store.get("op/" + op, { type: "json" });
  if (done) return { ...done, repeat: true };
  const reason = text(body.reason, 300);
  if (!reason) throw err(400, "Give a reason.");
  const id = String(body.id || "").trim().toLowerCase();
  if (!ID_RE.test(id)) throw err(400, "Station id: 3 to 32 lower-case letters, digits or dashes.");
  const cur = await store.get("station/" + id, { type: "json" });
  let next, key = null;
  if (cmd === "add") {
    if (cur) throw err(409, "That station id is taken.");
    const label = text(body.label, 60), area = text(body.area, 60);
    if (!label || !area) throw err(400, "Give a label and a rough area (for example 'Tokyo Bay').");
    const la = num(body.lat), lo = num(body.lon);
    if ((la == null) !== (lo == null) || (la != null && (Math.abs(la) > 90 || Math.abs(lo) > 180))) throw err(400, "Position: both lat and lon, or neither.");
    key = newKey();
    next = { id, label, area, status: "active", keyHash: hashKey(key), created: new Date(now).toISOString(), version: 1,
      ...(la != null ? { lat: Math.round(la * 1e3) / 1e3, lon: Math.round(lo * 1e3) / 1e3 } : {}) };
  } else {
    if (!cur) throw err(404, "No such station.");
    if (cmd === "revoke" && cur.status !== "active") throw err(409, "Already revoked.");
    if (cmd === "restore" && cur.status === "active") throw err(409, "Already active.");
    next = { ...cur, version: (cur.version || 1) + 1 };
    if (cmd === "revoke") next.status = "revoked";
    if (cmd === "restore") { next.status = "active"; next.keyHash = ""; } // a restored station must be given a new key
    if (cmd === "rekey") { key = newKey(); next.keyHash = hashKey(key); }
  }
  const decision = { action: cmd, actor: actor.uid, authority: "owner", target: "station:" + id, reason, prev: cur ? cur.version || 1 : 0,
    version: next.version, at: new Date(now).toISOString(), op };
  next.decisions = [...((cur && cur.decisions) || []), decision].slice(-50);
  const w = await store.setJSON("station/" + id, next, cur ? {} : { onlyIfNew: true });
  if (w && w.modified === false) throw err(409, "That station id is taken.");
  const out = { station: publicStation(next), decision };
  await store.setJSON("op/" + op, out); // the key is never stored: a repeat answer says it was shown once
  return key ? { ...out, key, key_note: "Shown once. Put it in the station's AIS-catcher settings now; OSAP keeps only a hash." } : out;
}

/** every station with its health, for the owner */
export async function listStations(store, now = Date.now()) {
  const { blobs } = await store.list({ prefix: "station/" });
  const out = [];
  for (const b of blobs) {
    const s = await store.get(b.key, { type: "json" });
    if (!s) continue;
    const live = await store.get("live/" + s.id, { type: "json" });
    out.push({ ...publicStation(s), health: health(live, s, now) });
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  return { v: V, stations: out, aishub_bar: AISHUB_BAR };
}
