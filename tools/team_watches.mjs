// Team alert areas (thread "Make Team plan worth its price", Shane 2026-12-06 "Add your recommended ration": team-only value so
// a Team seat is worth more than Full on its own). A team admin keeps watch areas for the whole team on OSAP's server; each
// member switches alerts on for the areas they want, to their own phone, and the push job (tools/push_watches.mjs, through
// netlify/functions/osap-push.mjs) sends new matching reports to every member who did.
//
// What this adds over a personal watch shared in a Team workspace link (assets/osap-team.js): the team, not a device, holds the
// watch; who may change it and who gets its alerts is decided here, on the server, from the team's own record
// (tools/teams.mjs) on every request; removing someone from the team stops their alerts at the next check, with no new links;
// a team watch does not use the member's personal push limit (tools/tiers.mjs PUSH).
//
// Roles come from the team (tools/teams.mjs roleIn), never from the page:
//   admin    add, change or remove a team watch area; switch their own alerts on or off
//   member   see the team's watch areas; switch their own alerts on or off
// Anyone not in the team gets "No such team." (404), the same as for a team that does not exist. Alerts go out only while the
// team holds open seats (tools/teams.mjs seatOf: paid, payment late but in grace, or a trial with a paid-through date).
// A team watch area is a notice about public reports, the same as a personal one: never a finding. Locked features
// (tools/locked.mjs) are never a team watch's layer.
//
// Team claim watch (2026-12-07, weekly firsts, Shane picked it): any member pins a claim ledger (tools/claim_ledger.mjs) for the
// whole team; each member switches its alerts on or off like an area, and the push job (tools/claim_watch_lib.mjs, rules
// cwatch-v1) tells them when the evidence around that claim changes: a new official line, a first dispute, a changed figure,
// the story going quiet or coming back. Unpinning is for the member who pinned it or an admin. A pin is a pointer to a public
// ledger, never a finding, and is kept in the same team record as the areas (same op ids, decision records and seat rule).
//
// Every change is a command with an op id that writes one decision record (who, in which role, what, why, the version before
// and after, when). Sending the same op again changes nothing.
//
// Records in the Netlify Blobs store "osap-team-watches" (kept apart from "osap-teams" so a watch change never races a seat
// or billing change on the team record):
//   w/<team id>                  { schema, team, version, watches: { <watch id>: watch }, claims: { <claim id>: pin }, last }
//   l/<team id>/<version>        each decision record's own copy, append-only
//   f/<team id>/<hash of uid>    { uid, ch: { topic, wp?, ntfy?, tz? }, on: [watch ids] } one member's alerts and channel
//   o/<hash of account + op>     an op already done: { team, version }
// Logs carry the command, a short team id and the status only: never emails, names, channels, areas, words or reasons.
import { readTeam, roleIn, seatOf, TeamError, deny } from "./teams.mjs";
import { cleanCall } from "./cases.mjs";
import { LOCKED } from "./locked.mjs";

export const SCHEMA = "osap-team-watches/1";
export const DECISION = "osap-team-watch-decision/1";
export const MAX_CLAIMS = 25, TITLE_MAX = 160;
export const MAX_WATCHES = 25, MAX_AREA_POINTS = 150, MAX_WORDS = 20, MAX_LAYERS = 30, Q_MAX = 600, REASON_MAX = 300, LOG_MAX = 200;
// at most this many team alert copies go to the push job in one list, across every team (each member's copy of each area)
export const MAX_ALERTS = 2000;

