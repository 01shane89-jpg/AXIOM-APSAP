// OSAP's own email (Shane 2026-12-08: team invites "should be automatic", from support@, "one email to each that is the generic
// welcome and instructions"). The only email OSAP sends itself is the team invite; Stripe (Link) sends receipts, Netlify
// Identity sends sign-up and password emails.
//
// Sent through Google Workspace's SMTP server as the support@ mailbox, with an app password for that mailbox:
//   OSAP_MAIL_USER  the mailbox, e.g. support@axiom-intelligence-systems.com
//   OSAP_MAIL_PASS  its Google app password (16 letters; Google Account > Security > 2-Step Verification > App passwords)
// Without both, nothing is sent and the invite still works: the person sees it when they sign in.
//
// The message is the same generic text for everyone: no names, no team name, nothing the inviting admin typed, so an invite
// cannot be used to put someone else's words in OSAP's mail. Logs never carry the address.

const HOST = "smtp.gmail.com", PORT = 465;
const COOLDOWN_MS = 6 * 3600e3; // one invite email per address per 6 hours, however often it is invited again

export function mailEnv(get) {
  const user = String(get("OSAP_MAIL_USER") || "").trim(), pass = String(get("OSAP_MAIL_PASS") || "").replace(/\s+/g, "");
  return { ok: !!(user && pass && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(user)), user, pass };
}

/** The invite email: { subject, text, html }. origin: the app's address, e.g. https://osap.axiom-intelligence-systems.com */
export function inviteMail(origin) {
  const app = String(origin || "https://osap.axiom-intelligence-systems.com").replace(/\/+$/, "");
  const lines = [
    "Hello,",
    "",
    "Welcome to OSAP. Your team has added you to its OSAP Team plan, which gives you full access at no cost to you.",
    "",
    "To join:",
    "1. Open OSAP at " + app + " and sign in with this email address. If you don't have an OSAP login on it yet, sign up with this address and confirm your email.",
    "2. OSAP asks you to join your team as soon as you sign in. Press Join team.",
    "",
    "That's it. Your Team access starts as soon as you join, and OSAP shows you around your team's tools.",
    "If you already pay for your own OSAP plan, we cancel it when you join and refund the unused part. You don't need to do anything.",
    "",
    "If the invite doesn't show, go to Settings, then Plan and sign-in, then Team plans and my team, and press Join.",
    "If you have any questions, just reply to this email.",
    "",
    "Axiom Support",
  ];
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const html = lines.map((l) => (l ? "<p style=\"margin:0 0 8px\">" + esc(l).replace(esc(app), '<a href="' + esc(app) + '">' + esc(app) + "</a>") + "</p>" : "")).join("");
  return { subject: "Welcome to your OSAP Team plan", text: lines.join("\n"), html: '<div style="font:15px/1.5 Arial,sans-serif;color:#222">' + html + "</div>" };
}

async function hash(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("osap-mail:" + s));
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * Send the invite email to one address, at most once per address per COOLDOWN_MS (store: a Netlify Blobs store; the key holds
 * only a hash of the address and the time). Returns "sent", "recent" (sent lately, not again), "off" (no mailbox set up) or
 * "failed". Never throws. transport(env): returns a nodemailer-style { sendMail } (tests pass a stand-in).
 */
export async function sendInvite(env, to, origin, store, { transport, now = Date.now() } = {}) {
  if (typeof transport !== "function") return "off";
  if (!env || !env.ok) return "off";
  const addr = String(to || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr) || addr.length > 254) return "failed";
  const key = "mailed/" + (await hash(addr));
  try {
    const last = store ? await store.get(key, { type: "json" }) : null;
    if (last && now - Date.parse(last.at) < COOLDOWN_MS) return "recent";
    const m = inviteMail(origin);
    await (await transport(env)).sendMail({ from: "Axiom Support <" + env.user + ">", to: addr, replyTo: env.user, subject: m.subject, text: m.text, html: m.html });
    if (store) await store.setJSON(key, { at: new Date(now).toISOString() });
    return "sent";
  } catch (e) {
    console.log("osap mail: invite email failed", (e && (e.responseCode || e.code)) || "");
    return "failed";
  }
}

/** The SMTP settings for nodemailer.createTransport (the function that sends imports nodemailer itself, so its bundle has it). */
export function smtpOptions(env) {
  return { host: HOST, port: PORT, secure: true, auth: { user: env.user, pass: env.pass }, connectionTimeout: 10e3, greetingTimeout: 10e3, socketTimeout: 15e3 };
}
