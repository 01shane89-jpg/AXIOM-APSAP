// Make the backup key or the standby list key on the owner's own computer (docs/BACKUP.md, docs/STANDBY.md). Once, from the repo root:
//   node tools/make_backup_key.mjs backup      then keep the private file in a password manager and one offline copy
//   node tools/make_backup_key.mjs standby     then paste the private file into Cloudflare as STANDBY_LIST_KEY and delete it
// The public half goes to tools/backup-key.json (commit that). The private half is written to a file in your home folder and never
// shown. Refuses to replace a key: backups already made could no longer be opened with a new one.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const which = process.argv[2], field = { backup: "pub", standby: "standby" }[which];
if (!field) { console.error("node tools/make_backup_key.mjs backup|standby"); process.exit(2); }
const f = new URL("./backup-key.json", import.meta.url), j = JSON.parse(fs.readFileSync(f, "utf8"));
if (j[field]) { console.error("There is a " + which + " key already. Nothing was changed."); process.exit(1); }
const S = globalThis.crypto.subtle, b64u = (b) => Buffer.from(b).toString("base64url");
const k = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const out = path.join(os.homedir(), "osap-" + which + "-key-PRIVATE.txt");
fs.writeFileSync(out, b64u(await S.exportKey("pkcs8", k.privateKey)) + "\n", { mode: 0o600, flag: "wx" });
j[field] = b64u(await S.exportKey("spki", k.publicKey)); fs.writeFileSync(f, JSON.stringify(j) + "\n");
console.log("The private half is in " + out + ". Do not send it to anyone, Claude included.\nThe public half is in tools/backup-key.json. Commit that file.");
