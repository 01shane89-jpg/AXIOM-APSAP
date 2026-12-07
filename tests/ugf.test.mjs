// North Korea UGFs as published (tools/ugf_lib.mjs, tools/build_ugf.mjs, assets/osap-ugf.js, locked feature "ugf").
// Run from the repo root: node tests/ugf.test.mjs. Negative cases first: who must NOT get the files, and what the list must
// refuse (points outside North Korea, OSAP's own finds passed off as sourced, unknown publishers, estimative labels).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { validate, toAsset, PREC, inNorthKorea } from "../tools/ugf_lib.mjs";
import { LOCKED, featureOf, grantsOf, grantIds } from "../tools/locked.mjs";
import { seal, b64u, isSealed } from "../tools/seal_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const read = (p) => fs.readFileSync(p, "utf8");

/* ---------- a synthetic list (never the real one, which is not in this repository) ---------- */
const FIX = () => ({
  schema: "osap-ugf/1", built: "2026-12-06T00:00Z", title: "test", note: "Source claims.",
  sources: {
    "csis-a": { org: "CSIS Beyond Parallel", title: "A", url: "https://beyondparallel.csis.org/a/", date: "2024-01-02", authors: [] },
    "38n-b": { org: "38 North (Stimson Center)", title: "B", url: "https://www.38north.org/2020/03/b/", date: "2020-03", authors: [] },
    wikidata: { org: "Wikidata (CC0)", title: "W", url: "https://www.wikidata.org/", date: "2026-12-06", authors: [] },
  },
  sites: [
    { id: "s1", name: "Site one", kind: "Base (source label)", claims: [{ src: "csis-a", text: "two entrances" }], diffs: [],
      places: [{ la: 40.1, lo: 126.1, label: "Entrance", prec: "entrance", src: ["csis-a"], how: "Coordinate printed in the source." }] },
    { id: "s2", name: "Site two", kind: "x", claims: [{ src: "38n-b", text: "a tunnel" }],
      places: [{ la: 39.8, lo: 125.75, label: "Area", prec: "area", r_m: 3000, src: ["wikidata", "38n-b"], how: "No coordinate; OSAP placed the ring on Wikidata." }] },
  ],
  unplaced: [{ name: "U", src: ["38n-b"], note: "no coordinate" }],
});
ok(validate(FIX()).length === 0, "a well-formed list passes (" + validate(FIX()).join("; ") + ")");
const bad = (f, why) => { const d = FIX(); f(d); const e = validate(d); ok(e.length > 0, "refused: " + why + (e.length ? " (" + e[0] + ")" : "")); };
bad((d) => { d.sites[0].places[0].la = 38.0521; d.sites[0].places[0].lo = 127.1489; }, "a point in South Korea (52S CH 375 132, Pocheon)");
bad((d) => { d.sites[0].places[0].la = 39.5; d.sites[0].places[0].lo = 131; }, "a point at sea off North Korea");
bad((d) => { d.sites[0].places[0].la = 40.12; d.sites[0].places[0].lo = 124.38; }, "a point across the Yalu in China (Dandong)");
bad((d) => { d.sites[0].places[0].la = 13.7; d.sites[0].places[0].lo = 100.5; }, "a point in Thailand");
bad((d) => { d.sites[0].places[0].src = ["wikidata"]; }, "a non-area point with only a gazetteer behind it (that would be OSAP's own find)");
bad((d) => { delete d.sites[1].places[0].r_m; }, "an area point without a radius");
bad((d) => { d.sites[1].places[0].how = "No coordinate; ring on Wikidata."; }, "an area point that does not say OSAP placed it");
bad((d) => { d.sites[0].places[0].src = ["nobody"]; }, "a point citing an unknown source");
bad((d) => { d.sources["blog"] = { org: "Some blog", title: "x", url: "https://example.com/x", date: "2025-01-01" }; }, "a publisher that is not CSIS, 38 North or Wikidata");
bad((d) => { d.sources["csis-a"].url = "http://beyondparallel.csis.org/a/"; }, "a plain-http link");
bad((d) => { d.sources["csis-a"].date = "last year"; }, "a source without a date");
bad((d) => { d.sites[0].places[0].how = ""; }, "a point that does not say how it was placed");
bad((d) => { d.sites[0].places[0].prec = "exact"; }, "an unknown precision");
bad((d) => { d.sites[0].claims = []; }, "a site with no claim");
bad((d) => { d.sites[0].kind = "Missile base, likely active"; }, "an estimative word in OSAP's own label");
bad((d) => { d.sites[1].id = "s1"; }, "two sites with one id");
bad((d) => { d.schema = "osap-ugf/2"; }, "another schema");
ok(inNorthKorea(39.0392, 125.7625) && inNorthKorea(37.97, 126.55) && !inNorthKorea(37.5665, 126.978), "the outline check: Pyongyang and Kaesong in, Seoul out");
ok(PREC.includes("area") && PREC.includes("entrance"), "precision kinds");
ok(/^\/\* sealed[^\n]*\*\/\nwindow\.OSAP_UGF_DATA = \{/.test(toAsset(FIX())), "the app file sets window.OSAP_UGF_DATA");

/* ---------- nothing readable in the public repository ---------- */
const DATA = "assets/osap-ugf-data.js", LAYER = "assets/osap-ugf.js";
ok(fs.existsSync(DATA) && isSealed(fs.readFileSync(DATA).subarray(0, 32).toString("latin1")), "the committed data file is sealed");
const raw = read(DATA);
ok(!/Sakkanmol|Hoejung|beyondparallel|38north|\b4\d\.\d{4,}/.test(raw), "and no site name, link or coordinate appears in it");
let chk = "";
try { execFileSync("node", ["tools/seal_owner.mjs", "--check", DATA], { stdio: "pipe" }); chk = "ok"; } catch (e) { chk = "plain"; }
ok(chk === "ok", "seal_owner --check passes on it");
const layer = read(LAYER);
ok(!/\b(3[7-9]|4[0-3])\.\d{3,}\s*,\s*12[4-9]\.\d{3,}/.test(layer) && !/Sakkanmol|Hoejung|Sinpung|Yongnim/.test(layer), "the layer code holds no site coordinates or names (it only draws the sealed data)");
ok(/DATA_URL = "assets\/osap-ugf-data\.js"/.test(layer) && !/raw\.githubusercontent|github\.io/.test(layer), "the layer reads its data only through the site (the locked edge path), never from GitHub");
ok(!/localStorage\.setItem\([^)]*DATA/.test(layer) && !/fetch\(\s*["']https?:/.test(layer), "the layer neither stores the data nor sends anything out");
const repoFiles = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n");
ok(!repoFiles.some((f) => /ugf-sites|ugf\.json$/i.test(f)), "the plain list is not in the repository");
let refused = "";
const inside = path.join("tools", "ugf-tmp-test.json");
fs.writeFileSync(inside, JSON.stringify(FIX()));
try { execFileSync("node", ["tools/build_ugf.mjs", inside], { stdio: "pipe" }); refused = "built"; } catch (e) { refused = "refused"; }
fs.rmSync(inside, { force: true });
ok(refused === "refused", "build_ugf refuses a plain list that sits inside the repository");

/* ---------- the lock ---------- */
const F = LOCKED.find((f) => f.id === "ugf");
ok(!!F && JSON.stringify(F.groups) === '["geoint"]' && F.assets.includes(LAYER) && F.assets.includes(DATA), "feature ugf is locked, in the geoint group, with both files");
ok(featureOf("/assets/osap-ugf.js") === "ugf" && featureOf("assets/osap-ugf-data.js") === "ugf", "both files belong to feature ugf");
ok(grantIds("geoint").includes("ugf") && !grantIds("radar").includes("ugf") && !grantIds("airdark").includes("ugf"), "only a geoint grant covers it (not radar, not aircraft gone quiet)");
ok(grantsOf({ email: "u@example.com", app_metadata: { roles: [] } }, "u@example.com: geoint").size === 0, "an unconfirmed email granted geoint gets nothing");
const sw = read("sw.js"), OWNER_ONLY = eval(/const OWNER_ONLY = (\[.*\]);/.exec(sw)[1]);
ok(OWNER_ONLY.some((r) => r.test("/" + LAYER)) && OWNER_ONLY.some((r) => r.test("/" + DATA)), "the service worker never saves either file");
ok(read("docs/LOCKED_FEATURES.md").includes("osap-ugf-data.js"), "docs/LOCKED_FEATURES.md lists it");

/* ---------- the edge function, with a test key ---------- */
const { subtle } = globalThis.crypto;
const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const PUB = b64u(await subtle.exportKey("spki", kp.publicKey)), PRIV = b64u(await subtle.exportKey("pkcs8", kp.privateKey));
const PLAIN = toAsset(FIX()), SEALED = await seal(PLAIN, [PUB], "osap-ugf-data.js");
const USERS = {
  owner: { id: "o", email: "owner@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } },
  geo: { id: "acct-geo", email: "geo@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: [] } },
  georole: { id: "acct-gr", email: "gr@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["locked:geoint"] } },
  radar: { id: "acct-r", email: "radar@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: [] } },
  full: { id: "acct-f", email: "paid@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["full"] } },
  support: { id: "acct-s", email: "support@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["support", "qa"] } },
  pending: { id: "acct-p", email: "pending@example.com", app_metadata: { roles: [] } },
};
const env = { OSAP_OWNER_KEY: PRIV, OSAP_OWNERS: "", OSAP_LOCKED_GRANTS: "geo@example.com: geoint; radar@example.com: radar airdark; pending@example.com: geoint" };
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
const req = (p, tok) => new Request("https://osap.example" + p, { headers: tok ? { cookie: "nf_jwt=" + tok } : {} });
let served = 0;
const ctx = { next: async () => { served++; return new Response(SEALED); } };
const log0 = console.log, logs = [];
const quiet = async (f) => { console.log = (x) => logs.push(String(x)); try { return await f(); } finally { console.log = log0; } };
for (const [who, tok] of [["signed out", null], ["a Full paying account", "full"], ["support/QA staff", "support"], ["an account granted only radar + aircraft gone quiet", "radar"], ["an unconfirmed email granted geoint", "pending"], ["a made-up token", "forged"]]) {
  served = 0;
  const a = await quiet(() => LOCK(req("/assets/osap-ugf-data.js", tok), ctx)), b = await quiet(() => LOCK(req("/assets/osap-ugf.js", tok), ctx));
  ok(a.status === 404 && b.status === 404 && served === 0, "DENY " + who + ": 404 for the UGF data and layer, nothing read");
}
env.OSAP_EARLY_ACCESS = "on";
ok((await quiet(() => LOCK(req("/assets/osap-ugf-data.js", "full"), ctx))).status === 404, "DENY early access (Full for everyone)");
const own = await LOCK(req("/assets/osap-ugf-data.js", "owner"), ctx);
ok(own.status === 200 && (await own.text()) === PLAIN && /no-store/.test(own.headers.get("cache-control")), "the owner gets the data opened, never cached");
logs.length = 0;
const g = await quiet(() => LOCK(req("/assets/osap-ugf-data.js", "geo"), ctx));
ok(g.status === 200 && (await g.text()) === PLAIN, "an account granted geoint (env line) gets it");
const gr = await quiet(() => LOCK(req("/assets/osap-ugf-data.js", "georole"), ctx));
ok(gr.status === 200, "and an account with the Identity role locked:geoint");
ok(logs.length === 2 && logs.every((l) => /"feature":"ugf"/.test(l) && !/example\.com/.test(l) && !/Site one|40\.1/.test(l)), "each granted open is logged as feature ugf, with no email and no content");

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
