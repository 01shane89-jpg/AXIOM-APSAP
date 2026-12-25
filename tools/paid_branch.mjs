// Paid files that change too often to keep sealed on main: a sealed file cannot be stored as a small change, so the claim trails
// and ledgers (rebuilt about every 17 minutes) would add about 550 MB a day to the repository's history. They are published, sealed
// for the paid plans' key (tools/seal_lib.mjs, tools/tier-key.json), to a branch of their own that holds one commit, replaced
// each time, like live-entities. Which folders go to which branch: PAID_BRANCHES in tools/tiers.mjs.
//   node tools/paid_branch.mjs publish <branch>        seal the branch's folders from this checkout and replace the branch. Needs
//                                                      no key. Stops with an error, and leaves the branch as it was, when a folder
//                                                      is empty, stale or has lost most of its files, or a file is not sealed.
//                                                      PAID_SRC: read the folders from there instead of this checkout
//   node tools/paid_branch.mjs restore <branch> <dir>  put the branch's files, still sealed, under <dir>; a job then reads them with
//                                                      OSAP_PAID_DIR=<dir> and the key (tools/tier_read.mjs paidPath, readPaid)
//   node tools/paid_branch.mjs place <branch>          put the branch's files, still sealed, where this checkout would hold them, for
//                                                      the page tests (then node tools/seal_tier.mjs --open). An error when it cannot
//   node tools/paid_branch.mjs guard                   fail when the repository holds a file of a paid branch's folders
//   node tools/paid_branch.mjs check <branch>          fetch the branch and prove every file on it opens with OSAP_TIER_KEY
// Off main, publish writes to <branch>-test, never to the branch the site reads (PAID_TARGET overrides, for tests).
// Logs carry counts, times and the public key's fingerprint only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { seal, isSealed, envelope, fingerprint } from "./seal_lib.mjs";
import { jobKey, openPaid } from "./tier_read.mjs";
import { PAID_BRANCHES } from "./tiers.mjs";

export const SCHEMA = "osap-paid/1", PROBE = "_probe.js", PROBE_TEXT = "osap-paid-probe\n", MAX_AGE_H = 3, KEEP_SHARE = 0.5;
const git = (args, o = {}) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...o });
const jsIn = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /^[a-z]{2,3}\.js$/.test(f)).sort() : []);
const conf = (branch) => { const c = PAID_BRANCHES.find((b) => b.branch === branch); if (!c) throw new Error("not a paid branch: " + branch); return c; };
/** the time a file says it was built, or NaN */
const builtOf = (t) => Date.parse(((/"asof":"(\d{4}-\d\d-\d\d \d\d:\d\d)Z"/.exec(t) || [])[1] || "").replace(" ", "T") + "Z");

/** Fetches the branch's one commit and unpacks it, still sealed, into dir. Returns its manifest, or null when there is no such branch. */
export function restore(branch, dir, { cwd = process.cwd(), remote = "origin" } = {}) {
  if (!git(["ls-remote", remote, "refs/heads/" + branch], { cwd, timeout: 60000 }).trim()) return null;
  const ref = "refs/paid/" + branch, tar = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "paid-tar-")), "b.tar");
  git(["fetch", "-q", "--depth=1", "--no-write-fetch-head", "--refmap=", remote, "+refs/heads/" + branch + ":" + ref], { cwd, timeout: 120000 });
  git(["archive", "-o", tar, ref], { cwd });
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  execFileSync("tar", ["-xf", tar, "-C", dir]); fs.rmSync(path.dirname(tar), { recursive: true, force: true });
  const m = JSON.parse(fs.readFileSync(path.join(dir, "_manifest.json"), "utf8"));
  if (m.schema !== SCHEMA) throw new Error("the branch's manifest is not one this tool knows");
  return m;
}

/** Seals the branch's folders into out and checks the result. Throws rather than return anything open, empty, stale or cut short. */
export async function pack(branch, out, { cwd = process.cwd(), pub, prev = null, now = Date.now() }) {
  const fp = await fingerprint(pub), n = {}; let built = Infinity;
  for (const dir of conf(branch).dirs) {
    const files = jsIn(path.join(cwd, dir));
    if (!files.length) throw new Error(dir + " holds no files");
    if (prev && prev.n && files.length < KEEP_SHARE * (prev.n[dir] || 0)) throw new Error(`${dir} holds ${files.length} files, the last copy ${prev.n[dir]}`);
    fs.mkdirSync(path.join(out, dir), { recursive: true });
    for (const f of files) {
      const rel = dir + "/" + f, buf = fs.readFileSync(path.join(cwd, rel)), t = buf.toString("utf8"), b = builtOf(t.slice(0, 2000));
      if (isSealed(t)) throw new Error(rel + " is already sealed: this run did not build it");
      if (!(now - b < MAX_AGE_H * 36e5)) throw new Error(`${rel} was built ${Number.isFinite(b) ? new Date(b).toISOString() : "at an unknown time"}, not by this run`);
      built = Math.min(built, b);
      fs.writeFileSync(path.join(out, rel), await seal(buf, [pub], rel));
    }
    n[dir] = files.length;
  }
  fs.writeFileSync(path.join(out, PROBE), await seal(PROBE_TEXT, [pub], PROBE));
  // read back what was written: one open file, or one sealed for another key, and nothing is published
  const all = [PROBE, ...conf(branch).dirs.flatMap((d) => jsIn(path.join(out, d)).map((f) => d + "/" + f))];
  for (const rel of all) { const e = envelope(fs.readFileSync(path.join(out, rel), "utf8")); if (!e || e.r.length !== 1 || e.r[0].f !== fp) throw new Error(rel + " did not come out sealed for the paid plans' key"); }
  const m = { schema: SCHEMA, built: new Date(built).toISOString(), key: fp, n };
  fs.writeFileSync(path.join(out, "_manifest.json"), JSON.stringify(m) + "\n");
  return m;
}

