// Paid files kept sealed on a branch of their own (tools/paid_branch.mjs, tools/tiers.mjs PAID_BRANCHES): what is published, what is
// refused, how the jobs read it back, and who the edge gate serves it to. The "remote" is a bare repository in a temporary folder and
// the key pairs are made here; nothing leaves this machine. Run from the repo root: node tests/paid_branch.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { b64u, isSealed, seal } from "../tools/seal_lib.mjs";
import { PAID_BRANCHES, paidBranchOf, tierOfPath } from "../tools/tiers.mjs";

const { subtle } = globalThis.crypto, ROOT = process.cwd();
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function pair() {
  const k = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { pub: b64u(await subtle.exportKey("spki", k.publicKey)), pk: b64u(await subtle.exportKey("pkcs8", k.privateKey)) };
}
const A = await pair(), B = await pair(), BR = "live-paid-trails", DIRS = ["data/live/threads", "data/live/ledger"];
ok(PAID_BRANCHES.some((b) => b.branch === BR && b.dirs.join() === DIRS.join()) && tierOfPath(DIRS[0] + "/us.js") === "free" && tierOfPath(DIRS[1] + "/us.js") === "full", "the trails and ledgers have a branch; a trail opens on every plan, a ledger on Full (owner 30 Dec 2026)");
ok(paidBranchOf("data/live/threads/us.js") === BR && !paidBranchOf("data/live/trail-day.js") && !paidBranchOf("data/live/threads/../news.js") && !paidBranchOf("data/live/ledger-x/us.js"), "only those folders' country files are read from it");
ok(paidBranchOf("data/live/trails/us.js") === "live-trails" && paidBranchOf("data/live/trails-past/us.js") === "live-trails-past", "every other report's trail comes from a sealed branch of its own, recent and older apart");

/* ---------- publishing ---------- */
const T = fs.mkdtempSync(path.join(os.tmpdir(), "paid-test-")), W = path.join(T, "work"), REMOTE = path.join(T, "remote.git");
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
fs.mkdirSync(W); fs.cpSync(path.join(ROOT, "tools"), path.join(W, "tools"), { recursive: true });
fs.writeFileSync(path.join(W, "tools/tier-key.json"), JSON.stringify({ pub: A.pub }));
git(T, "init", "-q", "--bare", REMOTE); git(W, "init", "-q"); git(W, "remote", "add", "origin", REMOTE); git(W, "add", "tools/tier-key.json"); git(W, "commit", "-qm", "x");
const stamp = (h) => new Date(Date.now() - h * 36e5).toISOString().slice(0, 16).replace("T", " ") + "Z";
const CCS = ["jp", "th", "us", "ww"], text = (d, cc, h) => (/threads/.test(d) ? "window.OSAP_THREADS=" : "window.OSAP_LEDGER=") + JSON.stringify({ schema: "x", asof: stamp(h), cc, secret: "PLAIN-MARK" }) + ";\n";
function build(h = 0, ccs = CCS) { for (const d of DIRS) { fs.rmSync(path.join(W, d), { recursive: true, force: true }); fs.mkdirSync(path.join(W, d), { recursive: true }); for (const cc of ccs) fs.writeFileSync(path.join(W, d, cc + ".js"), text(d, cc, h)); } }
const run = (args, env = {}) => { const r = spawnSync("node", ["tools/paid_branch.mjs", ...args], { cwd: W, encoding: "utf8", env: { ...process.env, GITHUB_REF: "refs/heads/main", OSAP_TIER_KEY: "", PAID_TARGET: "", ...env } }); return { code: r.status, out: r.stdout + r.stderr }; };
const head = (b = BR) => { try { return git(REMOTE, "rev-parse", "refs/heads/" + b).trim(); } catch (e) { return ""; } };
const files = (b = BR) => git(REMOTE, "ls-tree", "-r", "--name-only", b).trim().split("\n"), show = (f, b = BR) => git(REMOTE, "show", b + ":" + f);

