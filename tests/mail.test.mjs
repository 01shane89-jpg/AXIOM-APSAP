// OSAP's own email: the team invite (tools/mail.mjs). Run from the repo root: node tests/mail.test.mjs
import { mailEnv, inviteMail, sendInvite, smtpOptions } from "../tools/mail.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const memoryStore = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); }, keys: () => [...m.keys()] }; };

const env = mailEnv((k) => ({ OSAP_MAIL_USER: "support@axiom-intelligence-systems.com", OSAP_MAIL_PASS: "abcd efgh ijkl mnop" })[k]);
ok(env.ok && env.pass === "abcdefghijklmnop", "a mailbox and its app password (spaces as Google shows them) switch mail on");
ok(!mailEnv(() => "").ok && !mailEnv((k) => (k === "OSAP_MAIL_USER" ? "support@x.org" : ""))[`ok`] && !mailEnv((k) => (k === "OSAP_MAIL_USER" ? "nope" : "p"))[`ok`], "no mailbox, no password or a bad address: mail is off");
const o = smtpOptions(env);
ok(o.host === "smtp.gmail.com" && o.port === 465 && o.secure === true && o.auth.user === env.user && o.connectionTimeout <= 10e3, "Google Workspace SMTP over TLS, with short timeouts");

const m = inviteMail("https://osap.axiom-intelligence-systems.com/");
ok(m.subject === "Welcome to your OSAP Team plan" && /^Hello,/.test(m.text) && /Axiom Support$/.test(m.text), "the welcome: subject, greeting, signed Axiom Support");
ok(/sign in with this email address/.test(m.text) && /sign up with this address and confirm your email/.test(m.text) && /Press Join team/.test(m.text) && /Settings, then Plan and sign-in, then Team plans and my team/.test(m.text), "the steps: sign in or sign up, Join when asked, and where the invite is if it does not show");
ok(/refund the unused part/.test(m.text) && /just reply to this email/.test(m.text), "it says a personal plan is canceled and refunded, and how to ask");
ok(/<a href="https:\/\/osap\.axiom-intelligence-systems\.com">/.test(m.html) && !/<script/i.test(m.html), "the HTML part links the app and nothing else");

const sent = [], tr = () => ({ sendMail: async (x) => { sent.push(x); } });
const S = memoryStore(), T0 = Date.parse("2026-12-08T03:00:00Z");
ok((await sendInvite({ ok: false }, "a@b.org", "", S, { transport: tr })) === "off" && !sent.length, "mail off: nothing sent");
ok((await sendInvite(env, "a@b.org", "", S)) === "off", "no transport: nothing sent");
ok((await sendInvite(env, "not an address", "", S, { transport: tr })) === "failed" && !sent.length, "a bad address is not sent");
ok((await sendInvite(env, " New@Team.org ", "https://osap.test", S, { transport: tr, now: T0 })) === "sent" && sent.length === 1 && sent[0].to === "new@team.org" && sent[0].replyTo === env.user, "sent once, to the address in lower case, replies to support@");
ok(S.keys().every((k) => /^mailed\/[0-9a-f]{64}$/.test(k)), "the store keeps a hash of the address, never the address");
ok((await sendInvite(env, "new@team.org", "", S, { transport: tr, now: T0 + 3600e3 })) === "recent" && sent.length === 1, "again within 6 hours: not sent");
ok((await sendInvite(env, "new@team.org", "", S, { transport: tr, now: T0 + 7 * 3600e3 })) === "sent" && sent.length === 2, "after 6 hours it may go again");
// support@ is an alias: the account behind it signs in, and people see and answer support@
const own = { OSAP_MAIL_USER: "owner@axiom.test", OSAP_MAIL_PASS: "p" }, two = mailEnv((k) => ({ ...own, OSAP_MAIL_FROM: " support@axiom.test " })[k]), alias = [];
ok((await sendInvite(two, "e@f.org", "", memoryStore(), { transport: () => ({ sendMail: async (x) => { alias.push(x); } }) })) === "sent" && alias[0].from === "Axiom Support <support@axiom.test>" && alias[0].replyTo === "support@axiom.test", "a separate From: people see and answer support@");
ok(smtpOptions(two).auth.user === "owner@axiom.test" && !JSON.stringify(alias[0]).includes("owner@axiom.test"), "the account behind it signs in, and its address is nowhere in the email");
ok(mailEnv((k) => own[k]).from === "owner@axiom.test" && env.from === env.user, "no From set: the account's own address, as before");
ok(["support", "a@b.org, c@d.org", "a@b.org>\r\nBcc: c@d.org"].every((f) => !mailEnv((k) => ({ ...own, OSAP_MAIL_FROM: f })[k]).ok), "a From that is not one address: mail is off, never sent from the account's own address");
const broken = () => ({ sendMail: async () => { const e = new Error("Invalid login"); e.responseCode = 535; throw e; } });
ok((await sendInvite(env, "c@d.org", "", S, { transport: broken, now: T0 })) === "failed", "the mail server refusing gives failed, never a throw");
ok((await sendInvite(env, "c@d.org", "", S, { transport: tr, now: T0 + 60e3 })) === "sent", "a failed send is not counted as sent: the next try goes");

if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all passed");
