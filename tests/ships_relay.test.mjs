// Unit test for the ship positions relay (netlify/edge-functions/osap-ships.js), no network: fetch and Netlify.env are stubbed.
// Usage: node tests/ships_relay.test.mjs
import assert from "node:assert/strict";
import handler, { target, config } from "../netlify/edge-functions/osap-ships.js";

assert.equal(config.path, "/api/ships");
const Q = (s) => new URLSearchParams(s);
const API = "https://ais.openwaters.io/v1/vessels";
assert.equal(target(Q("bbox=1,103,2,105")), API + "?bbox=1,103,2,105");
assert.equal(target(Q("bbox=0,100,20,120")), API + "?bbox=0,100,20,120", "400 square degrees allowed (personal token)");
assert.equal(target(Q("track=257916590")), API + "/257916590/track");
assert.equal(target(Q("track=257916590&from=2026-11-22T00:00:00Z")), API + "/257916590/track?from=2026-11-22T00%3A00%3A00Z");
for (const bad of ["bbox=0,100,21,120", "bbox=2,103,1,105", "bbox=1,103,2", "bbox=a,b,c,d", "bbox=-91,0,0,1", "track=12345", "track=257916590/../x",
  "track=257916590&from=yesterday", ""]) assert.equal(target(Q(bad)), null, bad);

let env = { OPENWATERS_TOKEN: "ak1.secret" }, calls = [], mode = 200;
globalThis.Netlify = { env: { get: (k) => env[k] } };
const ATTR = { aishub: "Open Waters AIS (https://openwaters.io/ais/). AISHub (https://www.aishub.net)", udp: "Open Waters AIS (https://openwaters.io/ais/)" };
globalThis.fetch = async (u, o) => {
  u = String(u); calls.push({ u, o });
  if (u.includes("/.netlify/identity/user")) {
    const a = o.headers.authorization;
    if (a === "Bearer owner") return Response.json({ email: "boss@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } });
    if (a === "Bearer staff") return Response.json({ email: "staff@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["full", "support", "qa", "locked:radar", "locked:airdark"] } });
    return new Response("{}", { status: a === "Bearer good" ? 200 : 401 });
  }
  assert.ok(u.startsWith(API), "only Open Waters is asked: " + u);
  assert.ok(!o.headers.cookie, "nothing about the user is passed on");
  if (mode !== 200) return new Response("", { status: mode });
  return Response.json({ type: "FeatureCollection", attribution: ATTR, features: [{ type: "Feature", geometry: { type: "Point", coordinates: [103.8, 1.2] }, properties: { mmsi: 563000001, source: "aishub" } }] });
};
const req = (qs, tok = "good", method = "GET") => new Request("https://osap.test/api/ships?" + qs, { method, headers: tok ? { cookie: "nf_jwt=" + tok } : {} });
const ow = () => calls.filter((c) => c.u.startsWith(API));

// DENY: signed out or bad sign-in never reaches Open Waters with the token
let r = await handler(req("bbox=1,103,2,105", null));
assert.equal(r.status, 401, "signed out: denied");
assert.equal(ow().length, 0, "signed out: Open Waters not asked");
assert.equal((await handler(req("bbox=1,103,2,105", "bad"))).status, 401, "bad sign-in: denied");
assert.equal(ow().length, 0);
assert.equal((await handler(req("bbox=0,100,30,130"))).status, 400, "area over the token's cap");
assert.equal((await handler(req("bbox=1,103,2,105", "good", "POST"))).status, 405);

// no token configured: 503, so the page asks Open Waters itself
env = {};
assert.equal((await handler(req("bbox=1,103,2,105"))).status, 503);
assert.equal(ow().length, 0);
// sold version: not until the paid plan
env = { OPENWATERS_TOKEN: "ak1.secret", OSAP_COMMERCIAL: "true" };
assert.equal((await handler(req("bbox=1,103,2,105"))).status, 503);
assert.equal(ow().length, 0);
// sold version: staff and named access are not the owner, still refused; signed out still refused
assert.equal((await handler(req("bbox=1,103,2,105", "staff"))).status, 503, "staff and granted accounts stay refused in the sold version");
assert.equal((await handler(req("bbox=1,103,2,105", null))).status, 503, "signed out stays refused in the sold version");
assert.equal(ow().length, 0);
// sold version, the owner's own unsold account: refused too since 20 Dec 2026, until Open Waters gives a written OK
// (OPENWATERS_OWNER false in tools/ais_sources.mjs); Open Waters is never asked
let ro = await handler(req("bbox=20,103,21,105", "owner"));
assert.equal(ro.status, 503, "the owner's account is refused in the sold version while Open Waters is switched off for it");
assert.equal(ow().length, 0, "and Open Waters is never asked for the owner");
calls.length = 0;

// signed in with a token: Bearer header, User-Agent with a URL, answer passed on with its attribution field
env = { OPENWATERS_TOKEN: " ak1.secret\n" };
r = await handler(req("bbox=1,103,2,105"));
assert.equal(r.status, 200);
assert.equal(r.headers.get("cache-control"), "no-store");
const j = await r.json();
assert.deepEqual(j.attribution, ATTR, "attribution carried through unchanged");
assert.equal(j.features.length, 1);
let c = ow().at(-1);
assert.equal(c.o.headers.authorization, "Bearer ak1.secret", "personal token sent (trimmed)");
assert.match(c.o.headers["user-agent"], /^AXIOM-OSAP\/1\.0 .*https:\/\/osap\.axiom-intelligence-systems\.com/);
const body = JSON.stringify(j);
assert.ok(!body.includes("ak1.secret"), "the token never appears in an answer");

// a second page asking the same box within 20 s is answered from the short copy
const n = ow().length;
assert.equal((await handler(req("bbox=1,103,2,105"))).status, 200);
assert.equal(ow().length, n, "cached");

// track
r = await handler(req("track=563000001"));
assert.equal(r.status, 200);
assert.equal(ow().at(-1).u, API + "/563000001/track");

// Open Waters refuses the token or fails: 502 with no token in the message
mode = 401;
r = await handler(req("bbox=10,103,11,105"));
assert.equal(r.status, 502);
const t = await r.text();
assert.match(t, /token refused/);
assert.ok(!t.includes("ak1.secret"));
mode = 500;
assert.equal((await handler(req("bbox=12,103,13,105"))).status, 502);

console.log("ships relay: ok");
