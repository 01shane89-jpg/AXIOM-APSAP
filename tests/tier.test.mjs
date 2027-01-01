// The paywall (tools/tiers.mjs, tools/tier_open.mjs, tools/stripe.mjs applyPlan, netlify/edge-functions/osap-data.js).
// Run from the repo root: node tests/tier.test.mjs
// The edge gate runs here in Node against a stand-in for GitHub Pages and for Netlify Identity, so what it lets through and
// what it refuses is checked without a Netlify account. Keys and the webhook secret are made here for the test.
import http from "node:http";
import fs from "node:fs";
import vm from "node:vm";
import { tierOfPath, tierOfRoles, allows, TOOLS, PUSH, SETS, SETS_DEFAULT, PRICES, TIERS, rulesForPage } from "../tools/tiers.mjs";
import { seal, b64u } from "../tools/seal_lib.mjs";
import { loadTierKey, openForTier } from "../tools/tier_open.mjs";
import { applyPlan } from "../tools/stripe.mjs";
import { isOwner, userRow, planOf, earlyAccess, lastSignInOf, signInPatch } from "../tools/owner.mjs";
import { TERMS_VERSION, termsAccepted, termsFromSignup, termsRecord } from "../tools/terms.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const { subtle } = globalThis.crypto;
const dec = (u8) => new TextDecoder().decode(u8);

/* ---------- which plan each file and tool needs ---------- */
ok(tierOfPath("data/live/news.js") === "free", "headline news is free");
ok(tierOfPath("/data/live/wx-forecast.js") === "free", "weather is free");
ok(tierOfPath("data/basemap/x.json") === "free", "the base map is free");
ok(tierOfPath("data/live/news/th.js") === "free", "per-country news is free");
ok(tierOfPath("data/infra/th/power.js") === "full", "infrastructure needs Full");
ok(tierOfPath("data/live/ucdp.js") === "full", "conflict events need Full");
ok(tierOfPath("data/something-new/x.js") === "full", "a data path no rule names needs Full (closed by default)");
// two plans (owner 30 Dec 2026): the trail behind each story and the dates ahead are on every plan; what is built from them is Full
ok(["data/live/threads/us.js", "data/live/threads/ww.js", "data/live/trails/us.js", "data/live/trails-past/us.js", "data/outlet-facts.js", "data/live/keydates/th.json"].every((p) => tierOfPath(p) === "free"), "each story's trail, the outlet facts and key dates are free");
ok(["data/live/threads/trail-day.js", "data/live/threads/us.json", "data/live/trails/us.json", "data/live/trails-old/us.js", "data/live/threads/x/us.js", "data/live/stories/us.js", "data/live/ledger/us.js", "data/live/since.js", "data/outlet-facts/x.js"].every((p) => tierOfPath(p) === "full"), "files beside them, Story coverage, claim ledgers and Since when? are Full");
ok(TIERS.join() === "free,full" && !("mid" in PRICES), "two plans are sold: Free and Full");
ok(tierOfPath("data/claims/th.json") === "full", "claims need Full");
ok(tierOfPath("data/live/evsum.js") === "full", "AI event summaries need Full");
ok(tierOfPath("data/live/evsum/th.js") === "full", "one country's event summaries need Full");
ok(tierOfPath("data/live/evsum_ai.js") === "full", "AI event summaries drafted on the runner need Full");
ok(tierOfPath("data/live/daily/th.js") === "full", "AI daily briefs need Full");
ok(tierOfPath("data/axiom/osap-bundle.ndjson") === "full", "the AXIOM bundle needs Full");
ok(tierOfPath("assets/osap-news.js") === null, "app files are not data");
ok(tierOfRoles(["owner"]) === "full", "the owner's account has everything");
ok(tierOfRoles(["mid"]) === "full" && tierOfRoles(["mid", "full"]) === "full" && tierOfRoles([]) === "free" && tierOfRoles(undefined) === "free", "roles map to the highest plan, and an old Mid role has Full");
ok(allows("full", "free") && !allows("free", "full") && allows("mid", "full") && !allows("free", "mid") && !allows("full", "platinum") && !allows("", "full") && !allows(undefined, "full"), "plans rank free < full; an old Mid counts as Full; a plan nobody knows opens nothing");
ok(SETS.flood === "free" && SETS.news === "free" && !SETS.border && SETS_DEFAULT === "full", "data sets: News, Alerts, Flood and Hazards free, the rest Full");
ok(/US\$100 a year/.test(PRICES.full) && /US\$10 a month/.test(PRICES.full), "the plans sheet shows Full at US$100 a year or US$10 a month");
ok(TOOLS.overlays === "full" && TOOLS.mine === "full" && !TOOLS.today && !TOOLS.weather, "toolbar: Today and Weather free, Overlays and My work Full");
ok(TOOLS.rbuild === "full" && TOOLS.osir === "full" && rulesForPage().tools.rbuild === "full" && rulesForPage().tools.osir === "full", "the Report builder (SITREP) and OSIR are Full, and the page is told so");
ok(["dive", "flight", "dzso", "survey", "sea", "lz", "terrain"].every((k) => TOOLS[k] === "full"), "every planning tool is Full (owner 23 Dec 2026)");
ok(rulesForPage().menuHidden.length === 5 && rulesForPage().menuHidden.every((k) => TOOLS[k] === "full") && !["lz", "terrain", "medplan", "evac", "comms"].some((k) => rulesForPage().menuHidden.includes(k)), "five field tools are left out of the menus; landing zones, terrain, Med plan, Evac and Comms stay");
ok(["route", "area", "point", "watch", "3d"].every((k) => TOOLS[k] === "full") && ["medplan", "evac", "comms"].every((k) => TOOLS[k] === "full"), "mapping, watching, Med plan, Evac and Comms planning are Full");
ok(PUSH.free === 0 && PUSH.full > 0, "push alerts are Full only");

