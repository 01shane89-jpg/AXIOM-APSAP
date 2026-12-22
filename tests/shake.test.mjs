// Pure checks of the Earthquakes layers: intensity areas from a ShakeMap grid (tools/shake_lib.mjs, rules shake-v1), what is and is
// not taken from the USGS list, one whole refresh run against a stand-in USGS (tools/refresh_shake.mjs), and the two built files
// (data/quake/plates.json, faults.json: tools/build_faults.mjs).
// Run from the repo root: node tests/shake.test.mjs
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rings, readGrid, bands, thin, eventOf, pickShake, listUrl, GRID, RULES } from "../tools/shake_lib.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const throws = (f) => { try { f(); return false; } catch { return true; } };

// a grid of n x n points over [x0, x0 + 2] by [10, 12] whose value at (lon, lat) is f
const cov = (n, f, x0 = 100) => { const v = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v.push(f(x0 + 2 * i / (n - 1), 10 + 2 * j / (n - 1)));
  return { domain: { axes: { x: { start: x0, stop: x0 + 2, num: n }, y: { start: 10, stop: 12, num: n } } }, ranges: { MMI: { axisNames: ["y", "x"], shape: [n, n], values: v } } }; };
const area = (r) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const total = (rs) => rs.reduce((s, r) => s + area(r), 0);
const closed = (rs) => rs.every((r) => r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]);

// a cone: value 8 at the centre, falling 10 a degree, so the area at or above v is a circle of radius (8 - v) / 10
const cone = cov(101, (x, y) => 8 - 10 * Math.hypot(x - 101, y - 10.6));
{
  const g = readGrid(cone), r = rings(g, 5.5), a = total(r);
  ok(r.length === 1 && closed(r), "a cone gives one closed outline");
  ok(Math.abs(a - Math.PI * 0.0625) < 0.002, "its area is the circle's: " + a.toFixed(4));
  const c = r[0].slice(1).reduce((s, p) => [s[0] + p[0] / (r[0].length - 1), s[1] + p[1] / (r[0].length - 1)], [0, 0]);
  ok(Math.abs(c[0] - 101) < 0.01 && Math.abs(c[1] - 10.6) < 0.01, "in the right place, rows south to north: " + c.map((x) => x.toFixed(3)));
  const b = bands(cone);
  ok(b.map((x) => x.m).join() === "4,5,6,7,8", "areas for IV to VIII, none above the strongest: " + b.map((x) => x.m));
  ok(b.every((x, i) => !i || total(x.r) < total(b[i - 1].r)), "a stronger area is smaller than a weaker one");
}
{
  const ring = readGrid(cov(101, (x, y) => { const d = Math.hypot(x - 101, y - 11); return d < 0.25 ? 3 : d < 0.6 ? 6 : 2; })), r = rings(ring, 5.5);
  ok(r.length === 2 && r.some((x) => area(x) < 0) && r.some((x) => area(x) > 0), "a weaker middle is a hole (an outline turned the other way)");
  const off = rings(readGrid(cov(21, () => 6)), 5.5);
  ok(off.length === 1 && Math.abs(total(off) - 4) < 1e-9, "an area that runs off the map is closed along the map's edge");
  const saddle = rings(readGrid(cov(21, (x, y) => ((Math.round((x - 100) * 10) + Math.round((y - 10) * 10)) % 2 ? 6 : 2))), 5.5);
  ok(saddle.length > 100 && closed(saddle), "a checkerboard (every square a saddle) still closes every outline");
  ok(bands(cov(21, () => 3.4)).length === 0, "below 3.5 nothing is drawn");
  ok(rings(readGrid(cov(21, (x) => (x < 101 ? null : 6))), 5.5).length === 1, "missing points count as no shaking");
  const pac = bands(cov(41, (x, y) => 8 - 6 * Math.hypot(x - 180, y - 11), 179))[0].r[0];
  ok(Math.max(...pac.map((p) => p[0])) > 180 && Math.min(...pac.map((p) => p[0])) < 180, "an area over the 180th meridian stays in one piece");
}
ok(throws(() => readGrid({})) && throws(() => { const c = cov(5, () => 5); c.ranges.MMI.values.pop(); readGrid(c); }) && throws(() => { const c = cov(5, () => 5); c.ranges.MMI.axisNames = ["x", "y"]; readGrid(c); }), "a file that is not the expected grid is refused, not guessed at");
ok(thin([[0, 0], [1, 0.0001], [2, 0], [3, 1], [4, 0]], 0.01).length === 4, "thinning drops a point on a straight line and keeps the corners");