const no = (m) => new TeamError(403, m);
const bad = (m) => new TeamError(400, m);
const LOCKED_IDS = new Set(LOCKED.map((f) => f.id));
const TEAM_ID = /^team-[0-9a-f]{32}$/, OP_ID = /^[A-Za-z0-9_-]{8,64}$/, WATCH_ID = /^tw[0-9a-f]{12}$/, CLAIM_ID = /^tc[0-9a-f]{12}$/, LEDGER_ID = /^ldg-[0-9a-f]{12}$/;
const JUNK = new RegExp("[" + [[0, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2066, 0x2069]].map(([a, z]) => String.fromCharCode(a) + "-" + String.fromCharCode(z)).join("") + "<>]+", "g");
const clean = (s, n) => String(s == null ? "" : s).normalize("NFC").replace(JUNK, " ").replace(/\s+/g, " ").trim().slice(0, n);
const iso = (t) => new Date(t).toISOString();
async function hash(s, n = 16) {
  const h = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(h.subarray(0, n), (b) => b.toString(16).padStart(2, "0")).join("");
}
function newWatchId(p = "tw") {
  const b = new Uint8Array(6); globalThis.crypto.getRandomValues(b);
  return p + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
const wKey = (team) => { if (!TEAM_ID.test(String(team))) throw deny(); return "w/" + team; };
const logKey = (team, v) => "l/" + team + "/" + String(v).padStart(8, "0");
const fKey = async (team, uid) => "f/" + team + "/" + (await hash("osap-tw-f:" + uid));

/* ---------- checking what the page sends ---------- */
/** A watch area as the team keeps it: only the known fields, cleaned; throws 400 saying what is wrong. Same fields and limits
    as a personal push watch (tools/push_lib.mjs validate), less the channel, which is each member's own. */
export function cleanWatch(w) {
  if (!w || typeof w !== "object" || Array.isArray(w)) throw bad("No watch area found.");
  const cc = String(w.cc || "");
  if (!/^[a-z]{2,3}$/.test(cc)) throw bad("Pick a country for the watch area.");
  const name = clean(w.name, 60) || cc.toUpperCase();
  let area = null;
  if (w.area != null) {
    if (!Array.isArray(w.area) || w.area.length < 3 || w.area.length > MAX_AREA_POINTS) throw bad("The area must have 3 to " + MAX_AREA_POINTS + " points.");
    area = w.area.map((p) => {
      const la = Array.isArray(p) && p.length === 2 ? +p[0] : NaN, lo = Array.isArray(p) && p.length === 2 ? +p[1] : NaN;
      if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 360) throw bad("An area point is out of range.");
      return [Math.round(la * 1e4) / 1e4, Math.round(lo * 1e4) / 1e4];
    });
  }
  // a locked feature is never a team watch's layer (tools/locked.mjs; Shane's lock rule 2026-12-01)
  const layers = Array.isArray(w.layers) ? [...new Set(w.layers.filter((x) => typeof x === "string" && /^[a-z0-9_-]{1,30}$/.test(x) && !LOCKED_IDS.has(x)))].slice(0, MAX_LAYERS) : [];
  const kw = Array.isArray(w.kw) ? [...new Set(w.kw.map((x) => clean(x, 60)).filter(Boolean))].slice(0, MAX_WORDS) : [];
  const q = w.q == null ? "" : clean(w.q, Q_MAX + 1);
  if (q.length > Q_MAX) throw bad("The Boolean words are too long.");
  const minSev = [1, 2, 3].includes(+w.minSev) ? +w.minSev : 1;
  return { name, cc, area, layers, kw, ...(q ? { q } : {}), minSev, ...(w.conf === "ied" ? { conf: "ied" } : {}), ...(w.flash === true ? { flash: true } : {}) };
}
/** A claim pin as the team keeps it: a country, a claim ledger id and the ledger's headline as the page showed it (display only:
    the push job reads the ledger itself). Throws 400 saying what is wrong. */
export function cleanClaim(c) {
  if (!c || typeof c !== "object" || Array.isArray(c)) throw bad("No claim found.");
  const cc = String(c.cc || "");
  if (!/^[a-z]{2,3}$/.test(cc)) throw bad("The claim has no country.");
  const ledger = String(c.ledger || "");
  if (!LEDGER_ID.test(ledger)) throw bad("That is not a claim ledger the app makes.");
  return { cc, ledger, title: clean(c.title, TITLE_MAX) || "A claim in " + cc.toUpperCase() };
}
/** A member's alert channel: this device's ntfy channel name, and its Web Push subscription when the page has one.
    okSub: tools/webpush.mjs subOk (passed in so this file has no network code). */
export function cleanChannel(c, okSub) {
  if (!c || typeof c !== "object" || Array.isArray(c)) throw bad("No alert channel found.");
  const topic = String(c.topic || "");
  if (!/^osap-[a-z0-9]{16,40}$/.test(topic)) throw bad("That alert channel is not one the app makes.");
  let wp = null;
  if (c.wp != null) { wp = okSub ? okSub(c.wp) : null; if (!wp) throw bad("This device's notification subscription does not check."); }
  const tz = typeof c.tz === "string" && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(c.tz) && c.tz.length <= 40 ? c.tz : undefined;
  return { topic, ...(wp ? { wp } : {}), ...(wp && c.ntfy === false ? { ntfy: false } : {}), ...(tz ? { tz } : {}) };
}

