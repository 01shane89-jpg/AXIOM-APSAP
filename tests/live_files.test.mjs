// Unit test for the live layers' relay (netlify/edge-functions/osap-live.js, tools/live_files.mjs), no network: fetch and
// Netlify.env are stubbed. Usage: node tests/live_files.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { LIVE_FILES, LIVE_ORIGIN, liveFile, liveOrigin } from "../tools/live_files.mjs";
import { LOCKED } from "../tools/locked.mjs";
import gate, { config, _reset } from "../netlify/edge-functions/osap-live.js";

// which files: what the page reads, nothing else
for (const p of ["live-air/index.json", "live-air/a/10_100.json", "live-air/a/-40_-180.json", "live-air/t/ac.json", "live-drones/drones.json", "live-rad/rad.json",
  "live-shake/shake.json", "live-avwx/c/30_-90.json", "live-prints/index.json", "live-prints/p/2026-12.bin", "live-prints/r/2026-12/80.json", "live-prints/u/k/0f.json",
  "live-prints-test/u/g/ff.json"]) assert.ok(liveFile("/live/" + p), "public: " + p);
for (const p of ["live-rad/state.json", "live-prints/state.json", "live-air/a/../dark.json", "live-air/../main/index.html", "live-air/a%2f1_1.json", "live-air/", "main/index.html",
  "live-ais/index.json", "live-entities/_index.json", "live-ownerfree/_manifest.json", "live-paid-trails/_manifest.json", "constructor/x", "live-air/t/zz.json"])
  assert.equal(liveFile("/live/" + p), null, "refused: " + p);
let n = 0;
for (const L of LOCKED) for (const [b, files] of Object.entries(L.live || {})) for (const f of files) { n++; assert.equal(liveFile("/live/" + b + "/" + f), null, "owner-only, refused: " + b + "/" + f); }
assert.ok(n > 10, "the locked files were checked");
// the page asks only for branches on the list, and no app file reads a live branch straight from its store
for (const f of fs.readdirSync("assets").filter((x) => x.endsWith(".js"))) {
  const s = fs.readFileSync("assets/" + f, "utf8");
  assert.ok(!/["']https:\/\/raw\.githubusercontent\.com\/[^"']*AXIOM-APSAP/i.test(s), f + " reads live files on OSAP's own address");
  for (const m of s.matchAll(/["']live\/(live-[a-z-]+)\//g)) assert.ok(LIVE_FILES[m[1]], f + ": " + m[1] + " is served");
}
assert.match(fs.readFileSync("sw.js", "utf8"), /\\\/live\\\/live-/, "the service worker never saves a live file");

// where from
assert.equal(liveOrigin(undefined), LIVE_ORIGIN);
assert.equal(liveOrigin("http://store.example"), LIVE_ORIGIN, "https only");
assert.equal(liveOrigin("https://a:b@store.example/x"), LIVE_ORIGIN);
assert.equal(liveOrigin(" https://store.example/x/ "), "https://store.example/x");

// the gate
assert.equal(config.path, "/live/*"); assert.equal(config.onError, "fail");
let env = {}, calls = [], up = () => new Response('{"built":1}', { headers: { etag: 'W/"v1"' } });
globalThis.Netlify = { env: { get: (k) => env[k] } };
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes("/.netlify/identity/user")) return new Response("{}", { status: o.headers.authorization === "Bearer good" ? 200 : 401 });
  calls.push({ u, o }); assert.ok(!o.headers.cookie && !o.headers.authorization, "nothing about the user is passed on");
  return up(u, o);
};
const ask = (p, { tok = "good", method = "GET", inm, geo } = {}) => gate(new Request("https://osap.test/live/" + p, { method, headers: { ...(tok ? { cookie: "nf_jwt=" + tok } : {}), ...(inm ? { "if-none-match": inm } : {}) } }), { geo });
assert.equal((await ask("live-rad/rad.json", { tok: null })).status, 401, "signed out: denied");
assert.equal((await ask("live-rad/rad.json", { tok: "bad" })).status, 401, "bad sign-in: denied");
assert.equal((await ask("live-air/dark.json")).status, 404, "owner-only file: not found, signed in or not");
assert.equal((await ask("live-rad/state.json")).status, 404);
assert.equal((await ask("live-rad/rad.json", { method: "POST" })).status, 405);
assert.ok((await ask("live-rad/rad.json", { geo: { country: { code: "CU" } } })).status >= 400, "embargoed place: refused");
assert.equal(calls.length, 0, "none of these reached the store");
let r = await ask("live-rad/rad.json");
assert.equal(r.status, 200); assert.deepEqual(await r.json(), { built: 1 });
assert.equal(calls[0].u, LIVE_ORIGIN + "/live-rad/rad.json"); assert.match(r.headers.get("content-type"), /json/); assert.match(r.headers.get("cache-control"), /private/);
r = await ask("live-rad/rad.json"); assert.equal(r.status, 200); assert.equal(calls.length, 1, "a second map within 45 s does not ask the store again");
assert.equal((await ask("live-rad/rad.json", { inm: '"v1"' })).status, 304, "not changed");
assert.equal((await ask("live-rad/rad.json", { tok: null })).status, 401, "a kept copy is still only for signed-in pages");
// the store fails: the kept copy for 10 minutes, then an error; never an old file for ever
const now = Date.now; up = () => new Response("", { status: 503 });
Date.now = () => now() + 60e3; r = await ask("live-rad/rad.json"); assert.equal(r.status, 200, "one minute old: served"); assert.deepEqual(await r.json(), { built: 1 });
Date.now = () => now() + 700e3; assert.equal((await ask("live-rad/rad.json")).status, 502, "over ten minutes old: an error the page shows"); Date.now = now;
_reset(); up = () => { throw new TypeError("down"); }; assert.equal((await ask("live-rad/rad.json")).status, 502);
up = () => new Response("", { status: 404 }); assert.equal((await ask("live-avwx/c/0_0.json")).status, 404, "no airfields in that cell");
// prints pass through, not kept, and a page that holds the file already is told so
calls = []; up = (u, o) => (o.headers["if-none-match"] === '"p1"' ? new Response(null, { status: 304, headers: { etag: '"p1"' } }) : new Response(new Uint8Array([1, 2, 3]), { headers: { etag: '"p1"' } }));
r = await ask("live-prints/p/2026-12.bin"); assert.equal((await r.arrayBuffer()).byteLength, 3); assert.equal(r.headers.get("content-type"), "application/octet-stream");
assert.equal((await ask("live-prints/p/2026-12.bin", { inm: '"p1"' })).status, 304); assert.equal(calls.length, 2);
// the store moves by one setting
_reset(); calls = []; env = { OSAP_LIVE_ORIGIN: "https://store.example/live" }; up = () => new Response("{}"); await ask("live-drones/drones.json");
assert.equal(calls[0].u, "https://store.example/live/live-drones/drones.json");
console.log("live files: all passed");
