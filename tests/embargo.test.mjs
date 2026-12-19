// Sanctions block (tools/embargo.mjs): places under U.S. embargo get nothing from OSAP, enforced on the server.
// Run from the repo root after `npm ci --prefix netlify`: node tests/embargo.test.mjs. No network: Identity is a stand-in.
// Negative cases first: the owner, a Full account and a forged token from a blocked place are all refused.
import http from "node:http";
import { embargoed, embargoResponse, EMBARGO_COUNTRIES, EMBARGO_REGIONS } from "../tools/embargo.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const geo = (country, sub) => ({ country: { code: country, name: "x" }, subdivision: sub ? { code: sub, name: "x" } : undefined });

/* ---------- the rule ---------- */
for (const c of ["CU", "IR", "KP", "SY"]) ok(!!embargoed(geo(c)), "blocked country: " + c);
ok(!!embargoed(geo("ir")), "lower-case country code still blocked");
for (const s of ["43", "40", "14", "09", "UA-43"]) ok(!!embargoed(geo("UA", s)), "blocked Ukraine region: " + s);
ok(!embargoed(geo("UA", "30")) && !embargoed(geo("UA")), "rest of Ukraine (Kyiv, or region unknown) is not blocked");
for (const c of ["US", "JP", "TH", "PH", "GB", "RU", "CN", "TW"]) ok(!embargoed(geo(c)), "not blocked: " + c);
ok(!embargoed(undefined) && !embargoed({}) && !embargoed({ country: {} }), "missing location is not blocked (local runs, previews)");
ok(!embargoed(geo("US", "43")), "a region code only counts in its own country");
ok(Object.isFrozen(EMBARGO_COUNTRIES) && Object.isFrozen(EMBARGO_REGIONS.UA), "the list cannot be changed at run time");
{
  const logs = []; const orig = console.log; console.log = (s) => logs.push(s);
  const r = embargoResponse({ country: "IR", region: null }, "data");
  console.log = orig;
  ok(r.status === 451 && /^\/\* osap/.test(await r.text()), "data refusal is 451 and runs nothing when loaded as a script");
  ok(logs.length === 1 && JSON.parse(logs[0]).event === "embargo.blocked" && !/ip|email|account/i.test(logs[0]), "the log line names the place only, no address or account");
}

/* ---------- the app page (edge function) ---------- */
globalThis.Netlify = globalThis.Netlify || { env: { get: () => undefined } };
const PAGE = (await import("../netlify/edge-functions/osap-embargo.js"));
let r = await PAGE.default(new Request("https://osap.example/"), { geo: geo("KP") });
ok(r && r.status === 451 && /not available/.test(await r.text()) && r.headers.get("content-type").startsWith("text/html"), "page from North Korea: 451 notice, no app");
ok((await PAGE.default(new Request("https://osap.example/"), { geo: geo("JP") })) === undefined, "page from Japan: goes on to the app");
ok((await PAGE.default(new Request("https://osap.example/"), {})) === undefined, "page with no location: goes on");
ok(PAGE.config.path.includes("/") && PAGE.config.path.includes("/index.html") && !PAGE.config.path.includes("/terms.html"), "runs on the page addresses, leaves the Terms readable");

/* ---------- the data gate: refused before sign-in, whatever the account ---------- */
const users = { "tok-owner": ["owner"], "tok-full": ["full"] };
const srv = http.createServer((q, s) => {
  if (q.url === "/.netlify/identity/user") {
    const t = (q.headers.authorization || "").replace(/^Bearer /, "");
    if (!(t in users)) { s.writeHead(401); s.end("{}"); return; }
    s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify({ id: t, email: t + "@x", confirmed_at: "2026-01-01", app_metadata: { roles: users[t] } })); return;
  }
  s.writeHead(200, { "content-type": "text/javascript" }); s.end("window.X=1;");
});
await new Promise((res) => srv.listen(0, res));
const BASE = "http://127.0.0.1:" + srv.address().port;
const env = { OSAP_DATA_ORIGIN: BASE + "/AXIOM-APSAP", OSAP_EARLY_ACCESS: "off" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const gate = (await import("../netlify/edge-functions/osap-data.js")).default;
const ask = (p, tok, g) => gate(new Request(BASE + p, { headers: tok ? { cookie: "nf_jwt=" + tok } : {} }), g ? { geo: g } : undefined);
for (const [who, tok] of [["owner", "tok-owner"], ["Full plan", "tok-full"], ["forged token", "forged"], ["signed out", null]]) {
  r = await ask("/data/live/news.js", tok, geo("IR"));
  ok(r && r.status === 451 && r.headers.get("x-osap-blocked") === "embargo", "data from Iran, " + who + ": 451");
}
r = await ask("/data/claims/th.json", "tok-full", geo("UA", "43"));
ok(r && r.status === 451, "Full data from Crimea: 451");
ok((await ask("/data/live/news.js", "tok-full", geo("JP"))) === undefined, "free data from Japan, signed in: goes on to the proxy as before");
r = await ask("/data/live/news.js", null, geo("US"));
ok(r && r.status === 401, "signed out from the US: still the usual 401 (sign-in rule unchanged)");
ok((await ask("/data/live/news.js", "tok-full")) === undefined, "no location (old caller, no context): unchanged behaviour");
srv.close();

/* ---------- account answer and checkout: refused before Identity or Stripe is asked ---------- */
let called = 0; const realFetch = globalThis.fetch; globalThis.fetch = (...a) => { called++; return realFetch(...a); };
const acct = (await import("../netlify/functions/osap-account.mjs")).default;
r = await acct(new Request("https://osap.example/api/osap-account", { headers: { authorization: "Bearer tok-owner" } }), { geo: geo("CU") });
ok(r.status === 451 && (await r.json()).error === "not available in this location", "account answer from Cuba: 451 JSON");
r = await acct(new Request("https://osap.example/api/osap-account", { method: "POST", body: JSON.stringify({ accept: "x" }), headers: { authorization: "Bearer tok-owner" } }), { geo: geo("SY") });
ok(r.status === 451, "accepting the Terms from Syria: 451");
const co = (await import("../netlify/functions/stripe-checkout.mjs")).default;
r = await co(new Request("https://osap.example/api/stripe-checkout", { method: "POST", body: "{}" }), { geo: geo("UA", "09") });
ok(r.status === 451, "checkout from Luhansk: 451");
ok(called === 0, "nothing was fetched (no Identity or Stripe call) for a blocked place");
globalThis.fetch = realFetch;

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