/* ---------- the page's copy of the data rules (rulesForPage().data, read by assets/osap-datagate.js) ---------- */
{
  const R = rulesForPage();
  ok(JSON.parse(JSON.stringify(R)).data.every((r) => typeof r[0] === "string" && TIERS.includes(r[1])) && R.dataDefault === "full", "the page gets the data rules as plain strings");
  // the page's own code, run here with a signed-in Free plan kept on the device (a site served from /AXIOM-APSAP/, as Pages does)
  const store = { "osap-auth": "{}", "osap-tier-plan": JSON.stringify({ tier: "free", data: R.data, dataDefault: R.dataDefault }) };
  const ctx = { URL, location: { origin: "https://x.test", pathname: "/AXIOM-APSAP/" }, localStorage: { getItem: (k) => store[k] ?? null, setItem: () => {}, removeItem: () => {} } };
  ctx.window = ctx; ctx.document = { baseURI: "https://x.test/AXIOM-APSAP/", write() {} };
  vm.runInNewContext(fs.readFileSync("assets/osap-datagate.js", "utf8"), ctx);
  const G = ctx.OSAP_DATA, sw = JSON.parse(fs.readFileSync("sw.js", "utf8").match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]);
  const paths = sw.filter((u) => /^(data|source)\//.test(u)).concat(["data/live/news/th.js?t=1", "source/sof/x.json", "data/live/daily/th.js", "assets/osap-news.js"]);
  const bad = paths.filter((u) => G.need(u) !== tierOfPath(u.split("?")[0]));
  ok(paths.length > 100 && !bad.length, "the page reads each of " + paths.length + " data paths as tierOfPath does " + bad.slice(0, 5).join(", "));
  ok(G.plan().tier === "free" && !G.ok("data/live/ucdp.js") && G.ok("data/live/news.js") && G.ok("/AXIOM-APSAP/data/basemap/x.js") && !G.ok("https://x.test/AXIOM-APSAP/data/sof/th.js") && G.ok("https://other.test/data/sof/th.js") && G.ok("assets/logo.png"),
    "Free kept: Full files are left out, Free files, other sites and app files are not");
  store["osap-auth"] = undefined;
  const run = (loc, extra = {}) => { const st = { ...store, ...extra }, c = { ...ctx, location: loc, localStorage: { getItem: (k) => st[k] ?? null, setItem: (k, v) => { st[k] = v; }, removeItem: () => {} }, document: { baseURI: loc.origin + loc.pathname, write() {} } }; c.window = c; vm.runInNewContext(fs.readFileSync("assets/osap-datagate.js", "utf8"), c); return c.OSAP_DATA; };
  const pages = { origin: "https://01shane89-jpg.github.io", protocol: "https:", hostname: "01shane89-jpg.github.io", pathname: "/AXIOM-APSAP/" };
  const site = { origin: "https://osap.example.org", protocol: "https:", hostname: "osap.example.org", pathname: "/" };
  const local = { origin: "http://127.0.0.1:8080", protocol: "http:", hostname: "127.0.0.1", pathname: "/" };
  let D2 = run(pages);
  ok(!D2.plan() && !D2.dark() && D2.ok("data/sof/th.js"), "signed out on GitHub Pages: nothing is left out");
  D2 = run(local);
  ok(!D2.plan() && !D2.dark() && D2.ok("data/sof/th.js"), "signed out on this computer: nothing is left out");
  D2 = run(site);
  ok(D2.dark() && !D2.ok("data/live/news.js") && !D2.ok("data/basemap/x.js") && D2.ok("assets/logo.png") && D2.ok("api/osap-account"), "signed out on the Netlify site: every data file is left out, app files and the account service are not");
  D2 = run(site, { "osap-gated": "0" });
  ok(!D2.dark() && D2.ok("data/live/news.js"), "an address found to have no account service: nothing is left out");
  D2 = run(local, { "osap-gated": "1" });
  ok(D2.dark(), "an address found to have the account service: dark when signed out");
  D2 = run(site, { "osap-auth": "{}" });
  ok(!D2.dark(), "signed in: never dark");
  // the service worker's warm-up leaves out the same files, given the plan the page sends it
  const locked = new Function("TIERS", fs.readFileSync("sw.js", "utf8").match(/function locked\(u, plan\) \{[\s\S]*?\n\}/)[0] + "; return locked;")(TIERS);
  const plan = (tier) => ({ tier, data: R.data, dataDefault: R.dataDefault });
  const wrong = ["free", "full"].flatMap((t) => paths.filter((u) => locked(u.split("?")[0], plan(t)) !== (tierOfPath(u.split("?")[0]) !== null && !allows(t, tierOfPath(u.split("?")[0])))).map((u) => t + ":" + u));
  ok(!wrong.length && !locked("data/sof/th.js", null), "the service worker's warm-up skips exactly what each plan cannot open, and nothing without a plan " + wrong.slice(0, 5).join(", "));
}

