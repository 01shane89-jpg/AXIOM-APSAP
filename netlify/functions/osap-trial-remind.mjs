// The one email before a free trial of Full ends (tools/trial.mjs; owner 2026-12-29: "a reminder on day 11"). Runs once an hour on
// the live site, and writes to each account whose trial has reached day 11 and would go back to Free: once, never twice.
// The account is marked as reminded first and the mark taken off again if the email fails (three tries in all), so a crash loses a
// reminder rather than sending it over and over. Without the support@ mailbox (tools/mail.mjs) nothing is marked and nothing is sent; OSAP's own
// screen shows the same reminder either way. Logs hold counts only, never an address.
import { admin } from "@netlify/identity";
import nodemailer from "nodemailer";
import { PRICES, tierOfRoles } from "../../tools/tiers.mjs";
import { earlyAccess, planWithoutTrial } from "../../tools/owner.mjs";
import { reminderDue } from "../../tools/trial.mjs";
import { stripeEnv } from "../../tools/stripe.mjs";
import { mailEnv, smtpOptions, trialMail } from "../../tools/mail.mjs";

const MAX = 20, STOP_MS = 20e3; // a scheduled function has 30 seconds; whoever is left waits for the next hour

/** One run. Everything it touches is passed in, so tests run it with stand-ins. Returns counts. */
export async function remind({ get, identity, transport, now = Date.now(), clock = Date.now }) {
  const env = mailEnv(get), out = { due: 0, sent: 0, failed: 0 };
  if (!env.ok) return { ...out, off: true };
  const began = clock(), owners = get("OSAP_OWNERS"), early = earlyAccess(get), st = stripeEnv(get);
  const selling = !!(st.ok && st.selling !== false && st.prices.full);
  const isDue = (u) => reminderDue(u, planWithoutTrial(u, owners, tierOfRoles, early), now);
  const due = [];
  for (let page = 1; page <= 50; page++) { const b = await identity.listUsers({ page, perPage: 100 }); due.push(...b.filter(isDue)); if (b.length < 100) break; }
  out.due = due.length;
  const mark = async (id, at) => {
    const m = { ...((await identity.getUser(id)).appMetadata || {}) };
    if (!m.osap_trial) return;
    m.osap_trial = { ...m.osap_trial, reminded: at, tries: (Number(m.osap_trial.tries) || 0) + (at ? 1 : 0) }; if (!at) delete m.osap_trial.reminded;
    await identity.updateUser(id, { app_metadata: m });
  };
  let post = null;
  for (const { id } of due.slice(0, MAX)) {
    if (clock() - began > STOP_MS) break;
    let marked = false;
    try {
      const u = await identity.getUser(id);
      if (!isDue(u)) continue; // bought a plan, or reminded, since the list was read
      await mark(id, new Date(now).toISOString()); marked = true;
      post ||= transport(env);
      const x = trialMail(null, u.appMetadata.osap_trial.until, PRICES, selling);
      await post.sendMail({ from: "Axiom Support <" + env.user + ">", to: u.email, replyTo: env.user, subject: x.subject, text: x.text, html: x.html });
      out.sent++;
    } catch (e) {
      out.failed++;
      console.log("osap trial reminder failed", (e && (e.responseCode || e.code)) || "");
      if (marked) await mark(id, null).catch(() => {});
    }
  }
  return out;
}

export default async () => {
  const n = await remind({ get: (k) => Netlify.env.get(k), identity: admin, transport: (env) => nodemailer.createTransport(smtpOptions(env)) });
  console.log("osap trial reminders", n.off ? "mail is not set up" : "due " + n.due + ", sent " + n.sent + ", failed " + n.failed);
  return new Response("ok");
};

export const config = { schedule: "37 * * * *" };
