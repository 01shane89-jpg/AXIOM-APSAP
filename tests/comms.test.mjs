// Rules of the Comms tab (assets/osap-comms.js, window.OSAP_COMMS_LIB): mast sorting from OpenStreetMap tags, heights,
// coverage cells and shards, terrain line of sight, and the coverage answer. Also checks the measured coverage files.
// Run from the repo root: node tests/comms.test.mjs
import { readFileSync, existsSync } from "node:fs";
await import("../assets/osap-comms.js");
const L = globalThis.OSAP_COMMS_LIB;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// ---------- mast kinds ----------
ok(L.kind({ man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes" }) === "cell", "mobile phone mast");
ok(L.kind({ man_made: "mast", "communication:mobile_phone": "gsm;umts;lte" }) === "cell", "mobile tags with bands count as a phone mast");
ok(L.kind({ man_made: "tower", "tower:type": "broadcasting" }) === "bcast", "broadcast tower");
ok(L.kind({ man_made: "mast", "tower:type": "communication", "communication:radio": "fm" }) === "bcast", "FM radio mast");
ok(L.kind({ man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "yes", "communication:television": "yes" }) === "cell", "mast carrying phones and TV counts for phones");
ok(L.kind({ man_made: "mast", "tower:type": "communication" }) === "comm", "communication mast with no services tagged");
ok(L.kind({ man_made: "communications_tower" }) === "comm", "communications tower with no tags");
ok(L.kind({ man_made: "mast", "tower:type": "communication", "communication:mobile_phone": "no" }) === "comm", "mobile_phone=no is not a phone mast");
ok(L.kind({ man_made: "mast", "tower:type": "lighting" }) === null, "lighting mast is left out");
ok(L.kind({ man_made: "tower", "tower:type": "observation" }) === null, "observation tower is left out");

// ---------- service providers ----------
const pv = (t) => L.providers(t).map((x) => x.name).join("|");
ok(pv({ operator: "AIS" }) === "AIS" && pv({}) === "", "one operator, none");
ok(pv({ operator: "AIS;True Move H" }) === "AIS|True Move H" && pv({ operator: "Vodafone / O2" }) === "Vodafone|O2" && pv({ operator: "Telstra + Optus" }) === "Telstra|Optus", "shared masts split on ; / and +");
ok(pv({ operator: "AT&T" }) === "AT&T" && pv({ operator: "T-Mobile/Sprint" }) === "T-Mobile/Sprint", "names with & or a bare slash stay whole");
ok(pv({ "communication:mobile_phone:operator": "Globe", operator: "Tower Co" }) === "Globe", "the mobile operator tag wins over operator");
ok(pv({ brand: "Smart" }) === "Smart", "brand used when there is no operator");
ok(L.provKey("AIS") === L.provKey("ais") && L.provKey("AIS") === L.provKey("AIS Co., Ltd."), "provider keys fold case and company suffixes");
ok(pv({ operator: "AIS;ais" }) === "AIS", "the same provider twice on a mast counts once");
ok(L.provKey("Vodafone") !== L.provKey("Vodacom"), "different providers stay apart");
ok(L.provKey("Globe Telecoms") === L.provKey("Globe") && L.provKey("Smart Communications, Inc.") === L.provKey("Smart") && L.provKey("CAT Telecom Public Co. Ltd.") === L.provKey("CAT"), "names that only add what the company does fold into one network");
ok(L.provKey("TrueMove") === L.provKey("True") && L.provKey("True Move") === L.provKey("True") && L.provKey("True Corporation") === L.provKey("True"), "True's product names fold into True");
ok(L.provKey("KDDI株式会社") === L.provKey("KDDI"), "Japanese company suffix folds");
ok(L.provKey("Telecom") === "telecom" && L.provKey("Globe") !== L.provKey("Smart"), "a name that is only a generic word keeps itself");

// ---------- heights ----------
ok(L.height("45") === 45 && L.height("45 m") === 45 && Math.abs(L.height("150 ft") - 45.72) < 0.01 && L.height("12,5") === 12.5, "height tags read in metres and feet");
ok(L.height("tall") === null && L.height("") === null && L.height("-3") === null, "bad height tags ignored");
ok(L.antH({}) === 30 && L.antH({ man_made: "communications_tower" }) === 60 && L.antH({ height: "80" }) === 80, "assumed antenna heights");

// ---------- cells and shards ----------
const c = L.cell(13.7563, 100.5018);
ok(c[0] === 12765 && c[1] === 7559, "Bangkok zoom-14 cell " + c);
ok(L.quadkey(3, 5, 3) === "213", "quadkey of tile 3,5 at zoom 3");
ok(L.shardOf(c[0], c[1]) === L.quadkey(c[0] >> 7, c[1] >> 7, 7), "shard is the zoom-7 parent");
const dec = L.decodeShard("0", [0 * 4 + 1, (1 * 128 + 2) * 4 + 3 - 1]);
ok(dec.length === 2 && dec[0].join() === "0,0,1" && dec[1].join() === "2,1,3", "shard codes decode from differences");
ok(L.cell(-33.87, 151.21)[0] > L.cell(-33.87, 151.2)[0] - 1 && L.cell(90, 0)[1] === 0 && L.cell(-90, 0)[1] === 16383, "cells clamp at the poles");

// ---------- cells by network (data/comms/cells) ----------
{
  ok(L.decodeSpots([2049, 3]).join() === "1,1,4,1", "spots decode from differences");
  const cd = new URL("../data/comms/cells/", import.meta.url), ix = JSON.parse(readFileSync(new URL("index.json", cd)));
  ok(ix.licence === "CC BY-SA 4.0" && ix.z === 14 && ix.shard === 7 && L.SPOTS === (1 << ix.z) * ix.sub && /^\d{4}-\d\d-\d\d$/.test(ix.at), "cells index: licence, layout the page reads, copy of " + ix.at);
  const q = L.shardOf(c[0], c[1]), sh = JSON.parse(readFileSync(new URL(q + ".json", cd))), sizes = Object.values(sh.c).map((d) => L.decodeSpots(d).length / 2);
  ok(sizes.reduce((a, b) => a + b, 0) === ix.n[q], "Bangkok shard holds the " + ix.n[q] + " spots the index says");
  ok(Object.values(ix.nets).reduce((a, b) => a + b, 0) === ix.spots && ix.nets["310-260"] > 1000, "the index counts every network's spots");
  ok(["520-3", "520-4", "520-5"].every((k) => (sh.c[k] || []).length > 100), "AIS, True and dtac are all heard round Bangkok");
  const cx = c[0] % 128, cy = c[1] % 128;
  ok(Object.values(sh.c).some((d) => { const P = L.decodeSpots(d); for (let i = 0; i < P.length; i += 2) if (P[i] >> 4 === cx && P[i + 1] >> 4 === cy) return true; return false; }), "central Bangkok's own cell has a network, so places are not shifted");
}

{
  const N = JSON.parse(readFileSync(new URL("../data/comms/networks.json", import.meta.url))).mcc;
  ok(["310 us", "311 us", "313 us", "234 gb", "255 ua", "270 lu", "520 th"].every((x) => N[x.slice(0, 3)].cc === x.slice(4)), "a country code shared with a small neighbor belongs to the country most of its networks are in");
}

// ---------- FCC registered structures (data/comms/fcc) ----------
{
  ok(L.fccType("MTOWER") === "Monopole" && L.fccType("3TA2") === "Tower 2 of an array of 3" && L.fccType("") === "Not stated" && L.fccType("ZZ") === "Code ZZ", "FCC structure types in words");
  const fd = new URL("../data/comms/fcc/", import.meta.url), ix = JSON.parse(readFileSync(new URL("index.json", fd)));
  let n = 0, bad = 0, mail = 0, esb = null;
  for (const q of Object.keys(ix.n)) {
    const txt = readFileSync(new URL(q + ".json", fd), "utf8"), j = JSON.parse(txt); n += j.m.length;
    if (/[\w.]+@[\w-]+\.[a-z]{2,}/i.test(txt)) mail++;
    for (const r of j.m) {
      const k = L.cell(r[1], r[2]); if (L.shardOf(k[0], k[1]) !== q || !/^\d{7}$/.test(r[0]) || ix.types[r[4]] == null || j.o[r[5]] == null || (r[3] !== null && !(r[3] > 0 && r[3] < 700))) bad++;
      if (Math.abs(r[1] - 40.74844) < 0.001 && Math.abs(r[2] + 73.98566) < 0.001) esb = r;
    }
  }
  ok(n === ix.total && n > 100000, n + " structures, as the index says, copy of " + ix.at);
  ok(bad === 0, "every structure is in its own shard with a registration number, a type, an owner entry and a sane height (" + bad + " bad)");
  ok(mail === 0, "no e-mail address in the FCC files");
  ok(!!esb, "the Empire State Building's antenna is where it should be: " + JSON.stringify(esb));
}

// ---------- line of sight ----------
const flat = new Array(101).fill(0);
ok(L.los(flat, 10000, 30, 1.5).clear, "flat ground, 10 km, 30 m mast: in sight");
ok(!L.los(flat, 40000, 30, 1.5).clear, "flat ground, 40 km, 30 m mast: below the Earth's curve");
const hill = flat.slice(); hill[50] = 150;
ok(!L.los(hill, 10000, 30, 1.5).clear, "a 150 m hill halfway blocks a 30 m mast");
ok(L.los(hill, 10000, 400, 1.5).clear, "a 400 m tower sees over the same hill");
const valley = flat.map((_, i) => i === 0 ? 500 : 0);
ok(L.los(valley, 8000, 30, 1.5).clear, "a mast on a 500 m hill sees down into the plain");

// ---------- the answer ----------
const none = { here: -1, near: -1 };
ok(L.verdict({ here: 2, near: -1 }, [], true).level === 3, "tests in the place: likely");
ok(L.verdict({ here: -1, near: 1 }, [], true).level === 2, "tests next to it only: possible");
ok(L.verdict(none, [{ kind: "cell", d: 5000, clear: true }], true).level === 3, "phone mast in sight at 5 km: likely");
ok(L.verdict(none, [{ kind: "cell", d: 20000, clear: true }], true).level === 2, "phone mast in sight at 20 km: possible");
ok(L.verdict(none, [{ kind: "cell", d: 40000, clear: true }], true).level === 1, "phone mast at 40 km: no sign");
ok(L.verdict(none, [{ kind: "cell", d: 2000, clear: false }], true).level === 2, "phone mast behind a hill at 2 km: possible");
ok(L.verdict(none, [{ kind: "cell", d: 8000, clear: false }], true).level === 1, "phone mast behind a hill at 8 km: no sign");
ok(L.verdict(none, [{ kind: "comm", d: 4000, clear: true }], true).level === 2, "untagged comms mast in sight: only possible");
ok(L.verdict(none, [{ kind: "bcast", d: 1000, clear: true }], true).level === 1, "a broadcast tower alone gives no phone signal");
ok(L.verdict(none, [{ kind: "cell", d: 5000, clear: null }], true).level === 1, "terrain unread and not close: no sign");
ok(L.verdict(none, [], true).level === 1, "nothing measured, no masts: no sign");
ok(L.verdict(none, [{ kind: "cell", d: 5000, clear: true, m: { permit: true } }], true).level === 2, "a radio permit in clear sight is possible, not likely: it does not show the station is on");
ok(L.gens(14) === "3G, 4G, 5G" && L.gens(1) === "2G" && L.gens(0) === "", "site list codes read as 2G to 5G, empty when the list does not say");
ok(L.provKey("POST Luxembourg") === L.provKey("POST"), "Luxembourg's POST is one network in the site list and the network list");
ok(L.verdict(none, [], false).level === 0, "nothing measured, masts not loaded: unknown");

// ---------- measured coverage files ----------
const dir = new URL("../data/comms/cov/", import.meta.url);
if (existsSync(new URL("index.json", dir))) {
  const ix = JSON.parse(readFileSync(new URL("index.json", dir)));
  ok(ix.nc === true && /BY-NC-SA/.test(ix.licence) && ix.z === 14 && ix.shard === 7 && ix.periods.length >= 1, "index marks the data non-commercial and names its quarters " + ix.periods);
  const keys = Object.keys(ix.n);
  ok(keys.length > 1000 && keys.every((k) => /^[0-3]{7}$/.test(k)), keys.length + " shards listed, all zoom-7 quadkeys");
  const q = L.shardOf(c[0], c[1]), sh = JSON.parse(readFileSync(new URL(q + ".json", dir)));
  const cells = L.decodeShard(q, sh.d);
  ok(cells.length === ix.n[q] && cells.every((x) => x[2] >= 0 && x[2] <= 3), "Bangkok shard decodes to " + cells.length + " cells, bands 0 to 3");
  ok(cells.some((x) => x[0] === c[0] && x[1] === c[1]), "central Bangkok has measured tests");
  const ocean = L.cell(-45, -130);
  ok(!ix.n[L.shardOf(ocean[0], ocean[1])], "the South Pacific has no shard");
} else {
  /* the sold version takes the Ookla tiles (CC BY-NC-SA 4.0) off main (tools/nc_strip.mjs, refresh-comms.yml), so with no
     files the shard format is checked on a made-up shard: central Bangkok's cell and its east neighbour, bands 3 and 1 */
  console.log("data/comms/cov is not on this branch (taken out in the sold version): checking the shard format only");
  const q = L.shardOf(c[0], c[1]), S = 1 << (14 - 7), i0 = (c[1] % S) * S + (c[0] % S);
  const cells = L.decodeShard(q, [i0 * 4 + 3, 4 + 1 - 3]);
  ok(cells.length === 2 && cells[0][0] === c[0] && cells[0][1] === c[1] && cells[0][2] === 3, "a made-up shard decodes to central Bangkok's cell, band 3");
  ok(cells[1][0] === c[0] + 1 && cells[1][1] === c[1] && cells[1][2] === 1, "the next code is its east neighbour, band 1");
}

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
