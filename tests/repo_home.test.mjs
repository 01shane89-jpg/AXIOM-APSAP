// The repository is named in one place (tools/repo_home.mjs), the files that cannot import it all move together, and while jobs move
// from one repository to another the server trusts exactly the two named. No network. Usage: node tests/repo_home.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { REPO, STATIC, OLD_ADDRESS, PAGES, RAW, decider, jobRepos, moved, pagesOf } from "../tools/repo_home.mjs";
import { verifyActionsToken } from "../tools/gh_oidc.mjs";
import { plan } from "../tools/decision_lib.mjs";

// one place: no other tracked file outside the data, the tests and the listed files names the repository or its owner
const [owner] = REPO.split("/"), low = (s) => s.toLowerCase();
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1e8 }).split("\0")
  .filter((f) => /\.(m?js|json|toml|ya?ml|html|md|sh|py|kt|xml|gradle|webmanifest)$/.test(f) && !/^(data|source|tests|docs)\//.test(f) && fs.existsSync(f));
const extra = files.filter((f) => f !== "tools/repo_home.mjs" && !STATIC.includes(f) && !OLD_ADDRESS.includes(f) && low(fs.readFileSync(f, "utf8")).includes(low(owner)));
assert.deepEqual(extra, [], "these name the repository themselves: import tools/repo_home.mjs, or list them in STATIC");
for (const f of STATIC) assert.ok(low(fs.readFileSync(f, "utf8")).includes(low(owner)), f + " names today's repository");

// the move: every listed file, every form, nothing of the old name left, and it can be moved back
const TO = "some-company/OSAP";
for (const f of STATIC) {
  const s = fs.readFileSync(f, "utf8"), t = moved(s, REPO, TO);
  assert.ok(!low(t).includes(low(owner)), f + ": the old name is gone after a move");
  if (f.endsWith(".json")) JSON.parse(t);
}
assert.equal(moved(PAGES + "/data/x " + RAW + "/live-air/ " + low(REPO), REPO, TO), pagesOf(TO) + "/data/x https://raw.githubusercontent.com/" + TO + "/live-air/ " + TO);
assert.equal(moved(REPO + "-2 " + REPO + ".git", REPO, TO), REPO + "-2 " + TO + ".git", "a longer name is another repository");

// which repositories' jobs are trusted
assert.deepEqual(jobRepos(), [REPO]); assert.deepEqual(jobRepos(TO), [REPO, TO]);
for (const bad of ["", " ", "x", "a/b/c", "*/*", "some-company/", "some-company/*", TO + "," + REPO]) assert.deepEqual(jobRepos(bad), [REPO], "ignored: " + bad);
const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" }, b64 = (x) => Buffer.from(x).toString("base64url"), now = Math.floor(Date.now() / 1000);
const token = async (repository, ref = "refs/heads/main") => {
  const h = b64(JSON.stringify({ alg: "RS256", kid: "k1" })) + "." + b64(JSON.stringify({ iss: "https://token.actions.githubusercontent.com", aud: "osap-push", repository, ref, exp: now + 300, nbf: now }));
  return h + "." + b64(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(h))));
};
const check = async (repository, repo, ref) => verifyActionsToken(await token(repository, ref), { aud: "osap-push", repo, ref: "refs/heads/main", fetchJwks: async () => ({ keys: [jwk] }) });
assert.ok(await check(REPO, jobRepos())); assert.ok(await check(TO, jobRepos(TO))); assert.ok(await check(REPO, jobRepos(TO)), "the old repository still counts during the move");
await assert.rejects(check(TO, jobRepos()), /wrong repository/, "the new one does not until it is named");
await assert.rejects(check("stranger/OSAP", jobRepos(TO)), /wrong repository/);
await assert.rejects(check(TO, jobRepos(TO), "refs/heads/other"), /wrong branch/, "main only");
await assert.rejects(check(undefined, []), /wrong repository/, "no list, no trust"); await assert.rejects(check("", undefined), /wrong repository/);

// whose decision issues count
assert.deepEqual(decider({ GITHUB_REPOSITORY_OWNER: "own" }).login, "own"); assert.match(decider({ GITHUB_REPOSITORY_OWNER: "own" }).authority, /repository owner/);
const d = decider({ GITHUB_REPOSITORY_OWNER: "some-company", OSAP_DECISION_LOGIN: "desk" });
assert.equal(d.login, "desk"); assert.match(d.authority, /decision account/);
const by = (login) => [{ number: 1, html_url: "https://github.com/x/y/issues/1", user: { login, type: "User" }, title: "OSAP decision: x", body: "", created_at: "2026-12-28T00:00:00Z" }];
const answered = (login) => plan(by(login), d.login, { captures: new Set(), claims: new Set(), authority: d.authority }, {}, "2026-12-28T00:00Z").replies.length;
assert.equal(answered("desk"), 1, "the named login's issue is read"); assert.equal(answered("stranger"), 0, "anyone else's is left alone"); assert.equal(answered("some-company"), 0);
console.log("repo home: all passed (" + files.length + " files)");
