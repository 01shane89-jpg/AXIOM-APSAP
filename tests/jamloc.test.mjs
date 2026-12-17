// GPS jammer locator, rules jamloc-v1 (tools/jamloc_lib.mjs, the aircraft sweep, assets/osap-jamloc.js): which reports count,
// the horizon, locating a made-up jammer (with resistant receivers and faulty equipment), no area without a jammer, spells,
// event cues, the planted case and its gate, the job seals and goes red, the lock, and the page escapes what sources send.
// Run: node tests/jamloc.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import * as J from "../tools/jamloc_lib.mjs";
import { LOCKED, lockedAsset, lockedLive, GRANTABLE, featureOf } from "../tools/locked.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

/* ---------- reports ---------- */
{
  const good = { hex: "ABC123", lat: 40, lon: 30, alt_baro: 35000, type: "adsb_icao", nic: 8, nac_p: 9 };
  const bad = { hex: "abc124", lat: 40, lon: 30, alt_baro: 35000, type: "adsb_icao", nic: 0, nac_p: 0 };
  const lost = { hex: "abc125", lat: 40, lon: 30, alt_geom: 20000, gpsOkBefore: 1, gpsOkLat: 41, gpsOkLon: 31 };
  ok(J.pointsOf(good, 5)[0].join() === "abc123,40,30,35000,0,5", "a good-GPS ADS-B report is a good point, address lower-cased");
  ok(J.pointsOf(bad, 5)[0][4] === 1, "a report with NIC 0 / NACp 0 is a poor-GPS point");
  const l = J.pointsOf(lost, 5);
  ok(l.length === 2 && l[0][4] === 1 && l[1][4] === 0 && l[1][1] === 41, "GPS lost: a poor point here and a good point where GPS was last good");
  ok(J.pointsOf({ ...bad, type: "mlat" }, 5).length === 0 && J.pointsOf({ ...bad, alt_baro: "ground" }, 5).length === 0 && J.pointsOf({ ...bad, alt_baro: 300 }, 5).length === 0, "MLAT, on the ground and below 500 ft are left out");
  ok(Math.abs(J.horizon(35000) - (1.23 * Math.sqrt(35000) + J.MAST_NM)) < 1e-9 && J.horizon(1e7) === J.R_MAX, "horizon = 1.23 x sqrt(ft) + mast, capped");
}
/* ---------- step ---------- */
{
  const st = J.step(J.emptyState(), [["a", 40.5, 30.5, 30000, 1, 100], ["b", 40.5, 30.6, 30000, 0, 100], ["c", 10.5, 100.5, 30000, 0, 100]], 100);
  ok(st.pts.length === 2 && !st.pts.some((p) => p[0] === "c"), "good points far from any poor-GPS report are not kept");
  J.step(st, [], 100 + J.WINDOW_S + 1);
  ok(st.pts.length === 0, "points older than the window are dropped");
}
/* ---------- locate ---------- */
{
  const jam = [55, 20];
  const a = J.locate(J.plantedPoints(jam, 3))[0];
  ok(a && J.nm(a.centre[0], a.centre[1], jam[0], jam[1]) <= a.radius_nm && a.quality !== "no_single_place", "a made-up jammer at another place is inside its area (" + (a && Math.round(J.nm(a.centre[0], a.centre[1], jam[0], jam[1]))) + " nm off, area " + (a && a.radius_nm) + " nm)");
  ok(a && Math.abs(a.reach_nm - 110) <= 25, "the reach comes out near the made-up 110 nm (" + (a && a.reach_nm) + ")");
  const r = J.locate(J.plantedPoints(jam, 5, { resist: 0.25 }))[0];
  ok(r && J.nm(r.centre[0], r.centre[1], jam[0], jam[1]) <= r.radius_nm && r.against > 0, "a quarter of aircraft resisting still leaves the jammer inside, and they count against");
  ok(J.locate(J.plantedPoints(jam, 9, { power: 0, faulty: 10 })).length === 0, "no jammer, ten faulty aircraft: no area");
  // two jammers far apart: two areas
  const two = J.locate(J.plantedPoints([55, 20], 3).concat(J.plantedPoints([35, 35], 4).map((p) => ["z" + p[0], ...p.slice(1)])));
  ok(two.length === 2, "two jammers far apart give two areas");
  const t0 = Date.now(); const big = []; for (let k = 0; k < 4; k++) big.push(...J.plantedPoints(jam, 20 + k, { n: 3000 }).map((p) => [k + p[0], ...p.slice(1)]));
  J.locate(big); ok(Date.now() - t0 < 20000, "12,000 aircraft locate in " + (Date.now() - t0) + " ms");
}
/* ---------- spells and events ---------- */
{
  const A = [{ centre: [40, 30], radius_nm: 30, quality: "tight", bad_ac: 20 }];
  let sp = J.spells([], A, 1000);
  sp = J.spells(sp, [{ ...A[0], centre: [40.3, 30] }], 1600);
  ok(sp.length === 1 && sp[0].runs === 2 && sp[0].first === 1000, "an area seen again nearby continues its spell");
  sp = J.spells(sp, [], 1000 + J.KEEP_H * 3600 + 700);
  ok(sp.length === 0, "spells older than a day are dropped");
  ok(J.spells([], [{ ...A[0], quality: "no_single_place" }], 1).length === 0, "'no single place' areas make no spell");
  const ev = J.eventCues(A, [{ hex: "x1", cs: "<b>X</b>", lat: 40.2, lon: 30.2, alt: 30000, last_t: 5 }, { hex: "x2", lat: 0, lon: 0, alt: 30000, last_t: 6 }, { hex: "x3", lat: 40, lon: 30, last_t: 0 }]);
  ok(ev.length === 1 && ev[0].key === "air:x1@5", "event cue for the gone-quiet aircraft inside, keyed air:hex@last_t");
}
/* ---------- planted case ---------- */
{
  const p = J.proof();
  ok(p.ok && p.cases.length >= 6, "planted case fires (" + p.cases.filter((c) => c.ok).length + "/" + p.cases.length + ")");
  const out = J.publish([{ centre: [1, 1] }], [{ id: "s" }], [{ key: "k" }], "2026-12-17T00:00:00Z", { ok: false }, {});
  ok(out.schema === J.SCHEMA && out.areas.length === 0 && out.spells.length === 0 && out.events.length === 0 && out.counts.areas === 1, "planted case failed: nothing published but the counts");
  const r = spawnSync(process.execPath, ["tools/jamloc_proof.mjs"], { encoding: "utf8" });
  ok(r.status === 0 && /fired/.test(r.stdout), "tools/jamloc_proof.mjs exits 0 when it fires");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jl-"));
  fs.writeFileSync(path.join(dir, "jamloc_lib.mjs"), fs.readFileSync("tools/jamloc_lib.mjs", "utf8").replace("Math.min(R_MAX, 1.23 * Math.sqrt", "Math.min(R_MAX, 0.01 * Math.sqrt").replace('from "./gnss.mjs"', 'from "' + path.resolve("tools/gnss.mjs") + '"'));
  fs.writeFileSync(path.join(dir, "jamloc_proof.mjs"), fs.readFileSync("tools/jamloc_proof.mjs", "utf8"));
  fs.writeFileSync(path.join(dir, "package.json"), '{"type":"module"}');
  const bad = spawnSync(process.execPath, [path.join(dir, "jamloc_proof.mjs")], { encoding: "utf8" });
  ok(bad.status === 1 && /DID NOT FIRE/.test(bad.stdout), "a broken locator makes tools/jamloc_proof.mjs exit 1");
}
/* ---------- the job ---------- */
{
  const src = fs.readFileSync("tools/refresh_air.mjs", "utf8");
  ok(spawnSync(process.execPath, ["--check", "tools/refresh_air.mjs"]).status === 0 && /jamloc\.pointsOf\(a,/.test(src) && /"jamloc\.json"/.test(src) && /"jamloc-state\.json"/.test(src), "air sweep: collects GPS reports and writes jamloc.json + jamloc-state.json");
  ok(!/console\.log\([^)]*(hex|centre|\.cs)\b/.test(src.slice(src.indexOf("GPS jammer locator ("))), "the log line carries counts only");
  const wf = fs.readFileSync(".github/workflows/refresh-air.yml", "utf8");
  ok(/ids\.json[\w. -]* jamloc\.json jamloc-state\.json 2>\/dev\/null\)/.test(wf) && /--drop [^\n]*jamloc\.json [^\n]*jamloc-state\.json/.test(wf), "the job opens and seals both files");
  ok(/jamloc_proof\.mjs \|\| touch \/tmp\/la\/jam-red/.test(wf) && /jam-red \]; then .*exit 1/.test(wf), "the job goes red when the planted case does not fire");
}
/* ---------- lock ---------- */
{
  const f = LOCKED.find((x) => x.id === "jamloc");
  ok(f && f.groups.length === 0 && !GRANTABLE.includes("jamloc"), "locked feature jamloc: owner only, no group, not grantable");
  ok(lockedAsset("assets/osap-jamloc.js") && lockedLive("live-air", "jamloc.json") && lockedLive("live-air", "jamloc-state.json"), "the app file and both files are locked");
  ok(featureOf("locked/live-air/jamloc.json") === "jamloc", "an airdark or gnss grant does not reach jamloc.json (its own feature)");
  ok(/osap-jamloc\.js/.test(fs.readFileSync("netlify/edge-functions/osap-locked.js", "utf8")) && /\|jamloc[|)]/.test(fs.readFileSync("sw.js", "utf8")), "edge serves the app file to the owner only; the service worker never caches it");
}
/* ---------- the page ---------- */
{
  const els = {};
  const ctx = { console, Date, JSON, Math, Promise, setTimeout, clearTimeout, setInterval, clearInterval, location: { search: "" }, localStorage: { getItem: () => null, setItem: () => {} } };
  ctx.document = { getElementById: (id) => els[id] || null, querySelector: () => null, addEventListener: () => {}, createElement: () => ({ addEventListener() {}, set innerHTML(v) { this.h = v; } }) };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("assets/osap-jamloc.js", "utf8"), ctx);
  ok(!!ctx.OSAP_JAMLOC && ctx.OSAP_JAMLOC.on() === false && ctx.OSAP_JAMLOC.data() === null, "page: loads with no map, off, nothing loaded");
  const src = fs.readFileSync("assets/osap-jamloc.js", "utf8");
  ok(/if \(!proofOk\(DATA\)\) \{ box\.textContent = [^;]*planted case did not fire/.test(src) && /if \(!st\.on \|\| !proofOk\(DATA\)\) return;/.test(src), "page: no areas listed or drawn unless the planted case fired");
  ok(/esc\(e\.cs \|\| e\.hex\)/.test(src) && !/\+ e\.cs \+/.test(src), "page: call signs go through esc()");
}

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