/* ---------- reading ---------- */
async function readW(store, team) {
  const r = await store.getWithMetadata(wKey(team), { type: "json" });
  return r && r.data ? { w: r.data, etag: r.etag } : null;
}
async function teamOf(teams, actor, team) {
  if (!actor) throw new TeamError(401, "Sign in first.");
  const r = await readTeam(teams, team).catch((e) => { if (e instanceof TeamError) throw e; return null; });
  const role = r && roleIn(r.t, actor);
  if (!role) throw deny();
  return { t: r.t, role };
}
const pubClaim = (x, uid) => ({ id: x.id, cc: x.cc, ledger: x.ledger, title: x.title, at: x.at, by: x.byCall || "", mine: x.by === uid });
const pub = (x) => ({ id: x.id, name: x.name, cc: x.cc, area: x.area, layers: x.layers, kw: x.kw, q: x.q || "", minSev: x.minSev, conf: x.conf || null, flash: !!x.flash, at: x.at, by: x.byCall || "" });

/** What a member sees: the team's watch areas, which of them send alerts to this account, whether the team's seats are open
    (alerts only go out then), and for an admin how many members have each area's alerts on. */
export async function list(teams, store, actor, team, now = Date.now()) {
  const { t, role } = await teamOf(teams, actor, team);
  const r = await readW(store, team), w = r ? r.w : { version: 0, watches: {} };
  const me = await store.get(await fKey(team, actor.uid), { type: "json" });
  const out = { team, role, version: w.version, open: !!seatOf(t, now), max: MAX_WATCHES, watches: Object.values(w.watches || {}).map(pub), mine: (me && me.on) || [],
    maxClaims: MAX_CLAIMS, claims: Object.values(w.claims || {}).map((x) => pubClaim(x, actor.uid)) };
  if (role === "admin") {
    const count = {};
    for (const b of (await store.list({ prefix: "f/" + team + "/" })).blobs || []) {
      const f = await store.get(b.key, { type: "json" });
      if (f && roleIn(t, { uid: f.uid })) for (const id of f.on || []) count[id] = (count[id] || 0) + 1;
    }
    out.watches.forEach((x) => { x.on = count[x.id] || 0; });
    out.claims.forEach((x) => { x.on = count[x.id] || 0; });
  }
  return out;
}

export async function readLog(teams, store, actor, team, limit = 100) {
  const { role } = await teamOf(teams, actor, team);
  if (role !== "admin") throw deny();
  const r = await readW(store, team);
  if (!r) return [];
  if (r.w.last) await flush(store, r.w.last);
  const n = Math.min(Math.max(1, limit | 0), LOG_MAX), out = [];
  for (let v = r.w.version; v >= 1 && out.length < n; v--) {
    const d = await store.get(logKey(team, v), { type: "json" });
    if (d) out.push(d);
  }
  return out;
}

