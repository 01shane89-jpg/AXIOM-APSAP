// Area change alerts planted case (tools/area_proof.mjs): the case file, the area, the planted items, and how a page's matches
// are judged. The real-page replay runs in map-smoke (tests/area_proof_smoke.mjs). Run from the repo root: node tests/area_proof.test.mjs
import fs from "node:fs";
import { readCase, plantedItems, judge, lastOk, circle, inPoly, watchesFor, SCHEMA } from "../tools/area_proof.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const throws = (f) => { try { f(); return false; } catch (e) { return true; } };
const clone = (o) => JSON.parse(JSON.stringify(o));

// the case file in the repo
const raw = JSON.parse(fs.readFileSync("tools/area_proof_case.json", "utf8")), fx = readCase(raw);
ok(fx.inside.length && fx.outside.length && fx.stale.length, "the case has a report inside, one outside and one too old");
ok(fx.inside.concat(fx.outside, fx.stale).every((p) => /^Planted test outlet/.test(p.outlet)), "planted reports name no real outlet");
let bad = clone(raw); bad.outside[0].geo = clone(raw.inside[0].geo);
ok(throws(() => readCase(bad)), "an outside report that lies inside the area is refused");
bad = clone(raw); bad.inside[0].geo = clone(raw.outside[0].geo);
ok(throws(() => readCase(bad)), "an inside report that lies outside the area is refused");
bad = clone(raw); bad.stale[0].ago = 60;
ok(throws(() => readCase(bad)), "a stale report that is not older than the watch's 7 days is refused");
bad = clone(raw); bad.area.km = 0;
ok(throws(() => readCase(bad)), "an area with no size is refused");
ok(throws(() => readCase({ schema: "other" })), "a file that is not a case is refused");

// the area: a 64-point circle, as the Watch dialog draws a place
const P = circle([7.9986, 124.2928], 20);
ok(P.length === 64 && P.every((p) => p.length === 2 && isFinite(p[0]) && isFinite(p[1])), "the area is 64 [lat, lon] points");
ok(inPoly(7.9986, 124.2928, P) && inPoly(7.9986 + 0.17, 124.2928, P) && !inPoly(7.9986 + 0.19, 124.2928, P), "20 km round the centre: 0.17 degrees north is in, 0.19 is out");
ok(circle([0, 179.9], 30).every((p) => p[1] >= -180 && p[1] <= 180), "longitudes stay within -180 to 180");
const ws = watchesFor(fx);
ok(ws.length === 2 && !ws[0].area && ws[1].area.length === 64, "two watches asked: the whole country, then the area");

// planted items
const now = Date.UTC(2026, 11, 18, 13, 0), pl = plantedItems(fx, now);
const every = pl.inside.concat(pl.outside, pl.stale);
ok(every.every((i) => /^https:\/\/planted\.osap\.invalid\/area-/.test(i.link)), "every planted link is on the reserved .invalid host");
ok(new Set(every.map((i) => i.link)).size === every.length, "every planted item has its own link");
ok(every.every((i) => i.geo && isFinite(i.geo.la) && isFinite(i.geo.lo)), "every planted item carries its own place");
ok(pl.stale.every((i) => now - Date.parse(i.date + "Z") > 8 * 864e5), "the stale item is dated more than 8 days ago");
ok(pl.inside.every((i) => now - Date.parse(i.date + "Z") < 36e5), "the inside item is dated within the last hour, so the push check would send it");

// judging what the page matched
const m = (items) => items.map((i) => ({ url: i.link }));
let r = judge([m(pl.inside.concat(pl.outside)), m(pl.inside)], pl);
ok(r.ok && r.checks.length === 4, "inside caught, outside and stale left out: fired");
r = judge([m(pl.inside.concat(pl.outside)), m(pl.inside.concat(pl.outside))], pl);
ok(!r.ok && r.checks.some((c) => !c.ok && /outside the area/.test(c.what)), "an area check that lets everything through: red");
r = judge([m(pl.inside.concat(pl.outside)), []], pl);
ok(!r.ok && r.checks.some((c) => !c.ok && /caught the new report/.test(c.what)), "an area check that catches nothing: red");
r = judge([m(pl.inside.concat(pl.outside)), m(pl.inside.concat(pl.stale))], pl);
ok(!r.ok && r.checks.some((c) => !c.ok && /7 days/.test(c.what)), "an area check that ignores the 7-day window: red");
r = judge([m(pl.inside), m(pl.inside)], pl);
ok(!r.ok && r.checks.some((c) => !c.ok && /loaded the planted/.test(c.what)), "a page that did not load the outside report proves nothing: red");
ok(!judge([], pl).ok && !judge(null, pl).ok, "a page that answered nothing: red");

// last proved able to fire
const at = "2026-12-18T22:55:00.000Z";
ok(lastOk({ ok: true, at }, null) === at, "a run that fired is the new last_ok");
ok(lastOk({ ok: false, at }, { schema: SCHEMA, last_ok: "2026-12-17T22:55:00.000Z" }) === "2026-12-17T22:55:00.000Z", "a failed run keeps the last day it fired");
ok(lastOk({ ok: false, at }, { schema: "osap-flash-proof/1", last_ok: "2026-12-17T22:55:00.000Z" }) === null, "another detector's result is never read as this one's");
ok(lastOk({ ok: false, at }, null) === null, "never fired: null");

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
