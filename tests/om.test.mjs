// The Open-Meteo relay for the sold version (tools/om.mjs, netlify/edge-functions/osap-om.js, assets/osap-sold.js).
// Run from the repo root: node tests/om.test.mjs
import fs from "node:fs";
import vm from "node:vm";
import { omLocal, omTarget } from "../tools/om.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

ok(omLocal("https://api.open-meteo.com/v1/forecast?latitude=1&longitude=2") === "/api/om/api/v1/forecast?latitude=1&longitude=2", "a forecast address goes to the relay");
ok(omLocal("https://marine-api.open-meteo.com/v1/marine?x=1") === "/api/om/marine-api/v1/marine?x=1", "marine goes to the relay");
ok(omLocal("https://open-meteo.com/en/docs") === null, "the documentation site is not relayed");
ok(omLocal("https://evil.example/v1/forecast") === null, "another site is not relayed");

const t = omTarget("/api/om/api/v1/forecast", "?latitude=1&apikey=stolen", "KEY123");
ok(t === "https://customer-api.open-meteo.com/v1/forecast?latitude=1&apikey=KEY123", "the key is added and a key in the request is replaced " + t);
ok(omTarget("/api/om/geocoding-api/v1/search", "?name=Pattaya", "K").startsWith("https://customer-geocoding-api.open-meteo.com/v1/search?name=Pattaya"), "geocoding uses its customer host");
ok(omTarget("/api/om/api/v1/forecast", "?a=1", "", "") === null, "nothing set up: nothing relayed");
ok(omTarget("/api/om/api/v1/forecast", "?a=1&apikey=x", "", "https://om.example.org/") === "https://om.example.org/v1/forecast?a=1", "a self-hosted server is asked without any key");
ok(omTarget("/api/om/notahost/v1/forecast", "", "K") === null, "an unknown host is refused");
ok(omTarget("/api/om/api/../secret", "", "K") === null, "a path outside /v1/ is refused");

/* the page: only the sold version sends Open-Meteo requests to the relay */
function page(sold) {
  const seen = [];
  const ctx = { window: { fetch: (u) => { seen.push(u); return Promise.resolve(); } } };
  ctx.window.window = ctx.window;
  let src = fs.readFileSync("assets/osap-sold.js", "utf8");
  if (sold) src = src.replace("window.OSAP_SOLD = false;", "window.OSAP_SOLD = true;");
  vm.runInNewContext(src, ctx);
  ctx.window.fetch("https://api.open-meteo.com/v1/forecast?latitude=1");
  ctx.window.fetch("https://example.org/x");
  return seen;
}
let s = page(false);
ok(s[0] === "https://api.open-meteo.com/v1/forecast?latitude=1", "free version: the free API directly");
s = page(true);
ok(s[0] === "/api/om/api/v1/forecast?latitude=1" && s[1] === "https://example.org/x", "sold version: Open-Meteo through the relay, others untouched");

if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all passed");
