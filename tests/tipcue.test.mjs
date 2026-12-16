// Tip and cue, rules tipcue-v1 (assets/osap-tipcue-lib.js, tools/refresh_tipcue.mjs, assets/osap-tipcue.js): the dark window and
// the likely area, the catalog parsers, usable or not, catalog lag, repeat-track prediction, the hourly job's memory, the planted
// case and its control, and the pop-up section. Run: node tests/tipcue.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { LIB, targetsFrom, mergeTargets, toAsk, carry, proof, MAX_ASK } from "../tools/refresh_tipcue.mjs";
import { LOCKED, lockedAsset, lockedLive, GRANTABLE } from "../tools/locked.mjs";

const require = createRequire(import.meta.url);
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const FX = JSON.parse(fs.readFileSync("tools/tipcue_planted.json", "utf8"));
const [AIR, SEA] = FX.cases, NOW = FX.now, H = 36e5;
const clone = (x) => JSON.parse(JSON.stringify(x));

/* ---------- 1. window and area ---------- */
const ta = LIB.target("air", AIR.ev, NOW);
ok(ta && ta.key === "air:a00001@" + AIR.ev.last_t && ta.t1 === AIR.ev.back.t * 1000 && !ta.open, "aircraft: key, window from last heard to heard again");
ok(ta.area === "likely corridor" && ta.pts.length > 20 && ta.pts.length <= 120, "aircraft: the likely corridor is sampled (" + ta.pts.length + " points)");
ok(ta.pts.every((p) => p[0] >= 24.9 && p[0] <= 26.1 && p[1] >= 50.85 && p[1] <= 51.75), "every sample point is inside the corridor's box");
const open = LIB.target("air", { hex: "a00003", lat: 25, lon: 51, gs: 450, trk: 90, last_t: NOW / 1000 - 6 * 3600 }, NOW);
ok(open.open && open.area === "circle" && open.bbox[2] - open.bbox[0] < 10, "no assessed area: a circle of speed x time, capped at 250 nm (box " + (open.bbox[2] - open.bbox[0]).toFixed(1) + " deg)");
const ts = LIB.target("sea", SEA.ev, NOW);
ok(ts && ts.area === "cells" && ts.pts.length === 16 && ts.t1 === Date.parse(SEA.ev.to[2]), "ship back after a gap: darea-v1 cells, window to the reappearance");
ok(ts.bbox[0] === 50.25 && ts.bbox[3] === 26.75, "a ship's box is padded by half a cell");
ok(LIB.target("air", { hex: "ZZZ", last_t: 1, lat: 0, lon: 0 }, NOW) === null && LIB.target("sea", { mmsi: "12", last: "x" }, NOW) === null && LIB.target("boat", {}, NOW) === null, "bad ids, times or kinds give no target");
ok(LIB.target("air", { hex: "a00004", lat: 95, lon: 0, last_t: 1.8e9 }, NOW) === null || LIB.target("air", { hex: "a00004", lat: 95, lon: 0, last_t: 1.8e9 }, NOW).pts.every((p) => Math.abs(p[0]) <= 90), "out-of-range positions never become sample points");

/* ---------- 2. requests ---------- */
const rqA = LIB.requests(ta, NOW), rqS = LIB.requests(ts, NOW), rqO = LIB.requests(open, NOW);
ok(!rqA.during.s1 && rqA.during.s2 && rqA.during.ls && rqA.hist === null, "aircraft: no radar asked; a closed window asks no history");
ok(rqS.during.s1 && /SENTINEL-1/.test(rqS.during.s1.url), "ships: Sentinel-1 radar asked");
ok(rqO.hist && rqO.hist.s2 && /bbox=/.test(rqO.hist.s2.url), "still dark: a small history box is asked for the repeat tracks");
ok(Object.values(rqA.during).every((r) => !/a00001|PLANTED/i.test(JSON.stringify(r))), "no id, call sign or name ever goes to a catalog");
const dt = /datetime=([^/]+)\/([^&]+)/.exec(rqA.during.s2.url);
ok(dt && Date.parse(dt[1]) === ta.t0 - H && Date.parse(dt[2]) === ta.t1 + H, "the during ask is the window plus an hour either side");

