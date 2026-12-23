// The jobs around sealed paid files (tools/tier_read.mjs, tools/seal_tier.mjs): with the key a job reads its sealed output, without
// it a job stops and changes nothing, so no country loses its kept days. Everything runs in a throwaway copy with a key pair made
// here; the real tools/tier-key.json is not touched. Run from the repo root: node tests/tier_read.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { b64u, isSealed, seal } from "../tools/seal_lib.mjs";
import { openPaid, jobKey, SealedError } from "../tools/tier_read.mjs";

const { subtle } = globalThis.crypto, ROOT = process.cwd();
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function pair() {
  const k = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { pub: b64u(await subtle.exportKey("spki", k.publicKey)), pk: b64u(await subtle.exportKey("pkcs8", k.privateKey)) };
}
const A = await pair(), B = await pair();
const plain = 'window.OSAP_DAILY=window.OSAP_DAILY||{};window.OSAP_DAILY["th"]={"cc":"th","t":"\u0e44\u0e17\u0e22"};\n';
const text = await seal(plain, [A.pub], "data/live/daily/th.js"), kA = jobKey(A.pk), kB = jobKey(B.pk);
const threw = (f) => { try { f(); return false; } catch (e) { return e instanceof SealedError; } };
ok(openPaid(text, { key: kA, want: kA.fp }) === plain, "the key opens a sealed file");
ok(openPaid(plain, { key: null, want: kA.fp }) === plain, "a plain file reads as before, with or without a key");
ok(threw(() => openPaid(text, { key: null, want: kA.fp })), "no key: an error, never an empty file");
ok(threw(() => openPaid(text, { key: kB, want: kA.fp })), "the wrong key: an error");
ok(openPaid(await seal(plain, [B.pub], "x"), { key: kA, want: kA.fp }).startsWith("/*osap-sealed"), "a file sealed for another key (hidden areas, owner) passes as it is");
ok(jobKey("not a key") === null && jobKey("") === null, "a key that is not one counts as none");

// the real tools on a small copy of the repository
const T = fs.mkdtempSync(path.join(os.tmpdir(), "tier-read-"));
fs.cpSync(path.join(ROOT, "tools"), path.join(T, "tools"), { recursive: true });
fs.writeFileSync(path.join(T, "tools/tier-key.json"), JSON.stringify({ pub: A.pub }));
const tj = path.join(T, "tools/tiers.mjs"), ts = fs.readFileSync(tj, "utf8");
fs.writeFileSync(tj, ts.replace(/export const TIER_SEALED = \[[^\]]*\];/, "export const TIER_SEALED = [/^data\\/live\\/daily\\//];"));
const DIR = path.join(T, "data/live/daily"); fs.mkdirSync(DIR, { recursive: true }); fs.mkdirSync(path.join(T, "source"));
fs.symlinkSync(path.join(ROOT, "data/basemap"), path.join(T, "data/basemap")); fs.symlinkSync(path.join(ROOT, "index.html"), path.join(T, "index.html"));
const today = new Date().toISOString().slice(0, 10);
const doc = (cc, method, n) => `window.OSAP_DAILY=window.OSAP_DAILY||{};window.OSAP_DAILY["${cc}"]=` + JSON.stringify({ cc, name: cc, days: Array.from({ length: n }, (_, i) => ({ date: new Date(Date.parse(today) - i * 864e5).toISOString().slice(0, 10), method: i ? "rules" : method, window: { to: today + " 00:00Z" }, bluf: [], refs: [], basis: { reports: 1 } })) }) + ";\n";
fs.writeFileSync(path.join(T, "data/live/daily.js"), "window.OSAP_DAILY_INDEX=" + JSON.stringify({ date: today, countries: { th: {}, jp: {} } }) + ";\n");
for (const cc of ["th", "jp"]) fs.writeFileSync(path.join(DIR, cc + ".js"), doc(cc, "rules", 7));
const run = (args, pk) => spawnSync("node", args, { cwd: T, encoding: "utf8", env: { ...process.env, OSAP_TIER_KEY: pk || "" } });
const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: T, encoding: "utf8" });
const all = () => fs.readdirSync(DIR).map((f) => fs.readFileSync(path.join(DIR, f), "utf8"));
ok(run(["tools/seal_tier.mjs"]).status === 0 && all().every(isSealed), "sealing needs no private key; both files are sealed");
ok(run(["tools/seal_tier.mjs", "--check"]).status === 0, "--check passes once sealed");
git("init", "-q"); git("add", "data"); git("commit", "-qm", "x");
ok(run(["tools/seal_tier.mjs", "--verify"], A.pk).status === 0, "--verify: the right key");
const wrong = run(["tools/seal_tier.mjs", "--verify"], B.pk), none = run(["tools/seal_tier.mjs", "--verify"]);
ok(wrong.status === 1 && none.status === 1 && !(wrong.stdout + wrong.stderr).includes(B.pk.slice(0, 40)), "--verify: the wrong key and no key fail, and the key is never printed");

