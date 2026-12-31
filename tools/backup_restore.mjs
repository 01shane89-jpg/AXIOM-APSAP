// Check or restore an OSAP backup on the owner's own computer (docs/BACKUP.md). The folder is one day's backup downloaded from the
// bucket (DONE.json and the run's folder); the key file holds the backup key's private half and is only read.
//   node tools/backup_restore.mjs check <folder> <key file>
//       opens everything, compares every hash and count, and prints counts only
//   node tools/backup_restore.mjs restore <folder> <key file> <Netlify site id> [--with-locked]
//       the same check first, then copies the stores into that site. Refused for OSAP's live sites, and for a site whose stores are
//       not empty. NETLIFY_AUTH_TOKEN must be set. Accounts deleted before the backup's newest deletion record stay deleted.
//       Accounts themselves are counted, not created: see "Accounts" in docs/BACKUP.md.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readBackup, KEEP, LOCKED_STORES } from "./backup.mjs";
import { recordKey } from "./account_delete.mjs";
import { unb64u } from "./seal_lib.mjs";

/** target: { name, url, custom_domain } of the site to write to, store(name) its stores. Returns counts. */
export async function restore({ done, read, priv, pub, target, store, locked = false }) {
  const where = [target.name, target.url, target.custom_domain, ...(target.domain_aliases || [])].join(" ");
  if (!/^osap-restore-test-/.test(target.name || "") || /axiom-intelligence-systems\.com/.test(where)) throw new Error("refused: the site's name must start with osap-restore-test- and it must not serve an OSAP address");
  await readBackup({ done, read, priv, pub }); // all of it is sound before anything is written
  for (const n of KEEP) if ((await store(n).list()).blobs.length) throw new Error("refused: that site already holds " + n);
  const gone = new Set(), users = [], out = { stores: 0, records: 0, accounts: 0, deleted: 0, lockedLeft: 0 }, seen = new Set();
  await readBackup({ done, read, priv, pub, each: async (r) => {
    if (r.store === "identity") { users.push(r.key); return; }
    if (r.store === "osap-deletions") gone.add(r.key);
    if (LOCKED_STORES.includes(r.store) && !locked) { out.lockedLeft++; return; }
    await store(r.store).set(r.key, r.data.buffer.slice(r.data.byteOffset, r.data.byteOffset + r.data.length), { metadata: r.metadata });
    seen.add(r.store); out.records++;
  } });
  for (const id of users) if (gone.has(await recordKey(id))) out.deleted++; else out.accounts++;
  out.stores = seen.size; return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, dir, keyFile, site] = process.argv.slice(2);
  if (!/^(check|restore)$/.test(cmd || "") || !dir || !keyFile || (cmd === "restore" && !site)) { console.error("node tools/backup_restore.mjs check|restore <folder> <key file> [Netlify site id]"); process.exit(2); }
  const pub = JSON.parse(fs.readFileSync(new URL("./backup-key.json", import.meta.url), "utf8")).pub;
  const priv = await globalThis.crypto.subtle.importKey("pkcs8", unb64u(fs.readFileSync(keyFile, "utf8").trim()), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const done = JSON.parse(fs.readFileSync(path.join(dir, "DONE.json"), "utf8"));
  const read = async (k) => { if (!/^[\w-]+\/\d{4}\.sealed$/.test(k)) throw new Error("unexpected file name in DONE.json"); return fs.readFileSync(path.join(dir, k)); };
  try {
    if (cmd === "check") console.log("The backup of " + done.day + " is complete and opens. Records:\n" + JSON.stringify(await readBackup({ done, read, priv, pub }), null, 1));
    else {
      const token = process.env.NETLIFY_AUTH_TOKEN; if (!token) throw new Error("NETLIFY_AUTH_TOKEN is not set");
      const r = await fetch("https://api.netlify.com/api/v1/sites/" + encodeURIComponent(site), { headers: { authorization: "Bearer " + token } });
      if (!r.ok) throw new Error("Netlify does not know that site (" + r.status + ")");
      const { getStore } = await import(new URL("../netlify/node_modules/@netlify/blobs/dist/main.js", import.meta.url));
      console.log("Restored: " + JSON.stringify(await restore({ done, read, priv, pub, target: await r.json(), locked: process.argv.includes("--with-locked"), store: (name) => getStore({ name, siteID: site, token, consistency: "strong" }) })));
    }
  } catch (e) { console.error("Stopped: " + e.message); process.exit(1); }
}
