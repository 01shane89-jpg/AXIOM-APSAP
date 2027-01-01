// Road routing in the sold version (tools/esri_route.mjs, netlify/edge-functions/osap-route.js, assets/osap-sold.js).
// Run from the repo root: node tests/esri_route.test.mjs
import fs from "node:fs";
import vm from "node:vm";
import { parseOsrm, routeForm, tableForm, osrmRoute, osrmTable, esriError, NOT_SET_UP } from "../tools/esri_route.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

/* ---- the OSRM paths the app asks ---- */
const r1 = parseOsrm("/api/route/routed-car/route/v1/driving/100.61,14.79;100.65,14.80", "?overview=full&alternatives=3");
ok(r1.op === "route" && r1.pts.length === 2 && r1.pts[0][0] === 100.61, "a car route is parsed");
const t1 = parseOsrm("/api/route/routed-car/table/v1/driving/100.6,14.8;100.7,14.9;100.8,15.0", "?sources=0&annotations=duration,distance");
ok(t1.op === "table" && t1.pts.length === 3, "a table from the POI is parsed");
ok(parseOsrm("/api/route/routed-foot/route/v1/driving/1,2;3,4", "").status === 404 && /walking routes are not set up/.test(parseOsrm("/api/route/routed-foot/route/v1/driving/1,2;3,4", "").err), "walking says it is not set up");
ok(parseOsrm("/api/route/routed-car/route/v1/driving/1,2;3,95", "").status === 400, "a latitude past 90 is refused");
ok(parseOsrm("/api/route/routed-car/route/v1/driving/1,2", "").status === 400, "one point is refused");
ok(parseOsrm("/api/route/routed-car/route/v1/driving/" + Array(26).fill("1,2").join(";"), "").status === 400, "more than 25 stops is refused");
ok(parseOsrm("/api/route/routed-car/table/v1/driving/" + Array(34).fill("1,2").join(";"), "").status === 400, "a table past 33 points is refused");
ok(parseOsrm("/api/route/routed-car/table/v1/driving/1,2;3,4", "?sources=1").status === 400, "only sources=0 is answered");
ok(parseOsrm("/api/route/routed-car/nearest/v1/driving/1,2", "").status === 404, "nearest is not relayed");
ok(parseOsrm("/api/route/../secret", "").status === 404, "a path outside the API is refused");

/* ---- what is sent to Esri ---- */
const f = routeForm([[100.61, 14.79], [100.65, 14.8]], "KEY");
ok(f.get("stops") === "100.610000,14.790000;100.650000,14.800000" && f.get("token") === "KEY" && f.get("directionsLengthUnits") === "esriNAUMeters" && f.get("outSR") === "4326", "route form: stops x,y in order, metres, WGS 84");
const g = tableForm([[100.6, 14.8], [100.7, 14.9], [100.8, 15]], "KEY"), dst = JSON.parse(g.get("destinations"));
ok(JSON.parse(g.get("origins")).features.length === 1 && dst.features.length === 2 && dst.features[1].attributes.ObjectID === 2 && dst.features[0].geometry.x === 100.7, "table form: one origin, destinations numbered from 1");

/* ---- Esri's answers in OSRM form ---- */
const esriRoute = {
  routes: { features: [{ attributes: { Total_TravelTime: 12.5, Total_Kilometers: 9.1 }, geometry: { paths: [[[100.61, 14.79], [100.63, 14.795], [100.65, 14.8]]] } }] },
  directions: [{ summary: { totalLength: 9100, totalTime: 12.5, totalDriveTime: 12.5 }, features: [
    { attributes: { length: 0, time: 0, text: "Start at Location 1", maneuverType: "esriDMTDepart" } },
    { attributes: { length: 5000, time: 6, text: "Turn left on Phahonyothin Rd", maneuverType: "esriDMTTurnLeft" }, strings: [{ string: "Phahonyothin Rd", stringType: "esriDSTStreetName" }] },
    { attributes: { length: 4100, time: 6.5, text: "Bear right", maneuverType: "esriDMTBearRight" } },
    { attributes: { length: 0, time: 0, text: "Finish at Location 2", maneuverType: "esriDMTStop" } }] }]
};
const o = osrmRoute(esriRoute), R = o.routes && o.routes[0];
ok(o.code === "Ok" && R.duration === 750 && R.distance === 9100, "route: seconds and metres from the summary");
ok(R.geometry.coordinates.length === 3 && R.geometry.coordinates[0][0] === 100.61, "route: the line as [lon, lat]");
ok(R.legs.length === 1 && R.legs[0].steps.length === 4, "route: one leg, every step");
const st = R.legs[0].steps[1];
ok(st.name === "Phahonyothin Rd" && st.maneuver.type === "turn" && st.maneuver.modifier === "left" && st.distance === 5000 && st.duration === 360, "route: a turn with its road, kind, side, metres and seconds");
ok(R.legs[0].steps[3].maneuver.type === "arrive", "route: the last step arrives");
const two = osrmRoute({ routes: esriRoute.routes, directions: [{ summary: { totalLength: 2, totalTime: 1 }, features: [
  { attributes: { length: 0, time: 0, maneuverType: "esriDMTDepart" } }, { attributes: { length: 1, time: 0.5, maneuverType: "esriDMTStraight" } }, { attributes: { length: 0, time: 0, maneuverType: "esriDMTStop" } },
  { attributes: { length: 0, time: 0, maneuverType: "esriDMTDepart" } }, { attributes: { length: 1, time: 0.5, maneuverType: "esriDMTStraight" } }, { attributes: { length: 0, time: 0, maneuverType: "esriDMTStop" } }] }] });