/* ---------- commands ---------- */
// body: { cmd: "add"|"edit"|"remove"|"pin"|"unpin"|"alerts", op, team, watch?, claim?, id?, on?, channel?, reason?, version? }
// opts: { now, okSub }
export async function run(teams, store, actor, body, opts = {}) {
  if (!actor) throw new TeamError(401, "Sign in first.");
  const b = body && typeof body === "object" ? body : {};
  const op = String(b.op || "");
  if (!OP_ID.test(op)) throw bad("Each change needs an op id.");
  const now = opts.now || Date.now();
  const opKey = "o/" + (await hash("osap-tw-o:" + actor.uid + ":" + op));
  const done = await store.get(opKey, { type: "json" });
  if (done) return { repeat: true, decision: await store.get(logKey(done.team, done.version), { type: "json" }), view: await list(teams, store, actor, done.team, now) };
  const reason = clean(b.reason, REASON_MAX);

  for (let tries = 0; tries < 4; tries++) {
    const { t, role } = await teamOf(teams, actor, b.team);
    const admin = role === "admin";
    const r = await readW(store, t.id);
    const w = r ? structuredClone(r.w) : { schema: SCHEMA, team: t.id, version: 0, watches: {}, created: iso(now) };
    w.claims = w.claims || {};
    if (b.version != null && Number(b.version) !== w.version) throw new TeamError(409, "The team's watch areas changed since you opened them. Reload and try again.");
    const call = (t.members[actor.uid] && cleanCall(t.members[actor.uid].call)) || "";
    let step, after = null;
    switch (b.cmd) {
      case "add": {
        if (!admin) throw no("Only a team admin can add a watch area.");
        if (Object.keys(w.watches).length >= MAX_WATCHES) throw bad("A team keeps up to " + MAX_WATCHES + " watch areas. Remove one first.");
        const x = cleanWatch(b.watch);
        let id = newWatchId();
        while (w.watches[id]) id = newWatchId();
        w.watches[id] = { id, ...x, at: iso(now), by: actor.uid, byCall: call };
        step = { action: "watch.add", target: { kind: "watch", id }, detail: { name: x.name, cc: x.cc, area: !!x.area, layers: x.layers.length, words: x.kw.length + (x.q ? 1 : 0) } };
        break;
      }
      case "edit": {
        if (!admin) throw no("Only a team admin can change a watch area.");
        const id = String(b.id || "");
        if (!WATCH_ID.test(id) || !w.watches[id]) throw bad("No such watch area in this team.");
        const x = cleanWatch(b.watch);
        w.watches[id] = { ...w.watches[id], ...x, ...(x.q ? {} : { q: undefined }), ...(x.conf ? {} : { conf: undefined }), ...(x.flash ? {} : { flash: undefined }), at: iso(now), by: actor.uid, byCall: call };
        w.watches[id] = JSON.parse(JSON.stringify(w.watches[id]));
        step = { action: "watch.edit", target: { kind: "watch", id }, detail: { name: x.name, cc: x.cc, area: !!x.area, layers: x.layers.length, words: x.kw.length + (x.q ? 1 : 0) } };
        break;
      }
      case "remove": {
        if (!admin) throw no("Only a team admin can remove a watch area.");
        const id = String(b.id || "");
        if (!WATCH_ID.test(id) || !w.watches[id]) throw bad("No such watch area in this team.");
        const gone = w.watches[id].name;
        delete w.watches[id];
        // members' alert lists drop it when next read or listed for the push job (alertsFor skips an area that is gone); the
        // name stays in the record so the team's activity log can still say which area went
        step = { action: "watch.remove", target: { kind: "watch", id }, detail: { name: gone } };
        break;
      }
      case "pin": {
        // any member: a claim ledger for the whole team to follow. The same ledger is pinned once.
        if (Object.keys(w.claims).length >= MAX_CLAIMS) throw bad("A team follows up to " + MAX_CLAIMS + " claims. Unpin one first.");
        const x = cleanClaim(b.claim);
        if (Object.values(w.claims).some((y) => y.cc === x.cc && y.ledger === x.ledger)) throw bad("Your team already follows this claim.");
        let id = newWatchId("tc");
        while (w.claims[id]) id = newWatchId("tc");
        w.claims[id] = { id, ...x, at: iso(now), by: actor.uid, byCall: call };
        step = { action: "claim.pin", target: { kind: "claim", id }, detail: { title: x.title.slice(0, 80), cc: x.cc, ledger: x.ledger } };
        break;
      }
      case "unpin": {
        const id = String(b.id || "");
        if (!CLAIM_ID.test(id) || !w.claims[id]) throw bad("No such claim in this team.");
        if (!admin && w.claims[id].by !== actor.uid) throw no("Only the person who pinned this claim or a team admin can unpin it.");
        const gone = w.claims[id];
        delete w.claims[id];
        step = { action: "claim.unpin", target: { kind: "claim", id }, detail: { title: String(gone.title || "").slice(0, 80), cc: gone.cc, ledger: gone.ledger } };
        break;
      }
      case "alerts": {
        // a member's own alerts: which of the team's areas and pinned claims, and to which channel (this device's)
        const ids = [...new Set([].concat(b.on || []).map(String))].filter((id) => (WATCH_ID.test(id) && w.watches[id]) || (CLAIM_ID.test(id) && w.claims[id]));
        if ([].concat(b.on || []).length && !ids.length) throw bad("No such watch area or claim in this team.");
        const ch = ids.length ? cleanChannel(b.channel, opts.okSub) : null;
        const key = await fKey(t.id, actor.uid);
        after = async () => { if (ids.length) await store.setJSON(key, { uid: actor.uid, ch, on: ids, at: iso(now) }); else await store.delete(key); };
        step = { action: "alerts", target: { kind: "member", id: actor.uid }, detail: { on: ids.length, claims: ids.filter((id) => CLAIM_ID.test(id)).length, push: !!(ch && ch.wp), ntfy: !!(ch && ch.ntfy !== false) } };
        break;
      }
      default:
        throw bad("Unknown command.");
    }
    const version = w.version + 1;
    const decision = { schema: DECISION, id: t.id + ":w" + version, team: t.id, action: step.action, actor: actor.uid, authority: role, target: step.target,
      detail: step.detail, reason, prev: w.version, version, at: iso(now), op };
    if (r && r.w.last) await flush(store, r.w.last);
    w.version = version; w.updated = decision.at; w.last = decision;
    const wr = await store.setJSON(wKey(t.id), w, r ? { onlyIfMatch: r.etag } : { onlyIfNew: true });
    if (wr.modified === false) continue;
    await flush(store, decision);
    if (after) await after();
    await store.setJSON(opKey, { team: t.id, version });
    return { decision, view: await list(teams, store, actor, t.id, now) };
  }
  throw new TeamError(409, "The team's watch areas are busy. Try again.");
}
async function flush(store, d) { await store.setJSON(logKey(d.team, d.version), d, { onlyIfNew: true }); }