async function publish(branch) {
  const target = process.env.PAID_TARGET || (process.env.GITHUB_REF === "refs/heads/main" ? branch : branch + "-test");
  const pub = JSON.parse(fs.readFileSync("tools/tier-key.json", "utf8")).pub;
  if (!pub) throw new Error("tools/tier-key.json has no key");
  const W = fs.mkdtempSync(path.join(os.tmpdir(), "paid-"));
  try {
    const prev = restore(target, path.join(W, "prev")), m = await pack(branch, path.join(W, "out"), { cwd: process.env.PAID_SRC || process.cwd(), pub, prev });
    // two lanes can finish out of order: an older build never replaces a newer one
    if (prev && Date.parse(prev.built) > Date.parse(m.built)) { console.log(`paid branch: ${target} already holds a newer build (${prev.built}); left as it is`); return; }
    const wt = path.join(W, "wt"), who = ["-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"];
    // an empty repository of its own, so nothing but the sealed files can be in the commit
    git(["init", "-q", wt]); fs.cpSync(path.join(W, "out"), wt, { recursive: true });
    git(["add", "-A"], { cwd: wt }); git([...who, "commit", "-qm", `Sealed paid files ${m.built}`], { cwd: wt });
    git(["fetch", "-q", wt, "+HEAD:refs/paid/new"]);
    git(["push", "-q", "-f", "origin", "refs/paid/new:refs/heads/" + target], { timeout: 180000 });
    console.log(`paid branch: ${Object.entries(m.n).map(([d, k]) => k + " in " + d).join(", ")} sealed for ${m.key} and published to ${target} (built ${m.built})`);
  } finally { fs.rmSync(W, { recursive: true, force: true }); }
}

function place(branch) {
  const W = fs.mkdtempSync(path.join(os.tmpdir(), "paid-place-"));
  try {
    const m = restore(branch, W); if (!m) throw new Error("there is no branch " + branch);
    for (const d of conf(branch).dirs) {
      // a folder main still holds too is not on the branch before the first run that publishes it: the checkout's copy is used
      if (!jsIn(path.join(W, d)).length && (conf(branch).beside || []).includes(d) && jsIn(d).length) continue;
      if (!jsIn(path.join(W, d)).length) throw new Error(`${branch} holds no files in ${d}`);
      fs.rmSync(d, { recursive: true, force: true }); fs.cpSync(path.join(W, d), d, { recursive: true });
    }
    console.log(`paid branch: ${branch} (built ${m.built}) is in place in this checkout, still sealed`);
  } finally { fs.rmSync(W, { recursive: true, force: true }); }
}

/** the files of the paid branches' folders that the repository holds: none, or anyone could read them there */
export const inRepo = (cwd = process.cwd()) => git(["ls-files", "--", ...PAID_BRANCHES.flatMap((b) => b.dirs.filter((d) => !(b.beside || []).includes(d)))], { cwd }).split("\n").filter(Boolean);

async function check(branch) {
  const W = fs.mkdtempSync(path.join(os.tmpdir(), "paid-check-")), key = jobKey();
  try {
    if (!key) throw new Error("OSAP_TIER_KEY is not set or not a key");
    const m = restore(branch, W); if (!m) throw new Error("there is no branch " + branch);
    let n = 0;
    for (const d of conf(branch).dirs) for (const f of jsIn(path.join(W, d))) {
      const t = fs.readFileSync(path.join(W, d, f), "utf8");
      if (!isSealed(t)) throw new Error(`${d}/${f} is open on the public branch`);
      if (!openPaid(t, { key, want: key.fp }).startsWith("window.")) throw new Error(`${d}/${f} does not open`);
      n++;
    }
    if (n !== Object.values(m.n).reduce((a, b) => a + b, 0)) throw new Error("the files do not match the manifest");
    const age = (Date.now() - Date.parse(m.built)) / 36e5;
    if (!(age < MAX_AGE_H)) throw new Error(`the last build is ${age.toFixed(1)} h old`);
    console.log(`paid branch: all ${n} files on ${branch} are sealed and open with ${key.fp} (built ${m.built})`);
  } finally { fs.rmSync(W, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, branch, dir] = process.argv.slice(2);
  try {
    if (cmd === "publish") await publish(branch);
    else if (cmd === "restore") { conf(branch); const m = restore(branch, dir); if (!m) throw new Error("there is no branch " + branch); console.log(`paid branch: ${branch} (built ${m.built}) is in ${dir}, still sealed`); }
    else if (cmd === "place") place(branch);
    else if (cmd === "guard") { const f = inRepo(); if (f.length) throw new Error(`${f.length} paid files are open in the repository, first ${f[0]}`); console.log("paid branch: the repository holds no file of the paid branches' folders"); }
    else if (cmd === "check") await check(branch);
    else throw new Error("say publish, restore, place, guard or check");
  } catch (e) { console.error("paid branch: " + String(e.stderr || e.message || e).trim().split("\n").pop()); process.exit(1); }
}
