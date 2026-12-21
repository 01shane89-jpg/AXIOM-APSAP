// Unit test for the Signals converging rule (assets/osap-converge.js, OSAP_CONVERGE.detect), no browser and no network:
// three kinds of feed close in place and time make one proposal; it is typed as a proposal, never a finding, and lists every
// report it is built from. Then the cases where no proposal may be made: one link in two layers counts once, news and social
// posts alone, aircraft with one other kind, reports far apart or hours apart, nothing about an incident, a busy place at its
// usual level, one source only. The input is never changed, and the same input gives the same proposal id.
// Usage: node tests/converge.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const W = {};
new Function("window", "document", readFileSync(new URL("../assets/osap-converge.js", import.meta.url), "utf8"))(W, {});
const { detect, families } = W.OSAP_CONVERGE;
const NOW = Date.parse("2026-10-24T09:00:00Z"), H = 36e5;
let n = 0;
const sig = (fam, o = {}) => ({ key: "k" + ++n, fam, lat: o.lat ?? 7.0, lon: o.lon ?? 125.5, t: NOW - (o.h ?? 1) * H, src: o.src || "Source " + n,
  title: o.title || "Two killed in attack on checkpoint", url: o.url ?? "https://e.x/" + n, place: o.place || "Cotabato City", prec: o.prec || "approx", rec: o.rec });
const run = (S, o) => detect(S, Object.assign({ now: NOW }, o));

// three kinds within 40 km and 6 h: one proposal
{
  const S = [sig("security", { rec: "insurgency-1" }), sig("news", { lat: 7.1, h: 3 }), sig("social", { lon: 125.6, h: 4, title: "Gunfire heard near market" })];
  const before = JSON.stringify(S);
  const P = run(S);
  assert.equal(P.length, 1, "one proposal");
  const p = P[0];
  assert.equal(p.type, "convergence-proposal"); assert.equal(p.status, "proposal"); assert.equal(p.schema, "osap-convergence/1");
  assert.ok(!/finding|confirmed|verified|approved/i.test(p.status), "never a finding");
  assert.deepEqual(p.families.slice().sort(), ["news", "security", "social"]);
  assert.equal(p.members.length, 3, "every report listed");
  assert.ok(p.members.every((m) => m.url && m.src && Number.isFinite(m.t)), "each member keeps its source, link and time");
  assert.equal(p.members.find((m) => m.fam === "security").rec, "insurgency-1", "a page record keeps its record id");
  assert.equal(p.place, "Cotabato City");
  assert.ok(p.radiusKm >= 40 && p.to === NOW - H && p.from === NOW - 4 * H);
  assert.equal(JSON.stringify(S), before, "the input is not changed");
  assert.equal(run(S)[0].id, p.id, "same input, same id");
  assert.equal(p.baseline, null, "no history held: no usual level claimed");
}
// one link sorted into two layers counts once, as the more specific kind
{
  assert.equal(run([sig("news", { url: "https://e.x/a" }), sig("security", { url: "https://e.x/a" }), sig("social", { h: 2 })]).length, 0,
    "news + security copy of one article + social is two kinds, not three");
  const Q = run([sig("news", { url: "https://e.x/b" }), sig("security", { url: "https://e.x/b" }), sig("social", { h: 2 }), sig("civil", { h: 2, title: "Roads closed after flood" })]);
  assert.equal(Q.length, 1); assert.equal(Q[0].members.length, 3); assert.ok(Q[0].families.includes("security") && !Q[0].families.includes("news"));
}
// news and social posts alone never make a pair
assert.equal(run([sig("news"), sig("social", { h: 2 })]).length, 0, "news + social only");
// two kinds are enough when one is an event sensor (hazard, fire, navigation warning) ...
assert.equal(run([sig("fire", { prec: "exact", title: "3 fire detections", src: "NASA FIRMS" }), sig("news", { h: 2, title: "Village burned in army raid" })]).length, 1, "fire detection + incident report");
assert.equal(families.fire.kind, "event");
// ... but not military aircraft with one other kind
assert.equal(run([sig("air", { prec: "exact", title: "Military aircraft broadcasting its position" }), sig("news", { h: 2 })]).length, 0, "aircraft + news only");
// far apart, or hours apart, or old
assert.equal(run([sig("security"), sig("news", { lat: 8.0 }), sig("social", { lat: 9.0 })]).length, 0, "110 km+ apart");
assert.equal(run([sig("security", { h: 1 }), sig("news", { h: 9 }), sig("social", { h: 15 })]).length, 0, "more than 6 h apart");
assert.equal(run([sig("security", { h: 26 }), sig("news", { h: 27 }), sig("social", { h: 28 })]).length, 0, "older than 24 h");
// nothing in the words says an incident happened
assert.equal(run([sig("security", { title: "Court hears appeal" }), sig("news", { title: "New mall opens" }), sig("civil", { title: "Mayor launches plan" })]).length, 0, "no incident words");
// one source only
assert.equal(run([sig("security", { src: "Same" }), sig("news", { src: "Same" }), sig("social", { src: "same" })]).length, 0, "one source");
// a busy place at its usual level: reporting only, no sensor -> no proposal; with a sensor -> kept, and the usual level is stated
{
  const hist = [];
  for (let d = 1; d <= 7; d++) for (let k = 0; k < 16; k++) hist.push(sig(k % 2 ? "news" : "security", { h: 24 * d + 1.5 * k + 8 }));
  const S = hist.concat([sig("security"), sig("news", { h: 2 }), sig("social", { h: 3 })]);
  assert.equal(run(S).length, 0, "usual level, reporting only");
  const P = run(S.concat([sig("hazard", { h: 2, prec: "exact", title: "M5.1 earthquake", src: "USGS" })]));
  assert.equal(P.length, 1, "with a hazard sensor");
  assert.ok(P[0].baseline && P[0].baseline.days >= 1 && P[0].baseline.ratio < 2, "the usual level is stated");
}
// malformed input is ignored, not thrown
assert.deepEqual(run([null, { fam: "news" }, sig("nope"), sig("news", { lat: NaN })]), []);
// each report joins one proposal at most
{
  const P = run([sig("security"), sig("news", { h: 2 }), sig("social", { h: 3 }), sig("civil", { h: 2, title: "Bridge collapse" })]), keys = P.flatMap((p) => p.keys);
  assert.equal(new Set(keys).size, keys.length);
}
console.log("converge.test.mjs: all checks passed");
