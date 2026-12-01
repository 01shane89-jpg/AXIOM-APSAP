// "Nobody's reporting this" (tools/quiet_lib.mjs, rules quiet-v1). Run from the repo root: node tests/quiet.test.mjs
// Made-up signals and headlines only: every rule, including the ways a place must NOT be listed.
import * as Q from "../tools/quiet_lib.mjs";
import { level } from "../tools/gnss.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const NOW = Date.parse("2026-12-01T15:00:00Z"), H = 36e5;
const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const isoZ = (ms) => iso(ms) + "Z";

ok(Q.RULES === "quiet-v1" && Q.SCHEMA === "osap-quiet/1" && Q.KINDS_MIN === 2 && Q.WINDOW_H === 48, "rules quiet-v1, two kinds, 48 hours");

// ---- heat: new cells only; standing heat (3+ days in the cell or its neighbours over 30 days) is left out
{
  const fresh = [[10.01, 20.01, iso(NOW - 2 * H), "NOAA-20", 5, "n"], [10.02, 20.02, iso(NOW - 3 * H), "NOAA-21", 6, "n"], [10.03, 20.04, iso(NOW - 4 * H), "Suomi NPP", 7, "h"],
    [30.01, 40.01, iso(NOW - 2 * H), "NOAA-20", 5, "n"], [30.02, 40.02, iso(NOW - 2 * H), "NOAA-20", 5, "n"], [30.03, 40.03, iso(NOW - 2 * H), "NOAA-20", 5, "n"],
    [50.01, 60.01, iso(NOW - 2 * H), "NOAA-20", 150, "h"],              // one big detection: counts
    [-5.01, -5.01, iso(NOW - 2 * H), "NOAA-20", 3, "n"],                // one small detection: does not
    [10.01, 20.01, iso(NOW - 30 * H), "NOAA-20", 5, "n"]];              // older than 24 h: not fresh
  const old = [];
  for (const d of [3, 9, 20]) old.push([30.05, 40.15, iso(NOW - d * 864e5), "NOAA-20", 5, "n"]);   // a neighbour cell, three days: standing
  const hist = Q.addHeatHistory({}, old.concat(fresh), NOW);
  const s = Q.heatSignals(fresh, hist, NOW);
  ok(s.length === 2 && s.some((x) => x.la > 9 && x.la < 11 && x.n === 3) && s.some((x) => x.la > 49), "new cluster of 3 and one strong detection are heat; standing neighbour, single weak and old rows are not: " + JSON.stringify(s.map((x) => [x.la, x.n])));
  ok(Object.keys(Q.addHeatHistory({ "2026-10-01": ["1:1"] }, [], NOW)).length === 0, "history keeps 30 days only");
  ok(Q.heatSignals(fresh, {}, NOW).length === 3, "without history the 30.0 cell would count (history is what removes standing heat)");
}

// ---- GPS: new interference only
{
  const latest = { to: "2026-12-01T15:00:00Z", cells: [[59, 27, 40, 20, 0], [55, 20, 40, 30, 0], [40, 40, 5, 5, 0]] };
  const quietDay = { cells: [[59, 27, 40, 0, 0], [55, 20, 40, 25, 0]] };
  const days = Array.from({ length: 7 }, () => quietDay);
  const g = Q.gpsSignals(latest, days, level);
  ok(g.length === 1 && g[0].la === 59.5 && g[0].lo === 27.5 && /quiet on 7 of the previous 7/.test(g[0].w), "GPS: began this day (59,27) is a signal; going on all week (55,20) and too few aircraft (40,40) are not");
  ok(Q.gpsSignals(latest, days.slice(0, 3), level).length === 0, "GPS: fewer than 5 earlier days known: nothing claimed as new");
}

