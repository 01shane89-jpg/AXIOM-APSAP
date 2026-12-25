// Unit tests for exercise warnings as cues (tools/exercues_lib.mjs, rules exercue-v1) and its run (tools/refresh_exercues.mjs).
// Run: node tests/exercues.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import * as EX from "../tools/exercues_lib.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const T = Date.parse("2026-12-10T00:00:00Z"), iso = (h) => new Date(T + h * 3600e3).toISOString().slice(0, 16) + "Z";

/* ---------- the planted case ---------- */
const p = EX.proof();
ok(p.ok && p.cases.length === 7, "the planted case fires: inside, near, circle, window; far, late and outside-window give none; launch and cable left out; watch cues");

/* ---------- what counts as military ---------- */
ok(EX.military({ kind: "hazard", text: "NAVAL EXERCISE" }) && EX.military({ kind: "security", text: "MILITARY OPERATIONS" }) && EX.military({ kind: "hazard", text: "LIVE FIRE" }), "exercise, military operations and live fire are military");
ok(!EX.military({ kind: "launch", text: "MISSILE LAUNCH" }) && !EX.military({ kind: "aid", text: "LIGHT UNLIT" }) && !EX.military({ kind: "sar", text: "VESSEL ADRIFT" }), "launches, lights and rescues are not");

/* ---------- active ---------- */
ok(EX.activeAt({ from: iso(0), to: iso(4) }, T + 2 * 3600e3) && !EX.activeAt({ from: iso(0), to: iso(4) }, T + 6 * 3600e3), "from/to window");
ok(EX.activeAt({ from: iso(0), to: iso(4) }, T + 4.5 * 3600e3), "one hour of slack either side");
ok(EX.activeAt({ issued: iso(-10) }, T) && !EX.activeAt({ issued: iso(10) }, T), "no from or to: from issue, open-ended");
ok(!EX.activeAt({ from: iso(0), to: iso(48), windows: [{ from: iso(20), to: iso(22) }] }, T + 10 * 3600e3), "daily windows win over the whole span");

/* ---------- geometry ---------- */
const sq = { geometry: { type: "Polygon", coordinates: [[[10, 10], [11, 10], [11, 11], [10, 11], [10, 10]]] }, properties: { shape: "area" } };
ok(EX.distTo(sq, 10.5, 10.5) === 0 && Math.abs(EX.distTo(sq, 10.5, 11.2) - 11.8) < 0.5, "inside an area is 0; outside is the distance to its edge");
ok(EX.distTo({ geometry: { type: "MultiPolygon", coordinates: [] }, properties: { shape: "country" } }, 0, 0) === Infinity, "a whole country outline is never an exercise area");
ok(EX.distTo({ geometry: { type: "LineString", coordinates: [[0, 0], [2, 0]] }, properties: { shape: "track" } }, 0.1, 1) < 6.1, "a track: distance to the line");

/* ---------- the real warnings file reads ---------- */
const geo = JSON.parse(fs.readFileSync("data/live/warnings-geo.json", "utf8"));
const list = EX.warnings(geo);
ok(list.every((x) => EX.military(x.w) && x.bbox.length === 4 && x.bbox.every(Number.isFinite)), "the live warnings file gives military warnings with boxes");

/* ---------- events ---------- */
const air = { events: [{ k: "quiet", hex: "a00094", last_t: Math.round(T / 1000), lat: 10.5, lon: 10.5, cs: "X" }, { k: "back", hex: "a00093", last_t: 1 }] };
const sea = { quiet: [{ mmsi: "299999601", last: iso(0), la: 10.5, lo: 10.5 }], events: [{ k: "reappeared", mmsi: "299999602", from: [10.5, 10.5, iso(0)], to: [12, 12, iso(3)] }] };
const ev = EX.eventsFrom(air, sea);
ok(ev.length === 3 && ev.some((e) => e.key === "sea:299999602@" + Math.round(T / 1000)), "events: quiet aircraft, quiet ships, ships heard again; keyed like tip and cue");
const mine = EX.warnings({ warnings: { a: { cat: "sea", id: "X1", kind: "hazard", issued: iso(-5), text: "GUNNERY EXERCISE" } }, features: [{ type: "Feature", ...sq, properties: { w: "a", shape: "area" } }] });
const ec = EX.eventCues(mine, ev);
ok(ec.length === 3 && ec.every((e) => e.hits[0].inside && e.hits[0].id === "X1"), "every event inside an active warning gets the cue");
ok(EX.publish([], ec, T, { ok: false }, {}).events.length === 0, "a failed planted case publishes no event cues");

/* ---------- the run ---------- */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ex-")), out = path.join(dir, "out");
fs.writeFileSync(path.join(dir, "dark.json"), JSON.stringify(air));
const log = execFileSync("node", ["tools/refresh_exercues.mjs", out], { env: { ...process.env, EX_GEO: "data/live/warnings-geo.json", EX_AIR: path.join(dir, "dark.json"), EX_SEA: path.join(dir, "missing.json"), EX_NOW: String(T) } }).toString();
const j = JSON.parse(fs.readFileSync(path.join(out, "exercues.json"), "utf8"));
ok(j.schema === EX.SCHEMA && j.inputs.air.ok && !j.inputs.sea.ok && Array.isArray(j.cues) && !fs.existsSync(path.join(out, "proof-failed")), "the run writes the file; a missing input is named, not fatal");
ok(/planted case fired/.test(log) && !/a00094|2999996|10\.5/.test(log), "the log has counts only");
fs.rmSync(dir, { recursive: true, force: true });

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