build(1);
let r = run(["publish", BR]);
ok(r.code === 0 && files().length === 10 && files().every((f) => f === "_manifest.json" || isSealed(show(f))) && !files().some((f) => show(f).includes("PLAIN-MARK")), "published without the private key: every file on the branch is sealed " + r.out.trim());
ok(fs.readFileSync(path.join(W, DIRS[0], "us.js"), "utf8").includes("PLAIN-MARK") && git(W, "status", "--porcelain", "tools/tier-key.json") === "", "the job's own files are left as they were");
const first = head(); build(0);
r = run(["publish", BR]);
ok(r.code === 0 && head() !== first && git(REMOTE, "rev-list", "--count", BR).trim() === "1", "the next build replaces the last one: one commit, no history");
let good = head();
const refused = (what, r, re) => ok(r.code === 1 && re.test(r.out) && head() === good && !r.out.includes("PLAIN-MARK"), `${what}: red, and the branch keeps its last good copy (${r.out.trim().slice(0, 110)})`);
fs.rmSync(path.join(W, DIRS[1]), { recursive: true }); refused("no ledgers built", run(["publish", BR]), /holds no files/);
build(0, ["jp"]); refused("most files gone", run(["publish", BR]), /holds 1 files, the last copy 4/);
build(5); refused("files left from an earlier run", run(["publish", BR]), /not by this run/);
build(0); fs.writeFileSync(path.join(W, DIRS[0], "us.js"), "window.OSAP_THREADS={};\n"); refused("a file with no build time", run(["publish", BR]), /an unknown time/);
build(0); fs.writeFileSync(path.join(W, "tools/tier-key.json"), JSON.stringify({ pub: "" })); refused("no key to seal for", run(["publish", BR]), /has no key/);
fs.writeFileSync(path.join(W, "tools/tier-key.json"), JSON.stringify({ pub: A.pub }));
// a build tool that failed to seal would be caught by the read-back
const lib = path.join(W, "tools/seal_lib.mjs"), src = fs.readFileSync(lib, "utf8");
fs.writeFileSync(lib, src.replace("export async function seal(data, owners, path) {", "export async function seal(data, owners, path) {\n  if (/ledger\\/th/.test(path)) return String(data);"));
refused("a file that came out open", run(["publish", BR]), /did not come out sealed/);
fs.writeFileSync(lib, src);
build(1); r = run(["publish", BR]);
ok(r.code === 0 && /newer build/.test(r.out) && head() === good, "an older build that finishes late does not replace a newer one");
build(0); r = run(["publish", BR], { GITHUB_REF: "refs/heads/some-branch" });
ok(r.code === 0 && head() === good && !!head(BR + "-test"), "a test run on another branch writes to -test, never to the branch the site reads");

/* ---------- the jobs reading it back ---------- */
ok(run(["check", BR], { OSAP_TIER_KEY: A.pk }).code === 0, "check: every file opens with the key");
ok(run(["check", BR]).code === 1 && run(["check", BR], { OSAP_TIER_KEY: B.pk }).code === 1, "check: red without the key and with the wrong one");
{ // the first run after the open copies leave main: its commit, replayed onto a main that moved on, takes the files out of the checkout
  const src = path.join(T, "src"); for (const d of DIRS) { fs.cpSync(path.join(W, d), path.join(src, d), { recursive: true }); fs.rmSync(path.join(W, d), { recursive: true }); }
  const was = head(); build(0); for (const d of DIRS) { fs.rmSync(path.join(src, d), { recursive: true }); fs.renameSync(path.join(W, d), path.join(src, d)); }
  r = run(["publish", BR], { PAID_SRC: src }); ok(r.code === 0 && files().length === 10 && files().every((f) => f === "_manifest.json" || isSealed(show(f))), "published from the copy kept aside, with nothing in the checkout"); good = head(); build(0);
}
const D = path.join(T, "restored"); r = run(["restore", BR, D]);
ok(r.code === 0 && fs.readdirSync(path.join(D, DIRS[1])).length === 4 && isSealed(fs.readFileSync(path.join(D, DIRS[1], "us.js"), "utf8")), "restore: the files arrive still sealed");
for (const d of DIRS) fs.rmSync(path.join(W, d), { recursive: true });
const js = (code, env) => spawnSync("node", ["--input-type=module", "-e", code], { cwd: W, encoding: "utf8", env: { ...process.env, OSAP_PAID_DIR: D, OSAP_TIER_KEY: "", ...env } });
const rd = 'const { readPaid, paidPath } = await import("./tools/tier_read.mjs"); console.log(readPaid(paidPath("data/live/ledger/us.js")));';
ok(js(rd, { OSAP_TIER_KEY: A.pk }).stdout.includes("PLAIN-MARK"), "a job with the key reads a restored file with nothing on main");
r = js(rd, {}); ok(r.status !== 0 && !r.stdout.includes("PLAIN-MARK"), "a job without the key stops");
r = run(["place", BR]); ok(r.code === 0 && DIRS.every((d) => fs.readdirSync(path.join(W, d)).length === 4 && isSealed(fs.readFileSync(path.join(W, d, "us.js"), "utf8"))), "place: the files are where a checkout would hold them, still sealed");
ok(run(["place", BR], { PATH: process.env.PATH, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "url./nowhere/.insteadOf", GIT_CONFIG_VALUE_0: T + "/" }).code === 1, "place: red when the branch cannot be fetched, so the page tests never run without their data");
ok(run(["guard"]).code === 0, "guard: files that are not in the repository are fine");
git(W, "add", "-f", DIRS[1] + "/us.js"); r = run(["guard"]); ok(r.code === 1 && /1 paid files are open in the repository/.test(r.out), "guard: red when one is in the repository");
git(W, "rm", "-q", "--cached", DIRS[1] + "/us.js");
ok(run(["restore", "live-other", D]).code === 1, "a branch that is not on the list is refused");

