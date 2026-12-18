// Free sources on the owner's account, part 2: tools/owner_twin.mjs (sealed full copies of the files the paid version strips)
// and netlify/edge-functions/osap-data.js serving them to the owner's account alone. Run from the repo root:
//   node tests/ownerfree_twin.test.mjs   (needs npm ci --prefix netlify for osap-data.js). No network: GitHub and Identity are stand-ins.
// Negative cases: Full, staff and granted accounts get the public file; a stale or unreadable copy falls back to the public file;
// OpenSky and SIPRI files are refused even sealed; the service worker never keeps an owner copy.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { twinList, writeTwins, MANIFEST, SCHEMA } from "../tools/owner_twin.mjs";
import { b64u, isSealed } from "../tools/seal_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const { subtle } = globalThis.crypto;
const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const PUB = b64u(await subtle.exportKey("spki", kp.publicKey)), PRIV = b64u(await subtle.exportKey("pkcs8", kp.privateKey));

/* ---------- which files are twinned ---------- */
const cwd0 = process.cwd(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ownerfree-"));
process.chdir(tmp);
const W = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const AIR_IDX = JSON.stringify({ source: { name: "OpenAIP", lic: "CC BY-NC 4.0", nc: true }, asof: "2026-12-16T05:00Z", countries: { th: { n: 1 } } });
W("data/live/airspace/index.json", AIR_IDX);
W("data/live/airspace/th.json", JSON.stringify({ cc: "th", a: [[1, 2]] }));                       // no nc tag of its own: goes with its folder
W("data/live/choke/index.json", JSON.stringify({ sources: { portwatch: { id: "portwatch", nc: true }, pink: { id: "pink" } }, choke: [{ id: "hormuz", src: "portwatch", n: 40 }] }));
W("data/live/milref/th.json", JSON.stringify({ cc: "th", wdi: { milex: 1 } }));                    // public only: not twinned
W("data/live/milref/unroca/th.json", JSON.stringify({ source: { name: "UNROCA", nc: true }, rows: [1] }));
let r = twinList(["data/live"]);
ok(JSON.stringify(r.list) === JSON.stringify(["data/live/airspace/index.json", "data/live/airspace/th.json", "data/live/choke/index.json", "data/live/milref/unroca/th.json"]) && !r.denied.length,
  "twins: a whole nc folder, a mixed file and an nc file; a public-only file is left out (" + r.list.join(", ") + ")");
W("data/live/milref/sipri/th.json", JSON.stringify({ source: { name: "SIPRI", nc: true }, deals: [1] }));
W("data/live/x/feeds.js", "window.OSAP_XF=" + JSON.stringify({ feeds: [{ id: "opensky", nc: true, url: "https://opensky-network.org/" }] }) + ";");
r = twinList(["data/live"]);
ok(r.denied.length === 2 && r.denied.some((d) => /sipri/.test(d)) && r.denied.some((d) => /OpenSky/.test(d)), "SIPRI and OpenSky files are refused, never sealed (" + r.denied.length + ")");
fs.rmSync("data/live/milref/sipri", { recursive: true }); fs.rmSync("data/live/x", { recursive: true });

/* ---------- sealed copies and the manifest ---------- */
r = twinList(["data/live"]);
const built = new Date().toISOString();
const m = await writeTwins(r.list, "out", { pub: PUB, built });
const outFiles = r.list.map((f) => path.join("out", f));
ok(m.schema === SCHEMA && m.files.length === 4 && JSON.parse(fs.readFileSync("out/" + MANIFEST, "utf8")).files.length === 4, "the manifest lists the copies");
ok(outFiles.every((f) => isSealed(fs.readFileSync(f, "utf8").slice(0, 32))) && !fs.readFileSync("out/data/live/airspace/index.json", "utf8").includes("OpenAIP"), "every copy is sealed: no plain content on the branch");
ok(fs.readFileSync("data/live/airspace/index.json", "utf8") === AIR_IDX, "the working files are left as they were");
const first = fs.readFileSync("out/data/live/airspace/index.json", "utf8");
fs.renameSync("out", "prev");
await writeTwins(r.list, "out", { pub: PUB, built, prevDir: "prev" });
ok(fs.readFileSync("out/data/live/airspace/index.json", "utf8") === first, "an unchanged file keeps its last sealed copy (nothing new to push)");

// a fresher copy of the same file on the every-30-minutes branch (live-ownerfree-fast)
const AIR_FAST = AIR_IDX.replace("05:00Z", "05:30Z");
W("fast/data/live/airspace/index.json", AIR_FAST);
process.chdir("fast");
const mFast = await writeTwins(["data/live/airspace/index.json"], "../outfast", { pub: PUB, built: new Date(Date.now() + 1000).toISOString() });
process.chdir(tmp);

/* ---------- the data gate serves them to the owner only ---------- */
process.chdir(cwd0);
const USERS = {
  owner: { id: "o", email: "owner@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } },
  full: { id: "f", email: "paid@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["full"] } },
  staff: { id: "s", email: "staff@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["full", "support", "qa", "locked:radar", "locked:geoint", "locked:airdark", "locked:ownerfree"] } },
};
const env = { OSAP_OWNER_KEY: PRIV, OSAP_LOCKED_GRANTS: "staff@example.com: radar geoint airdark ownerfree" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
let manifest = JSON.stringify(m), fastManifest = null, branchUp = true;
const PUBLIC = "/* the paid version's file */";
const calls = [];
globalThis.fetch = async (u, o = {}) => {
  u = String(u); calls.push(u);
  if (u.includes("/.netlify/identity/user")) {
    const tok = String((o.headers || {}).authorization || "").replace(/^Bearer /, "");
    return USERS[tok] ? new Response(JSON.stringify(USERS[tok])) : new Response("no", { status: 401 });
  }
  if (u.endsWith("/live-ownerfree/_manifest.json")) return new Response(manifest);
  if (u.endsWith("/live-ownerfree-fast/_manifest.json")) return fastManifest ? new Response(fastManifest) : new Response("nf", { status: 404 });
  const tw = /\/(live-ownerfree(?:-fast)?)\/(.+)$/.exec(u), dir = tw && (tw[1] === "live-ownerfree" ? "out" : "outfast");
  if (tw) return branchUp && fs.existsSync(path.join(tmp, dir, tw[2])) ? new Response(fs.readFileSync(path.join(tmp, dir, tw[2]))) : new Response("nf", { status: 404 });
  if (u.includes("github.io")) return new Response(PUBLIC);
  return new Response("nf", { status: 404 });
};
const mod = await import("../netlify/edge-functions/osap-data.js");
const gate = mod.default;
const req = (p, tok) => new Request("https://osap.example" + p, { headers: tok ? { cookie: "nf_jwt=" + tok } : {} });
let res = await gate(req("/data/live/airspace/index.json?t=1", "owner"), {});
ok(res && res.status === 200 && (await res.text()) === AIR_IDX && res.headers.get("x-osap-owner-twin") === "1" && /private, no-store/.test(res.headers.get("cache-control")),
  "the owner gets the full copy, opened, marked, never cached");
for (const [who, tok] of [["a Full paying account", "full"], ["staff with every role and grant line, ownerfree included", "staff"]]) {
  calls.length = 0;
  res = await gate(req("/data/live/airspace/index.json", tok), {});
  ok(res && (await res.text()) === PUBLIC && !res.headers.get("x-osap-owner-twin") && !calls.some((c) => /live-ownerfree/.test(c)), who + ": the public file, and the owner's copy is never even fetched");
}
res = await gate(req("/data/live/airspace/index.json", null), {});
ok(res && res.status === 401, "signed out: 401 as before");
calls.length = 0;
res = await gate(req("/data/live/milref/th.json", "owner"), {});
ok(res && (await res.text()) === PUBLIC && !calls.some((c) => /live-ownerfree\/data/.test(c)), "a file not in the manifest: the public file for the owner too");
branchUp = false;
res = await gate(req("/data/live/choke/index.json", "owner"), {});
ok(res && (await res.text()) === PUBLIC && !res.headers.get("x-osap-owner-twin"), "a copy that cannot be read: the public file, never an error");
branchUp = true;
manifest = JSON.stringify({ ...m, built: new Date(Date.now() - 80 * 3600e3).toISOString() });
mod._resetTwins();
res = await gate(req("/data/live/airspace/index.json", "owner"), {});
ok(res && (await res.text()) === PUBLIC, "a manifest older than 72 h is not used (a stalled owner job never pins old data)");
manifest = JSON.stringify(m); fastManifest = JSON.stringify(mFast); mod._resetTwins();
res = await gate(req("/data/live/airspace/index.json", "owner"), {});
ok(res && (await res.text()) === AIR_FAST && res.headers.get("x-osap-owner-twin") === "1", "a file on two owner branches comes from the newer copy (the 30-minute job)");
res = await gate(req("/data/live/choke/index.json", "owner"), {});
ok(res && (await res.text()) !== PUBLIC && res.headers.get("x-osap-owner-twin") === "1", "a file only on the daily branch still comes from it");
fastManifest = JSON.stringify({ ...mFast, built: new Date(Date.now() - 4 * 3600e3).toISOString() }); mod._resetTwins();
res = await gate(req("/data/live/airspace/index.json", "owner"), {});
ok(res && (await res.text()) === AIR_IDX, "a 30-minute copy older than 3 h is skipped: the daily copy is used");
calls.length = 0;
res = await gate(req("/data/live/airspace/index.json", "full"), {});
ok(res && (await res.text()) === PUBLIC && !calls.some((c) => /live-ownerfree/.test(c)), "a Full account still never reaches any owner branch");
ok(mod.TWINS.map((t) => t.branch).join() === "live-ownerfree,live-ownerfree-fast,live-ownerfree-news,live-ownerfree-cams,live-ownerfree-infra", "the gate reads the five owner branches");

/* ---------- the service worker never keeps an owner copy ---------- */
const sw = fs.readFileSync("sw.js", "utf8");
ok(/const save = \(req, res\) => \{ if \(res\.headers\.get\("x-osap-owner-twin"\)\) return Promise\.resolve\(\);/.test(sw), "sw.js save() skips a copy marked x-osap-owner-twin");

/* ---------- the job ---------- */
const job = fs.readFileSync(".github/workflows/refresh-ownerfree.yml", "utf8");
ok(/MILREF_SIPRI: "0"/.test(job) && !/opensky/i.test(job.replace(/^#.*$/gm, "")) && /owner_twin\.mjs/.test(job) && /seal_owner\.mjs --check/.test(job), "the job never asks SIPRI or OpenSky, seals everything and checks it");
ok(!/git push[^\n]*main|refs\/heads\/main/.test(job.replace(/^#.*$/gm, "").replace(/github\.ref == 'refs\/heads\/main'/g, "")), "the job never pushes to main");

/* ---------- part 2b: the 30-minute job and the seal-before-strip steps ---------- */
const fast = fs.readFileSync(".github/workflows/refresh-ownerfree-fast.yml", "utf8"), fastCode = fast.replace(/^\s*#.*$/gm, "");
ok(/OSAP_COMMERCIAL: ""/.test(fast) && !/secrets\./.test(fastCode) && /owner_twin_publish\.sh live-ownerfree-fast/.test(fast), "the 30-minute job runs the free version with no secrets at all and publishes only to live-ownerfree-fast");
ok(!/git push/.test(fastCode) && !/opensky|sipri/i.test(fastCode), "the 30-minute job pushes nothing itself and never names OpenSky or SIPRI");
ok(/OSAP_OWNER_RUN: "1"/.test(fast), "the 30-minute job marks itself the owner's run");
const dl = fs.readFileSync("tools/dense_lib.mjs", "utf8"), rd = fs.readFileSync("tools/refresh_dense.mjs", "utf8");
ok(/if \(OWNER_RUN && FEEDS\[id\] && FEEDS\[id\]\.noOwner\) \{ RESULTS\[id\] = \{ ok: false/.test(dl) && dl.indexOf("FEEDS[id].noOwner) { RESULTS") < dl.indexOf("const t0 = Date.now()")
  && /const kept = \(id\) => [^\n]*!\(OWNER_RUN && FEEDS\[id\] && FEEDS\[id\]\.noOwner\)/.test(dl) && /feed\("opensky", \{ noOwner: true,/.test(rd),
  "the owner's run never asks OpenSky (noOwner feeds stop before any request) and leaves it out of every file it writes (17 Dec: the first run was refused for it)");
const pub = fs.readFileSync("tools/owner_twin_publish.sh", "utf8");
ok(/\[ "\$\{GITHUB_REF:-\}" = "refs\/heads\/main" \] \|\| BR="\$BR-test"/.test(pub) && /git push -q -f origin "HEAD:refs\/heads\/\$BR"/.test(pub) && !/refs\/heads\/main"\s*$/m.test(pub.replace(/^#.*$/gm, "").replace(/= "refs\/heads\/main"/, "")),
  "the publish script pushes only to the owner branch it was given (a -test branch off main), never to main");
ok(/owner_twin\.mjs --out/.test(pub) && /seal_owner\.mjs --check/.test(pub) && /set -euo pipefail/.test(pub), "the publish script seals through owner_twin (SIPRI and OpenSky refused) and checks every copy is sealed");
for (const [wf, br] of [["refresh-flood", "live-ownerfree-news"], ["refresh-cams", "live-ownerfree-cams"], ["refresh-infra", "live-ownerfree-infra"]]) {
  const y = fs.readFileSync(".github/workflows/" + wf + ".yml", "utf8");
  const seal = y.indexOf("owner_twin_publish.sh " + br), strip = y.indexOf("run: node tools/nc_strip.mjs", seal);
  const step = y.slice(y.lastIndexOf("- name:", seal), seal);
  ok(seal > 0 && strip > seal && /github\.ref == 'refs\/heads\/main'/.test(step) && /continue-on-error: true/.test(y.slice(seal, strip)) && !/secrets\./.test(step),
    wf + ": the owner's copy is sealed before the strip, on main only, with no secret, and can never stop the refresh");
}

fs.rmSync(tmp, { recursive: true, force: true });
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("ownerfree twin: all passed");