// ---- other kinds
{
  const rfi = { sites: [{ id: "a", la: 1, lo: 2, first: "2026-11-20T00:00:00Z", last: "2026-11-30T12:00:00Z", hits: 4 }, { id: "b", la: 1, lo: 2, first: "2026-09-01T00:00:00Z", last: "2026-11-30T12:00:00Z", hits: 40 },
    { id: "c", la: 1, lo: 2, first: "2026-11-20T00:00:00Z", last: "2026-11-25T12:00:00Z", hits: 4 }] };
  ok(Q.emitterSignals(rfi, NOW).map((s) => s.ref).join() === "a", "emitter: new and heard in the window only (not long-known, not silent lately)");
  const ships = { events: [{ k: "jump", to: [1, 2, isoZ(NOW - H)], km: 12, gap_h: 0.05 }, { k: "reappeared", to: [1, 2, isoZ(NOW - H)], km: 200, gap_h: 10 }, { k: "jump", to: [1, 2, isoZ(NOW - 60 * H)], km: 12, gap_h: 0.05 }] };
  const sh = Q.shipSignals(ships, NOW);
  ok(sh.length === 1 && /possible spoofing/.test(sh[0].w), "ship: a recent position jump only (a ship heard again after a gap is routine coverage; an old jump is out of the window)");
  ok(Q.planeSignals({ events: [{ la: 1, lo: 2, t: Math.floor((NOW - H) / 1000) }, { la: 1, lo: 2, t: Math.floor((NOW - 50 * H) / 1000) }] }, NOW).length === 1, "plane: in the window only");
  const qk = { features: [{ type: "explosion", lat: 1, lon: 2, time: NOW - H, mag: 2.1 }, { type: "quarry blast", lat: 1, lon: 2, time: NOW - H }, { type: "earthquake", lat: 1, lon: 2, time: NOW - H, mag: 5 }] };
  ok(Q.blastSignals(qk, NOW).length === 2, "blast: USGS explosion types only, never an earthquake");
  const ioda = { items: { ua: { list: [{ start: iso(NOW - 5 * H), minutes: 120, source: "bgp", region: "Kharkiv Oblast" }, { start: iso(NOW - 5 * H), minutes: 120, source: "bgp", region: "Ukraine" },
    { start: iso(NOW - 5 * H), minutes: 120, source: "bgp", region: "Nowhere" }] } } };
  const o = Q.outageSignals(ioda, NOW, (cc, n) => (n === "Kharkiv Oblast" ? { la: 49.9, lo: 36.3 } : null), () => "Ukraine");
  ok(o.length === 1 && o[0].la === 49.9, "outage: a region only, placed at its centre; the whole country and an unknown region are not placed");
}

// ---- grouping
{
  const a = { k: "heat", la: 10, lo: 20, t: isoZ(NOW - H), w: "" }, b = { k: "gps", la: 10.5, lo: 20.5, t: isoZ(NOW - 2 * H), w: "" };
  ok(Q.groupSignals([a, b]).length === 1, "two kinds close together: one candidate");
  ok(Q.groupSignals([a, { ...a, la: 10.1 }]).length === 0, "two heat cells alone: one kind, not a candidate");
  ok(Q.groupSignals([a, { ...b, la: 14, lo: 24 }]).length === 0, "two kinds 600 km apart: not a candidate");
  ok(Q.groupSignals([a, { ...b, t: isoZ(NOW - 60 * H) }]).length === 0, "two kinds more than 48 h apart: not a candidate");
  ok(Q.groupSignals([a, { k: "outage", la: 11.8, lo: 20, t: isoZ(NOW - H), w: "" }]).length === 1, "a coarse signal (region centre) reaches further");
}

// ---- coverage: names near the place, never the country; event words split "named" from "reported"
{
  const towns = [{ name: "Alphaville", lat: 10.1, lon: 20.1, pop: 50000, a1: "XX.01", alt: ["Альфавиль"] }, { name: "Farburg", lat: 14, lon: 24, pop: 900000, a1: "XX.02" },
    { name: "Testland", lat: 10.2, lon: 20.2, pop: 20000, a1: "XX.03" }];
  const regions = new Map([["XX.01", { name: "Gamma Province" }], ["XX.02", { name: "Delta" }], ["XX.03", { name: "Testland" }]]);
  const g = [{ k: "heat", la: 10, lo: 20, t: isoZ(NOW - H), w: "" }, { k: "gps", la: 10.3, lo: 20.3, t: isoZ(NOW - 2 * H), w: "" }];
  const { names, sea } = Q.areaNames(g, towns, regions, new Set(["testland"]));
  const nn = names.map((x) => x.name);
  ok(!sea && nn.includes("Alphaville") && nn.includes("Gamma Province") && nn.includes("Альфавиль") && !nn.includes("Farburg") && !nn.includes("Testland"), "names: near towns, their regions and other spellings; far towns and country names left out: " + nn.join(", "));
  const row = (h, o = "", t = NOW - 3 * H) => ["xx", iso(t), h, o, "Outlet", "https://example.org/" + encodeURIComponent(h)];
  ok(Q.coverage(g, names, [row("Farburg mayor opens bridge"), row("Testland economy grows")], NOW).state === "none", "a far town or the country only: no coverage");
  ok(Q.coverage(g, names, [row("alphaville is lowercase here")], NOW).state === "none", "a name must start with a capital in the text");
  ok(Q.coverage(g, names, [row("Alphavilleborough fair")], NOW).state === "none", "whole words only");
  const named = Q.coverage(g, names, [row("Alphaville school wins prize")], NOW);
  ok(named.state === "named" && named.n === 1 && named.links.length === 1, "named, no event word: 'named'");
  ok(Q.coverage(g, names, [row("", "Пожар в Альфавиль")], NOW).state === "named", "the original-language headline counts, other spellings included (event words are read in English, so it is 'named')");
  ok(Q.coverage(g, names, [row("Fire near Alphaville")], NOW).state === "reported", "named with an event word: 'reported'");
  ok(Q.coverage(g, names, [row("Fire near Alphaville", "", NOW - 100 * H)], NOW).state === "none", "a headline from long before the signals does not count");
  const far = [{ k: "ship", la: 0, lo: 0, t: isoZ(NOW - H), w: "" }];
  ok(Q.areaNames(far, towns, regions).names.length === 0, "open sea with no town within reach: no names (listed as at sea)");
}

