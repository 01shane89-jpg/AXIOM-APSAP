// Checks electron-builder's self-update feed files (latest.yml, latest-linux.yml, or <channel>.yml for a test or
// pre-release build) in a folder: each must name an installer that is in the same folder, with a matching SHA-512 and
// size. Installed programs read these files from the newest release (desktop/update.js); a wrong name or hash would
// leave them unable to update.
// Usage: node feed-check.mjs <folder> [required feed file ...]   e.g. node feed-check.mjs out latest.yml latest-linux.yml
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const [dir, ...required] = process.argv.slice(2);
if (!dir) { console.error("usage: node feed-check.mjs <folder> [required feed file ...]"); process.exit(2); }
const feeds = fs.readdirSync(dir).filter((f) => f.endsWith(".yml") && f !== "builder-debug.yml");
let fails = 0;
const fail = (m) => { console.error(`FAIL ${m}`); fails++; };
for (const r of required) if (!feeds.includes(r)) fail(`${r} missing`);
if (!feeds.length) fail("no feed file (*.yml) found");
for (const f of feeds) {
  const text = fs.readFileSync(path.join(dir, f), "utf8");
  const get = (k) => (new RegExp(`^${k}:\\s*['"]?([^'"\\n]+?)['"]?\\s*$`, "m").exec(text) || [])[1];
  const version = get("version"), file = get("path"), sha512 = get("sha512");
  if (!version || !file || !sha512) { fail(`${f}: missing version/path/sha512`); continue; }
  const p = path.join(dir, file);
  if (!fs.existsSync(p)) { fail(`${f} names ${file}, which is not here`); continue; }
  const got = crypto.createHash("sha512").update(fs.readFileSync(p)).digest("base64");
  if (got !== sha512) { fail(`${f}: sha512 does not match ${file}`); continue; }
  const size = (/^\s+size:\s*(\d+)/m.exec(text) || [])[1];
  if (size && Number(size) !== fs.statSync(p).size) { fail(`${f}: size does not match ${file}`); continue; }
  console.log(`PASS ${f} -> ${file} (version ${version}, sha512 ok)`);
}
process.exit(fails ? 1 : 0);
