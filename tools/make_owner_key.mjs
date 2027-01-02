// Make the owner-only key (tools/locked.mjs, tools/seal_owner.mjs) on the owner's own computer, so the private half never
// passes through a chat, a log or the repository. Run once, from the repo root, with Node 20+:
//   node tools/make_owner_key.mjs
// It writes the public half to tools/owner-key.json (commit that) and puts the private half in the two places that need it:
//   - GitHub Actions secret OSAP_OWNER_KEY      with `gh secret set` (GitHub CLI, signed in), the key passed on stdin
//   - Netlify environment variable OSAP_OWNER_KEY with `netlify env:set --secret` (Netlify CLI, linked to the site)
// When a CLI is missing, the private half is saved to a file in your home folder instead, with the two places to paste it;
// delete that file once it is pasted. The key is never printed.
// Running it again makes a NEW key: everything sealed for the old one can no longer be opened (the jobs start afresh).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { REPO } from "./repo_home.mjs";

const SITE = "axiom-osap";
const { subtle } = globalThis.crypto;
const b64u = (b) => Buffer.from(b).toString("base64url");
const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const pub = b64u(await subtle.exportKey("spki", kp.publicKey)), priv = b64u(await subtle.exportKey("pkcs8", kp.privateKey));

const run = (cmd, args, input) => {
  const r = spawnSync(cmd, args, { input, encoding: "utf8", shell: process.platform === "win32", stdio: ["pipe", "pipe", "pipe"] });
  return r.status === 0;
};
const gh = run("gh", ["secret", "set", "OSAP_OWNER_KEY", "--repo", REPO], priv);
const nf = run("netlify", ["env:set", "OSAP_OWNER_KEY", priv, "--secret", "--context", "production", "deploy-preview", "branch-deploy", "--filter", SITE]) ||
  run("netlify", ["env:set", "OSAP_OWNER_KEY", priv, "--secret"]);
let saved = null;
if (!gh || !nf) {
  saved = path.join(os.homedir(), "osap-owner-key-PRIVATE.txt");
  fs.writeFileSync(saved, priv + "\n", { mode: 0o600 });
}
fs.writeFileSync("tools/owner-key.json", JSON.stringify({ about: "Public half of the owner-only key (tools/locked.mjs, tools/seal_owner.mjs). Locked features are sealed for it. The private half is OSAP_OWNER_KEY in Netlify and in GitHub Actions secrets, never in the repository.", pub }, null, 1) + "\n");
console.log("Public half written to tools/owner-key.json.");
console.log("GitHub secret OSAP_OWNER_KEY: " + (gh ? "set" : "NOT set (GitHub CLI missing or not signed in)"));
console.log("Netlify OSAP_OWNER_KEY: " + (nf ? "set" : "NOT set (Netlify CLI missing or not linked)"));
if (saved) {
  console.log("The private half is in " + saved + ". Paste its contents as OSAP_OWNER_KEY in:");
  if (!gh) console.log("  GitHub: https://github.com/" + REPO + "/settings/secrets/actions/new");
  if (!nf) console.log("  Netlify: https://app.netlify.com/projects/" + SITE + "/configuration/env (mark it secret)");
  console.log("then delete that file.");
}