/* ---------- the edge gate ---------- */
const P = "/data/live/ledger/us.js", TR = "/data/live/threads/us.js", env = { OSAP_TIER_KEY: A.pk, OSAP_OWNERS: "", OSAP_EARLY_ACCESS: "off" }; globalThis.Netlify = { env: { get: (k) => env[k] } };
const roles = { free: [], mid: ["mid"], full: ["full"] }; let asked = [], branch = {}, main = {};
globalThis.fetch = async (u, o = {}) => {
  u = String(u); asked.push(u);
  if (u.includes("/.netlify/identity/user")) { const t = String((o.headers || {}).authorization).replace("Bearer ", ""); return roles[t] ? Response.json({ id: t, email: t + "@x.test", app_metadata: { roles: roles[t] } }) : new Response("no", { status: 401 }); }
  const m = /\/live-paid-trails\/(.*)$/.exec(u), k = m ? m[1] : u.replace(/^.*?\/AXIOM-APSAP\//, ""), from = m ? branch : main;
  return k in from ? new Response(from[k]) : new Response("nf", { status: 404 });
};
const G = await import("../netlify/edge-functions/osap-data.js"), gate = G.default;
const ask = (p, t) => { asked = []; return gate(new Request("https://osap.test" + p, { headers: t ? { cookie: "nf_jwt=" + t } : {} }), {}); };
const setBranch = async (h, key = A.pub) => { G._resetPaid(); branch = { "_manifest.json": JSON.stringify({ schema: "osap-paid/1", built: new Date(Date.now() - h * 36e5).toISOString() }), "_probe.js": await seal("osap-paid-probe\n", [key], "p"), [P.slice(1)]: await seal("from-branch", [key], "x"), [TR.slice(1)]: await seal("trail-from-branch", [key], "t") }; };
main = { [P.slice(1)]: "from-main" };
await setBranch(0.2);
for (const [who, st] of [[null, 401], ["forged", 401], ["free", 402]]) {
  r = await ask(P, who); const body = await r.text();
  ok(r.status === st && !/from-(branch|main)/.test(body) && !asked.some((u) => u.endsWith(P)), `${who || "signed out"}: refused with ${st}, and the file is never read`);
}
r = await ask(P); ok(/^opens \d{4}-/.test(r.headers.get("x-osap-paid-branch")) && !JSON.stringify([...r.headers]).includes(A.pk.slice(0, 40)), "signed out: the answer says the gate can open the branch and when it was built, nothing else");
// a story's trail: every signed-in plan, still off the sealed branch, still nothing signed out
for (const who of ["free", "mid", "full"]) { r = await ask(TR, who); ok(r.status === 200 && (await r.text()) === "trail-from-branch" && r.headers.get("x-osap-from") === BR && /private/.test(r.headers.get("cache-control")), `${who}: a story's trail arrives from the sealed branch, opened`); }
for (const who of [null, "forged"]) { r = await ask(TR, who); const body = await r.text(); ok(r.status === 401 && !/from-branch/.test(body) && !asked.some((u) => u.endsWith(TR)), `${who || "signed out"}: a trail is refused with 401, and never read`); }
for (const p of ["/data/live/threads/..%2fledger%2fus.js", "/data/live/threads/%2e%2e/ledger/us.js", "/data/live/threads//us.js", "/data/live/THREADS/../ledger/us.js"]) { r = await ask(p, "free"); ok(!r || (r.status !== 200 && !/from-branch/.test(await r.text())), "free: a trail address cannot reach a ledger: " + p); }
ok((await ask("/data/live/daily/us.js")).headers.get("x-osap-paid-branch") === null, "other files' answers are unchanged");
for (const who of ["mid", "full"]) { r = await ask(P, who); ok(r.status === 200 && (await r.text()) === "from-branch" && r.headers.get("x-osap-from") === BR && /private/.test(r.headers.get("cache-control")), `${who}: the file arrives from the sealed branch, opened`); }
branch[P.slice(1)] = "window.OPEN=1"; r = await ask(P, "full"); ok((await r.text()) === "from-main", "an open file on the branch is never served");
await setBranch(4); r = await ask(P, "full"); ok((await r.text()) === "from-main", "a stalled branch: the copy on main is used");
main = {}; r = await ask(P, "full"); ok(r.status === 200 && (await r.text()) === "from-branch", "a stalled branch and nothing on main: the last good build, not an error");
await setBranch(0.2, B.pub); main = { [P.slice(1)]: "from-main" }; r = await ask(P, "full"); ok((await r.text()) === "from-main" && /^cannot open/.test((await ask(P)).headers.get("x-osap-paid-branch")), "a branch sealed for another key is not used, and says so");
G._resetPaid(); branch = {}; r = await ask(P, "full"); ok((await r.text()) === "from-main" && (await ask(P)).headers.get("x-osap-paid-branch") === "none", "no branch at all: as before");
main = {}; ok((await ask(P, "full")).status === 404, "nothing anywhere: a 404");
await setBranch(0.2); { const f = globalThis.fetch; let n = 0; globalThis.fetch = async (u, o) => (String(u).endsWith("/live-paid-trails" + P) && !n++ ? new Response("busy", { status: 503 }) : f(u, o)); r = await ask(P, "full"); ok(r.status === 200 && (await r.text()) === "from-branch", "nothing on main and one failed read of a fresh branch: tried again, not an error"); globalThis.fetch = f; }

/* ---------- the workflow ---------- */
const y = fs.readFileSync(path.join(ROOT, ".github/workflows/refresh-flood.yml"), "utf8").split(/\n(?= {6}- )/), at = (re) => y.findIndex((s) => re.test(s));
const pub = at(/paid_branch\.mjs publish live-paid-trails/);
ok(pub > at(/name: Strip non-commercial sources/) && pub > at(/name: Commit if a snapshot changed/) && !/^ {8}continue-on-error/m.test(y[pub]), "the refresh publishes after the strip and the commit, and a failure there turns the run red");
const commit = y[at(/name: Commit if a snapshot changed/)], park = y[at(/name: Park dense test output/)];
const keep = at(/name: Keep the built claim trails/);
ok(keep > at(/name: Strip non-commercial sources/) && keep < at(/name: Commit if a snapshot changed/) && /\|\| echo "::warning::/.test(y[keep]) && /PAID_SRC="\$RUNNER_TEMP\/paid-src"/.test(y[pub]), "the built files are copied aside after the strip and before the commit, published from there, and a missing folder never stops the news commit");
ok(commit.indexOf("git rm -rq --cached --ignore-unmatch " + DIRS.join(" ")) > 0 && commit.indexOf("git rm -rq --cached") < commit.indexOf("git add ") && !/add -f/.test(commit), "the refresh takes any open copy back out of main before it commits");
const pub2 = y[at(/paid_branch\.mjs publish live-trails$/m)];
ok(pub2 && /PAID_SRC="\$RUNNER_TEMP\/paid-src"/.test(pub2) && !/^ {8}continue-on-error/m.test(pub2) && /data\/live\/trails /.test(y[keep]) && / data\/live\/trails data\/live\/trails-past\n/.test(commit), "every other report's trail is kept aside, published sealed and never committed, the same way");
ok(!DIRS.some((d) => new RegExp(d + "[ ;]").test(park)), "a test run's public preview branch holds no open copy");
ok(PAID_BRANCHES.flatMap((b) => b.dirs).every((d) => fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8").split("\n").includes(d + "/")), ".gitignore names every folder");
fs.rmSync(T, { recursive: true, force: true });
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
