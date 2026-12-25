// The public repo's code, docs, tests and workflows say "owner", never the owner's or the team's personal names (rule of
// 18 Dec 2026, after a later change put a name back into four comment lines). The names are not written here: each word of
// every tracked code or doc file is hashed (SHA-256, lower case) and compared with the hashes below. Feed data (data/, live/,
// source/, reels) is left out because outside news can name anyone. A hit prints the file and line, not the word.
// Run from the repo root: node tests/no_owner_identity.test.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const BANNED = new Set([
  "b4b568ab61e07150322fff327765e9c9df03aca5197f14b416e30ce6a9c4ad3b",
  "e84e17ec8862fa1e200c3b1fb4a2c2cb5e475ff19b68abe56ea5ce9f453ab9ee",
  "f97b5c3abcd10958324cc4690a629d8a8d21bd74d4df23ba453666f1bed9ca74",
  "ed81b66dd9cd1959c412dfcd6789dd3c44d95c263e4a860456b5bde2647acdbb",
  "8824519d7bb18844bfe8da5e12de7539cb3fd4919eec513a86b7eb614087da0e",
  "35aecc7f4c2d54144d3faf64dd6e31dd35322bfb17315cce19478324f9a4d033",
]);
const SKIP_DIR = /^(data|live|source|reels?)\//;
const SKIP_FILE = /(^|\/)vendor\//;
const TEXT = /\.(js|mjs|cjs|ts|html|css|ya?ml|md|py|toml|json|sh|txt)$/;

const sha = (w) => createHash("sha256").update(w).digest("hex");
const seen = new Map();
const bannedWord = (w) => { let b = seen.get(w); if (b === undefined) { b = BANNED.has(sha(w)); seen.set(w, b); } return b; };

/** file + line numbers where a banned word appears in this text */
export function hits(name, text) {
  const out = [];
  text.split("\n").forEach((line, i) => {
    for (const w of line.toLowerCase().split(/[^a-z0-9]+/)) if (w && bannedWord(w)) { out.push(name + ":" + (i + 1)); break; }
  });
  return out;
}

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } };

// the check can fire: a planted line made from the hashed list's own first word is caught (built at run time, not stored)
const planted = ["s", "h", "a", "n", "e"].join("");
ok(BANNED.has(sha(planted)), "the planted word is on the list");
ok(hits("planted.js", "// ok\n/* asked by " + planted[0].toUpperCase() + planted.slice(1) + " 1 Jan */").join() === "planted.js:2", "a planted name is caught, with its line");
ok(hits("clean.js", "// owner 18 Dec 2026\nconst " + planted + "less = 1; // part of a longer word is fine").length === 0, "words that only contain it pass");

const files = execFileSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 64 << 20 }).split("\n")
  .filter((f) => f && TEXT.test(f) && !SKIP_DIR.test(f) && !SKIP_FILE.test(f));
ok(files.length > 500, "the repo's files were listed (" + files.length + ")");
const found = [];
for (const f of files) { let t; try { t = readFileSync(f, "utf8"); } catch { continue; } found.push(...hits(f, t)); }
ok(found.length === 0, "no personal names in code, docs, tests or workflows; say \"owner\" instead:\n  " + found.join("\n  "));

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("no_owner_identity: ok (" + files.length + " files)");
