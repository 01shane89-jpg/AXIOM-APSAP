// Owner-only features (tools/locked.mjs, docs/LOCKED_FEATURES.md, netlify/edge-functions/osap-locked.js, osap-data.js,
// tools/seal_owner.mjs). Run from the repo root: node tests/locked.test.mjs (needs `npm ci --prefix netlify` for osap-data.js).
// The edge functions run here in Node against stand-ins for Netlify Identity and GitHub, with a key made for the test.
// Negative cases first: signed out, a paying account, early access, a forged role in the token, a path outside the list.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { LOCKED, LOCKED_ASSETS, GRANTABLE, GRANT_GROUPS, allIds, NOT_IN_ALL, grantedAll, dataFeatureOf, grantIds, lockedLive, lockedData, lockedAsset, featureOf, grantsOf } from "../tools/locked.mjs";
import { isOwner as isOwnerFn } from "../tools/owner.mjs";
import { seal, b64u, isSealed } from "../tools/seal_lib.mjs";
import { sealFiles, openFiles, loadOwnerPriv, OWNER_PUB } from "../tools/seal_owner.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const { subtle } = globalThis.crypto;
const read = (p) => fs.readFileSync(p, "utf8");

/* ---------- the list and its copies agree ---------- */
const edgeSrc = read("netlify/edge-functions/osap-locked.js");
const edgePaths = JSON.parse(/path:\s*(\[[\s\S]*?\])/.exec(edgeSrc)[1].replace(/\s+/g, " "));
ok(edgePaths.includes("/locked/*"), "the edge function answers /locked/*");
ok(JSON.stringify(edgePaths.filter((p) => p !== "/locked/*").sort()) === JSON.stringify(LOCKED_ASSETS.map((a) => "/" + a).sort()), "the edge function's path list is exactly the locked app files");
const sw = read("sw.js");
const ownerOnlySrc = /const OWNER_ONLY = (\[.*\]);/.exec(sw)[1];
const OWNER_ONLY = eval(ownerOnlySrc);
ok(LOCKED_ASSETS.every((a) => OWNER_ONLY.some((r) => r.test("/" + a))), "the service worker never saves a locked app file");
ok(OWNER_ONLY.some((r) => r.test("/locked/live-rfi/rfi.json")) && OWNER_ONLY.some((r) => r.test("/data/live/gnss/latest.json")), "nor locked data");
ok(!OWNER_ONLY.some((r) => r.test("/assets/osap-traffic.js") || r.test("/data/live/news.js") || r.test("/assets/osap-sat.js")), "public files are still saved for offline use");
const pre = sw.slice(sw.indexOf("const PRECACHE = ["), sw.indexOf("];", sw.indexOf("const PRECACHE = [")));
ok(LOCKED_ASSETS.every((a) => !pre.includes('"' + a + '"')), "no locked app file is precached (a 404 there would break install for everyone else)");
const doc = read("docs/LOCKED_FEATURES.md");
ok(LOCKED_ASSETS.every((a) => doc.includes(path.basename(a))), "docs/LOCKED_FEATURES.md names every locked app file");
ok(LOCKED.every((f) => Object.entries(f.live || {}).every(([b]) => doc.includes(b))), "and every locked live branch");
ok(LOCKED.every((f) => (f.jobs || []).every((j) => fs.existsSync(j) && read(j).includes("seal_owner.mjs") && read(j).includes("secrets.OSAP_OWNER_KEY"))), "every locked job seals its output and opens its earlier state with the owner key");
// the page writes locked app files in (index.html OSAP_LOCKED_TAG), never as plain tags the browser's look-ahead asks for signed out
const idx = read("index.html");
ok(LOCKED_ASSETS.every((a) => !idx.includes('<script src="' + a.replace(/^\//, "") + '"></script>')), "index.html has no plain script tag for a locked app file (OSAP_LOCKED_TAG writes them)");
// once one is sent, all the later ones are asked for together (LOCKED_AHEAD); a tag missing from that list would hold the page up again
const tags = [...idx.matchAll(/<script>OSAP_LOCKED_TAG\("([^"]+)"\)<\/script>/g)].map((m) => m[1]);
const ahead = ((/LOCKED_AHEAD = "([^"]+)"\.split/.exec(idx) || [])[1] || "").split(" ").map((n) => `assets/osap-${n}.js`);
ok(tags.length > 0 && tags.join() === ahead.join(), "index.html LOCKED_AHEAD lists every OSAP_LOCKED_TAG file, in page order");
// nothing public asks GitHub for a locked file directly
const scan = ["index.html", ...fs.readdirSync("assets").filter((f) => f.endsWith(".js")).map((f) => "assets/" + f)];
const direct = [];
for (const f of scan) for (const L of LOCKED) for (const [b, files] of Object.entries(L.live || {})) for (const x of files) if (read(f).includes("AXIOM-APSAP/" + b + "/" + x)) direct.push(f + " -> " + b + "/" + x);
ok(direct.length === 0, "no page code reads a locked file from raw.githubusercontent.com" + (direct.length ? ": " + direct.join(", ") : ""));
ok(!/LIVE \+ "live-ais\/darkships\.json"/.test(read("tools/refresh_sensors.mjs")) && /delete p0\.g; delete p0\.a;/.test(read("tools/refresh_sensors.mjs")), "the public Sensor picture no longer pairs GPS interference or ships gone quiet");
ok(/delete r\.pat;/.test(read("tools/refresh_drones.mjs")) && /PATS\[r\.hex\] = pat/.test(read("tools/refresh_drones.mjs")) && !/r\.pat = pat/.test(read("tools/refresh_drones.mjs")), "the orbit finder's results stay out of the public drones.json");
ok(!read("tools/refresh_dense.mjs").includes('feed("gnss-own"'), "the open-data layer no longer carries OSAP's own GPS interference map");
ok(/^[A-Za-z0-9_-]{100,}$/.test(OWNER_PUB), "tools/owner-key.json holds a public key");

ok(lockedLive("live-rfi", "rfi.json") && lockedLive("live-ais", "darkships.json") && lockedLive("live-air", "dark.json") && lockedLive("live-air", "dark-history.json"), "locked live files are known");
ok(!lockedLive("live-air", "index.json") && !lockedLive("live-air", "a/123.json") && !lockedLive("main", "rfi.json") && !lockedLive("live-rfi", "../x"), "public live files and other paths are not");
ok(lockedData("data/live/gnss/latest.json") && lockedData("/data/live/gnss/2026-12-01.json") && !lockedData("data/live/news.js"), "locked data paths");
ok(lockedAsset("/assets/osap-rfi.js") && lockedAsset("assets/osap-gnss.js?v=1") && !lockedAsset("assets/osap-traffic.js"), "locked app files");

/* ---------- a key for the test (never the real one) ---------- */
const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const PUB = b64u(await subtle.exportKey("spki", kp.publicKey)), PRIV = b64u(await subtle.exportKey("pkcs8", kp.privateKey));
const other = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const OTHER_PRIV = b64u(await subtle.exportKey("pkcs8", other.privateKey));

/* ---------- tools/seal_owner.mjs ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "locked-"));
fs.writeFileSync(path.join(tmp, "a.json"), '{"x":1}');
fs.writeFileSync(path.join(tmp, "b.gz"), Buffer.from([31, 139, 8, 0, 1, 2, 3]));
await sealFiles([path.join(tmp, "a.json"), path.join(tmp, "b.gz")], PUB, { prev: null });
ok(isSealed(read(path.join(tmp, "a.json"))) && !read(path.join(tmp, "a.json")).includes('"x":1'), "sealing leaves no plain content");
ok((await openFiles([path.join(tmp, "a.json")], await loadOwnerPriv(OTHER_PRIV), { pub: PUB })).kept === 1, "a different key cannot open it");
const r1 = await openFiles([path.join(tmp, "a.json"), path.join(tmp, "b.gz")], await loadOwnerPriv(PRIV), { pub: PUB });
ok(r1.opened === 2 && read(path.join(tmp, "a.json")) === '{"x":1}' && fs.readFileSync(path.join(tmp, "b.gz"))[1] === 139, "the owner key opens text and binary files exactly");
await sealFiles([path.join(tmp, "a.json")], PUB, { prev: null });
const r2 = await openFiles([path.join(tmp, "a.json")], null, { drop: true });
ok(r2.dropped === 1 && !fs.existsSync(path.join(tmp, "a.json")), "without the key, --drop deletes ciphertext so a job starts afresh instead of misreading it");
fs.writeFileSync(path.join(tmp, "c.json"), '{"y":2}');
const sealedC = await seal('{"y":2}', [PUB], "c.json");
await sealFiles([path.join(tmp, "c.json")], PUB, { prev: () => sealedC });
ok(read(path.join(tmp, "c.json")) === sealedC, "an unchanged file keeps its earlier sealed copy (no new commit every run)");
let cli = "";
try { execFileSync("node", ["tools/seal_owner.mjs", "--check", path.join(tmp, "b.gz")], { stdio: "pipe" }); } catch (e) { cli = "failed"; }
fs.writeFileSync(path.join(tmp, "plain.json"), "{}");
try { execFileSync("node", ["tools/seal_owner.mjs", "--check", path.join(tmp, "plain.json")], { stdio: "pipe" }); cli += "|passed"; } catch (e) { cli += "|failed"; }
ok(cli === "failed|failed", "--check fails on a plain file (b.gz was opened above, plain.json never sealed)");

/* ---------- the edge functions ---------- */
const USERS = {
  owner: { email: "owner@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } },
  byemail: { email: "listed@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: [] } },
  unconfirmed: { email: "listed2@example.com", app_metadata: { roles: [] } },
  full: { email: "paid@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["full"] } },
  granted: { id: "acct-g", email: "Granted@Example.com", confirmed_at: "2026-01-01", app_metadata: { roles: [] } },
  byrole: { id: "acct-r", email: "role@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["locked:airdark", "locked:gnss", "locked:*"] } },
  grantunconfirmed: { id: "acct-u", email: "pending@example.com", app_metadata: { roles: [] } },
  all: { id: "acct-a", email: "assistant@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["locked:all"] } },
  allrolefull: { id: "acct-af", email: "x@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["full", "locked:al"] } },
};
const env = { OSAP_OWNER_KEY: PRIV, OSAP_OWNERS: "listed@example.com, listed2@example.com",
  OSAP_LOCKED_GRANTS: "granted@example.com: rfi radarcov airdark gnss darkships; pending@example.com: rfi" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const RFI = '{"schema":"osap-rfi/1","sites":[{"la":1,"lo":2}]}';
const sealedRfi = await seal(RFI, [PUB], "rfi.json");
const GNSS = '{"schema":"osap-gnss/1","cells":[]}';
const sealedGnss = await seal(GNSS, [PUB], "latest.json");
const DARK = '{"schema":"osap-airdark/1","dark":[]}';
const sealedDark = await seal(DARK, [PUB], "dark.json");
const upstream = [];
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes("/.netlify/identity/user")) {
    const tok = String((o.headers || {}).authorization || "").replace(/^Bearer /, "");
    return USERS[tok] ? new Response(JSON.stringify(USERS[tok])) : new Response("no", { status: 401 });
  }
  upstream.push(u);
  if (u.endsWith("/live-rfi/rfi.json")) return new Response(sealedRfi);
  if (u.endsWith("/live-air/dark.json") || u.endsWith("/live-air/dark-history.json")) return new Response(sealedDark);
  if (u.endsWith("/live-air/gnss-state.json") || u.endsWith("/live-ais/darkships.json")) return new Response(sealedRfi);
  if (u.endsWith("/data/live/gnss/latest.json") || u.endsWith("/data/cnpresence/th.json")) return new Response(sealedGnss);
  return new Response("nf", { status: 404 });
};
const LOCK = (await import("../netlify/edge-functions/osap-locked.js")).default;
const dataGateP = import("../netlify/edge-functions/osap-data.js").then((m) => m.default);
dataGateP.catch(() => {});
const req = (p, tok) => new Request("https://osap.example" + p, { headers: tok ? { cookie: "nf_jwt=" + tok } : {} });
let nextCalls = 0;
const ctx = { next: async () => { nextCalls++; return new Response("/* the rfi layer */", { headers: { "content-type": "text/javascript" } }); } };

for (const [who, tok] of [["signed out", null], ["a Full paying account", "full"], ["an unconfirmed email in OSAP_OWNERS", "unconfirmed"], ["a made-up token", "forged"]]) {
  upstream.length = 0; nextCalls = 0;
  const a = await LOCK(req("/locked/live-rfi/rfi.json", tok), ctx), b = await LOCK(req("/assets/osap-rfi.js", tok), ctx);
  ok(a.status === 404 && b.status === 404 && upstream.length === 0 && nextCalls === 0, who + ": 404 for locked data and the locked app file, and nothing is fetched");
}
env.OSAP_EARLY_ACCESS = "on";
ok((await LOCK(req("/locked/live-rfi/rfi.json", "full"), ctx)).status === 404, "early access (Full for everyone) does not open owner-only files");
const own = await LOCK(req("/locked/live-rfi/rfi.json", "owner"), ctx);
ok(own.status === 200 && (await own.text()) === RFI && /no-store/.test(own.headers.get("cache-control")), "the owner gets the file opened, never cached");
const own2 = await LOCK(req("/locked/live-rfi/rfi.json", "byemail"), ctx);
ok(own2.status === 200, "a confirmed email listed in OSAP_OWNERS is the owner too");
const bearer = await LOCK(new Request("https://osap.example/locked/live-rfi/rfi.json", { headers: { authorization: "Bearer owner" } }), ctx);
ok(bearer.status === 200, "a Bearer token works as well as the cookie");
upstream.length = 0;
ok((await LOCK(req("/locked/live-air/index.json", "owner"), ctx)).status === 404 && (await LOCK(req("/locked/main/tools/owner.mjs", "owner"), ctx)).status === 404 && upstream.length === 0, "even for the owner, /locked/ fetches only files on the list (no open relay)");
ok((await LOCK(req("/locked/live-rfi/..%2F..%2Fx", "owner"), ctx)).status === 404, "a path with .. is refused");
nextCalls = 0;
const asset = await LOCK(req("/assets/osap-rfi.js", "owner"), ctx);
ok(asset.status === 200 && nextCalls === 1 && (await asset.text()) === "/* the rfi layer */", "the owner gets the locked app file");
const sealedJs = await seal("/* sealed layer */", [PUB], "osap-rfi.js");
const asset2 = await LOCK(req("/assets/osap-rfi.js", "owner"), { next: async () => new Response(sealedJs) });
ok((await asset2.text()) === "/* sealed layer */", "a sealed app file is opened for the owner");

/* ---------- named access (owner 2026-12-03: radar tools + aircraft gone quiet for two named accounts) ---------- */
ok(JSON.stringify([...GRANTABLE].sort()) === JSON.stringify(["airdark", "hub", "radarcov", "rfi", "satplanes", "ugf"]), "only the radar and GEOINT groups and aircraft gone quiet can be granted by name (" + GRANTABLE + ")");
ok(LOCKED.every((f) => Array.isArray(f.groups)), "every locked feature states its groups, so a new radar or GEOINT feature joins its group's grants on purpose");
ok(JSON.stringify(grantIds("radar")) === JSON.stringify(["rfi", "radarcov", "hub"]) && JSON.stringify(grantIds("geoint")) === JSON.stringify(["radarcov", "hub", "satplanes", "ugf"]), "radar = emitters + coverage + the hub; geoint = coverage + the hub + Sentinel-2 planes + North Korea UGFs");
ok(grantIds("sigint").length === 0 && grantIds("gnss").length === 0 && grantIds("*").length === 0 && grantIds("orbits").length === 0, "other groups and owner-only features cannot be granted by name");
const logs = [], log0 = console.log;
const quiet = async (f) => { console.log = (x) => logs.push(String(x)); try { return await f(); } finally { console.log = log0; } };
upstream.length = 0; logs.length = 0;
const g1 = await quiet(() => LOCK(req("/locked/live-rfi/rfi.json", "granted"), ctx));
ok(g1.status === 200 && (await g1.text()) === RFI && /no-store/.test(g1.headers.get("cache-control")), "a granted account (email in OSAP_LOCKED_GRANTS, any case) gets the radar emitters, opened and never cached");
const g2 = await quiet(() => LOCK(req("/locked/live-air/dark.json", "granted"), ctx));
ok(g2.status === 200 && (await g2.text()) === DARK, "and the aircraft gone quiet data");
nextCalls = 0;
const g3 = await quiet(() => LOCK(req("/assets/osap-radarcov.js", "granted"), ctx));
ok(g3.status === 200 && nextCalls === 1, "and the radar coverage app file");
ok(logs.length === 3 && logs.every((l) => /"event":"locked.granted_open"/.test(l) && /"account":"acct-g"/.test(l) && !/example\.com/i.test(l) && !/sites/.test(l)), "each granted open is logged with the account id and feature, never the email or the content");
upstream.length = 0; nextCalls = 0;
const deny = [];
for (const p of ["/locked/live-air/gnss-state.json", "/locked/live-ais/darkships.json", "/assets/osap-gnss.js", "/assets/osap-darkships.js", "/assets/osap-satplanes.js", "/locked/live-drones/orbits.json", "/locked/live-quiet/quiet.json"])
  deny.push((await quiet(() => LOCK(req(p, "granted"), ctx))).status);
ok(deny.every((x) => x === 404) && upstream.length === 0 && nextCalls === 0, "a granted account still gets 404 for every feature it was not granted, even ones written into the variable (gnss, darkships), and nothing is fetched");
let gd = "skip";
try { gd = await (await dataGateP)(req("/data/live/gnss/latest.json", "granted"), {}); } catch (e) { /* osap-data.js needs npm ci --prefix netlify */ }
if (gd !== "skip") ok(gd && gd.status === 404, "nor the GPS interference data");
// the seven-day export (dark-history.json) is the owner's only, even for an account granted aircraft gone quiet by name or role
upstream.length = 0;
const hx = [await quiet(() => LOCK(req("/locked/live-air/dark-history.json", "granted"), ctx)), await quiet(() => LOCK(req("/locked/live-air/dark-history.json", "byrole"), ctx)), await quiet(() => LOCK(req("/locked/live-air/dark-history.json", "full"), ctx))];
ok(hx.every((r) => r.status === 404) && upstream.length === 0, "the deep-dive export is refused (404) to a granted account, a locked:airdark role and a paying account, and nothing is fetched");
const ho = await LOCK(req("/locked/live-air/dark-history.json", "owner"), ctx);
ok(ho.status === 200 && (await ho.text()) === DARK && /no-store/.test(ho.headers.get("cache-control")), "the owner gets the export, opened and never cached");
ok(featureOf("locked/live-air/dark-history.json") === "airdark-export" && !GRANTABLE.includes("airdark-export"), "the export is its own feature and cannot be granted by name");
const r1g = await quiet(() => LOCK(req("/locked/live-air/dark.json", "byrole"), ctx));
const r2g = await quiet(() => LOCK(req("/locked/live-rfi/rfi.json", "byrole"), ctx));
const r3g = await quiet(() => LOCK(req("/assets/osap-gnss.js", "byrole"), ctx));
ok(r1g.status === 200 && r2g.status === 404 && r3g.status === 404, "an Identity role locked:airdark grants that feature only; locked:gnss and locked:* grant nothing");
ok((await quiet(() => LOCK(req("/locked/live-rfi/rfi.json", "grantunconfirmed"), ctx))).status === 404, "an unconfirmed email in OSAP_LOCKED_GRANTS gets nothing");
ok((await quiet(() => LOCK(req("/locked/live-rfi/rfi.json", "full"), ctx))).status === 404, "an account not named gets nothing, whatever its plan");
const gl = grantsOf(USERS.granted, env.OSAP_LOCKED_GRANTS);
ok(!isOwnerFn(USERS.granted, env.OSAP_OWNERS) && gl.size === 3, "named access never makes the account the owner");
ok(grantsOf(USERS.granted, "").size === 0 && grantsOf(null, env.OSAP_LOCKED_GRANTS).size === 0, "removing the line (or signing out) ends the access");
const gg = grantsOf({ email: "c@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: [] } }, "c@example.com: radar geoint airdark gnss quiet");
ok(JSON.stringify([...gg].sort()) === JSON.stringify(["airdark", "hub", "radarcov", "rfi", "satplanes", "ugf"]), "a grant of 'radar geoint airdark' covers every radar and GEOINT feature and aircraft gone quiet, never gnss or quiet");
ok(grantsOf({ email: "r@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["locked:geoint"] } }, "").has("satplanes"), "the Identity role locked:geoint works the same way");
LOCKED.push({ id: "radar-future", groups: ["radar"], assets: [], live: {} });
const ga = grantsOf(USERS.all, ""), ALL = allIds();
ok(ALL.every((id) => ga.has(id)) && ga.size === ALL.length && ALL.length === LOCKED.length - NOT_IN_ALL.length && ga.has("radar-future"), "locked:all grants every locked feature, one added later included (" + ALL.length + ")");
ok(!ga.has("ownerfree") && NOT_IN_ALL.includes("ownerfree"), "locked:all never opens the owner's free sources (licence: the owner's own unsold account only)");
ok(grantsOf({ email: "z@example.com", confirmed_at: "2026-01-01" }, "z@example.com: all").size === ALL.length, "\"all\" in OSAP_LOCKED_GRANTS works the same way");
ok(grantsOf(USERS.allrolefull, "").size === 0 && grantsOf(USERS.full, "").size === 0, "a misspelt role or a paid plan grants nothing");
ok(!isOwnerFn(USERS.all, env.OSAP_OWNERS), "locked:all never makes the account the owner");
ok(grantedAll(USERS.all, "") && grantedAll({ email: "Z@example.com", confirmed_at: "2026-01-01" }, "z@example.com: radar all") && !grantedAll(USERS.granted, env.OSAP_LOCKED_GRANTS)
  && !grantedAll({ email: "z@example.com" }, "z@example.com: all") && !grantedAll(USERS.allrolefull, ""), "grantedAll: role or line, confirmed email only, never a group grant");
ok(dataFeatureOf("/data/cnpresence/th.json") === "presence" && dataFeatureOf("data/live/news.js") === null, "data paths map to their locked feature");
const fut = grantIds("radar").includes("radar-future") && grantsOf({ email: "c@example.com", confirmed_at: "2026-01-01" }, "c@example.com: radar").has("radar-future");
LOCKED.pop();
ok(fut, "a radar feature added later is covered by an existing 'radar' grant without touching the grant");
ok(featureOf("/assets/osap-rfi.js") === "rfi" && featureOf("locked/live-air/dark.json") === "airdark" && featureOf("locked/live-air/gnss-state.json") === "gnss" && featureOf("locked/live-air/index.json") === null, "each locked file belongs to exactly its own feature (live-air holds both a granted and an owner-only file)");
env.OSAP_OWNER_KEY = OTHER_PRIV;
const LOCK2 = (await import("../netlify/edge-functions/osap-locked.js?k=2")).default;
const wrong = await LOCK2(req("/locked/live-rfi/rfi.json", "owner"), ctx);
ok(wrong.status === 500 && !(await wrong.text()).includes("sites"), "with the wrong server key nothing is sent, not even ciphertext");
env.OSAP_OWNER_KEY = PRIV;

let dataGate = null;
try { dataGate = await dataGateP; } catch (e) { console.log("SKIP osap-data.js (run npm ci --prefix netlify): " + e.message); }
if (dataGate) {
  for (const [who, tok] of [["signed out", null], ["a Full paying account during early access", "full"]]) {
    upstream.length = 0;
    const r = await dataGate(req("/data/live/gnss/latest.json", tok), {});
    ok(r && r.status === 404 && upstream.length === 0, who + ": the GPS interference data is 404 and not fetched");
  }
  // the Chinese, Russian and Iranian presence data (owner 20 Dec 2026): owner only, also for a paying Full account and a named grant
  for (const [who, tok] of [["signed out", null], ["a Full paying account", "full"], ["an account with a named radar and GEOINT grant", "granted"]]) {
    upstream.length = 0;
    const r = await dataGate(req("/data/cnpresence/th.json", tok), {});
    ok(r && r.status === 404 && upstream.length === 0, who + ": the presence data is 404 and not fetched");
  }
  const pr = await dataGate(req("/data/cnpresence/th.json", "owner"), {});
  ok(pr && pr.status === 200 && (await pr.text()) === GNSS, "the owner gets the presence data opened");
  ok(lockedData("data/cnpresence/hand/ph.json"), "the hand-researched presence list is locked data");
  ok(isSealed(fs.readFileSync("tools/presence-sites.json", "utf8").slice(0, 32)), "the hand-checked military and dual-use sites list (job input) is sealed for the owner key");
  const terr = fs.readdirSync("data/terrain").filter((f) => f.endsWith(".js") && /"presence(_note)?"\s*:/.test(fs.readFileSync(path.join("data/terrain", f), "utf8")));
  ok(!terr.length, "no public terrain file carries a presence list: " + terr.join(", "));
  ok(lockedData("data/rupresence/vn.json") && lockedData("data/irpresence/index.json") && OWNER_ONLY.some((r) => r.test("/data/cnpresence/th.json")), "every presence folder is locked data the service worker never caches");
  const g = await dataGate(req("/data/live/gnss/latest.json", "owner"), {});
  ok(g && g.status === 200 && (await g.text()) === GNSS, "the owner gets the GPS interference data opened");
  // "all" (owner 2026-12-22, the owner's assistant account): every locked data set, still not the owner
  upstream.length = 0;
  const ap = await dataGate(req("/data/cnpresence/th.json", "all"), {});
  ok(ap && ap.status === 200 && (await ap.text()) === GNSS && /no-store/.test(ap.headers.get("cache-control")), "an account with locked:all gets the presence data opened, never cached");
  const ag = await dataGate(req("/data/live/gnss/latest.json", "all"), {});
  ok(ag && ag.status === 200 && (await ag.text()) === GNSS, "an account with locked:all gets the GPS interference data opened");
  for (const [who, tok] of [["a Full paying account", "full"], ["a radar and aircraft grant", "granted"], ["a misspelt role (locked:al)", "allrolefull"]]) {
    upstream.length = 0;
    const r = await dataGate(req("/data/cnpresence/th.json", tok), {});
    ok(r && r.status === 404 && upstream.length === 0, who + ": presence data still 404 and not fetched");
  }
  const pub = await dataGate(req("/data/live/news.js", "full"), {});
  ok(pub === undefined, "public data still goes straight to the proxy for a signed-in account");
}
delete env.OSAP_EARLY_ACCESS;
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
