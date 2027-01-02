// Unit tests for multi-sensor agreement (tools/msscore_lib.mjs, rules msscore-v2) and its run (tools/refresh_msscore.mjs).
// Run: node tests/msscore.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as MS from "../tools/msscore_lib.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const T = 1765900000, iso = (s) => new Date(s * 1000).toISOString();
const line = (e, s) => e.lines.find((l) => l.s === s);

/* ---------- the planted case ---------- */
const prf = MS.proof(T);
ok(prf.ok && prf.cases.every((c) => c.ok), "the planted case fires: exact counts, base line, order, second pass");

/* ---------- events ---------- */
const air = { events: [{ k: "quiet", hex: "A00011", last_t: T, lat: 1, lon: 2, cs: "<b>X</b>", back: { t: T + 1800 }, assess: { grade: "High", tests: { gnss: ["pass", "no GPS interference measured there"] } } },
  { k: "other", hex: "a00012", last_t: T }, { k: "quiet", hex: "zz", last_t: T }] };
const sea = { quiet: [{ mmsi: "299999301", last: iso(T), la: 26.5, lo: 56.4, name: "S1", grade: { level: "Low" } }, { mmsi: "12", last: iso(T) }],
  events: [{ k: "reappeared", mmsi: "299999302", from: [26.5, 56.4, iso(T - 7200)], to: [26.6, 56.5, iso(T)], name: "S2" }, { k: "jump", mmsi: "299999303", from: [0, 0, iso(T)] }],
  explained: [{ mmsi: "299999304", last: iso(T), why: ["still_transmitting", "port_or_anchorage"] }] };
const ev = MS.events(air, sea);
ok(ev.length === 4 && ev.some((e) => e.key === "air:a00011@" + T) && ev.some((e) => e.key === "sea:299999302@" + (T - 7200)), "events: quiet aircraft, quiet ships, ships heard again, explained ships; bad ids, jumps and other kinds skipped");
ok(ev.find((e) => e.id === "299999304").expl.join("|") === "still transmitting|port or anchorage", "explained reasons are read as words");

/* ---------- sensors with nothing loaded ---------- */
const none = MS.score({ air, sea }, T + 3600);
ok(none.every((e) => line(e, "idt").v === "no_look" && line(e, "sat").v === "no_look" && line(e, "radar").v === "no_look" && line(e, "key").v === "no_look"), "a missing input makes its sensor did-not-look, never clear");
const a = none.find((e) => e.kind === "air");
ok(line(a, "gps").v === "clear" && a.looked === 1 && a.agree === 0, "aircraft: a clean GPS test is clear and counts as looked");
ok(line(none.find((e) => e.id === "299999304"), "rx").v === "against", "an explained ship's base line is against");
ok(none.every((e) => line(e, "rx") && !("score" in e)), "the base line is there and no single score is given");

/* ---------- sensors with inputs ---------- */
const inp = { air, sea,
  idsAir: { events: [{ k: "cs_change", kind: "air", id: "a00011", t: T + 600 }] },
  idsSea: { events: [{ k: "two_places", kind: "sea", id: "299999301", t: T - 30 * 3600 }] },
  tipcue: { targets: [], cues: { ["sea:299999301@" + T]: { state: "seen_not_usable" }, ["air:a00011@" + T]: { state: "usable", during: [{ src: "s2", usable: true }, { src: "ls", usable: false }] } } },
  s1: { passes: [{ t: iso(T + 600), targets: [{ lat: 26.52, lon: 56.42, status: "ais_thin" }, { lat: 26.9, lon: 56.9, status: "dark_candidate" }] }, { t: iso(T - 86400), targets: [{ lat: 26.5, lon: 56.4, status: "dark_candidate" }] }] },
  answerkey: { entries: [{ kind: "air", hex: "a00011" }], matches: [{ key: "sea:299999302@" + (T - 7200) }] } };
const s = MS.score(inp, T + 3600), A = s.find((e) => e.kind === "air"), S1 = s.find((e) => e.id === "299999301"), S2 = s.find((e) => e.id === "299999302");
ok(line(A, "idt").v === "agree" && /cs_change/.test(line(A, "idt").why), "identity tricks on the same address in the window agree");
const idt = (...es) => line(MS.score({ ...inp, idsAir: { events: es.map((e, i) => ({ k: "cs_change", kind: "air", id: "a00011", t: T + 600 + i, ...e })) } }, T + 3600).find((e) => e.kind === "air"), "idt");
const MX = { mix: { id: "a00013", cs: "X", bits: 1, nm: 90 }, odd: 0 };
ok(idt(MX).v === "clear" && /1 call sign change set aside as a likely receiver mix-up/.test(idt(MX).why) && /2 call sign changes set aside/.test(idt(MX, MX).why), "a likely receiver mix-up does not agree, and the line says it was set aside");
ok(idt(MX, { k: "jump" }).v === "agree" && !/cs_change/.test(idt(MX, { k: "jump" }).why), "a real identity trick next to a mix-up still agrees, and only it is named");
ok(idt({ ...MX, odd: 1 }).v === "agree" && idt({ odd: 0 }).v === "agree", "a mix-up with another check standing out, and a call sign change that is no mix-up, still agree");
ok(line(S1, "idt").v === "clear", "an identity trick more than 24 h before the silence is outside the window");
ok(line(A, "sat").v === "to_read" && /1 usable pass /.test(line(A, "sat").why) && line(S1, "sat").v === "clear", "a usable pass is an image to read, never an agreement; passes not usable are clear");
ok(line(A, "key").v === "agree" && line(S2, "key").v === "agree" && line(S1, "key").v === "clear", "answer key: by hex, by a tallied match; others clear");
ok(line(S1, "radar").v === "clear", "radar: an AIS-thin ship and a dark candidate 25 nm off are not agreement; a pass near the area is clear");
ok(line(S2, "radar").v === "clear" || line(S2, "radar").v === "no_look", "radar: a ship heard again is judged only inside its silence");
ok(A.agree === 2 && A.against === 0 && A.to_read === 1 && A.looked === 4, "aircraft counts: 2 of 4 agree, 1 image to read");
ok(s[0].agree >= s[s.length - 1].agree, "most agreeing first");
ok(MS.publish(s, T, { ok: false }, {}).events.length === 0 && MS.publish(s, T, { ok: true }, {}).events.length === s.length, "a failed planted case publishes no events");

/* ---------- the run ---------- */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ms-")), inD = path.join(dir, "in"), out = path.join(dir, "out");
fs.mkdirSync(inD);
fs.writeFileSync(path.join(inD, "dark.json"), JSON.stringify(air));
fs.writeFileSync(path.join(inD, "darkships.json"), JSON.stringify(sea));
fs.writeFileSync(path.join(inD, "answerkey.json"), "{not json");
const log = execFileSync("node", ["tools/refresh_msscore.mjs", out], { env: { ...process.env, MS_DIR: inD, MS_NOW: String((T + 3600) * 1000) } }).toString();
const j = JSON.parse(fs.readFileSync(path.join(out, "msscore.json"), "utf8"));
ok(j.schema === MS.SCHEMA && j.events.length === 4 && j.inputs.air.ok && !j.inputs.answerkey.ok && !fs.existsSync(path.join(out, "proof-failed")), "the run writes the file; a broken input is missing, not fatal");
ok(/planted case fired/.test(log) && !/a00011|299999|S1|26\.5/.test(log), "the log has counts only: no ids, names or positions");
fs.rmSync(dir, { recursive: true, force: true });

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
