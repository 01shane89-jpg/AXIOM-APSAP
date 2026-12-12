// wz-v1 (tools/rfi_warzone.mjs, tools/warzones.json): inside an active war zone the radar job lets out only the picture of 30 days
// ago, coarse. Synthetic passes, no network. Run from the repo root: node tests/rfi_warzone.test.mjs
import { WARZONE, WAR_DELAY_D, WAR_RING_KM, WAR_GRID, ZONES, zoneAt, coarse, warZones, outsideZones } from "../tools/rfi_warzone.mjs";
import { findSites, confidence, newSites, km } from "../tools/rfi_lib.mjs";
import { spawnSync } from "node:child_process";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

ok(WARZONE === "wz-v2" && WAR_DELAY_D === 30 && WAR_RING_KM === 15 && WAR_GRID === 0.1 && ZONES.length === 1 && ZONES[0].id === "ua" && ZONES[0].outline.length > 100, "rule wz-v2: 30 days late, rings of 15 km or more (never tighter), one zone (Ukraine) with its outline");
// the zone: Ukraine, Crimea and the Russian border regions; not its neighbours
const IN = { Kyiv: [50.45, 30.52], Lviv: [49.84, 24.03], Kharkiv: [49.99, 36.23], Odesa: [46.48, 30.72], Simferopol: [44.95, 34.1], Belgorod: [50.6, 36.6], Kursk: [51.73, 36.19], Taganrog: [47.22, 38.9] };
const OUT = { Chisinau: [47.01, 28.86], Minsk: [53.9, 27.56], Warsaw: [52.23, 21.01], Bucharest: [44.43, 26.1], Moscow: [55.75, 37.62], Krasnodar: [45.04, 38.98], Phnom_Penh: [11.56, 104.92] };
ok(Object.entries(IN).every(([, p]) => zoneAt(p[0], p[1]) === "ua"), "inside: " + Object.keys(IN).join(", "));
ok(Object.entries(OUT).every(([, p]) => zoneAt(p[0], p[1]) === null), "outside: " + Object.keys(OUT).join(", "));
ok(zoneAt(46.0, 30.9, () => true) === "ua" && zoneAt(46.0, 30.9, () => false) === null && zoneAt(NaN, 30) === null, "the sea off Odesa counts (sea clause), the same point on land west of 31.8 E does not; a bad position is outside");

