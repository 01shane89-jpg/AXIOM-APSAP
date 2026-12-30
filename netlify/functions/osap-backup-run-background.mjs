// The long run of the daily private backup, started by osap-backup.mjs and by nothing else: without that timer's pass, or while the
// backup is off, it reads nothing and leaves. "-background" in the name gives it 15 minutes. It never answers with data: Netlify
// replies 202 to every caller before this runs. Logs hold counts only.
import { admin } from "@netlify/identity";
import { getStore, listStores } from "@netlify/blobs";
import nodemailer from "nodemailer";
import { backupEnv, passOk, runBackup, saveStandbyList, lastBefore, concerns } from "../../tools/backup.mjs";
import { r2 } from "../../tools/backup_r2.mjs";
import { isOwner } from "../../tools/owner.mjs";
import { mailEnv, smtpOptions } from "../../tools/mail.mjs";
import KEY from "../../tools/backup-key.json" with { type: "json" };

export async function run({ get, pub, standbyPub, pass, identity, store, names, bucketFor = r2, transport, now = Date.now() }) {
  const env = backupEnv(get, pub);
  if (!env.ok || !passOk(env.secret, pass, now)) return "refused";
  const bucket = bucketFor(env), done = await runBackup({ identity, store, names, bucket, pub, now });
  // the standby's small sign-in list, only once the standby has a key and a bucket of its own (docs/STANDBY.md)
  const sb = get("BACKUP_R2_STANDBY_BUCKET");
  if (standbyPub && sb) await saveStandbyList({ identity, bucket: bucketFor({ ...env, bucket: sb }), pub: standbyPub, isOwner: (u) => isOwner(u, get("OSAP_OWNERS")), now });
  if (done.already) return "already done";
  const bad = concerns(done, await lastBefore(bucket, now)), m = mailEnv(get);
  if (bad.length && m.ok) await transport(m).sendMail({ from: "OSAP backup <" + m.user + ">", to: m.user, subject: "OSAP backup needs a look",
    text: "Today's backup was saved, but something in it changed more than expected:\n\n" + bad.join("\n") + "\n\nEarlier backups are kept for at least 30 days." });
  return "saved " + Object.values(done.counts).reduce((a, b) => a + b, 0) + " records in " + done.parts.length + " files" + (bad.length ? ", " + bad.length + " to look at" : "");
}

export default async (req) => {
  try {
    console.log("osap backup run: " + await run({ get: (k) => Netlify.env.get(k), pub: KEY.pub, standbyPub: KEY.standby, pass: req.headers.get("x-osap-backup-pass"), identity: admin,
      store: (name) => getStore({ name, consistency: "strong" }), names: async () => (await listStores()).stores, transport: (m) => nodemailer.createTransport(smtpOptions(m)) }));
  } catch (e) { console.error("osap backup run failed: " + ((e && e.message) || "error")); } // the 18:20Z look finds no backup and writes
};
