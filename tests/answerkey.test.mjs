// Unit tests for the answer key of known switch-offs (tools/answerkey_lib.mjs, rules answerkey-v1) and its run
// (tools/refresh_answerkey.mjs). Run: node tests/answerkey.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as AK from "../tools/answerkey_lib.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const throws = (f) => { try { f(); return false; } catch { return true; } };
const base = { id: "ak-t-1", kind: "sea", imo: "9228538", name: "TEST", claim: "ais_off", quote: "turned off its AIS while loading",
  source: { type: "sanctions", publisher: "US Treasury", title: "A release", date: "2025-07-30", url: "https://home.treasury.gov/x" } };
const E = (o) => Object.assign(JSON.parse(JSON.stringify(base)), o);

/* ---------- entries are checked ---------- */
ok(AK.checkEntry(base).imo === "9228538", "a good entry is kept");
ok(throws(() => AK.checkEntry(E({ imo: "9228539" }))), "an IMO that fails its check digit is refused");
ok(throws(() => AK.checkEntry(E({ imo: "", mmsi: "" }))), "a ship with no IMO and no MMSI is refused");
ok(throws(() => AK.checkEntry(E({ kind: "air", imo: undefined }))), "an aircraft with no hex is refused");
ok(throws(() => AK.checkEntry(E({ quote: "" }))), "an entry with no quote is refused");
ok(throws(() => AK.checkEntry(E({ claim: "bad_guy" }))), "a claim outside the list is refused");
ok(throws(() => AK.checkEntry(E({ source: { ...base.source, url: "http://x.example/y" } }))), "a source without an https link is refused");
ok(throws(() => AK.checkEntry(E({ source: { ...base.source, url: "javascript:alert(1)" } }))), "a javascript: link is refused");
ok(throws(() => AK.checkEntry(E({ from: "16 Dec 2025" }))), "a window date not YYYY-MM-DD is refused");
ok(throws(() => AK.checkKey({ schema: AK.SCHEMA, entries: [base, base] })), "a duplicate id is refused");
ok(AK.checkEntry(E({ name: "A\u0000B" + "x".repeat(200) })).name.length <= 60, "text is bounded and control characters dropped");

/* ---------- matching ---------- */
const key = AK.checkKey({ schema: AK.SCHEMA, updated: "t", entries: [
  base, E({ id: "ak-t-2", imo: undefined, mmsi: "273111222" }), E({ id: "ak-t-3", imo: "9276573", from: "2025-01-01", to: "2025-03-31" }),
  E({ id: "ak-t-4", kind: "air", imo: undefined, hex: "ABC123", claim: "adsb_off" })] });
const ix = AK.index(key.entries);
ok(AK.matchOne(ix, "sea", { imo: "9228538", mmsi: "999999999" }, 0)[0].by === "imo", "a ship matches by IMO first");
ok(AK.matchOne(ix, "sea", { imo: "", mmsi: "273111222" }, 0)[0].by === "mmsi", "a ship with no IMO matches by MMSI");
ok(AK.matchOne(ix, "sea", { imo: "1234567", mmsi: "111111111" }, 0).length === 0, "an unknown ship matches nothing");
ok(AK.matchOne(ix, "air", { hex: "abc123" }, 0)[0].id === "ak-t-4", "an aircraft matches by hex, any case");
const inW = AK.matchOne(ix, "sea", { imo: "9276573" }, Date.parse("2025-02-01") / 1000)[0], outW = AK.matchOne(ix, "sea", { imo: "9276573" }, Date.parse("2026-02-01") / 1000)[0];
ok(inW.in_window === true && outW.in_window === false && AK.matchOne(ix, "sea", { imo: "9228538" }, 0)[0].in_window === null, "the claimed window is reported: inside, outside, or no window");

/* ---------- events from the sweeps' files ---------- */
const t = 1797400000, iso = new Date(t * 1000).toISOString();
const air = { events: [{ hex: "abc123", last_t: t, assess: { grade: "High" }, cs: "X1" }, { hex: "zzz", last_t: t }, { hex: "def456", last_t: t, assess: { grade: "Low" } }] };
const sea = { quiet: [{ mmsi: "273111222", last: iso, grade: { level: "Moderate" } }],
  events: [{ k: "reappeared", mmsi: "273111222", from: [0, 0, iso], grade: { level: "High" } }, { k: "jump", mmsi: "273999999", from: [0, 0, iso] }],
  explained: [{ mmsi: "273555555", imo: "9228538", last: iso }] };
