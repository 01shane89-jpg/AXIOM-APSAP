// The one email before a free trial of Full ends (tools/trial.mjs; owner 2026-12-29: "a reminder on day 11"). Runs once an hour on
// the live site, and writes to each account whose trial has reached day 11 and would go back to Free: once, never twice.
// The account is marked as reminded first and the mark taken off again if the email fails (three tries in all), so a crash loses a
// reminder rather than sending it over and over. Without the support@ mailbox (tools/mail.mjs) nothing is marked and nothing is sent; OSAP's own
// screen shows the same reminder either way. Logs hold counts only, never an address.
// The same run looks after trials while checkout is paused (owner 2026-12-31; tools/trial.mjs pauseStep), with or without the mailbox: one
// about to end is kept on, and once checkout is open again it gets seven more days and a notice. No reminder goes out during a pause,
// because the date in it might not hold.
import { admin } from "@netlify/identity";
import nodemailer from "nodemailer";
import { PRICES, tierOfRoles } from "../../tools/tiers.mjs";
import { earlyAccess, planWithoutTrial } from "../../tools/owner.mjs";
import { checkoutPaused, pauseStep, reminderDue } from "../../tools/trial.mjs";
import { stripeEnv } from "../../tools/stripe.mjs";
import { mailEnv, smtpOptions, trialMail } from "../../tools/mail.mjs";

const MAX = 20, STOP_MS = 20e3; // a scheduled function has 30 seconds; whoever is left waits for the next hour

/** One run. Everything it touches is passed in, so tests run it with stand-ins. Returns counts. */
export async function remind({ get, identity, transport, now = Date.now(), clock = Date.now }) {
  const env = mailEnv(get), out = { due: 0, sent: 0, failed: 0, held: 0, released: 0 }, paused = checkoutPaused(get);
  const began = clock(), owners = get("OSAP_OWNERS"), early = earlyAccess(get), st = stripeEnv(get);
  const selling = !!(st.ok && !paused && st.selling !== false && st.prices.full);
  const base = (u) => planWithoutTrial(u, owners, tierOfRoles, early);
  const isDue = (u) => !paused && reminderDue(u, base(u), now), step = (u) => pauseStep(u.appMetadata, base(u), { paused, selling, now });
  const all = [];
  for (let page = 1; page <= 50; page++) { const b = await identity.listUsers({ page, perPage: 100 }); all.push(...b); if (b.length < 100) break; }
  // the pause first: a person's access matters more than an email
  for (const { id } of all.filter(step)) {
    if (clock() - began > STOP_MS) break;
    try {
      const u = await identity.getUser(id), next = step(u);
      if (!next) continue;
      await identity.updateUser(id, { app_metadata: { ...u.appMetadata, osap_trial: next } });
      const seen = all.find((x) => x.id === id); seen.appMetadata = { ...u.appMetadata, osap_trial: next }; // a notice can go out in this same run
      if (next.released) out.released++; else out.held++;
    } catch { out.failed++; console.log("osap trial pause step failed"); }
  }
  if (!env.ok) return { ...out, off: true };
  const due = all.filter(isDue);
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
      const x = trialMail(null, u.appMetadata.osap_trial.until, PRICES, selling, !!u.appMetadata.osap_trial.released);
      await post.sendMail({ from: "Axiom Support <" + env.from + ">", to: u.email, replyTo: env.from, subject: x.subject, text: x.text, html: x.html });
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
  if (n.held || n.released) console.log("osap trials, checkout pause: kept on " + n.held + ", given seven days " + n.released);
  console.log("osap trial reminders", n.off ? "mail is not set up" : "due " + n.due + ", sent " + n.sent + ", failed " + n.failed);
  return new Response("ok");
};

export const config = { schedule: "37 * * * *" };