const feat = (o, id = "us1") => ({ id, properties: { mag: 6.04, place: "10 km E of Test", time: Date.now() - 864e5, updated: 5, type: "earthquake", alert: "yellow", tsunami: 0, status: "reviewed", detail: "https://earthquake.usgs.gov/d/" + id, ...o }, geometry: { coordinates: [101, 10.6, 12.3] } });
{
  const e = eventOf(feat({}));
  ok(e.mag === 6 && e.dep === 12 && e.la === 10.6 && e.lo === 101 && e.alert === "yellow" && /eventpage\/us1$/.test(e.url), "an event keeps its size, depth, place and alert");
  ok(["nuclear explosion", "explosion", "quarry blast", "mining explosion"].every((type) => eventOf(feat({ type })) === null), "DENY: explosions and nuclear tests are never taken (owner-only)");
  ok(/[?&]eventtype=earthquake(&|$)/.test(listUrl(Date.now())), "and USGS is only asked for earthquakes");
  ok(eventOf(feat({ mag: 4.9 })) === null && eventOf(feat({ alert: "<b>" })).alert === null, "smaller ones and unknown alert words are left out");
}
const detail = (o = {}, p = {}) => ({ properties: { products: { shakemap: [{ source: "us", code: "1", updateTime: 1000, status: "UPDATE", contents: { [GRID]: { url: "https://earthquake.usgs.gov/g/" + (o.g || "us1") } }, properties: { version: "4", maxmmi: "7.2", "maxmmi-grid": "7.9", "review-status": "automatic", ...p }, ...o }] } } });
{
  const s = pickShake(detail());
  ok(s.v === 4 && s.land === 7.2 && s.max === 7.9 && s.review === "automatic" && s.code === "us:1:1000", "the ShakeMap's version, land and overall strongest, and review state are kept");
  ok(pickShake(detail({}, { maxmmi: undefined })).land === null, "no land in the map says so (null), not zero");
  ok(pickShake(detail({ status: "DELETE" })) === null && pickShake(detail({}, { "event-type": "SCENARIO" })) === null && pickShake({}) === null, "a withdrawn map and a practice scenario are left out");
}
// ---- whole runs of the job against a stand-in USGS
{
  const dir = mkdtempSync(join(tmpdir(), "shake-")), W = (n, x) => writeFileSync(join(dir, n), JSON.stringify(x));
  writeFileSync(join(dir, "fake.mjs"), `import fs from "node:fs"; const S = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, "usgs.json"))}, "utf8")); globalThis.setTimeout = ((f) => (o, ms, ...a) => f(o, Math.min(ms, 5), ...a))(globalThis.setTimeout);
globalThis.fetch = async (u) => { const k = String(u).includes("/fdsnws/") ? "list" : String(u).slice(28); fs.appendFileSync(${JSON.stringify(join(dir, "asked.txt"))}, k + "\\n"); const b = S[k]; return { ok: !!b, status: b ? 200 : 503, json: async () => b }; };`);
  const go = (out, prev, S) => { W("usgs.json", S); writeFileSync(join(dir, "asked.txt"), "");
    const r = spawnSync(process.execPath, ["--import", "file://" + join(dir, "fake.mjs"), "tools/refresh_shake.mjs", join(dir, out), ...(prev ? [join(dir, prev)] : [])], { encoding: "utf8" });
    let j = null; try { j = JSON.parse(readFileSync(join(dir, out, "shake.json"), "utf8")); } catch {} return { code: r.status, err: r.stderr, j, asked: readFileSync(join(dir, "asked.txt"), "utf8").trim().split("\n") }; };
  const list = (...f) => ({ features: f }), S = { list: list(feat({}), feat({ time: Date.now() - 36e5 }, "us2"), feat({ type: "nuclear explosion" }, "bang")), "d/us1": detail(), "d/us2": detail({ code: "2", g: "us2" }), "g/us1": cone, "g/us2": cone };
  const a = go("a", "", S);
  ok(a.code === 0 && a.j.schema === "osap-shake/1" && a.j.rules === RULES && a.j.events.map((e) => e.id).join() === "us2,us1" && a.j.events.every((e) => e.bands.length === 5) && !a.j.missed.length, "a run writes every earthquake, newest first, and not the explosion " + a.err);
  ok(!JSON.stringify(a.j).includes("bang"), "DENY: the explosion is nowhere in the public file");
  const b = go("b", "a", S);
  ok(b.code === 0 && b.asked.join() === "list" && JSON.stringify(b.j.events) === JSON.stringify(a.j.events), "a second run with nothing new asks for the list only and writes the same events");
  const c = go("c", "a", { ...S, list: list(feat({ updated: 6 }), feat({ time: Date.now() - 36e5 }, "us2")), "d/us1": detail({ updateTime: 2000 }, { version: "5" }), "g/us1": undefined });
  const c1 = c.j.events.find((e) => e.id === "us1");
  ok(c.code === 0 && c.j.missed.join() === "us1" && c1.sm.v === 4 && c1.bands.length === 5 && c1.upd === 5, "a revision that cannot be read keeps the last shaking, is named in missed and is tried again next time");
  const d = go("d", "c", { ...S, "d/us1": detail({ updateTime: 2000 }, { version: "5" }), list: list(feat({ updated: 6 }), feat({ time: Date.now() - 36e5 }, "us2")) });
  ok(d.j.events.find((e) => e.id === "us1").sm.v === 5 && !d.j.missed.length, "and the next run picks the revision up");
  ok(go("e", "a", { ...S, list: list() }).code === 1 && go("f", "a", {}).code === 1 && go("g", "", { list: S.list }).code === 1, "an empty list, no answer, or most maps unreadable fails the run and publishes nothing");
}
// ---- the built files
const file = (n) => JSON.parse(readFileSync("data/quake/" + n + ".json", "utf8"));
{
  const P = file("plates"), F = file("faults"), good = (f) => f.geometry.type === "LineString" && f.geometry.coordinates.length > 1 && f.geometry.coordinates.every((q) => Math.abs(q[0]) <= 180 && Math.abs(q[1]) <= 90);
  ok(P.lic === "ODC-By 1.0" && F.lic === "CC BY-SA 4.0" && /Bird/.test(P.src) && /GEM/.test(F.src), "both files carry their source and licence");
  ok([P, F].every((j) => /^https:\/\/(opendatacommons|creativecommons)\.org\/licenses\//.test(j.licUrl) && /doi:/.test(j.cite) && /^Changed by/.test(j.changes)) && /same licence/.test(F.changes), "both files link the licence, cite the paper and say what was changed");
  ok(P.features.every((f) => good(f) && /^(sub|ocb|ccb|osr|crb|otf|ctf)$/.test(f.properties.k) && f.properties.p.split("-").every((c) => P.names[c])), "every plate boundary has a kind and two named plates (" + P.features.length + ")");
  ok(F.features.length > 9000 && F.features.every((f) => good(f) && /^[rnso]$/.test(f.properties.k) && f.properties.c !== "Bird 2003"), "every fault has a kind; the plate boundaries are not in it twice (" + F.features.length + ")");
  // the plate on top is on the left of a trench line: step a little to the left and it must be the known side
  const side = (n, la, lo, east) => { let best = 9, top = null, left = null;
    for (const f of P.features) if (f.properties.k === "sub") for (let i = 1, c = f.geometry.coordinates; i < c.length; i++) { const m = [(c[i][0] + c[i - 1][0]) / 2, (c[i][1] + c[i - 1][1]) / 2], d = Math.hypot(m[0] - lo, m[1] - la); if (d < best) { best = d; top = P.names[f.properties.p.split("-")[0]]; left = -(c[i][1] - c[i - 1][1]) > 0; } }
    ok(best < 1.5 && left === east[1] && top === east[0], n + ": the " + top + " plate is on top, on the " + (left ? "east" : "west") + " side"); };
  side("Japan Trench", 39, 144.2, ["Okhotsk", false]); side("Peru-Chile Trench", -20, -71.4, ["Altiplano", true]); side("Philippine Trench", 8.7, 127, ["Sunda", false]); side("Manila Trench", 16.7, 119.2, ["Philippine Sea", true]);
}
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