/* ---------- sealed for the server's tier key, opened only with it ---------- */
const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const PUB = b64u(await subtle.exportKey("spki", kp.publicKey)), PRIV = b64u(await subtle.exportKey("pkcs8", kp.privateKey));
const other = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const OTHER = b64u(await subtle.exportKey("spki", other.publicKey));
const key = await loadTierKey(PRIV);
const plain = "window.OSAP_TEST=" + JSON.stringify({ a: "ข้อมูล", n: [1, 2, 3] }) + ";\n";
const sealed = await seal(plain, [PUB], "data/infra/th/test.js");
ok(dec(await openForTier(sealed, key)) === plain, "a file sealed for the tier key opens on the server, byte for byte");
ok((await openForTier(await seal(plain, [OTHER], "x"), key)) === null, "a file sealed only for another key (the owner's hidden areas) is not opened");
ok((await openForTier(plain, key)) === null, "a plain file is left as it is");
ok((await loadTierKey("")) === null, "no key set: nothing is opened");

/* ---------- the plan role a payment sets (Stripe's webhook reads the event: tests/stripe.test.mjs) ---------- */
const p1 = { uid: "user-1", tier: "mid", subscription: "sub_1", status: "active", at: "2026-10-17T03:00:00Z" };
const m1 = applyPlan({ roles: ["editor"], provider: "email" }, p1);
ok(m1.roles.join() === "editor,mid" && m1.provider === "email", "the plan role is added and other roles and metadata are kept");
const m2 = applyPlan(m1, { ...p1, tier: "full", at: "2026-10-17T04:00:00Z" });
ok(m2.roles.join() === "editor,full", "an upgrade replaces the plan role (no Mid and Full together)");
ok(applyPlan(m2, { ...p1, tier: "free", at: "2026-10-17T02:00:00Z" }) === null, "an event older than the last one applied is ignored (out-of-order delivery)");
const m3 = applyPlan(m2, { ...p1, tier: "full", at: "2026-10-17T04:00:00Z" });
ok(m3 && m3.roles.join() === "editor,full", "the same event delivered twice gives the same result");

