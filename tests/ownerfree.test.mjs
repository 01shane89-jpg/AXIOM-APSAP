// Free sources on the owner's account (assets/osap-ownerfree.js, tools/locked.mjs "ownerfree", docs/LOCKED_FEATURES.md).
// Run from the repo root: node tests/ownerfree.test.mjs. No network: Identity is a stand-in.
// Negative cases first: signed out, a Full paying account, staff, a named-access account, a forged role grant.
import fs from "node:fs";
import vm from "node:vm";
import { LOCKED, GRANTABLE, grantIds, grantsOf, featureOf, lockedAsset } from "../tools/locked.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const read = (p) => fs.readFileSync(p, "utf8");

/* ---------- the list: owner only, never grantable ---------- */
const F = LOCKED.find((f) => f.id === "ownerfree");
ok(!!F && F.groups.length === 0 && lockedAsset("assets/osap-ownerfree.js") && featureOf("/assets/osap-ownerfree.js") === "ownerfree", "ownerfree is a locked feature with its app file, in no group");
ok(!GRANTABLE.includes("ownerfree") && grantIds("ownerfree").length === 0 && ["radar", "geoint", "airdark"].every((w) => !grantIds(w).includes("ownerfree")), "it can never be granted, alone or with a group");
const forged = { email: "x@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["locked:ownerfree", "locked:*"] } };
ok(!grantsOf(forged, "x@example.com: ownerfree radar").has("ownerfree"), "a role or grant line naming it gives nothing");

/* ---------- the edge function sends it to the owner alone ---------- */
const USERS = {
  owner: { id: "o", email: "owner@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } },
  full: { id: "f", email: "paid@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["full"] } },
  staff: { id: "s", email: "staff@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["support", "qa", "full"] } },
  granted: { id: "g", email: "granted@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["locked:radar", "locked:geoint", "locked:airdark"] } },
  forged: forged,
};
const env = { OSAP_LOCKED_GRANTS: "granted@example.com: radar geoint airdark ownerfree; x@example.com: ownerfree", OSAP_EARLY_ACCESS: "on" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes("/.netlify/identity/user")) {
    const tok = String((o.headers || {}).authorization || "").replace(/^Bearer /, "");
    return USERS[tok] ? new Response(JSON.stringify(USERS[tok])) : new Response("no", { status: 401 });
  }
  return new Response("nf", { status: 404 });
};
const LOCK = (await import("../netlify/edge-functions/osap-locked.js")).default;
const FILE = read("assets/osap-ownerfree.js");
let nextCalls = 0;
const ctx = { next: async () => { nextCalls++; return new Response(FILE, { headers: { "content-type": "text/javascript" } }); } };
const req = (tok) => new Request("https://osap.example/assets/osap-ownerfree.js", { headers: tok ? { cookie: "nf_jwt=" + tok } : {} });
for (const [who, tok] of [["signed out", null], ["a Full paying account (early access on)", "full"], ["staff (support, qa)", "staff"],
  ["an account granted radar, geoint and aircraft gone quiet", "granted"], ["an account whose role and grant line name ownerfree", "forged"], ["a made-up token", "nobody"]]) {
  nextCalls = 0;
  const r = await LOCK(req(tok), ctx);
  ok(r.status === 404 && nextCalls === 0, who + ": 404, and the file is never read");
}
const own = await LOCK(req("owner"), ctx);
ok(own.status === 200 && (await own.text()) === FILE && /no-store/.test(own.headers.get("cache-control")), "the owner gets it, never cached");

/* ---------- the service worker never keeps it ---------- */
const sw = read("sw.js");
const OWNER_ONLY = eval(/const OWNER_ONLY = (\[.*\]);/.exec(sw)[1]);
const pre = sw.slice(sw.indexOf("const PRECACHE = ["), sw.indexOf("];", sw.indexOf("const PRECACHE = [")));
ok(OWNER_ONLY.some((r) => r.test("/assets/osap-ownerfree.js")) && !pre.includes("osap-ownerfree.js"), "the service worker never saves or precaches it");

/* ---------- what the file does, and the page's loader ---------- */
function run(code, w) { vm.runInNewContext(code, { window: w }); return w; }
const w1 = run(FILE, { OSAP_SOLD: true });
ok(w1.OSAP_SOLD === false && w1.OSAP_OWNER_FREE === true, "on the owner's account the free-host switch reads false");
const sold = run(read("assets/osap-sold.js"), { OSAP_SOLD: true });
const html = read("index.html");
const iSold = html.indexOf('<script src="assets/osap-sold.js"></script>'), iLoad = html.indexOf("assets/osap-ownerfree.js");
const firstRead = html.slice(iLoad + 30).search(/OSAP_SOLD/);
ok(iSold > 0 && iLoad > iSold && firstRead > 0, "the page asks for it right after osap-sold.js, before any other script reads OSAP_SOLD");
ok(!/OSAP_SOLD/.test(html.slice(0, iSold)) && !/OSAP_SOLD/.test(read("assets/osap-relmatch.js")), "nothing earlier in the page reads OSAP_SOLD");
const loader = /<script>(\(function \(\) \{ try \{ if \(window\.OSAP_SOLD[\s\S]*?)<\/script>/.exec(html.slice(iSold))[1];
function loads(w, cookie, proto = "https:") { let wrote = ""; vm.runInNewContext(loader, { window: w, document: { cookie, write: (s) => { wrote += s; } }, location: { protocol: proto } }); return wrote; }
ok(loads({ OSAP_SOLD: false }, "nf_jwt=abc") === "", "the free version never asks for it");
ok(loads({ OSAP_SOLD: true }, "") === "" && loads({ OSAP_SOLD: true }, "nf_jwt=") === "", "signed out in the paid version: not asked");
ok(/osap-ownerfree\.js/.test(loads({ OSAP_SOLD: true }, "a=1; nf_jwt=abc")), "signed in, paid version: asked (the server decides)");
ok(loads({ OSAP_SOLD: true }, "nf_jwt=abc", "file:") === "", "a local copy never asks");
/* the free hosts come back through osap-sold.js's own switch, read at call time */
sold.OSAP_SOLD = false;
ok(/opentopomap/.test(sold.OSAP_HOST("topo")) && /server\.arcgisonline\.com/.test(sold.OSAP_ESRI("World_Imagery")), "with the switch off, osap-sold.js hands out the free hosts again");
sold.OSAP_SOLD = true;
ok(sold.OSAP_HOST("topo") === "" && sold.OSAP_ESRI("World_Imagery") === "", "and with it on (everyone else), still none");
/* what stays as in the paid version on the owner's account */
ok(/if \(W\.OSAP_SOLD \|\| W\.OSAP_OWNER_FREE\) \{/.test(read("assets/osap-traffic.js")), "ships (Open Waters): the owner's account goes through the relay only, as the paid version does, never straight to Open Waters (switched off 20 Dec 2026, no written OK)");
ok(/if \(W\.OSAP_SOLD\) \{ S\.covErr = COV_SOLD/.test(read("assets/osap-comms.js")) && !/OSAP_OWNER_FREE\)/.test(read("assets/osap-comms.js")), "measured coverage: the owner's account asks (the server serves its sealed copy)");
ok(/^\(function \(\) \{\n  if \(!window\.OSAP_SOLD \|\| !window\.fetch\) return;/m.test(read("assets/osap-sold.js")), "the Open-Meteo relay is installed before the switch flips, so the owner keeps the commercial key");

/* ---------- the docs list it ---------- */
const doc = read("docs/LOCKED_FEATURES.md");
ok(/osap-ownerfree\.js/.test(doc) && /Free sources on the owner's account/.test(doc), "docs/LOCKED_FEATURES.md lists it");

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("ownerfree: all passed");