ok(two.routes[0].legs.length === 2 && two.routes[0].legs[1].distance === 1 && two.routes[0].legs[1].duration === 30, "route with a waypoint: a leg each side of it");
const bad = osrmRoute({ error: { code: 498, message: "Invalid token.", details: [] } });
ok(bad.code === "NoRoute" && bad.message === "Esri: Invalid token. (498)", "Esri's own error is passed on: " + bad.message);
ok(osrmRoute({ routes: { features: [] } }).code === "NoRoute", "no route found is said so");
ok(esriError({}) === "", "no error, no message");

const tab = osrmTable({ odCostMatrix: { costAttributeNames: ["TravelTime", "Kilometers"], "1": { "1": [10, 8.2], "2": [20.5, 17] } } }, 4);
ok(tab.code === "Ok" && tab.durations[0][0] === 0 && tab.durations[0][1] === 600 && tab.durations[0][2] === 1230 && tab.distances[0][2] === 17000, "table: seconds and metres to each place");
ok(tab.durations[0][3] === null && tab.distances[0][3] === null, "table: a place no road reaches is null, not zero");
ok(osrmTable({ error: { code: 403, message: "User does not have permissions to access 'World/OriginDestinationCostMatrix'." } }, 2).message.startsWith("Esri: User does not have permissions"), "table: a key without routing says so");