// ---- build: order, ids, no extra fields, bounded
{
  const towns = [{ name: "Alphaville", lat: 10.1, lon: 20.1, pop: 50000, a1: "XX.01" }, { name: "Betatown", lat: 30.1, lon: 40.1, pop: 50000, a1: "XX.02" }];
  const regions = new Map([["XX.01", { name: "Gamma" }], ["XX.02", { name: "Epsilon" }]]);
  const sigs = [{ k: "heat", la: 10, lo: 20, t: isoZ(NOW - H), w: "a" }, { k: "gps", la: 10.3, lo: 20.3, t: isoZ(NOW - 2 * H), w: "b" },
    { k: "heat", la: 30, lo: 40, t: isoZ(NOW - H), w: "c" }, { k: "blast", la: 30.1, lo: 40.1, t: isoZ(NOW - H), w: "d", url: "https://earthquake.usgs.gov/x" }, { k: "outage", la: 30.2, lo: 40.2, t: isoZ(NOW - H), w: "e" }];
  const head = [["xx", iso(NOW - 2 * H), "Explosion heard in Betatown", "", "O", "https://example.org/b"]];
  const b = Q.build({ sigs, towns, regions, headlines: head, ccAt: () => ["xx"], now: NOW, sources: [] });
  ok(b.schema === "osap-quiet/1" && b.items.length === 2 && b.unreported === 1, "two candidates, one with no headline");
  ok(b.items[0].cov === "none" && b.items[0].near[0].startsWith("Alphaville") && b.items[1].cov === "reported", "the unreported place is listed first, the reported one after it");
  ok(b.items[1].kinds.join() === "heat,blast,outage" && b.items[1].sig[1].url && b.items[1].kc.blast === 1, "kinds in precision order; a record link is kept; counts per kind");
  const busy = []; for (let i = 0; i < 30; i++) busy.push({ k: "ship", la: 10 + i * 0.001, lo: 20, t: isoZ(NOW - H - i * 60e3), w: "j" }); busy.push({ k: "gps", la: 10.2, lo: 20.2, t: isoZ(NOW - 5 * H), w: "g" });
  const bb = Q.build({ sigs: busy, towns: [], regions: new Map(), headlines: [], ccAt: () => [], now: NOW, sources: [] }).items[0];
  ok(bb.kc.ship === 30 && bb.sig.filter((s) => s.k === "ship").length === Q.SIG_PER_KIND && bb.sig.some((s) => s.k === "gps"), "a busy kind never hides the other: newest " + Q.SIG_PER_KIND + " of each kept");
  ok(/^q-\d+-\d+-2026-12-01$/.test(b.items[0].id), "a stable id from place and day: " + b.items[0].id);
  ok(!JSON.stringify(b).includes("mmsi") && !JSON.stringify(b).includes("\"n\":3,\"la\""), "nothing beyond the published fields");
  const many = []; for (let i = 0; i < 200; i++) { const la = (i % 40) * 4 - 80, lo = Math.floor(i / 40) * 30; many.push({ k: "heat", la, lo, t: isoZ(NOW - H), w: "" }, { k: "gps", la: la + 0.2, lo: lo + 0.2, t: isoZ(NOW - H), w: "" }); }
  ok(Q.build({ sigs: many, towns: [], regions: new Map(), headlines: [], ccAt: () => [], now: NOW, sources: [] }).items.length === Q.MAX_OUT, "output is capped at " + Q.MAX_OUT);
}

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
