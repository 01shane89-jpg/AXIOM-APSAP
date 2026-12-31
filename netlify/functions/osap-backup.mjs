// The timer of the daily private backup (tools/backup.mjs, docs/BACKUP.md). OFF unless OSAP_BACKUP is "on" and every setting is there.
// 17:20Z starts the long run (osap-backup-run-background.mjs: a timer has 30 seconds, a backup may need minutes). 18:20Z looks for
// today's finished backup and, when there is none, writes to support@ and tries once more. Logs hold no account data.
import nodemailer from "nodemailer";
import { backupEnv, dayOf, runPass } from "../../tools/backup.mjs";
import { r2 } from "../../tools/backup_r2.mjs";
import { mailEnv, smtpOptions } from "../../tools/mail.mjs";
import KEY from "../../tools/backup-key.json" with { type: "json" };

export async function tick({ get, pub, origin, fetchImpl = fetch, bucketFor = r2, transport, now = Date.now() }) {
  const env = backupEnv(get, pub);
  if (!env.on) return "off";
  const tell = async (text) => {
    const m = mailEnv(get); if (!m.ok) { console.error("osap backup: mail is not set up"); return; }
    await transport(m).sendMail({ from: "OSAP backup <" + m.user + ">", to: m.user, subject: "OSAP backup needs a look", text });
  };
  if (!env.ok) { await tell("The daily backup is turned on but not set up. Missing: " + env.missing.join(", ") + "."); return "not set up"; }
  const start = async () => {
    const r = await fetchImpl(new URL("/.netlify/functions/osap-backup-run-background", origin), { method: "POST", headers: { "x-osap-backup-pass": runPass(env.secret, now) } });
    if (r.status !== 202) throw new Error("the backup run did not start (" + r.status + ")");
  };
  if (new Date(now).getUTCHours() < 18) { await start(); return "started"; }
  let done = null, why = "";
  try { done = await bucketFor(env).get("osap/" + dayOf(now) + "/DONE.json"); } catch (e) { why = " " + e.message + "."; }
  if (done) return "done";
  await tell("There is no finished backup for " + dayOf(now) + " (UTC)." + why + " It is being tried once more now. If this comes again tomorrow, see docs/BACKUP.md.");
  await start(); return "missing, tried again";
}

export default async () => {
  console.log("osap backup: " + await tick({ get: (k) => Netlify.env.get(k), pub: KEY.pub, origin: Netlify.env.get("URL"), transport: (m) => nodemailer.createTransport(smtpOptions(m)) }));
  return new Response("ok");
};
export const config = { schedule: "20 17,18 * * *" };
