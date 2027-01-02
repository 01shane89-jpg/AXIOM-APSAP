// Known places near a heat detection (data/places/heat-places.json, tools/build_heat_places.mjs; near() in assets/osap-heatdates.js):
// the list holds only volcanoes and oil and gas fields, none of the fields in or near an active war zone, and each has a record;
// nearest first, within 10 km, across the date line; the builder leaves out what it says it does.
// Run: node tests/heat_places.test.mjs
import fs from "node:fs";
import { createRequire } from "node:module";
import { build } from "../tools/build_heat_places.mjs";
import { zoneAt } from "../tools/rfi_warzone.mjs";
const H = createRequire(import.meta.url)("../assets/osap-heatdates.js"), d = JSON.parse(fs.readFileSync("data/places/heat-places.json", "utf8"));
let fails = 0; const ok = (c, m, x) => { console.log((c ? "ok   " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };

/* the list as shipped */
const bad = d.items.filter((i) => !(i[0] === "v" ? /^\d{6}$/ : /^Q\d+$/).test(i[4]) || !i[1] || !(Math.abs(i[2]) <= 90 && Math.abs(i[3]) <= 180) || !d.kinds[i[0]]);
ok(d.items.length > 6000 && !bad.length, d.items.length + " places, each with a kind, a name, a position and a record", bad.slice(0, 3));
ok(Object.keys(d.kinds).sort().join("") === "bgov", "only volcanoes and oil and gas fields, no single facilities", d.kinds);
const inWar = d.items.filter((i) => i[0] !== "v" && zoneAt(i[2], i[3]));
ok(!inWar.length, "no oil or gas field in or near an active war zone", inWar.slice(0, 3));

/* near() */
const L = [["v", "Peak", 10, 20, "111111"], ["o", "Close", 10.01, 20, "Q1"], ["g", "Edge", 10, 20.0905, "Q2"], ["g", "Past", 10, 20.0925, "Q3"], ["v", "Line", 0, -179.98, "222222"], ["v", "Far north", 80, 10.4, "333333"]];
let n = H.near(L, 10.008, 20);
ok(n.slice(0, 2).map((x) => x.name).join() === "Close,Peak" && n[0].km < 0.3 && n[0].dir === "N" && n[1].dir === "S", "nearest first, with the direction from the detection", n);
ok(H.near(L, 10, 20).map((x) => x.name).join() === "Peak,Close,Edge", "10 km is the limit");
n = H.near(L, 0, 179.98); ok(n.length === 1 && Math.abs(n[0].km - 4.45) < 0.05 && n[0].dir === "E", "a place across the date line is found", n);
n = H.near(L, 80, 10); ok(n.length === 1 && Math.abs(n[0].km - 7.7) < 0.1, "near the pole a degree of longitude is short", n);
ok(!H.near(L, -40, 60).length, "nothing near is an empty list");
ok(H.near(L, 10, 20)[0].url === "https://volcano.si.edu/volcano.cfm?vn=111111" && H.near(L, 10, 20)[1].url === "https://www.wikidata.org/wiki/Q1", "each record's address");

/* the builder */
const r = (q, l, p, prec, num) => ({ v: { value: "http://www.wikidata.org/entity/" + q }, p: { value: p }, q: { value: String(prec) }, ...(l ? { l: { value: l } } : {}), ...(num ? { n: { value: num } } : {}) });
const B = build({
  v: [r("Q10", "Mount A", "1 1", 0.001, "123456"), r("Q10", "Mount A", "1 1", 0.001, "123457"), r("Q11", "Mount B", "50 31", 0.001, "123458"), r("Q12", "Unknown", "1 1", 0.001, "http://x/.well-known/genid/1")],
  o: [r("Q20", "Alpha", "2 2", 0.001), r("Q21", "Beta Gas Field", "3 3", 0.001), r("Q22", "In the war", "49.5 36.3", 0.001), r("Q23", "", "4 4", 0.001), r("Q24", "Rough", "5 5", 1)],
  g: [r("Q20", "Alpha", "2 2", 0.001)], b: [] });
const got = Object.fromEntries(B.items.map((i) => [i[1], i[0]]));
ok(got.Alpha === "b", "listed as an oil field and as a gas field is both", got);
ok(got["Beta Gas Field"] === "g", "a field's own name decides its kind");
ok(got["Mount B"] === "v" && !("In the war" in got) && B.left.warZone === 1, "a volcano in a war zone stays, an oil field there does not");
ok(!("Rough" in got) && !("Unknown" in got) && B.left.noName === 1 && B.left.coarse === 1, "no name, a rough position or no volcano number: left out and counted", B.left);
ok(B.items.filter((i) => i[1] === "Mount A").length === 1, "a volcano with two numbers is listed once");
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