const before = all().join();
const d0 = run(["tools/refresh_daily.mjs"]);
ok(d0.status === 1 && /nothing changed/.test(d0.stderr) && all().join() === before, "refresh_daily without the key stops and changes no file");
const OUTD = path.join(T, "out/daily"); fs.mkdirSync(OUTD, { recursive: true }); fs.writeFileSync(path.join(OUTD, "th.js"), doc("th", "ai", 7)); fs.writeFileSync(path.join(OUTD, "spend-0.json"), "{}");
const o1 = run(["tools/seal_tier.mjs", "--out", "out/daily=data/live/daily"]); if (o1.status) console.log(o1.stderr);
ok(o1.status === 0 && isSealed(fs.readFileSync(path.join(OUTD, "th.js"), "utf8")) && fs.readFileSync(path.join(OUTD, "spend-0.json"), "utf8") === "{}", "a shard's drafts are sealed before they become a run artifact; the spend note stays plain");
const m0 = run(["tools/daily_merge.mjs", "out/daily"]);
ok(m0.status === 1 && all().join() === before, "daily_merge without the key stops and changes no file");
const m1 = run(["tools/daily_merge.mjs", "out/daily"], A.pk), th = fs.readFileSync(path.join(DIR, "th.js"), "utf8");
ok(m1.status === 0 && /1 shard drafts taken/.test(m1.stdout) && /"method":"ai"/.test(th) && (th.match(/"date"/g) || []).length === 7, "daily_merge with the key takes the sealed draft and keeps seven days " + m1.stdout.trim() + m1.stderr.trim());
run(["tools/seal_tier.mjs"]);
ok(all().every(isSealed) && git("status", "--porcelain", "data").trim() === "M data/live/daily/th.js", "sealed again before the commit; only the changed country differs");

for (const f of ["refresh-daily-ai.yml", "refresh-ai.yml", "refresh-flood.yml"]) {
  const y = fs.readFileSync(path.join(ROOT, ".github/workflows", f), "utf8").split("\n");
  // every "git add" that can take the summaries has seal_tier between it and the last thing that wrote them, in the same step
  let sealed = false, bad = [];
  y.forEach((l, i) => { if (/^ {6}- /.test(l) || /daily_merge\.mjs|refresh_daily\.mjs/.test(l)) sealed = false; if (/run: |^ {10}/.test(l) && /seal_tier\.mjs(\s|$)/.test(l) && !/^\s*#/.test(l)) sealed = true;
    if (/git add/.test(l) && !/git add -N|^\s*#/.test(l) && /data\/live(\/daily)?(\s|$|\.js)/.test(l) && !sealed) bad.push(i + 1); });
  ok(!bad.length, `${f}: paid files are sealed before every commit that can hold them` + (bad.length ? " (lines " + bad + ")" : ""));
}
// the gate names the key it holds by its public fingerprint, so Netlify's key can be checked from outside before anything is sealed
const envs = { OSAP_TIER_KEY: A.pk };
globalThis.Netlify = { env: { get: (k) => envs[k] } };
const gate = (await import("../netlify/edge-functions/osap-data.js")).default;
const r401 = await gate(new Request("https://osap.test/data/live/daily/th.js"), {});
ok(r401.status === 401 && r401.headers.get("x-osap-tier-key") === kA.fp && !(await r401.text()).includes(A.pk.slice(0, 40)), "signed out: refused, with the key's public fingerprint and nothing else");
fs.rmSync(T, { recursive: true, force: true });
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
