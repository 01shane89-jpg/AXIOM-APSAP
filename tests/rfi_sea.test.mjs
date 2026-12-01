// Radar heard at sea (tools/rfi_sea.mjs, sea-v1). Run from the repo root: node tests/rfi_sea.test.mjs
import { SEA, SEA_KEEP_D, AIS_MAX_H, AIS_PER_EVENT, seaFlags, keepSea, markSites, inStrip, atTime, aisCheck } from "../tools/rfi_sea.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const NOW = Date.parse("2026-12-01T12:00:00Z"), H = 36e5, DAY = 864e5;

// a scene over open water (west edge at 20E, 34-36N); land test: anything west of 19.9E is land
const scene = (t, flags, w = 20) => {
  const n = [];
  for (let k = 0; k < 3; k++) for (let ms = 0; ms < 300; ms += 55) n.push([k, ms, flags.some((f) => f[0] === k && f[1] === ms) ? 40 : 0]);
  return { id: "S" + t, t: new Date(t).toISOString().slice(0, 19) + "Z", d: 30000, sat: "S1C", dir: "A", rel: 99, c: [[w, 36], [w, 34], [w + 2.3, 34], [w + 2.3, 36]], n };
};
const land = (la, lo) => lo < 19.9;
const s1 = scene(NOW - 3 * H, [[1, 55], [1, 110], [2, 220]]);
const ev = seaFlags([s1], land);
ok(SEA === "sea-v1" && ev.length === 2, "two flagged runs at sea (two packets 5.5 s apart in IW2 are one event; IW3 another): " + ev.length);
const e2 = ev.find((e) => e.sw === "IW2");
ok(e2 && e2.q.length === 4 && e2.q.every((p) => p.length === 2 && p.every(isFinite)) && inStrip(e2.q, e2.la, e2.lo) && e2.t === new Date(NOW - 3 * H + 8250).toISOString().slice(0, 19) + "Z", "event: strip of 4 corners, centre inside, time = mid-run");
ok(seaFlags([scene(NOW, [[0, 55]], 19)], land).length === 0, "a strip that touches land (or 25 km of it) is not at sea");
ok(seaFlags([scene(NOW, [])], land).length === 0, "nothing flagged: no event");

// keep: dedupe, window, newest first, old AIS kept
const old = [{ ...ev[0], ais: { cov: "thin" } }, { ...ev[1], t: new Date(NOW - (SEA_KEEP_D + 1) * DAY).toISOString() }];
const kept = keepSea(old, ev, NOW);
ok(kept.length === 2 && kept[0].t >= kept[1].t && kept.find((e) => e.id === ev[0].id && e.sw === ev[0].sw).ais, "keepSea: one per scene, sub-swath and time, older than " + SEA_KEEP_D + " days dropped, an old AIS check kept");

// a flag inside a site belongs to the site
const site = { id: "rfi-x", la: e2.la, lo: e2.lo, r: 30 }, far = { id: "rfi-y", la: 10, lo: 10, r: 30 };
const evs = seaFlags([s1], land);
ok(markSites(evs, [far, site]) >= 1 && evs.find((e) => e.sw === "IW2").site === "rfi-x", "events inside a site are marked with it (published without them)");

// strip geometry and track times
const q = [[20, 35], [20, 35.2], [20.8, 35.2], [20.8, 35]];
ok(inStrip(q, 35.1, 20.4) && !inStrip(q, 35.5, 20.4) && inStrip(q, 35.22, 20.4, 3) && !inStrip(q, 35.3, 20.4, 3), "inStrip: inside, outside, within the 3 km pad");
const tr = { geometry: { coordinates: [[20.1, 35.1], [20.2, 35.1], [20.3, 35.1]] }, properties: { times: ["2026-12-01T09:00:00Z", "2026-12-01T09:10:00Z", "2026-12-01T09:40:00Z"] } };
ok(JSON.stringify(atTime(tr, Date.parse("2026-12-01T09:08:00Z"))) === "[35.1,20.2]" && atTime(tr, Date.parse("2026-12-01T10:30:00Z")) === null && atTime({}, 0) === null, "atTime: nearest position within 15 min, else none");