const ev = AK.eventsFrom(air, sea);
ok(ev.filter((e) => e.kind === "air").length === 2, "aircraft: bad hex skipped");
ok(!ev.some((e) => e.id === "273999999"), "ships: jumps are not switch-offs and are skipped");
ok(ev.filter((e) => e.key === "sea:273111222@" + t).length === 2, "ships: a quiet row and its reappeared event share one key");
ok(ev.find((e) => e.id === "273555555").grade === "explained", "ships: explained candidates are counted apart");

/* ---------- the tally ---------- */
const r1 = AK.tally({}, ev, ix, t);
ok(Object.keys(r1.state.seen).length === 4, "one silence counts once (4 events, not 5)");
ok(r1.state.seen["sea:273111222@" + t].g === "High", "the latest grade of an event is kept");
ok(r1.state.seen["sea:273555555@" + t].on[0] === "ak-t-1", "an explained candidate on the key is still matched");
const c1 = JSON.stringify(AK.calibration(r1.state)), r2 = AK.tally(r1.state, ev, ix, t + 3600);
ok(r2.added === 0 && JSON.stringify(AK.calibration(r2.state)) === c1, "the same events delivered again change nothing (idempotent)");
ok(AK.calibration(r1.state).order.air === "too_few" && AK.calibration(r1.state).table.air.High.rate === null, "too few on the key: no rate, no order");
// enough on the key: High above Moderate above Low is "in order"; reversed is "out of order"
const fake = (hi, mo, lo) => { const seen = {}; let i = 0;
  for (const [g, n, on] of [["High", 10, hi], ["Moderate", 20, mo], ["Low", 40, lo]]) for (let j = 0; j < n; j++) seen["air:" + i++] = { k: "air", g, on: j < on ? ["x"] : [], t };
  return { seen }; };
ok(AK.calibration(fake(6, 6, 5)).order.air === "in_order", "rates High 0.6 > Moderate 0.3 > Low 0.125: in order");
ok(AK.calibration(fake(5, 10, 30)).order.air === "out_of_order", "rates rising as the grade falls: out of order");
const many = { seen: {} }; for (let i = 0; i < AK.MAX_SEEN + 50; i++) many.seen["air:" + i] = { k: "air", g: "Low", on: [], t: i };
ok(Object.keys(AK.tally(many, [], ix, t).state.seen).length === AK.MAX_SEEN && !("air:0" in many.seen), "the tally is capped, oldest dropped first");

/* ---------- planted case and the page's file ---------- */
const prf = AK.proof();
ok(prf.ok && prf.control === 0 && prf.idempotent, "planted case fires, control stays silent, tally idempotent");
const pub = AK.publish(key, r1, [{ key: "old", t: t - 40 * 86400 }, { key: "recent", t: t - 86400 }], t, prf, {});
ok(pub.schema === AK.OUT_SCHEMA && pub.matches.some((m) => m.key === "recent") && !pub.matches.some((m) => m.key === "old"), "matches keep 30 days");
ok(/not facts/.test(pub.note) && pub.entries.length === 4, "the page's file carries the entries and says claims are not facts");

/* ---------- the run ---------- */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ak-")), kf = path.join(dir, "k.json"), af = path.join(dir, "a.json"), sf = path.join(dir, "s.json");
fs.writeFileSync(kf, JSON.stringify({ schema: AK.SCHEMA, updated: "t", entries: [base, E({ id: "ak-t-4", kind: "air", imo: undefined, hex: "abc123" })] }));
fs.writeFileSync(af, JSON.stringify(air)); fs.writeFileSync(sf, JSON.stringify(sea));
const env = { ...process.env, AK_KEY: kf, AK_AIR: af, AK_SEA: sf, AK_NOW: String(t * 1000) };
const log = execFileSync("node", ["tools/refresh_answerkey.mjs", path.join(dir, "o")], { env }).toString();
const o = JSON.parse(fs.readFileSync(path.join(dir, "o", "answerkey.json"), "utf8"));
ok(o.proof.ok && o.matches.length === 2 && !fs.existsSync(path.join(dir, "o", "proof-failed")), "the run matches, proves and writes no proof-failed");
ok(!/abc123|273111222|9228538|X1/i.test(log), "the run's log carries counts only, no ids");
const bad = execFileSync("node", ["tools/refresh_answerkey.mjs", path.join(dir, "o2")], { env: { ...env, AK_KEY: path.join(dir, "missing.json") } }).toString();
ok(/key not read/.test(bad) && JSON.parse(fs.readFileSync(path.join(dir, "o2", "answerkey.json"), "utf8")).inputs.key !== "ok", "a missing key is said, not hidden");
ok(/^\/\*osap-sealed:v1 /.test(fs.readFileSync("data/locked/answerkey.json", "utf8")), "the key in the repository is sealed");
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
