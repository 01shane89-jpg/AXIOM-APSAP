// Rainbow reference database (tools/planeref.mjs, netlify/functions/osap-planeref.mjs, assets/osap-planeref-lib.js), no
// network. Owner only: every other account, signed in or not, gets 404 and nothing is written. Rows go in only by the owner's
// command with a reason, only as finds matched to a broadcast with measurements; the same op twice changes nothing; a row is
// never deleted, only set aside with a decision record. The lookup proposes look-alike classes, never one answer.
// Run: node tests/planeref.test.mjs
import * as P from "../tools/planeref.mjs";
import fn, { useStore, useWho } from "../netlify/functions/osap-planeref.mjs";
import { memoryStore } from "./codes_store.mjs";
import { createRequire } from "node:module";
const L = createRequire(import.meta.url)("../assets/osap-planeref-lib.js");
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
const store = memoryStore();
const OWNER = { id: "u-owner", email: "owner@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } };
const GEOINT = { id: "u-analyst", email: "analyst@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["full"] }, user_metadata: { locked: ["satplanes"], groups: ["geoint"] } };
let who = OWNER; useWho(async () => who); useStore(() => store, "");
const call = async (method, body, q = "") => { const r = await fn(new Request("https://osap.test/api/osap-planeref" + q, { method, body: body ? JSON.stringify(body) : undefined, headers: { authorization: "Bearer x" } })); return { status: r.status, j: await r.json() }; };
const ROW = { by: "panel", sensor: "sentinel-2c", item: "S2C_50QPL_20261009_0_L2A", t: "2026-10-09T02:51:26.836Z", lat: 23.1441, lon: 118.8591, rules: "s2planes-g2",
  m: { pv: [0.319, 0.275, 0.277, 0.271], sum: [1.639, 1.532, 1.644, 1.576], area: [4, 3, 4, 4], bg: [0.044, 0.03, 0.041, 0.032], rms: 0.14, bands: 4, app: 168.8, contrail: 0, secret: "x" },
  ac: { hex: "781B47", call: "AMU615", type: "a21n", mil: 0, alt: 33975, gs: 440, trk: 238, reg: "B-XXXX" }, fit: { posErr: 135, vErr: 5.9, grade: "matched" } };

// 1. deny: signed out, a geoint analyst granted the satellite planes tool, a Full account -> 404, nothing written
for (const [w, name] of [[null, "signed out"], [GEOINT, "an analyst with the satellite planes grant"], [{ ...OWNER, id: "u-x", app_metadata: { roles: ["full"] } }, "a Full account"]]) {
  who = w;
  const g = await call("GET"), p = await call("POST", { cmd: "add", op: "op-deny-0001", row: ROW, reason: "test" });
  ok(g.status === 404 && p.status === 404 && g.j.error === "Not found.", name + ": 404 on read and on add", [g.status, p.status]);
}
ok(store.m.size === 0, "nothing written by any of them", [...store.m.keys()]);
who = OWNER;
// 2. add: needs a reason, measurements, a type, a hex and the match evidence
ok((await call("POST", { cmd: "add", op: "op-add-00001", row: ROW })).status === 400, "add without a reason is refused");
ok((await call("POST", { cmd: "add", op: "op-add-00002", row: { ...ROW, m: { ...ROW.m, sum: null } }, reason: "x" })).status === 400, "a find without measurements is refused");
ok((await call("POST", { cmd: "add", op: "op-add-00003", row: { ...ROW, ac: { ...ROW.ac, type: "" } }, reason: "x" })).status === 400, "a broadcast without an ICAO type is refused");
ok((await call("POST", { cmd: "add", op: "op-add-00004", row: { ...ROW, fit: {} }, reason: "x" })).status === 400, "a find not matched to a broadcast (no position/speed differences) is refused");
let r = await call("POST", { cmd: "add", op: "op-add-00010", row: ROW, reason: "matched by match-v1, 135 m" });
ok(r.status === 200 && r.j.added === 1 && r.j.ids.length === 1, "owner adds a matched find", r.j);
const id = r.j.ids[0];
let g = await call("GET"); const row = g.j.rows[0];
ok(g.status === 200 && g.j.rows.length === 1 && row.ac.type === "A21N" && row.ac.hex === "781b47" && row.ac.op === "airline", "stored with type, hex and operator class normalised", row && row.ac);
ok(!/B-XXXX|reg|secret/.test(JSON.stringify(row)), "no registration and no unlisted field kept");
ok(row.added && row.added.authority === "owner" && row.added.reason && row.added.actor === "u-owner" && row.added.op === "op-add-00010", "each row carries its add decision (actor, authority, reason, op)", row.added);
// 3. same op again: same answer, nothing new; the same find again under a new op: already in
const again = await call("POST", { cmd: "add", op: "op-add-00010", row: ROW, reason: "again" });
ok(again.j.repeat === true && (await call("GET")).j.rows.length === 1, "same op twice changes nothing");
const dup = await call("POST", { cmd: "add", op: "op-add-00011", row: ROW, reason: "dup" });
ok(dup.j.added === 0 && dup.j.already === 1 && (await call("GET")).j.rows.length === 1, "the same find twice is kept once", dup.j);
// 4. set aside and back: needs a reason, decision records with versions, never deleted
ok((await call("POST", { cmd: "aside", op: "op-aside-001", id })).status === 400, "set aside without a reason is refused");
r = await call("POST", { cmd: "aside", op: "op-aside-002", id, reason: "matched the wrong aircraft (two close together)" });
ok(r.status === 200 && r.j.decision.detail.to === "aside" && r.j.decision.prev === 0 && r.j.decision.version === 1, "set aside: decision record", r.j.decision);
g = await call("GET");
ok(g.j.rows.length === 1 && g.j.aside[id] && g.j.aside[id].reason, "the row stays, marked aside with its reason");
ok((await call("POST", { cmd: "aside", op: "op-aside-003", id, reason: "x" })).status === 409, "setting aside twice is refused");
r = await call("POST", { cmd: "restore", op: "op-rest-0001", id, reason: "checked again: right aircraft" });
ok(r.status === 200 && r.j.decision.version === 2 && r.j.decision.prev === 1, "restored: version 2");
const log = await call("GET", null, "?id=" + id + "&log=1");
ok(log.j.log.length === 2 && log.j.log[0].action === "restore" && log.j.log[1].action === "aside", "both decisions in the log, newest first");
// 5. pass summary: heard aircraft found / missed, bounded
r = await call("POST", { cmd: "pass", op: "op-pass-0001", pass: { item: "S2C_50QPL_20261009_0_L2A", t: "2026-10-09T02:51:26Z", sensor: "sentinel-2c", rules: "s2planes-g2",
  heard: [{ type: "A21N", alt: 34000, found: 1 }, { type: "C172", alt: 2000, found: 0, call: "secret" }], extra: 2 } });
g = await call("GET");
ok(r.status === 200 && g.j.passes.length === 1 && g.j.passes[0].heard.length === 2 && !/secret/.test(JSON.stringify(g.j.passes)), "pass summary kept with listed fields only");
ok((await call("POST", { cmd: "nuke", op: "op-nuke-0001" })).status === 400, "unknown command refused");
ok((await call("POST", { cmd: "add", op: "bad op", row: ROW, reason: "x" })).status === 400, "a command without a proper op id is refused");

// 6. the lookup
ok(L.klass("B77W") === "widebody" && L.klass("A21N") === "narrowbody" && L.klass("AT76") === "regional" && L.klass("C17") === "military large" && L.klass("F16") === "fighter/trainer" && L.klass("EC45") === "helicopter" && L.klass("ZZZZ") === "unknown", "classes from ICAO types");
const mk = (type, s, app, bands = 4) => ({ id: type + s + app, ac: { type }, m: { sum: [s, s, s, s], app, bands } });
const REF = [mk("B77W", 4, 250), mk("B789", 3.8, 240), mk("A359", 3.5, 230), mk("B738", 1.3, 220), mk("A320", 1.2, 210), mk("A21N", 1.5, 230), mk("AT76", 0.7, 130), mk("AT76", 0.75, 120), mk("C172", 0.15, 50), mk("C172", 0.16, 55)];
let k = L.likely({ m: { sum: [3.9, 3, 3.9, 3.9] }, app: 245, bands: 4 }, REF, { k: 3 });
ok(k.classes[0].cls === "widebody" && k.classes[0].p > 0.9 && k.n === 10 && k.near.length === 3, "a bright fast find: widebody look-alikes", k);
k = L.likely({ m: { sum: [0.72, 0, 0.72, 0.72] }, app: 125, bands: 3 }, REF, { k: 3 });
ok(k.classes[0].cls === "regional", "a mid-size slow find: regional look-alikes", k.classes);
ok(/not an identification/.test(k.note), "the answer says it is look-alikes, not an identification");
k = L.likely({ app: 200 }, REF);
ok(k.n === 0 && k.classes.length === 0, "no measurements: no answer, says why", k.note);
k = L.likely({ m: { sum: [4, 4, 4, 4] }, app: 250, bands: 4 }, REF.map((x, i) => (i < 3 ? Object.assign({}, x, { aside: true }) : x)), { k: 3 });
ok(k.classes[0].cls !== "widebody", "rows set aside are not used", k.classes);
const built = L.row({ lat: 23.14412, lon: 118.8591, rules: "s2planes-g2", f: { rms: 0.1, bands: 4, contrail: 0, m: ROW.m }, ro: { app: 168 } }, { sensor: "sentinel-2c", id: "S2C_x", t: "2026-10-09T02:51:26Z" }, { hex: "781b47", type: "A21N", alt: 34000, posErr: 100, vErr: 5 });
ok(built && built.m.app === 168 && built.ac.type === "A21N" && built.lat === 23.144, "row() builds a row from a find, its pass and its broadcast");
ok(L.row({ f: {} }, {}, {}) === null, "row() refuses a find without measurements");

// 12. "all" (tools/locked.mjs; owner 2026-12-22, the owner's assistant account): may READ the register, never command it
{
  const ALLACC = { id: "u-all", email: "assistant@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["locked:all"] } };
  const before = store.m.size, log0 = console.log; console.log = () => {};
  who = ALLACC;
  const g = await call("GET"), p = await call("POST", { cmd: "note", op: "op-all-00001", key: "x", reason: "test" });
  who = { ...ALLACC, id: "u-near", app_metadata: { roles: ["locked:al", "full"] } };
  const n = await call("GET");
  console.log = log0; who = OWNER;
  ok(g.status === 200, "an account with locked:all reads the register", g.status);
  ok(p.status === 404 && store.m.size === before, "but its commands get Not found and nothing is written", [p.status, store.m.size - before]);
  ok(n.status === 404, "a misspelt role (locked:al) still gets Not found", n.status);
}
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