/* ---------- 3. the planted case ---------- */
const ca = LIB.cue(ta, AIR.answers, NOW), cs = LIB.cue(ts, SEA.answers, NOW);
ok(ca.state === "usable" && ca.during.length === 1 && ca.during[0].sat === "Sentinel-2B" && ca.during[0].cover === 1, "aircraft: the 14 Dec Sentinel-2B pass saw the whole corridor and is usable");
ok(cs.state === "usable" && cs.during[0].sat === "Sentinel-1D" && /T101/.test(cs.during[0].track) && cs.during[0].cloud === null, "ship: the 15 Dec Sentinel-1D radar pass is usable (no cloud figure for radar)");
const cloudy = clone(AIR.answers); cloudy.during.s2.features.forEach((f) => { f.properties["eo:cloud_cover"] = 85; });
ok(LIB.cue(ta, cloudy, NOW).state === "seen_not_usable", "the same pass under 85% cloud is seen but not usable");
const sliver = LIB.target("air", { ...AIR.ev, assess: { area: { kind: "corridor", likely_poly: [[25.0, 51.0], [25.0, 53.5], [25.5, 53.5], [25.5, 51.0]] } } }, NOW);
const sc = LIB.cue(sliver, AIR.answers, NOW);
ok(sc.during.length === 1 && sc.during[0].cover < 0.5 && sc.during[0].cover > 0, "a pass that saw part of the area gives its share (" + (sc.during[0] && sc.during[0].cover) + ")");
const moved = LIB.cue({ ...ta, t0: ta.t0 + 3 * 864e5, t1: ta.t1 + 3 * 864e5 }, AIR.answers, NOW + 3 * 864e5);
ok(moved.during.length === 0, "control: the same aircraft three days later has no pass (it is the window that finds it)");
const pr = proof(FX, NOW);
ok(pr.ok && pr.cases.length === 2 && pr.cases.every((c) => c.fired && c.control), "proof(): both planted cases fire and both controls stay empty");
const broken = clone(FX); broken.cases[1].answers.during.s1 = { type: "FeatureCollection", features: [] };
ok(!proof(broken, NOW).ok, "proof(): a parser or rule that loses the radar pass fails the planted case");

