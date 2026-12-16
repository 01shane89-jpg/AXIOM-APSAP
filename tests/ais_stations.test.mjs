// OSAP receiver network (tools/ais_stations.mjs, netlify/functions/osap-ais.mjs), no network. Deny first: no key, a wrong key, a
// revoked key, another account, a missing or wrong sweep token all get 404 and nothing is written. Then a replay of two stations'
// AIS-catcher posts over an hour (made-up ships in Tokyo Bay, stand-in MMSIs) through the real function: cleanup rules, newest report
// wins across stations, impossible jumps dropped, health and the AISHub bar, the sweep's export read by tools/ais_sources.mjs and
// tools/darkships_lib.mjs. Run: node tests/ais_stations.test.mjs
import * as S from "../tools/ais_stations.mjs";
import fn, { useStore, useWho } from "../netlify/functions/osap-ais.mjs";
import { fromStations, covers, SOURCES } from "../tools/ais_sources.mjs";
import { toFix } from "../tools/darkships_lib.mjs";
import { memoryStore } from "./codes_store.mjs";
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }

const store = memoryStore(), TOKEN = "sweep-token-for-tests-0123456789";
let now = Date.parse("2026-12-16T00:00:00Z");
const OWNER = { id: "u-owner", email: "owner@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } };
const FULL = { id: "u-full", email: "user@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["full"] } };
let who = OWNER; useWho(async () => who); useStore(() => store, "", TOKEN, () => now);
const basic = (id, key) => "Basic " + Buffer.from(id + ":" + key).toString("base64");
async function call(path, { method = "GET", body, auth, headers = {}, raw } = {}) {
  const h = { ...headers }; if (auth) h.authorization = auth;
  const r = await fn(new Request("https://osap.test" + path, { method, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined, headers: h }));
  return { status: r.status, j: await r.json(), h: r.headers };
}
const owner = (body) => call("/api/ais-stations", { method: "POST", body, auth: "Bearer x" });
const rx = (t) => new Date(t).toISOString().replace(/[-:T]/g, "").slice(0, 14);
const post = (id, key, msgs, extra = {}) => call("/api/ais-ingest", { method: "POST", body: { protocol: "jsonaiscatcher", encodetime: rx(now), stationid: id, msgs, ...extra }, auth: basic(id, key) });
const pos = (mmsi, lat, lon, t, o = {}) => ({ class: "AIS", type: 1, mmsi, scaled: true, lat, lon, speed: 12, course: 90, heading: 90, status: 0, rxtime: rx(t), ...o });

// ---------- 1. owner commands, and who may give them
who = FULL;
ok((await owner({ cmd: "add", op: "op-add-deny1", id: "tokyo-bay-1", label: "x", area: "Tokyo Bay", reason: "test" })).status === 404 && store.m.size === 0, "a Full account cannot add a station: 404, nothing written");
who = null;
ok((await call("/api/ais-stations", { auth: "Bearer x" })).status === 404, "signed out: the station list is 404");
who = OWNER;
ok((await owner({ cmd: "add", op: "op-add-00001", id: "tokyo-bay-1", label: "Host A", area: "Tokyo Bay" })).status === 400, "add without a reason is refused");
ok((await owner({ cmd: "add", op: "op-add-00002", id: "Bad Id!", label: "x", area: "y", reason: "r" })).status === 400, "a bad station id is refused");
let r = await owner({ cmd: "add", op: "op-add-00010", id: "tokyo-bay-1", label: "Host A", area: "Tokyo Bay", lat: 35.45, lon: 139.8, reason: "first host" });
const KEY_A = r.j.key;
ok(r.status === 200 && typeof KEY_A === "string" && KEY_A.length >= 30 && r.j.station.status === "active" && !("keyHash" in r.j.station), "owner adds a station: key shown once, its hash never returned", r.j.station);
ok(r.j.decision.authority === "owner" && r.j.decision.actor === "u-owner" && r.j.decision.reason === "first host" && r.j.decision.prev === 0 && r.j.decision.version === 1 && r.j.decision.target === "station:tokyo-bay-1", "decision record: actor, authority, target, reason, versions", r.j.decision);
ok(!JSON.stringify([...store.m.values()]).includes(KEY_A), "the key itself is stored nowhere");
const again = await owner({ cmd: "add", op: "op-add-00010", id: "tokyo-bay-1", label: "Host A", area: "Tokyo Bay", reason: "first host" });
ok(again.j.repeat === true && !again.j.key, "the same op twice: same answer, no second key");
ok((await owner({ cmd: "add", op: "op-add-00011", id: "tokyo-bay-1", label: "dup", area: "x", reason: "dup" })).status === 409, "the same station id twice is refused");
r = await owner({ cmd: "add", op: "op-add-00020", id: "tokyo-bay-2", label: "Host B", area: "Tokyo Bay", lat: 35.3, lon: 139.75, reason: "second host" });
const KEY_B = r.j.key;
r = await owner({ cmd: "add", op: "op-add-00030", id: "no-position", label: "Host C", area: "Uraga", reason: "no position given" });
const KEY_C = r.j.key;

// ---------- 2. station auth: deny before anything is read or written
const before = store.m.size;
ok((await post("tokyo-bay-1", "wrong-key-wrong-key-wrong", [])).status === 404, "a wrong key: 404");
ok((await call("/api/ais-ingest", { method: "POST", body: { msgs: [] } })).status === 404, "no key: 404");
ok((await post("tokyo-bay-1", KEY_B, [])).status === 404, "another station's key: 404");
ok((await call("/api/ais-ingest", { method: "POST", body: { msgs: [] }, auth: "Bearer tokyo-bay-1." + KEY_A })).status !== 404, "Bearer id.key also works");
store.m.delete("live/tokyo-bay-1");
ok(store.m.size === before, "refused posts wrote nothing");
ok((await call("/api/ais-ingest", { auth: basic("tokyo-bay-1", KEY_A) })).status === 405, "GET on the ingest address: 405");

// ---------- 3. the export: sweep token only
ok((await call("/api/ais-stations?export=1")).status === 404, "export without a token: 404");
ok((await call("/api/ais-stations?export=1", { auth: "Bearer wrong" })).status === 404, "export with a wrong token: 404");
ok((await call("/api/ais-stations?export=1", { auth: basic("tokyo-bay-1", KEY_A) })).status === 404, "a station key cannot export");
useStore(() => store, "", "", () => now);
ok((await call("/api/ais-stations?export=1", { auth: "Bearer " })).status === 404, "no sweep token set on the server: nobody can export");
useStore(() => store, "", TOKEN, () => now);

// ---------- 4. readMsg rules
const t0 = now;
ok(S.readMsg(pos(431000001, 35.4, 139.8, t0), t0).p.la === 35.4, "a good position is kept");
ok(S.readMsg(pos(993110001, 35.4, 139.8, t0), t0).skip, "an aid to navigation (99x) is not a ship: skipped");
ok(S.readMsg(pos(2311234, 35.4, 139.8, t0), t0).skip, "a short MMSI: skipped");
ok(S.readMsg(pos(431000001, 91, 181, t0), t0).bad === "position", "91/181 'not available': refused");
ok(S.readMsg(pos(431000001, 0, 0, t0), t0).bad === "position", "0,0 broken GPS: refused");
ok(S.readMsg(pos(431000001, 35.4, 139.8, t0 - 20 * 60e3), t0).bad === "stale", "a report 20 minutes old on arrival: refused");
ok(S.readMsg(pos(431000001, 35.4, 139.8, t0 + 10 * 60e3), t0).bad === "future", "a report from the future: refused");
ok(S.readMsg({ ...pos(431000001, 35.4, 139.8, t0), scaled: false }, t0).bad === "unscaled", "unscaled coordinates: refused");
const na = S.readMsg(pos(431000001, 35.4, 139.8, t0, { speed: 102.3, course: 360, heading: 511, status: 15 }), t0).p;
ok(na.sog === null && na.cog === null && na.hdg === null && na.nav === null, "'not available' speed, course, heading and status stay empty, never guessed");
const st5 = S.readMsg({ type: 5, mmsi: 431000001, shipname: "TEST MARU@@@", shiptype: 70, imo: 9100001, callsign: "JABC", rxtime: rx(t0) }, t0);
ok(st5.s && st5.s.name === "TEST MARU" && st5.s.type === 70 && st5.s.imo === 9100001 && !st5.p, "type 5 gives name, type, IMO and call sign; padding stripped");

// ---------- 5. replay: 20 made-up ships heading east across Tokyo Bay, two overlapping stations, one post a minute for an hour
const SHIPS = Array.from({ length: 20 }, (_, i) => ({ mmsi: 431900000 + i, la: 35.2 + i * 0.015, lo: 139.65 }));
const where = (s, t) => ({ la: s.la, lo: s.lo + ((t - t0) / 36e5) * (12 / (60 * Math.cos((s.la * Math.PI) / 180))) }); // 12 kn east
let lastA, lastB;
for (let m = 0; m < 60; m++) {
  now = t0 + m * 60e3;
  const msgsA = [], msgsB = [];
  for (const s of SHIPS) {
    const p = where(s, now - 5e3);
    // station A hears the northern half, B the southern half; the middle 4 ships are heard by both, A a few seconds later
    const i = SHIPS.indexOf(s);
    if (i >= 8) msgsA.push(pos(s.mmsi, p.la, p.lo, now - 2e3));
    if (i < 12) msgsB.push(pos(s.mmsi, p.la, p.lo, now - 5e3));
    if (m === 0 && i >= 8) msgsA.push({ type: 5, mmsi: s.mmsi, shipname: "SHIP " + i, shiptype: 70, imo: 9200000 + i, rxtime: rx(now) });
  }
  if (m === 30) msgsA.push(pos(431900019, 10.0, 100.0, now - 1e3)); // a spoofed jump: thousands of miles in a minute
  if (m === 30) msgsA.push(pos(993110001, 35.4, 139.8, now - 1e3), pos(431900018, 91, 181, now - 1e3));
  lastA = await post("tokyo-bay-1", KEY_A, msgsA);
  if (m % 30 !== 29) lastB = await post("tokyo-bay-2", KEY_B, msgsB); // B misses two posts in the hour
}
ok(lastA.status === 200 && lastA.j.kept === 12, "station A's last post: 12 positions kept", lastA.j);
const liveA = await store.get("live/tokyo-bay-1");
ok(liveA.refused.jump === 1 && liveA.ships["431900019"].p.la < 36, "the spoofed jump was dropped and the ship's last real fix kept", liveA.refused);
ok(liveA.refused.position === 1 && liveA.ships["993110001"] === undefined, "the aid to navigation and the 'not available' position were left out");
ok(Object.keys(liveA.ships).length === 12, "station A holds one record per ship it heard (12)", Object.keys(liveA.ships));

// rate limit
ok((await post("tokyo-bay-1", KEY_A, [])).status === 429, "a second post within 15 s: 429");

// ---------- 6. health
now += 60e3;
const me = await call("/api/ais-stations?me=1", { auth: basic("tokyo-bay-1", KEY_A) });
ok(me.status === 200 && me.j.health.ships_1h === 12 && me.j.health.live && !("lat" in me.j) && !("ships" in me.j), "host status: own health only, no position, no ships", me.j);
ok(me.j.health.range_nm > 0 && me.j.health.range_nm < 40, "range worked out from the station's private position", me.j.health.range_nm);
ok(me.j.health.meets_aishub === false, "less than a day watched: not yet at AISHub's bar");
ok((await call("/api/ais-stations?me=1", { auth: basic("tokyo-bay-1", KEY_B) })).status === 404, "status with the wrong key: 404");
// a station with a full day of posts and 10+ ships meets the bar; one with a long outage does not
const day = S.emptyLive("x"), dayGap = S.emptyLive("y"), T = Date.parse("2026-12-10T00:00:00Z");
for (let m = 0; m <= 24 * 60; m += 2) {
  const msgs = SHIPS.slice(0, 11).map((s) => pos(s.mmsi, s.la, s.lo + m * 1e-4, T + m * 60e3 - 1e3));
  S.ingest(day, { msgs }, T + m * 60e3);
  if (m < 10 * 60 || m > 14 * 60) S.ingest(dayGap, { msgs }, T + m * 60e3);
}
const hDay = S.health(day, {}, T + 24 * 60 * 60e3 + 30e3), hGap = S.health(dayGap, {}, T + 24 * 60 * 60e3 + 30e3);
ok(hDay.uptime_24h >= 0.99 && hDay.meets_aishub, "24 h up with 11 ships: meets AISHub's bar", hDay);
ok(hGap.uptime_24h < 0.9 && !hGap.meets_aishub, "a 4-hour outage: under 90% uptime, does not", hGap.uptime_24h);

// ---------- 7. the sweep's export
const ex = await call("/api/ais-stations?export=1", { auth: "Bearer " + TOKEN });
ok(ex.status === 200 && ex.j.stations === 2 && ex.j.features.length === 20, "export: 2 live stations, 20 ships, one record each", { stations: ex.j.stations, n: ex.j.features.length });
const flat = JSON.stringify(ex.j);
ok(!/tokyo-bay|no-position|Host [ABC]|Tokyo Bay|"lat"|"lon"|"area"|"label"/.test(flat), "export carries no station ids, labels, areas or positions");
const mid = ex.j.features.find((f) => f.properties.mmsi === "431900010");
ok(mid && Date.parse(mid.properties.seen) === Date.parse(rx(t0 + 59 * 60e3 - 2e3).replace(/(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/, "$1-$2-$3T$4:$5:$6Z")), "a ship both stations heard: the newest report wins", mid && mid.properties.seen);
ok(mid.properties.name === "SHIP 10" && mid.properties.type === 70 && mid.properties.imo === 9200010, "static data joined from the station that heard it");
const parsed = fromStations(ex.j);
ok(parsed.features.length === 20 && parsed.features.every((f) => toFix(f)), "tools/ais_sources.mjs reads the export and every ship passes darkships_lib's toFix");
ok(parsed.cover.length === 2, "coverage boxes for the two stations with positions (the one without a position gives none)");
const src = { ...SOURCES.find((s) => s.id === "stations") };
ok(covers(src, ["x", "x", 0, 0, 1, 1]), "before its answer the network may be asked for any box");
src.cover = parsed.cover;
ok(covers(src, ["tokyo", "Tokyo Bay", 35.2, 139.6, 35.6, 140.0]) && !covers(src, ["hormuz", "Hormuz", 25.5, 55.5, 27.0, 57.0]), "after it: Tokyo Bay counts as watched, Hormuz stays 'Not watched'");
src.cover = [];
ok(!covers(src, ["tokyo", "Tokyo Bay", 35.2, 139.6, 35.6, 140.0]), "no answer: no box counts as covered");
// an old station drops out of the export
now += 40 * 60e3;
const ex2 = await call("/api/ais-stations?export=1", { auth: "Bearer " + TOKEN });
ok(ex2.j.stations === 0 && ex2.j.features.length === 0 && ex2.j.cover.length === 0, "40 minutes silent: no live stations, no stale ships, no coverage claimed");

// ---------- 8. revoke, rekey, restore
r = await owner({ cmd: "revoke", op: "op-rev-00001", id: "tokyo-bay-1", reason: "host moved" });
ok(r.j.station.status === "revoked" && r.j.decision.prev === 1 && r.j.decision.version === 2, "revoke: decision record with versions", r.j.decision);
ok((await post("tokyo-bay-1", KEY_A, [])).status === 404, "a revoked station's key: 404");
ok((await owner({ cmd: "revoke", op: "op-rev-00002", id: "tokyo-bay-1", reason: "again" })).status === 409, "revoking twice is refused");
r = await owner({ cmd: "restore", op: "op-rst-00001", id: "tokyo-bay-1", reason: "host back" });
ok(r.j.station.status === "active" && !r.j.key, "restore: active again, but with no key");
ok((await post("tokyo-bay-1", KEY_A, [])).status === 404, "the old key stays dead after a restore");
r = await owner({ cmd: "rekey", op: "op-rky-00001", id: "tokyo-bay-1", reason: "new key for host" });
now += 60e3;
ok(r.j.key && r.j.key !== KEY_A && (await post("tokyo-bay-1", r.j.key, [])).status === 200, "rekey: the new key works");
const list = await call("/api/ais-stations", { auth: "Bearer x" });
ok(list.status === 200 && list.j.stations.length === 3 && list.j.stations.every((s) => !("keyHash" in s)) && list.j.stations[1].decisions.length === 4, "owner list: 3 stations, decisions kept, no key hashes", list.j.stations.map((s) => s.id));

// ---------- 9. limits
const big = { msgs: Array.from({ length: 6001 }, () => pos(431000001, 35, 139, now)) };
now += 60e3;
ok((await call("/api/ais-ingest", { method: "POST", body: big, auth: basic("no-position", KEY_C) })).status === 413, "over 6,000 messages in one post: 413");
now += 60e3;
ok((await call("/api/ais-ingest", { method: "POST", raw: "x".repeat(1_000_001), auth: basic("no-position", KEY_C) })).status === 413, "a post over 1 MB: 413");
now += 60e3;
ok((await call("/api/ais-ingest", { method: "POST", raw: "{not json", auth: basic("no-position", KEY_C) })).status === 400, "not JSON: 400");
now += 60e3;
ok((await call("/api/ais-ingest", { method: "POST", raw: "{}", auth: basic("no-position", KEY_C) })).status === 400, "JSON but not AIS-catcher's: 400");
now += 60e3;
const gz = new Response(new Blob([JSON.stringify({ protocol: "jsonaiscatcher", msgs: [pos(431000001, 35.4, 139.8, now - 1e3)] })]).stream().pipeThrough(new CompressionStream("gzip")));
const gzr = await call("/api/ais-ingest", { method: "POST", raw: new Uint8Array(await gz.arrayBuffer()), auth: basic("no-position", KEY_C), headers: { "content-encoding": "gzip" } });
ok(gzr.status === 200 && gzr.j.kept === 1, "a gzip post (AIS-catcher gzip on) is read", gzr.j);
now += 60e3;
const bomb = new Response(new Blob(["[" + "0,".repeat(700000) + "0]"]).stream().pipeThrough(new CompressionStream("gzip")));
ok((await call("/api/ais-ingest", { method: "POST", raw: new Uint8Array(await bomb.arrayBuffer()), auth: basic("no-position", KEY_C), headers: { "content-encoding": "gzip" } })).status === 413, "a small gzip that opens past 1 MB: 413");

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
