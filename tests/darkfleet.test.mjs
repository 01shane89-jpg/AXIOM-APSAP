// Dark fleet register (tools/darkfleet.mjs, netlify/functions/osap-darkfleet.mjs), no network. Owner only: every other
// account, signed in or not, gets 404 and nothing is written. Entries exist only by the owner's command, each with a reason
// and a decision record; the sweep's PROPOSED grade and the owner's own grade stay apart; the same op twice changes nothing;
// only listed event fields are kept (never a registration). Run: node tests/darkfleet.test.mjs
import * as F from "../tools/darkfleet.mjs";
import fn, { useStore, useWho } from "../netlify/functions/osap-darkfleet.mjs";
import { memoryStore } from "./codes_store.mjs";
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
const store = memoryStore();
const OWNER = { id: "u-owner", email: "owner@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } };
const GRANTED = { id: "u-analyst", email: "analyst@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["full"] }, user_metadata: { locked: ["airdark"] } };
let who = OWNER; useWho(async () => who); useStore(() => store, "");
const call = async (method, body, q = "") => { const r = await fn(new Request("https://osap.test/api/osap-darkfleet" + q, { method, body: body ? JSON.stringify(body) : undefined, headers: { authorization: "Bearer x" } })); return { status: r.status, j: await r.json() }; };
const T = 1_800_000_000;
const EV = { k: "quiet", hex: "73a001", cs: "TEST1", reg: "EP-ABC", lat: 32, lon: 52.5, alt: 30000, gs: 420, trk: 90, last_t: T, t: T + 600, dr: [32, 54], box: "gulf",
  assess: { v: "airdark-assess-v1", status: "proposed", grade: "High", quiet_min: 25, tests: { cov: ["pass", "4 heard"], still: ["pass", "silent"], evil: ["maybe", "x"] }, extras: [], area: { kind: "fan", poly: [[32, 52.5], [33, 55], [31, 55]], radius_nm: 180 } },
  secret_field: "should not be kept" };
const SRC = { file: "live-air/dark.json", rules: "airdark-v2 / airdark-assess-v1", built: "2026-12-16T00:00:00Z" };

// 1. deny: signed out, another account (even with the airdark grant) -> 404, nothing written
for (const [w, name] of [[null, "signed out"], [GRANTED, "an account granted airdark"], [{ ...OWNER, app_metadata: { roles: ["full"] }, id: "u-x" }, "a Full account"]]) {
  who = w;
  const g = await call("GET"), p = await call("POST", { cmd: "add", op: "op-deny-0001", kind: "air", id: "73a001", reason: "test" });
  ok(g.status === 404 && p.status === 404 && g.j.error === "Not found.", name + ": 404 on read and on add", [g.status, p.status]);
}
ok(store.m.size === 0, "nothing written by any of them", [...store.m.keys()]);
who = OWNER;
// 2. add needs a reason and a real id
ok((await call("POST", { cmd: "add", op: "op-add-00001", kind: "air", id: "73a001" })).status === 400, "add without a reason is refused");
ok((await call("POST", { cmd: "add", op: "op-add-00002", kind: "air", id: "N12345", reason: "x" })).status === 400, "a registration is not an id: refused");
ok((await call("POST", { cmd: "add", op: "op-add-00003", kind: "sea", id: "12345", reason: "x" })).status === 400, "a short MMSI is refused");
// 3. add with an event: entry watching, event copied with listed fields only, proposed grade kept apart
let r = await call("POST", { cmd: "add", op: "op-add-00010", kind: "air", id: "73A001", label: "Gulf trial 1", reason: "High proposal, silent in covered airspace", event: EV, source: SRC });
const e = r.j.entry, s = e && e.events[0];
ok(r.status === 200 && e.key === "air:73a001" && e.status === "watching" && e.version === 1, "owner adds an aircraft: watching, version 1", r.j);
ok(s && s.proposed.grade === "High" && !s.judged && s.source.file === "live-air/dark.json" && s.source.recorded, "event copy keeps the proposal and where it came from; no owner grade yet", s && s.source);
const flat = JSON.stringify(s);
ok(!/EP-ABC|reg|secret_field|evil/.test(flat), "no registration, no unlisted field, no unknown test kept");
ok(r.j.decision.authority === "owner" && r.j.decision.reason && r.j.decision.prev === 0 && r.j.decision.version === 1 && r.j.decision.action === "add", "decision record: owner, reason, versions", r.j.decision);
// 4. idempotent op; second add of the same id refused
const again = await call("POST", { cmd: "add", op: "op-add-00010", kind: "air", id: "73a001", reason: "again", event: EV });
ok(again.j.repeat === true && again.j.entry.version === 1, "same op twice: same answer, nothing new");
ok((await call("POST", { cmd: "add", op: "op-add-00011", kind: "air", id: "73a001", reason: "dup" })).status === 409, "the same aircraft twice is refused");
// 5. attach a later event, refuse the same event twice
r = await call("POST", { cmd: "attach", op: "op-att-00001", key: "air:73a001", reason: "went quiet again", event: { ...EV, last_t: T + 86400 }, source: SRC });
ok(r.status === 200 && r.j.entry.events.length === 2 && r.j.entry.version === 2, "a second event attached", r.j.entry && r.j.entry.events.length);
ok((await call("POST", { cmd: "attach", op: "op-att-00002", key: "air:73a001", reason: "x", event: EV })).status === 409, "the same event twice is refused");
// 6. the owner's own grade: separate from the proposal, needs a reason, recorded with from/to
r = await call("POST", { cmd: "judge", op: "op-jdg-00001", key: "air:73a001", event_key: "air@" + T, grade: "Moderate", reason: "GPS map thin there" });
const j0 = r.j.entry.events.find((x) => x.last_t === T);
ok(j0.judged.grade === "Moderate" && j0.proposed.grade === "High" && r.j.decision.detail.from === null && r.j.decision.detail.to === "Moderate" && r.j.decision.detail.proposed === "High", "owner grade kept apart from the proposal", r.j.decision.detail);
ok((await call("POST", { cmd: "judge", op: "op-jdg-00002", key: "air:73a001", event_key: "air@" + T, grade: "Certain", reason: "x" })).status === 400, "an unknown grade is refused");
// 7. close / reopen, note
ok((await call("POST", { cmd: "close", op: "op-cls-00001", key: "air:73a001", reason: "done" })).j.entry.status === "closed", "close");
ok((await call("POST", { cmd: "close", op: "op-cls-00002", key: "air:73a001", reason: "done" })).status === 409, "closing twice is refused");
ok((await call("POST", { cmd: "reopen", op: "op-rop-00001", key: "air:73a001", reason: "seen again" })).j.entry.status === "watching", "reopen");
ok((await call("POST", { cmd: "note", op: "op-not-00001", key: "air:73a001", note: "Operator unknown." })).j.entry.note === "Operator unknown.", "note needs no reason");
// 8. a ship
r = await call("POST", { cmd: "add", op: "op-add-00020", kind: "sea", id: "636012345", imo: "9478511", reason: "dark near a port", event: { name: "SHIP A", lat: 59.6, lon: 28.3, last_t: T, mmsi: "636012345" }, source: { file: "live-ais/darkships.json", rules: "dark-v2" } });
ok(r.status === 200 && r.j.entry.kind === "sea" && r.j.entry.imo === "9478511" && r.j.entry.events[0].name === "SHIP A", "a ship by MMSI with its IMO", r.j.entry);
// 9. list and log
const L = await call("GET");
ok(L.status === 200 && L.j.entries.length === 2 && L.j.entries.every((x) => x.key), "owner reads the register: 2 entries");
const lg = await call("GET", null, "?key=air:73a001&log=1");
ok(lg.j.log.length === 6 && lg.j.log[0].version === 6 && lg.j.log.map((d) => d.action).join(",") === "note,reopen,close,judge,attach,add", "decision log holds every change, newest first", lg.j.log.map((d) => d.action));
// 10. key list drift is rebuilt from the records
store.m.delete("x");
ok((await call("GET")).j.entries.length === 2, "lost key list rebuilt from the records");
// 11. a crash between the entry write and its log copy: the next read writes the copy
const key = "l/air:73a001/" + String(6).padStart(8, "0"); store.m.delete(key);
await call("GET"); ok(store.m.has(key), "missed decision copy rewritten on the next read");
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
console.log(fails ? fails + " FAILED" : "ALL PASS"); process.exit(fails ? 1 : 0);