/* ---------- the push job's list ---------- */
/** Every team member's copy of each team watch area they switched alerts on for, shaped as a push watch
    (tools/push_lib.mjs validate) with plan "full": only for teams whose seats are open now, only for accounts still in the team,
    only for areas that still exist. The id is stable per team, account and area, so the push job's memory of what it sent
    carries over between runs, and unique, so it never collides with a personal watch ("w" + 8 hex + "-"). */
export async function alertsFor(teams, store, now = Date.now()) {
  const out = [];
  const { blobs } = await store.list({ prefix: "w/" });
  for (const b of blobs || []) {
    if (out.length >= MAX_ALERTS) break;
    const team = b.key.slice(2);
    if (!TEAM_ID.test(team)) continue;
    const r = await readTeam(teams, team).catch(() => null);
    if (!r || !seatOf(r.t, now)) continue;
    const w = await store.get(b.key, { type: "json" });
    if (!w || !(w.watches || w.claims)) continue;
    const fs = (await store.list({ prefix: "f/" + team + "/" })).blobs || [];
    for (const fb of fs) {
      const f = await store.get(fb.key, { type: "json" });
      if (!f || !f.ch || !roleIn(r.t, { uid: f.uid })) continue;
      const h = await hash("osap-tw-a:" + team + ":" + f.uid, 4);
      for (const id of f.on || []) {
        if (out.length >= MAX_ALERTS) break;
        // a pinned claim: the push job compares the ledger itself (tools/claim_watch_lib.mjs); no area scan
        const c = CLAIM_ID.test(id) && w.claims && w.claims[id];
        if (c) {
          out.push({ id: "wc" + h + "-" + id.slice(2), kind: "claim", ledger: c.ledger, title: c.title, name: ("Team claim: " + c.title).slice(0, 60), cc: c.cc,
            area: null, layers: [], kw: [], minSev: 1, topic: f.ch.topic, ...(f.ch.wp ? { wp: f.ch.wp } : {}), ...(f.ch.ntfy === false ? { ntfy: false } : {}),
            ...(f.ch.tz ? { tz: f.ch.tz } : {}), brief: false, plan: "full", team: true, added: c.at });
          continue;
        }
        const x = (w.watches || {})[id];
        if (!x) continue;
        out.push({ id: "wt" + h + "-" + id.slice(2), name: ("Team: " + x.name).slice(0, 60), cc: x.cc, area: x.area, layers: x.layers, kw: x.kw, ...(x.q ? { q: x.q } : {}),
          minSev: x.minSev, ...(x.conf ? { conf: x.conf } : {}), ...(x.flash ? { flash: true } : {}), topic: f.ch.topic, ...(f.ch.wp ? { wp: f.ch.wp } : {}),
          ...(f.ch.ntfy === false ? { ntfy: false } : {}), ...(f.ch.tz ? { tz: f.ch.tz } : {}), plan: "full", team: true, added: x.at });
      }
    }
  }
  return out;
}