/* ---------- the edge gate, end to end ---------- */
const files = {
  "/AXIOM-APSAP/data/live/news.js": "window.NEWS=1;",
  "/AXIOM-APSAP/data/infra/th/power.js": await seal("window.POWER=1;", [PUB], "data/infra/th/power.js"),
  "/AXIOM-APSAP/data/claims/th.json": '{"claims":[]}',
  "/AXIOM-APSAP/data/layers/us/x.js": await seal("window.US=1;", [OTHER], "data/layers/us/x.js"),
};
const users = { "tok-free": [], "tok-mid": ["mid"], "tok-full": ["full"] };
const srv = http.createServer((q, s) => {
  if (q.url === "/.netlify/identity/user") {
    const t = (q.headers.authorization || "").replace(/^Bearer /, "");
    if (!(t in users)) { s.writeHead(401); s.end("{}"); return; }
    s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify({ id: t, email: t + "@x", app_metadata: { roles: users[t] } })); return;
  }
  const f = files[q.url.split("?")[0]];
  if (f == null) { s.writeHead(404); s.end("nf"); return; }
  s.writeHead(200, { "content-type": "text/javascript" }); s.end(f);
});
await new Promise((r) => srv.listen(0, r));
const BASE = "http://127.0.0.1:" + srv.address().port;
const env = { OSAP_DATA_ORIGIN: BASE + "/AXIOM-APSAP", OSAP_TIER_KEY: PRIV, OSAP_EARLY_ACCESS: "off" }; // early access (tools/owner.mjs) off: these checks are about the paid plans
globalThis.Netlify = { env: { get: (k) => env[k] } };
const gate = (await import("../netlify/edge-functions/osap-data.js")).default;
const ask = (p, tok) => gate(new Request(BASE + p, { headers: tok ? { cookie: "a=b; nf_jwt=" + tok } : {} }));
let r = await ask("/data/live/news.js");
ok(r && r.status === 401, "signed out: even free data is refused with 401 (an account is needed)");
ok(/^\/\* osap-locked/.test(await r.text()), "the refusal runs nothing when loaded as a script");
ok((await ask("/data/live/news.js", "tok-free")) === undefined, "signed in on Free: free data goes on to the plain proxy");
r = await ask("/data/infra/th/power.js");
ok(r.status === 401, "signed out: paid data is refused with 401");
r = await ask("/data/infra/th/power.js", "tok-free");
ok(r.status === 402, "Free plan: paid data is refused");
// Free gets every country's trails (tests/paid_branch.test.mjs reads them off the sealed branch); coverage and ledgers are refused
ok((await ask("/data/live/trail-day.js", "tok-free")) === undefined, "Free plan: the day's one trail goes on to the plain proxy");
ok((await ask("/data/live/breaking.js", "tok-free")) === undefined, "Free plan: the stories breaking now go on to the plain proxy (they lead Today on every plan)");
ok((await ask("/data/live/trail-day.js")).status === 401, "signed out: the day's trail is refused with 401");
for (const p of ["since.js", "threads/us.json", "stories/ww.js", "ledger/us.js"]) ok((await ask("/data/live/" + p, "tok-free")).status === 402, "Free plan: data/live/" + p + " is still refused");
r = await ask("/data/infra/th/power.js", "forged.jwt.token");
ok(r.status === 401, "a token Identity does not accept is treated as signed out");
r = await ask("/data/infra/th/power.js", "tok-mid");
ok(r.status === 200 && (await r.text()) === "window.POWER=1;", "an old Mid account: paid data arrives, opened from its sealed copy");
r = await ask("/data/claims/th.json", "tok-mid");
ok(r.status === 200, "an old Mid account: has all of Full");
r = await ask("/data/claims/th.json", "tok-free");
ok(r.status === 402 && r.headers.get("x-osap-tier-needed") === "full", "Free plan: refused, and told it needs Full");
r = await ask("/data/claims/th.json", "tok-full");
ok(r.status === 200 && (await r.text()) === '{"claims":[]}', "Full plan: Full data arrives (plain file passed through)");
r = await ask("/data/layers/us/x.js", "tok-full");
ok(r.status === 200 && /^\/\*osap-sealed:v1 /.test(await r.text()), "the owner's hidden-area files stay sealed, even for Full");
r = await ask("/data/infra/th/missing.js", "tok-mid");
ok(r.status === 404, "a missing file is a 404, not an error page");
r = await ask("/data/..%2findex.html", "tok-full");
ok(r && r.status === 400, "a path that climbs out of data/ is refused");