/* ---------- catalog lag, failures, prediction ---------- */
const none = { during: { s2: { features: [] }, ls: { features: [] } } };
ok(LIB.cue(ta, none, ta.t1 + 10 * H).state === "none_yet", "10 h after the window: no pass is 'none listed yet' (catalog lag)");
ok(LIB.cue(ta, none, ta.t1 + 60 * H).state === "none" && LIB.final(ta, ta.t1 + 60 * H), "after the lag: 'none', and final (the job stops asking)");
ok(!LIB.final(open, NOW + 100 * H), "a target still dark is never final");
ok(LIB.cue(ta, { during: { s2: null, ls: null } }, NOW).state === "unread", "every catalog failed: 'unread', never 'none'");
const ok1 = LIB.cue(ta, { during: { s2: AIR.answers.during.s2, ls: null } }, NOW);
ok(ok1.state === "usable" && ok1.ok.ls === false && ok1.ok.s2 === true, "one catalog failing is named; the others still count");
// repeat tracks: Sentinel-2 seen 1, 11 and 21 days ago at 07:20 -> expected 9 days from now, only while still dark
const T0 = Date.parse("2026-12-15T07:20:00Z"), ring = [[50.9, 24.9], [51.8, 24.9], [51.8, 26.1], [50.9, 26.1], [50.9, 24.9]];
const hist = { type: "FeatureCollection", features: [0, 10, 20].map((d) => ({ id: "S2B_X_" + d, geometry: { type: "Polygon", coordinates: [ring] }, properties: { platform: "sentinel-2b", datetime: new Date(T0 - d * 864e5).toISOString(), "eo:cloud_cover": 5 } })) };
const tOpen = LIB.target("air", { hex: "a00005", lat: 25.5, lon: 51.3, gs: 300, trk: 0, last_t: (T0 + 9.2 * 864e5) / 1000 - 1800, assess: { area: { kind: "fan", poly: [[25.5, 51.3], [25.8, 51.1], [25.9, 51.4]] } } }, T0 + 9.2 * 864e5);
const cOpen = LIB.cue(tOpen, { during: { s2: { features: [] }, ls: { features: [] } }, hist: { s2: hist, ls: { features: [] } } }, T0 + 9.2 * 864e5);
ok(cOpen.next.length === 1 && Math.abs(cOpen.next[0].t - (T0 + 10 * 864e5)) < 1000 && cOpen.next[0].seen === 3, "still dark: the next Sentinel-2B pass is expected one cycle after the last (seen 3 times)");
ok(cOpen.before && cOpen.before.sat === "Sentinel-2B", "and the newest clear pass before it is offered as the 'before' picture");
ok(LIB.cue({ ...tOpen, open: false, t1: tOpen.t0 + H }, { during: { s2: { features: [] } }, hist: { s2: hist } }, T0 + 9.2 * 864e5).next.length === 0, "no expected passes once it is heard again");
const lsJ = { features: [{ id: "LC09_1", geometry: { type: "Polygon", coordinates: [ring] }, properties: { platform: "landsat-9", datetime: "2026-12-14T07:05:00Z", "eo:cloud_cover": 12, "landsat:wrs_path": "163" } }, { id: "bad", geometry: null, properties: { platform: "landsat-9", datetime: "2026-12-14T07:05:00Z" } }, { id: "x", geometry: { type: "Polygon", coordinates: [ring] }, properties: { platform: "spot-7", datetime: "2026-12-14T07:05:00Z" } }] };
const lp = LIB.passes("ls", lsJ);
ok(lp.length === 1 && lp[0].track === "P163" && lp[0].cloud === 12, "Landsat rows read (path kept); a tile without a footprint or from another satellite is dropped");

/* ---------- the hourly job's memory ---------- */
const dark = { events: [AIR.ev, { k: "quiet", hex: "a00009", lat: 1, lon: 1, last_t: 1.79e9 }, { k: "other", hex: "a0000a" }] };
const tgs = targetsFrom(dark, { quiet: [], events: [SEA.ev, { k: "jump", mmsi: "999000002", from: [1, 1, "2026-12-15T00:00:00Z"], to: [2, 2, "2026-12-15T00:10:00Z"] }] }, NOW);
ok(tgs.length === 3 && tgs.every((t) => t.key.indexOf("999000002") < 0), "targets: quiet aircraft and ships back after a gap; position jumps are not targets");
const kept = mergeTargets([{ ...ta, t1: null, open: true }, { key: "air:old@1", t0: NOW - 20 * 864e5, t1: NOW - 19 * 864e5 }], [ta], NOW);
ok(kept.length === 1 && kept[0].t1 === ta.t1, "merge: heard again replaces still dark; targets past their keep time are dropped");
const prevCues = { [ta.key]: { ...ca, final: true }, [ts.key]: { ...cs, at: NOW - 10 * 6e4, final: false } };
ok(toAsk([ta, ts, open], prevCues, NOW).map((t) => t.key).join() === open.key, "ask: final ones and ones asked in the last 50 min wait; still dark first");
ok(toAsk(Array.from({ length: 80 }, (_, i) => ({ ...open, key: "air:a" + i, t0: open.t0 + i })), {}, NOW).length === MAX_ASK, "at most " + MAX_ASK + " targets a run");
const kept2 = carry(LIB.cue(ta, { during: { s2: null, ls: { features: [] } } }, NOW), ca);
ok(kept2.state === "usable" && kept2.during[0].carried, "a catalog failing this run keeps what it saw last run (marked as earlier)");