/* ---- the relay itself ---- */
const seen = [];
globalThis.Netlify = { env: { get: (k) => (k === "OSAP_ESRI_ROUTE_KEY" ? globalThis.__KEY : k === "OSAP_EARLY_ACCESS" ? "off" : "") } };
const USERS = { mid: { id: "u-mid", app_metadata: { roles: ["mid"] } }, full: { id: "u-full", app_metadata: { roles: ["full"] } }, free: { id: "u-free", app_metadata: {} } };
globalThis.fetch = async (u, init) => { if (/\/\.netlify\/identity\/user$/.test(String(u))) { const w = USERS[init.headers.authorization.replace("Bearer ", "")]; return { ok: !!w, status: w ? 200 : 401, json: async () => w }; } seen.push({ u, init }); return { status: 200, json: async () => (/solveODCostMatrix/.test(u) ? { odCostMatrix: { costAttributeNames: ["TravelTime", "Kilometers"], "1": { "1": [5, 4] } } } : esriRoute) }; };
const mod = await import("../netlify/edge-functions/osap-route.js"), relay = mod.default;
const req = (p, h) => ({ method: "GET", url: "https://osap.example" + p, headers: { get: (k) => (h || {})[k] || null } });
globalThis.__KEY = "";
let res = await relay(req("/api/route/routed-car/route/v1/driving/100.61,14.79;100.65,14.8", { "sec-fetch-site": "same-origin" }));
let body = await res.json();
ok(res.status === 503 && body.code === "NotSetUp" && body.message === NOT_SET_UP && !seen.length, "no key: 503 with the true reason, Esri not asked");
globalThis.__KEY = "AAPT" + "x".repeat(40);
res = await relay(req("/api/route/routed-car/route/v1/driving/100.61,14.79;100.65,14.8", { "sec-fetch-site": "cross-site" }));
ok(res.status === 403 && !seen.length, "another site is refused");
res = await relay(req("/api/route/routed-car/route/v1/driving/100.61,14.79;100.65,14.8", { "sec-fetch-site": "same-origin" }));
ok(res.status === 401 && !seen.length, "signed out: refused, Esri not asked");
res = await relay(req("/api/route/routed-car/route/v1/driving/100.61,14.79;100.65,14.8", {}));
ok(res.status === 401 && !seen.length, "a script with no browser headers and no sign-in: refused, Esri not asked");
res = await relay(req("/api/route/routed-car/route/v1/driving/100.61,14.79;100.65,14.8", { cookie: "nf_jwt=forged" }));
ok(res.status === 401 && !seen.length, "a sign-in Identity does not know: refused, Esri not asked");
res = await relay(req("/api/route/routed-car/route/v1/driving/100.61,14.79;100.65,14.8", { cookie: "nf_jwt=free" }));
ok(res.status === 402 && !seen.length, "a Free account: refused, Esri not asked");
res = await relay(req("/api/route/routed-car/route/v1/driving/100.61,14.79;100.65,14.8", { "sec-fetch-site": "same-origin", cookie: "nf_jwt=mid" }));
body = await res.json();
ok(/^private/.test(res.headers.get("cache-control")), "a route is never kept in a shared cache");
ok(res.status === 200 && body.code === "Ok" && body.routes[0].duration === 750, "with a key: an OSRM route back");
ok(seen.length === 1 && /Route_World\/solve$/.test(seen[0].u) && seen[0].init.method === "POST" && String(seen[0].init.body).includes("token=AAPT"), "the key goes to Esri in the POST body, not the URL");
ok(!/token/.test(JSON.stringify(body)), "the key is not in the answer");
res = await relay(req("/api/route/routed-car/table/v1/driving/100.6,14.8;100.7,14.9", { cookie: "nf_jwt=free" }));
ok(res.status === 402 && seen.length === 1, "the medical plan's table needs Full: Free is refused, Esri not asked");
res = await relay(req("/api/route/routed-car/table/v1/driving/100.6,14.8;100.7,14.9", { cookie: "nf_jwt=full" }));
body = await res.json();
ok(res.status === 200 && body.durations[0][1] === 300 && /solveODCostMatrix$/.test(seen[1].u), "a table goes to the cost matrix");
res = await relay({ method: "POST", url: "https://osap.example/api/route/routed-car/route/v1/driving/1,2;3,4", headers: { get: () => null } });
ok(res.status === 405, "only GET");
/* the brake: a runaway page is stopped, another account is not */
const ask = (who) => relay(req("/api/route/routed-car/route/v1/driving/100.61,14.79;100.65,14.8", { cookie: "nf_jwt=" + who }));
const now0 = Date.now; let clock = Math.ceil(now0() / 86400000) * 86400000 + 1000; Date.now = () => clock;
mod._t.used.clear(); let n0 = seen.length;
for (let i = 0; i < mod.PER_MIN; i++) await ask("mid");
res = await ask("mid");
ok(res.status === 429 && seen.length === n0 + mod.PER_MIN, "past " + mod.PER_MIN + " a minute: refused, Esri not asked");
ok((await ask("full")).status === 200, "another account still gets its route");
clock += 60000;
ok((await ask("mid")).status === 200, "a minute later the account is answered again");
while (mod._t.used.get("u-mid").d < mod.PER_DAY) { clock += 60000; for (let i = 0; i < mod.PER_MIN && mod._t.used.get("u-mid").d < mod.PER_DAY; i++) await ask("mid"); }
clock += 60000; n0 = seen.length; res = await ask("mid"); body = await res.json();
ok(res.status === 429 && /today's limit/.test(body.message) && seen.length === n0, "past " + mod.PER_DAY + " a day: refused with the reason, Esri not asked");
clock += 86400000;
ok((await ask("mid")).status === 200, "the next day it is answered again");
Date.now = now0;

/* ---- the page: the sold version routes through the relay; the free version is unchanged ---- */
function page(sold, hosts) {
  const ctx = { window: {} }; ctx.window.window = ctx.window;
  let src = fs.readFileSync("assets/osap-sold.js", "utf8");
  if (sold) src = src.replace("window.OSAP_SOLD = false;", "window.OSAP_SOLD = true;");
  if (hosts) src = src.replace("window.OSAP_SOLD_HOSTS = {};", "window.OSAP_SOLD_HOSTS = " + JSON.stringify(hosts) + ";");
  vm.runInNewContext(src, ctx);
  return ctx.window;
}
const free = page(false), sold = page(true, { esriKey: "k".repeat(30) }), own = page(true, { osrm: "https://osrm.example/" });
ok(free.OSAP_HOST("osrm") === "https://routing.openstreetmap.de/" && free.OSAP_HOST("valhalla") === "https://valhalla1.openstreetmap.de/", "free version: the FOSSGIS routers as before");
ok(sold.OSAP_HOST("osrm") === "/api/route/" && sold.OSAP_HOST("osrmDemo") === "" && sold.OSAP_HOST("valhalla") === "", "sold version: driving through OSAP's relay, no free routers");
ok(own.OSAP_HOST("osrm") === "https://osrm.example/", "sold version with its own OSRM server: that server");
ok(sold.OSAP_ROUTER_NAME("/api/route/routed-car/") === "Esri World routing (via OSAP)" && sold.OSAP_ROUTER_NAME("https://routing.openstreetmap.de/routed-car/") === "routing.openstreetmap.de", "who answered is named");
ok(!/this version/.test(sold.OSAP_NOROAD()) && /do not allow paid use/.test(sold.OSAP_NOROAD()), "the no-router reason is the true one: " + sold.OSAP_NOROAD());

/* ---- no plan text blames "this version" for routing any more ---- */
for (const p of ["assets/osap-medplan.js", "assets/osap-route.js"]) {
  const t = fs.readFileSync(p, "utf8");
  ok(!/no road router in this version|road routing is not part of this version/.test(t), p + ": no 'this version' routing message");
}

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