/* ---------- the owner's Users list ---------- */
ok(isOwner({ email: "a@x", app_metadata: { roles: ["owner"] } }, ""), "the owner role makes an account the owner");
ok(isOwner({ email: "owner@X", confirmed_at: "2026-10-18T00:00:00Z", app_metadata: {} }, "x@y, owner@x"), "a confirmed email in OSAP_OWNERS is the owner");
ok(!isOwner({ email: "owner@x", app_metadata: {} }, "owner@x"), "an unconfirmed email in OSAP_OWNERS is not (anyone can sign up with any email)");
ok(!isOwner({ email: "b@x", confirmed_at: "x", app_metadata: { roles: ["full"] } }, "owner@x") && !isOwner(null, "owner@x"), "everyone else is not the owner");
ok(planOf({ email: "owner@X", confirmed_at: "2026-10-18T00:00:00Z", app_metadata: { roles: [] } }, "owner@x", tierOfRoles) === "full", "the owner set by OSAP_OWNERS has Full, with no paid role");
{
  const E = (o) => (k) => o[k];
  ok(earlyAccess(E({})) && earlyAccess(E({ OSAP_EARLY_ACCESS: "on" })), "early access: on until OSAP_EARLY_ACCESS=off");
  ok(earlyAccess(E({ PADDLE_ENV: "live" })), "early access: the old PADDLE_ENV switch no longer ends it (Paddle removed)");
  ok(!earlyAccess(E({ OSAP_EARLY_ACCESS: "off" })) && !earlyAccess(E({ OSAP_EARLY_ACCESS: "OFF" })) && !earlyAccess(undefined), "early access: OSAP_EARLY_ACCESS=off (or no environment) turns it off");
  const free = { email: "f@x", app_metadata: { roles: [] } };
  ok(planOf(free, "", tierOfRoles, true) === "full" && planOf(free, "", tierOfRoles, false) === "free" && planOf(free, "", tierOfRoles) === "free", "early access: a Free account has Full only while it is on");
  ok(planOf(null, "", tierOfRoles, true) === "free", "early access: signed out stays Free (the gate still asks for an account)");
  ok(userRow(free, tierOfRoles, "").tier === "free", "early access: the owner's Users list shows each account's own plan");
}
ok(planOf({ email: "a@x", app_metadata: { roles: ["owner"] } }, "", tierOfRoles) === "full" && planOf({ email: "b@x", confirmed_at: "x", app_metadata: { roles: ["mid"] } }, "owner@x", tierOfRoles) === "full" && planOf(null, "owner@x", tierOfRoles) === "free", "everyone else has what their roles give");
ok(userRow({ email: "owner@x", confirmedAt: "x", appMetadata: { roles: [] } }, tierOfRoles, "owner@x").tier === "full" && userRow({ email: "owner@x", confirmedAt: "x", appMetadata: { roles: [] } }, tierOfRoles, "owner@x").owner, "the Users list shows the OSAP_OWNERS owner as owner on Full");
ok(userRow({ email: "t@x", confirmedAt: "x", appMetadata: { roles: [], osap_seat: { team: "T1", until: "2999-01-01T00:00:00Z" } } }, tierOfRoles, "").team === true && userRow({ email: "t@x", confirmedAt: "x", appMetadata: { roles: [], osap_seat: { team: "T1", until: "2000-01-01T00:00:00Z" } } }, tierOfRoles, "").team === false, "the Users list marks an open team seat as Team, and a lapsed one not");
/* ---------- the Terms (tools/terms.mjs): a ticked box, recorded by the server ---------- */
ok(termsAccepted({ app_metadata: {} }) === null && termsAccepted(null) === null, "no record: not agreed");
ok(termsAccepted({ app_metadata: { osap_terms: { version: TERMS_VERSION, at: "2026-12-07T01:00:00Z", via: "prompt" } } }).at === "2026-12-07T01:00:00.000Z", "a record for this version: agreed, with its time");
ok(termsAccepted({ app_metadata: { osap_terms: { version: "2000-01-01", at: "2000-01-01T00:00:00Z" } } }) === null, "a record for older Terms: asked again");
ok(termsAccepted({ user_metadata: { osap_terms: { version: TERMS_VERSION, at: "2026-12-07T01:00:00Z" } } }) === null && !!termsFromSignup({ user_metadata: { osap_terms: { version: TERMS_VERSION, at: "2026-12-07T01:00:00Z" } } }), "a sign-up's tick waits in user_metadata until the server copies it (the page alone cannot agree)");
const rec = termsRecord("signup", Date.parse("2026-12-07T02:00:00Z"), "2026-12-07T01:00:00Z"), fut = termsRecord("signup", Date.parse("2026-12-07T02:00:00Z"), "2030-01-01T00:00:00Z");
ok(rec.version === TERMS_VERSION && rec.at === "2026-12-07T01:00:00.000Z" && rec.recorded === "2026-12-07T02:00:00.000Z" && rec.via === "signup" && fut.at === fut.recorded, "the record keeps when the box was ticked (never in the future) and when the server wrote it");
ok(userRow({ email: "t@x", confirmedAt: "x", appMetadata: { roles: [], osap_terms: rec } }, tierOfRoles, "").terms === rec.at, "the Users list shows when each account agreed");
const row = userRow({ id: "u1", email: "b@x", createdAt: "2026-10-01T00:00:00Z", confirmedAt: "2026-10-01T00:05:00Z", lastSignInAt: "2026-10-18T01:00:00Z",
  appMetadata: { roles: ["mid"], osap_seen: "2026-10-18T02:00:00Z", osap_plan: { sub: "sub_1" } }, userMetadata: { full_name: "B" } }, tierOfRoles);
