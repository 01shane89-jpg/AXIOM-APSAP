// Unit test for heat detections by date (assets/osap-heatdates.js): NASA's vector squares are read right, the squares cover the view,
// and only satellites that flew that day are asked. Fixtures are two real NASA GIBS squares (public domain). No browser.
// Run: node tests/heatdates.test.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const H = createRequire(import.meta.url)("../assets/osap-heatdates.js");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const N20 = H.SATS[0], AQ = H.SATS[3];
const buf = (f) => { const b = readFileSync(new URL("./fixtures/heat/" + f + ".mvt", import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const a = H.readTile(buf("n20")), d = a.map((p) => H.dot(p, N20));
ok(a.length === 39 && d.every(Boolean), "a NOAA-20 square: all " + a.length + " detections, each with a place and a time");
ok(d.every((p) => p.la >= 13.4 && p.la <= 15.9 && p.lo >= 98.9 && p.lo <= 101.4), "every one lies in its square");
ok(new Date(d[0].t).toISOString() === "2026-12-20T07:07:00.000Z" && d[0].la === 15.49081 && d[0].lo === 100.54045 && d[0].frp === 2.7 && d[0].s === "N20" && d[0].nrt, "the first one's time, place and heat output are NASA's");
ok(d.every((p) => p.c >= 1 && p.c <= 3), "VIIRS confidence words are read");
const q = H.readTile(buf("aqua2010")).map((p) => H.dot(p, AQ));
ok(q.length === 105 && q.every((p) => p && p.cp >= 0 && p.cp <= 100 && new Date(p.t).toISOString().startsWith("2010-03-01")), "an Aqua square from 2010: " + q.length + " detections with a 0 to 100 confidence");
ok(H.conf("n") === 2 && H.conf("high") === 3 && H.conf("low") === 1 && H.conf(29) === 1 && H.conf(30) === 2 && H.conf(80) === 3 && H.conf(undefined) === 0, "confidence bands");
ok(H.dot({ LATITUDE: 1, LONGITUDE: 2 }, N20) === null && H.dot({ ACQ_DATE: "2026-01-01", ACQ_TIME: "01:00" }, N20) === null, "a record with no time or no place is not drawn");
let threw = false; try { H.readTile(new TextEncoder().encode("<html>Not Found</html>").buffer); } catch { threw = true; } ok(threw, "a web page in place of a square is an error, not an empty map");
let cut = false; try { H.readTile(buf("n20").slice(0, 900)); } catch { cut = true; } ok(cut, "a square cut short is an error too");
ok(H.readTile(new ArrayBuffer(0)).length === 0, "an empty square is no detections");
const cover = (b) => { const s = H.squares(b), z = +s[0].split("/")[0], sp = 288 / 2 ** z; return { n: s.length, has: (la, lo) => s.includes([z, Math.floor((90 - la) / sp), Math.floor((lo + 180) / sp)].join("/")) }; };
let c = cover({ s: 5, n: 21, w: 97, e: 106 }); ok(c.n <= 9 && [[5.1, 97.1], [20.9, 105.9], [13, 101]].every((p) => c.has(...p)), "Thailand: corners and middle covered in " + c.n + " squares");
c = cover({ s: 50, n: 70, w: 170, e: 200 }); ok(c.has(60, 175) && c.has(60, -165), "a view over the date line reads both sides");
c = cover({ s: 25.1, n: 25.2, w: 55.2, e: 55.4 }); ok(c.n <= 4 && c.has(25.15, 55.3), "a street view: " + c.n + " squares");
c = cover({ s: -89.9, n: 89.9, w: -180, e: 180 }); ok(c.n <= 12 && c.has(80, -179) && c.has(-80, 179), "the whole world stays inside NASA's grid");
ok(H.url(N20, "2026-12-28", "5/8/31") === "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_NOAA20_Thermal_Anomalies_375m_All/default/2026-12-28/500m/5/8/31.mvt", "the address NASA answers");
const fly = (day) => H.SATS.filter((s) => H.flew(s, day)).map((s) => s.id).join();
ok(fly("2026-12-28") === "N20,N21,AQ" && fly("2015-03-01") === "NPP,AQ,TE" && fly("2001-01-01") === "TE", "only satellites flying that day (today NOAA-20, NOAA-21 and Aqua)");
ok(fly("2024-08-12") === "N20,NPP,AQ,TE" && fly("2024-08-13").includes("N21"), "NOAA-21 starts on the first day NASA answers for");
ok(H.days("2024-03-01", 3).join() === "2024-03-01,2024-02-29,2024-02-28" && H.days("2000-11-02", 7).length === 2, "days count back over a leap day and stop at the first day");
ok(H.validDay("2024-02-29", "2026-12-29") && !H.validDay("2023-02-29", "2026-12-29") && !H.validDay("2026-12-30", "2026-12-29") && !H.validDay("1999-01-01", "2026-12-29") && !H.validDay("", "2026-12-29"), "a day that does not exist, is ahead, or is before the record is refused");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
