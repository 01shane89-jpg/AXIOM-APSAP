// Seal and open owner-only files (tools/locked.mjs; format tools/seal_lib.mjs). Used by the locked features' jobs so that
// nothing they publish to the public repository, its live-* branches or GitHub Pages can be read by anyone but the owner.
//   node tools/seal_owner.mjs <file|dir>...                 seal every plain file in place (needs no secret)
//   node tools/seal_owner.mjs --open <file|dir>...          open every file sealed for the owner key, in place; needs
//                                                           OSAP_OWNER_KEY. Without it the files stay sealed (a warning).
//   node tools/seal_owner.mjs --open --drop <file|dir>...   as --open, but a file that cannot be opened is deleted, so a job
//                                                           reading its earlier state starts afresh instead of misreading
//                                                           ciphertext (for the temporary "previous output" folders)
//   node tools/seal_owner.mjs --check <file|dir>...         change nothing; fail if any file is plain
// The private key is never printed or written anywhere by this script.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { seal, open, isSealed, unb64u, envelope, contentHash, fingerprint } from "./seal_lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const OWNER_PUB = JSON.parse(fs.readFileSync(path.join(HERE, "owner-key.json"), "utf8")).pub;

function walk(p, acc) {
  if (!fs.existsSync(p)) return acc;
  if (fs.statSync(p).isDirectory()) for (const e of fs.readdirSync(p)) walk(path.join(p, e), acc);
  else acc.push(p);
  return acc;
}
const sealedFile = (f) => isSealed(fs.readFileSync(f).subarray(0, 32).toString("latin1"));

// The committed copy of a file, when it is in a git checkout (null otherwise), so a file rebuilt unchanged keeps its sealed copy
// (the envelope's "h") instead of every run committing fresh ciphertext; on the orphan live-* branches there is none.
function committed(f) {
  try {
    const dir = path.dirname(path.resolve(f));
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const rel = path.relative(top, path.resolve(f)).split(path.sep).join("/");
    return execFileSync("git", ["show", "HEAD:" + rel], { cwd: top, encoding: "utf8", maxBuffer: 256 << 20, stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) { return null; }
}
export async function sealFiles(files, pub = OWNER_PUB, { prev = committed } = {}) {
  if (!pub) throw new Error("seal_owner: tools/owner-key.json has no public key");
  const fp = await fingerprint(pub);
  let n = 0, kept = 0;
  for (const f of files) {
    if (sealedFile(f)) continue;
    const buf = fs.readFileSync(f), name = path.basename(f), old = prev ? prev(f) : null, env = old && envelope(old);
    if (env && env.h === (await contentHash(name, buf)) && env.r.length === 1 && env.r[0].f === fp) { fs.writeFileSync(f, old); kept++; continue; }
    fs.writeFileSync(f, await seal(buf, [pub], name));
    n++;
  }
  return n;
}
export async function loadOwnerPriv(pk) {
  if (!pk) return null;
  return globalThis.crypto.subtle.importKey("pkcs8", unb64u(String(pk).trim()), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
}
export async function openFiles(files, priv, { drop = false, pub = OWNER_PUB } = {}) {
  let opened = 0, dropped = 0, kept = 0;
  for (const f of files) {
    if (!sealedFile(f)) continue;
    let plain = null;
    if (priv) { try { plain = await open(fs.readFileSync(f, "utf8"), priv, pub); } catch (e) { plain = null; } }
    if (plain) { fs.writeFileSync(f, plain); opened++; }
    else if (drop) { fs.unlinkSync(f); dropped++; }
    else kept++;
  }
  return { opened, dropped, kept };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const OPEN = args.includes("--open"), DROP = args.includes("--drop"), CHECK = args.includes("--check");
  const files = args.filter((a) => !a.startsWith("--")).flatMap((p) => walk(p, []));
  if (CHECK) {
    const plain = files.filter((f) => !sealedFile(f));
    if (plain.length) { console.error("seal_owner --check: owner-only files are readable:\n  " + plain.slice(0, 40).join("\n  ")); process.exit(1); }
    console.log(`seal_owner --check: ${files.length} owner-only files sealed`);
  } else if (OPEN) {
    const priv = await loadOwnerPriv(process.env.OSAP_OWNER_KEY);
    if (!priv) console.warn("seal_owner --open: OSAP_OWNER_KEY is not set; sealed files " + (DROP ? "are dropped (the job starts afresh)" : "stay sealed"));
    const r = await openFiles(files, priv, { drop: DROP });
    console.log(`seal_owner --open: ${r.opened} opened, ${r.dropped} dropped, ${r.kept} left sealed`);
  } else {
    console.log(`seal_owner: ${await sealFiles(files)} sealed`);
  }
}