// AIS check with a fake Open Waters
const E = { t: new Date(NOW - 2 * H).toISOString().slice(0, 19) + "Z", la: 35.1, lo: 20.4, q };
const ship = (mmsi, la, lo, type, sog = 0, cog = 0) => ({ id: mmsi, geometry: { coordinates: [lo, la] }, properties: { mmsi, type, sog, cog, kind: "vessel", seen: new Date(NOW - 60e3).toISOString() } });
const crowd = Array.from({ length: 12 }, (_, i) => ship(200000000 + i, 30 + i * 0.1, 15, 70)); // far away, cannot have been there
function fake(feats, tracks) {
  const calls = [];
  const get = async (p) => {
    calls.push(p);
    if (p.startsWith("/v1/vessels?")) return { attribution: { aishub: "x" }, features: feats };
    const m = p.match(/vessels\/(\d+)\/track/); const at = tracks[m[1]];
    return at ? { geometry: { coordinates: [[at[1], at[0]]] }, properties: { times: [E.t] } } : { geometry: { coordinates: [] }, properties: { times: [] } };
  };
  return { get, calls };
}
let f = fake(crowd.slice(0, 5), {});
let r = await aisCheck(E, f.get, { tracks: 40 }, NOW);
ok(r.cov === "thin" && r.near === 5 && f.calls.length === 1, "fewer than 10 ships reporting round it: coverage too thin, no tracks asked");
f = fake([...crowd, ship(311000001, 35.1, 20.4, 35), ship(311000002, 35.12, 20.5, 70), ship(311000003, 35.6, 20.4, 70)], { 311000001: [35.1, 20.4], 311000002: [35.11, 20.5], 311000003: [35.6, 20.4] });
const bud = { tracks: 40 };
r = await aisCheck(E, f.get, bud, NOW);
ok(r.cov === "ok" && r.cand === 3 && r.govCand === 1 && r.checked === 3 && r.fixAt === 3 && r.n === 2 && r.mil === 1 && r.le === 0 && bud.tracks === 37, "two ships in the strip at the time, one military; the one outside is not counted; far ships never asked: " + JSON.stringify(r));
ok(/311000001\/track/.test(f.calls[1]), "a military candidate is asked first");
f = fake([...crowd, ship(311000003, 35.6, 20.4, 70)], { 311000003: [35.6, 20.4] });
r = await aisCheck(E, f.get, { tracks: 40 }, NOW);
ok(r.cov === "ok" && r.fixAt === 1 && r.n === 0, "a ship with a position at the time, outside the strip: none in it");
const many = [...crowd, ...Array.from({ length: 30 }, (_, i) => ship(312000000 + i, 35.1, 20.4, 70))];
f = fake(many, {});
r = await aisCheck(E, f.get, { tracks: 100 }, NOW);
ok(r.checked === AIS_PER_EVENT && r.partial === true && r.fixAt === 0, "a busy lane: at most " + AIS_PER_EVENT + " tracks an event, marked partial");
// a moving ship: now 60 km east on course 090 at 16 kn, two hours after the pass: run back, it was in the strip
f = fake([...crowd, ship(313000000, 35.1, 21.06, 70, 16, 90)], { 313000000: [35.1, 20.4] });
r = await aisCheck(E, f.get, { tracks: 40 }, NOW);
ok(r.cand === 1 && r.n === 1, "a ship that has sailed on since is found by running its course back");
ok((await aisCheck({ ...E, t: new Date(NOW - (AIS_MAX_H + 1) * H).toISOString() }, f.get, { tracks: 40 }, NOW)) === null, "older than " + AIS_MAX_H + " h: not checked");
r = await aisCheck(E, async () => { throw new Error("AIS HTTP 503"); }, { tracks: 40 }, NOW);
ok(r.err === "AIS HTTP 503" && r.at, "a failed request is kept as an error, never as no ships");
let asked = "";
await aisCheck(E, async (p) => { asked = asked || p; return { features: [] }; }, { tracks: 40 }, NOW, 100);
const bb = asked.match(/bbox=([^&]+)/)[1].split(",").map(Number);
ok((bb[2] - bb[0]) * (bb[3] - bb[1]) <= 100.01, "the asked box stays within the token's area cap");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