ok(JSON.stringify(Object.keys(row).sort()) === '["confirmed","email","joined","lastSeen","lastSignIn","owner","team","terms","tier","trial","trialHeld"]' && row.tier === "full" && row.team === false && row.terms === null && row.lastSeen === "2026-10-18T02:00:00Z",
  "a Users row holds only email, times, plan, the team-seat mark, a trial's end, the Terms date and the owner mark (no ids, names or payment details)");
// last sign-in: Identity never saves last_sign_in_at, so OSAP's own osap_signin is used; empty stays null ("not recorded")
ok(lastSignInOf({ appMetadata: { osap_signin: "2026-12-13T04:00:00.000Z" } }) === "2026-12-13T04:00:00.000Z" && lastSignInOf({ app_metadata: {} }) === null && lastSignInOf({}) === null,
  "last sign-in comes from OSAP's own record, and is null when nothing was kept");
ok(lastSignInOf({ lastSignInAt: "2026-12-01T00:00:00Z", appMetadata: { osap_signin: "2026-12-13T04:00:00.000Z" } }) === "2026-12-13T04:00:00.000Z" && lastSignInOf({ last_sign_in_at: "2026-12-14T00:00:00Z", app_metadata: { osap_signin: "2026-12-13T04:00:00.000Z" } }) === "2026-12-14T00:00:00Z" && lastSignInOf({ appMetadata: { osap_signin: "junk" } }) === null,
  "the newer of Identity's time and OSAP's is shown; a value that is not a time is ignored");
