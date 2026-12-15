// Rules seis-v1 (tools/seis_lib.mjs): the three clues, the typed-blast pass-through, the two-catalogue de-duplication and
// the file shape. Run: node tests/seis.test.mjs
import { score, build, fromUsgs, fromEmsc, FLAG, RULES } from "../tools/seis_lib.mjs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
// Wednesday 10 Dec 2026 12:00 local sun time at longitude 0, 1 km deep: all three clues
const noonWed = Date.UTC(2026, 11, 9, 12, 0);
ok(score(noonWed, 0, 1).s === FLAG && score(noonWed, 0, 1).why.join() === "working hours,weekday,very shallow", "daytime + weekday + very shallow = full score");
ok(score(noonWed, 0, 10).s === 3, "a 10 km depth (often a fixed default) never reaches the flag");
ok(score(noonWed, 0, null).s === 3, "an unknown depth is not treated as shallow");
// the same UTC moment is 00:00 at longitude 180: night
ok(score(noonWed, 180, 1).why.indexOf("working hours") < 0, "local sun time follows longitude (noon UTC is midnight at 180)");
const sunday = Date.UTC(2026, 11, 13, 12, 0);
ok(score(sunday, 0, 1).s === 3.5, "a Sunday loses the weekday clue");
ok(score(noonWed, 0, 5).s === 3.5, "5 km gets the small shallow clue only");
// catalogues
const u = fromUsgs({ id: "uw1", properties: { time: noonWed, mag: 1.8, type: "quarry blast", place: "5 km N of X, WA", url: "https://earthquake.usgs.gov/x" }, geometry: { coordinates: [-122, 47, 0.2] } });
const uNight = fromUsgs({ id: "uw2", properties: { time: Date.UTC(2026, 11, 9, 2, 0), mag: 2, type: "explosion", place: "Y", url: "javascript:alert(1)" }, geometry: { coordinates: [0, 10, 12] } });
const q = fromUsgs({ id: "ci3", properties: { time: Date.UTC(2026, 11, 9, 3, 0), mag: 2, type: "earthquake", place: "Z" }, geometry: { coordinates: [0, 30, 8] } });
const e = fromEmsc({ id: "e1", properties: { unid: "20261209_0000001", time: new Date(noonWed).toISOString(), lat: 47.01, lon: -122.01, depth: 1, mag: 1.9, flynn_region: "WASHINGTON", evtype: "ke" } });
const e2 = fromEmsc({ properties: { unid: "20261209_0000002", time: new Date(noonWed).toISOString(), lat: 51.5, lon: 16.1, depth: -1, mag: 2.4, flynn_region: "POLAND", evtype: "ke" } });
ok(u && u.type === "quarry blast" && uNight.url === "", "USGS rows read; a non-https record link is dropped");
ok(e2 && e2.dep === 1 && e2.type === "earthquake", "EMSC rows read; EMSC types are not trusted as blasts; a negative depth (above sea level) is taken as its size");
const j = build([u, uNight, q], [e, e2], noonWed + 36e5);
ok(j.schema === "osap-seis/1" && j.rules === RULES, "file schema and rules");
ok(j.checked === 4, "the EMSC copy of the USGS event is kept once (" + j.checked + " checked)");
ok(j.items.some((i) => i.id === "us:uw2" && i.typed), "a network-typed explosion is listed even at night and deep");
ok(!j.items.some((i) => i.id === "us:ci3"), "a night earthquake is not listed");
ok(j.items.some((i) => i.id === "em:20261209_0000002" && !i.typed && i.s === FLAG), "an EMSC event with all three clues is listed by the clues");
ok(j.typed === 2 && j.flagged === 1, "counts: 2 typed, 1 by the clues");
const old = build([fromUsgs({ id: "o", properties: { time: noonWed - 8 * 864e5, type: "explosion" }, geometry: { coordinates: [0, 0, 0] } })], [], noonWed);
ok(old.items.length === 0, "events older than 7 days are dropped");
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