/* ---------- the job end to end (fixtures, no network) ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tipcue-"));
fs.writeFileSync(path.join(tmp, "dark.json"), JSON.stringify({ events: [AIR.ev] }));
fs.writeFileSync(path.join(tmp, "darkships.json"), JSON.stringify({ quiet: [], events: [SEA.ev] }));
fs.writeFileSync(path.join(tmp, "answers.json"), JSON.stringify({ [ta.key]: AIR.answers, [ts.key]: SEA.answers }));
const env = { ...process.env, TIPCUE_FIXTURES: tmp, TIPCUE_NOW: new Date(NOW).toISOString() };
const log = execFileSync("node", ["tools/refresh_tipcue.mjs", path.join(tmp, "out")], { env, encoding: "utf8" });
const out = JSON.parse(fs.readFileSync(path.join(tmp, "out", "tipcue.json"), "utf8"));
ok(out.schema === "osap-tipcue/1" && out.proof.ok && out.counts.usable === 2 && out.cues.length === 2, "job: file written, planted case fired, both cues usable");
ok(!fs.existsSync(path.join(tmp, "out", "proof-failed")), "job: no proof-failed marker when the case fires");
ok(!/a00001|999000001|PLANTED|25\.\d|51\.\d/.test(log), "job log: counts only (no ids, names or positions)");
const log2 = execFileSync("node", ["tools/refresh_tipcue.mjs", path.join(tmp, "out2"), path.join(tmp, "out")], { env, encoding: "utf8" });
ok(/2 targets, 0 asked/.test(log2), "job: a second run reads its memory and asks nothing it already settled");
fs.rmSync(tmp, { recursive: true, force: true });

/* ---------- lock ---------- */
const f = LOCKED.find((x) => x.id === "tipcue");
ok(f && f.groups.length === 0 && !GRANTABLE.includes("tipcue"), "locked feature tipcue: owner only, no group, not grantable");
ok(lockedAsset("assets/osap-tipcue.js") && lockedAsset("/assets/osap-tipcue-lib.js") && lockedLive("live-tipcue", "tipcue.json") && lockedLive("live-tipcue", "state.json"), "both app files and both live files are locked");

/* ---------- the pop-up section ---------- */
const ctx = { console, Date, JSON, Math, Promise, setTimeout, clearTimeout, AbortSignal };
const docEls = {};
ctx.document = { getElementById: (id) => docEls[id] || null, createElement: () => ({}), head: { appendChild: (e) => { docEls["tc-css"] = e; } }, addEventListener: () => {}, querySelectorAll: () => [] };
ctx.fetch = () => Promise.resolve({ ok: false });
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync("assets/osap-tipcue-lib.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync("assets/osap-tipcue.js", "utf8"), ctx);
const evil = { ...AIR.ev, cs: '<img src=x onerror=alert(1)>' };
const h = ctx.OSAP_TIPCUE.html(evil, "air");
ok(/details class="tcx"/.test(h) && /Satellite passes while dark/.test(h) && !/<img/.test(h), "pop-up: a closed section; nothing from the flag is written unescaped");
const dh = ctx.OSAP_TIPCUE._t.draw({ ...ca, label: '<b>x</b>' }, "Checked now.");
ok(/Sentinel-2B/.test(dh) && /usable/.test(dh) && /data-tcopen=/.test(dh) && /not a finding/.test(dh) && !/undefined|NaN/.test(dh), "pop-up: the pass, usable, Open in Satellite before/after, the caveat");
ok(/Radar \(Sentinel-1\) is not offered for aircraft/.test(dh), "pop-up: says radar is not offered for aircraft");
const sn = ctx.OSAP_TIPCUE.fromSnapshot("air", "a00001", { last_t: AIR.ev.last_t, lat: 25, lon: 51, gs: 460, back: { t: AIR.ev.back.t, lat: 26, lon: 51.6 }, proposed: { area: AIR.ev.assess.area } });
ok(LIB.target("air", sn, NOW).key === ta.key, "Dark fleet: an event snapshot gives the same key as the live flag");
ok(ctx.OSAP_TIPCUE.fromSnapshot("sea", "999000001", { last_t: 1797341400, lat: 26.1, lon: 50.6, gs: 9 }).mmsi === "999000001", "Dark fleet: a ship snapshot is read");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