// passes over an emitter near Kharkiv: 6 a month old or more, 5 in the last 30 days
const NOW = Date.parse("2026-12-07T00:00:00Z"), DAY = 864e5;
function scenesAt(E, ages) {
  const out = [];
  for (const [age, dir, rel] of ages) {
    const s0 = dir === "A" ? E[1] - 1 : E[1] + 1, s1 = dir === "A" ? E[1] + 1 : E[1] - 1, f = dir === "A" ? 1 : -1, w = dir === "A" ? E[0] - 1.1 : E[0] + 0.5;
    const c = [[w, s1], [w, s0], [w + 2.3 * f, s0], [w + 2.3 * f, s1]];
    const v = Math.abs(E[0] - w) / 2.3, sw = v < 0.335 ? 0 : v < 0.69 ? 1 : 2, u = (E[1] - s0) / (s1 - s0), n = [];
    for (let k = 0; k < 3; k++) for (let ds = 5; ds < 300; ds += 55) n.push([k, ds, 0]);
    n.push([sw, Math.round(u * 300), 50]);
    const t = NOW - age * DAY;
    out.push({ id: "S" + t + dir + rel, path: "", t: new Date(t).toISOString().slice(0, 19) + "Z", d: 30000, sat: "S1C", dir, rel, c, n });
  }
  return out.sort((a, b) => (a.t < b.t ? 1 : -1));
}
const OLD = [[35, "A", 99], [47, "A", 99], [59, "A", 99], [41, "D", 91], [53, "D", 91], [65, "D", 91]], FRESH = [[3, "A", 99], [15, "A", 99], [27, "A", 99], [9, "D", 91], [21, "D", 91]];
const KH = [36.6, 49.8], PL = [21.0, 52.2];
const sc = scenesAt(KH, OLD.concat(FRESH)).concat(scenesAt(PL, OLD.concat(FRESH)));
const sites = findSites(sc, NOW);
for (const s of sites) { s.cf = confidence(s); s.fix = { la: s.la, lo: s.lo, a: 6, b: 4, az: 0 }; s.pl = [[0, 0, 1, 1, "x", "S1C", "A99", 1]]; }
ok(sites.length === 2 && sites.every((s) => s.last > new Date(NOW - 30 * DAY).toISOString()), "two live sites, both flagged in the last 30 days (Kharkiv and Warsaw)");
const r = warZones(sites.map((s) => ({ ...s })), sc, NOW);
const z = r.sites.filter((s) => s.wz), pl = r.sites.find((s) => !s.wz);
ok(r.dropped === 1 && r.delayed === 1 && z.length === 1 && pl && pl.fix && pl.pl && km(pl.la, pl.lo, PL[1], PL[0]) < 60, "outside the zone (Warsaw) untouched, fix and pass lines kept; inside, the live site held back: " + JSON.stringify({ dropped: r.dropped, delayed: r.delayed }));
const w = z[0];
ok(w.last <= r.asOf + "T23:59:59Z" && r.asOf === "2026-11-07" && w.hits === 6, "the zone's site is the picture of 30 days ago: last flag " + (w && w.last) + ", as of " + r.asOf + ", " + (w && w.hits) + " flagged passes");
ok(!w.fix && !w.pl && !w.area && !w.passes && !w.cells && !w.since && !w.back && w.r >= WAR_RING_KM && w.st !== "new", "no fix, pass lines, outline, pass list, since or back; a ring of " + w.r + " km");
const onGrid = (x) => Math.abs(((x / WAR_GRID) % 1 + 1) % 1 - 0.5) < 1e-6;
ok(onGrid(w.la) && onGrid(w.lo) && km(w.la, w.lo, KH[1], KH[0]) < 60 && /^rfi-wz-ua-/.test(w.id) && w.wz.z === "ua" && w.wz.asOf === r.asOf, "centred on a 0.1-degree grid point (" + w.la + ", " + w.lo + "); id carries no cell key");
// nothing about the zone leaves through the Watch alerts file either
const nw = newSites({ sites: r.sites.map((s) => ({ ...s, st: s.wz ? s.st : "new", since: s.wz ? undefined : { t: s.last, id: "x" } })), src: {} });
ok(nw.sites.length === 1 && !zoneAt(nw.sites[0].la, nw.sites[0].lo), "rfi-new.json: a war-zone ring never becomes a new-site alert");
// only fresh passes in the zone: nothing shows there at all
const fresh = scenesAt(KH, FRESH), fs1 = findSites(fresh, NOW);
const r2 = warZones(fs1, fresh, NOW);
ok(fs1.length === 1 && r2.dropped === 1 && r2.delayed === 0 && r2.sites.length === 0, "an emitter heard only in the last 30 days does not show in the zone yet");
// at sea and Watch alerts: left out inside the zone
const sea = [{ la: 46.0, lo: 30.9, t: "x" }, { la: 45.5, lo: 36.0, t: "y" }, { la: 10, lo: 105, t: "z" }];
ok(outsideZones(sea, () => true).length === 1 && outsideZones(sea, () => true)[0].t === "z" && outsideZones(null).length === 0, "single-pass flags at sea inside the zone are left out (Black Sea, Sea of Azov)");
ok(coarse({ la: 49.81, lo: 36.62, r: 12, st: "new", since: { t: "x" } }, "ua", "2026-11-07").st === "recurring", "coarse: a new site is not marked new (no alert, no recency)");
// same input, same output (ids stable between runs)
ok(JSON.stringify(warZones(sites.map((s) => ({ ...s })), sc, NOW).sites.map((s) => s.id)) === JSON.stringify(r.sites.map((s) => s.id)), "same input, same rings and ids");

// the page's copy (assets/osap-radarsite.js) matches tools/warzones.json, and finds the same zone
const sync = spawnSync(process.execPath, ["tools/sync_warzones.mjs", "--check"], { encoding: "utf8" });
const { createRequire } = await import("node:module"), RS = createRequire(import.meta.url)("../assets/osap-radarsite.js");
ok(sync.status === 0 && Object.entries(IN).every(([, p]) => RS.warZoneAt(p[0], p[1])) && Object.entries(OUT).every(([, p]) => !RS.warZoneAt(p[0], p[1])), "the terrain tools' copy of the zones is in step and agrees on every test place (" + (sync.stderr || sync.stdout).trim() + ")");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
