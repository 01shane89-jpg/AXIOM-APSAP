// The map layers that follow a person between their own devices (assets/osap-layersync.js), without a browser: the list holds public
// layers only (no switch a locked app file makes, and no name from the locked list), names and values from outside that are not in it
// are dropped, and layer units go through sync's buckets while anything else with an unknown name does not.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { LOCKED_ASSETS } from "../tools/locked.mjs";
const req = createRequire(import.meta.url);
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
const Y = req("../assets/osap-layersync.js"), C = req("../assets/osap-sync.js");
const attrs = Object.keys(Y.LAYERS);

const made = new Set();
for (const f of LOCKED_ASSETS) { let s = ""; try { s = readFileSync(f, "utf8"); } catch { continue; } for (const m of s.matchAll(/<input type="checkbox"[^>]*? data-([a-z]+)=/g)) made.add(m[1]); }
ok(made.has("ugfon") && made.has("gnss") && made.has("rfi") && made.size > 8, "the locked files' own switches were found: " + [...made].join(" "));
ok(!attrs.some((a) => made.has(a)), "no switch a locked file makes is in the list: " + attrs.filter((a) => made.has(a)).join(" "));
const src = readFileSync("assets/osap-layersync.js", "utf8");
ok(/#ml-elint,#ml-locked,\[data-osap-locked\],\[data-tier-need\]/.test(src), "rows in the locked sections, and ones the plan leaves out, are never read or switched");

ok(Y.take({ "bd:countries": 1, "wg:sea": 0 }) === 2 && Y.state()["bd:countries"] === 1 && Y.state()["wg:sea"] === 0, "public layers from another device are taken");
ok(Y.take({ "bd:countries": 1 }) === 0, "the same again changes nothing");
ok(Y.take({ "gnss:on": 1, "ugfon:1": 1, "rfi:on": 1, "constructor:x": 1, "__proto__": 1, "bd:other": 1 }) === 0, "locked and unknown names are dropped");
ok(Y.take({ "wg:air": "1", "wg:ended": { a: 1 }, "as:on": 2 }) === 0, "only on or off is a value");
mem["osap-layers"] = JSON.stringify({ s: { "gnss:on": 1, "bd:countries": 1 }, todo: { "gnss:on": 1 } });
ok(JSON.stringify(Y.state()) === '{"bd:countries":1}', "a locked name put in the store by hand is never sent");
mem["osap-layers"] = "not json"; ok(JSON.stringify(Y.state()) === "{}", "a damaged store reads as empty");

const u = (v) => [5, C.fp(C.canon(v)), v];
const S = C.trusted(C.fromBucket({ "L|bd:countries": u(1), "X|no": u(1) }));
ok(Object.keys(S).join() === "L|bd:countries", "layer units go through the buckets");
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