ok(userRow({ email: "s@x", appMetadata: { roles: [], osap_signin: "2026-12-13T04:00:00.000Z" } }, tierOfRoles, "").lastSignIn === "2026-12-13T04:00:00.000Z" && userRow({ email: "n@x", appMetadata: { roles: [] } }, tierOfRoles, "").lastSignIn === null,
  "the Users row shows OSAP's recorded sign-in");
const NOW = Date.parse("2026-12-13T04:00:00Z");
ok(JSON.stringify(signInPatch({}, NOW)) === '{"osap_signin":"2026-12-13T04:00:00.000Z"}' && signInPatch({ osap_signin: "2026-12-13T03:59:30.000Z" }, NOW) === null && !!signInPatch({ osap_signin: "2026-12-13T03:58:00.000Z" }, NOW) && !!signInPatch(null, NOW),
  "a reported sign-in writes only the time, at most once a minute");
const list = (await import("../netlify/functions/osap-users.mjs")).default;
const askList = (tok) => list(new Request(BASE + "/api/osap-users", { headers: tok ? { authorization: "Bearer " + tok } : {} }));
ok((await askList()).status === 401 && (await askList("forged")).status === 401, "Users list: signed out or a forged token gets 401");
ok((await askList("tok-full")).status === 403 && (await askList("tok-mid")).status === 403, "Users list: any account but the owner's gets 403, Full included");
srv.close();

/* ---------- beta tester codes (tools/codes.mjs) ---------- */
{
  const C = await import("../tools/codes.mjs"), { memoryStore } = await import("./codes_store.mjs");
  const st = memoryStore(), now = Date.parse("2026-10-18T12:00:00Z");
  const { code, rec } = await C.makeCode(st, { note: "Tester A", until: "2026-12-31" }, { uid: "u1", email: "a@x" }, now);
  ok(/^OSAP-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(code), "a code looks like OSAP-XXXX-XXXX-XXXX, without 0, O, 1 or I: " + code);
  ok(!JSON.stringify([...st.m]).includes(code.slice(5)) && !JSON.stringify([...st.m]).includes(C.normalise(code)), "the store holds only the code's hash, never the code");
  ok(rec.until === "2026-12-31T23:59:59.000Z" && rec.last4 === code.slice(-4), "the end date is the end of that day, Zulu");
  let other = null; try { await C.redeemCode(st, code, { id: "u9", email: "a@x" }, now); } catch (e) { other = e.message; }
  const used = await C.redeemCode(st, code.toLowerCase().replace(/-/g, " "), { id: "u1", email: "a@x" }, now);
  ok(used.usedBy.uid === "u1", "a code works typed in lower case with spaces");
  let again = null; try { await C.redeemCode(st, code, { id: "u2", email: "b@x" }, now); } catch (e) { again = e.message; }
  let fake = null; try { await C.redeemCode(st, "OSAP-AAAA-BBBB-CCCC", { id: "u2" }, now); } catch (e) { fake = e.message; }
  ok(again && again === fake, "a used code and a made-up code get the same answer: " + again);
  ok(other === again, "a code for one account does not work for another account, even one that gives the same email");
  let none = null; try { await C.makeCode(st, { note: "no account" }, null, now); } catch (e) { none = e.message; }
  ok(/Pick the account/.test(none || ""), "a code cannot be made without picking an account");
  const legacy = C.newCode(), lid = await C.codeId(legacy);
  await st.setJSON(lid, { id: lid, note: "before the lock", last4: legacy.slice(-4), made: "2026-10-18T00:00:00.000Z", until: null, usedBy: null, usedAt: null, off: false });
  ok((await C.redeemCode(st, legacy, { id: "u7", email: "f@x" }, now)).usedBy.uid === "u7", "a code made before the lock still works once, for the first account");
  await st.delete(lid);
  const two = await C.makeCode(st, { note: "race" }, { uid: "u3", email: "c@x" }, now);
  const race = await Promise.allSettled([C.redeemCode(st, two.code, { id: "u3" }, now), C.redeemCode(st, two.code, { id: "u3" }, now)]);
  ok(race.filter((r) => r.status === "fulfilled").length === 1, "two people using the same code at once: only one gets it");
  const late = await C.makeCode(st, { until: "2026-10-20" }, { uid: "u5", email: "d@x" }, now);
  let ended = null; try { await C.redeemCode(st, late.code, { id: "u5" }, Date.parse("2026-10-21T00:00:00Z")); } catch (e) { ended = e.message; }
  ok(ended === again, "a code past its end date does not work");
  const off = await C.makeCode(st, {}, { uid: "u6", email: "e@x" }, now); await C.revokeCode(st, off.rec.id);
  let offd = null; try { await C.redeemCode(st, off.code, { id: "u6" }, now); } catch (e) { offd = e.message; }
  ok(offd === again, "a code turned off does not work");
  let past = null; try { C.endOf("2026-10-01", now); } catch (e) { past = e.message; }
  ok(past && C.endOf("", now) === null, "an end date in the past is refused; empty means no end");
  ok(C.betaActive({ osap_beta: { id: "x", until: "2026-12-31T23:59:59Z" } }, now) && !C.betaActive({ osap_beta: { id: "x", until: "2026-10-01T00:00:00Z" } }, now) && !C.betaActive({ osap_beta: null }, now), "a beta grant is on until its end date");
  ok(planOf({ email: "t@x", app_metadata: { roles: [], osap_beta: { id: "x", until: null } } }, "", tierOfRoles) === "full", "a beta tester has Full");
  const rows = (await C.listCodes(st)).map((r) => C.codeRow(r, now));
  ok(rows.length === 4 && rows.every((r) => !("code" in r) && r.last4.length === 4) && rows.some((r) => r.state === "off") && rows.some((r) => r.usedBy === "a@x"), "the owner's list: note, last four, state, who used it; never the code");
}

/* ---------- the page wiring ---------- */
const html = fs.readFileSync("index.html", "utf8"), sw = fs.readFileSync("sw.js", "utf8");
ok(html.includes('<script src="assets/osap-tier.js"></script>'), "index.html loads assets/osap-tier.js");
ok(sw.includes('"assets/osap-tier.js"'), "sw.js keeps assets/osap-tier.js for offline use");
ok(/\(api\|\\\.netlify\)/.test(sw), "sw.js never caches the sign-in and plan answers");
const tierJs = fs.readFileSync("assets/osap-tier.js", "utf8");
ok(tierJs.includes('var MOVE_TO = "https://axiom-osap.netlify.app/";') && html.includes('location.replace("https://axiom-osap.netlify.app/"+(location.search?location.search+"&":"?")+"from=pages"+location.hash)'),
  "the GitHub Pages copy sends people to the Netlify site to sign in (index.html and osap-tier.js)");
ok(html.includes("if(/\\.github\\.io$/.test(location.hostname)&&!(window.OSAP_CARRY&&window.OSAP_CARRY.handled))"), "only the github.io address is moved, never the Netlify site itself, and only when the hand-off of saved work (assets/osap-carry.js) did not take over");
ok(tierJs.includes('+ "from=pages" +'), "osap-tier.js marks the move too, so the Netlify site can say to add the home-screen icon again");
ok(/const FRESH = \[[^\]]*osap-tier\\\.js/.test(sw), "sw.js asks the network first for the sign-in code, so an email link never runs an old copy");

ok(/markSignIn\(\); return syncLink\(pw, a\)\.then\(function \(\) \{ return signedIn\("Signed in\."\)/.test(tierJs) && /var a0 = keep\(u\); markSignIn\(\)/.test(tierJs) && /if \(!keep\(t\)\) throw new Error\("no token"\);\s*markSignIn\(\);/.test(tierJs),
  "osap-tier.js marks a sign-in after a password, a new account and an email link");
ok(!/grant_type: "refresh_token"[^\n]*markSignIn/.test(tierJs) && (tierJs.match(/markSignIn\(\)/g) || []).length === 4,
  "a token renewal never marks a sign-in (one definition, three callers)");
ok(/function fmtSignIn\(t\) \{ return t \? fmt\(t\) : "not recorded"; \}/.test(tierJs) && /fmtSignIn\(r\.lastSignIn\)/.test(tierJs) && /fmtSignIn\(a\.lastSignIn\)/.test(tierJs),
  "Users and support lookup say \"not recorded\", not \"never\", for a sign-in OSAP has no record of");
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
