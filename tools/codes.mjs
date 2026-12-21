// Beta tester codes (owner 2026-10-18: "I need full unlock access codes for my beta testers"). The owner makes a code in
// Settings > Users; a signed-in account that enters it gets Full until the code's end date or until the owner turns it off.
// Each code works once, and only for the account the owner picked from the existing users when making it (Shane
// 2026-10-27: "Have the email it's for field only populate from the existing users"), so a forwarded code is no use to
// anyone else. Codes made before that have no account and still go to the first account that uses them. Only a hash of
// the code is stored (netlify/functions/osap-codes.mjs keeps the records in Netlify
// Blobs), so the store never holds a usable code, and nothing about codes is in the public repo. The grant is
// app_metadata.osap_beta on the account, which tools/owner.mjs planOf() reads; the Stripe webhook keeps it (tools/stripe.mjs applyPlan).
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 letters and digits, without 0/O and 1/I, so a code reads out loud
export const MAX_CODES = 500;
const rnd = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** A new code, OSAP-XXXX-XXXX-XXXX: 12 random characters, 60 bits. */
export function newCode(rand = rnd) {
  let s = "";
  for (const x of rand(12)) s += ALPHA[x & 31];
  return "OSAP-" + s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8, 12);
}
/** The code as typed, without dashes, spaces, case or the OSAP- prefix. */
export function normalise(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^OSAP(?=[A-Z0-9]{12}$)/, "");
}
/** The record's key: the code's SHA-256, never the code itself. */
export async function codeId(code) {
  const h = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode("osap-code:" + normalise(code))));
  return Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}
/** A beta grant that is still on. */
export function betaActive(meta, now = Date.now()) {
  const b = meta && meta.osap_beta;
  return !!(b && b.id && (!b.until || Date.parse(b.until) > now));
}
/** The end date the owner typed (YYYY-MM-DD, end of that day Zulu), or null for no end. Refuses the past and over 2 years. */
export function endOf(day, now = Date.now()) {
  if (day == null || day === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) throw new Error("The end date is not a date.");
  const t = Date.parse(day + "T23:59:59Z");
  if (!(t > now)) throw new Error("The end date has passed.");
  if (t > now + 731 * 864e5) throw new Error("Pick an end date within two years.");
  return new Date(t).toISOString();
}

/* store: { getWithMetadata(key, {type:"json"}) -> {data, etag} | null, setJSON(key, value, {onlyIfNew|onlyIfMatch}) ->
   {modified}, list() -> {blobs: [{key}]}, get(key, {type:"json"}) } (Netlify Blobs) */

/** The existing account with this email (any case), from the Identity admin API, or null. Codes are made only for an
    account that is already there: the owner picks it from the Users list, and this check stops anything else. */
export async function findAccount(identity, email) {
  const want = String(email || "").trim().toLowerCase();
  if (!want || want.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(want)) return null;
  for (let page = 1; page <= 50; page++) {
    const batch = await identity.listUsers({ page, perPage: 100 });
    const u = batch.find((x) => String(x.email || "").toLowerCase() === want);
    if (u) return u.id && u.email ? { uid: String(u.id), email: String(u.email) } : null;
    if (batch.length < 100) return null;
  }
  return null;
}
/** Makes a code for one existing account, forUser {uid, email} (the caller has checked the account exists). Returns the
    code (shown to the owner once) and its record. */
export async function makeCode(store, { note, until }, forUser, now = Date.now(), rand = rnd) {
  if (!forUser || !forUser.uid || !forUser.email) throw new Error("Pick the account the code is for.");
  const { blobs } = await store.list();
  if (blobs.length >= MAX_CODES) throw new Error("There are already " + MAX_CODES + " codes. Turn off old ones first.");
  const code = newCode(rand), id = await codeId(code);
  const rec = { id, note: String(note || "").trim().slice(0, 80), last4: code.slice(-4), made: new Date(now).toISOString(), until: endOf(until, now), forUid: String(forUser.uid), forEmail: String(forUser.email), usedBy: null, usedAt: null, off: false };
  const r = await store.setJSON(id, rec, { onlyIfNew: true });
  if (r && r.modified === false) throw new Error("Try again.");
  return { code, rec };
}
/** Every code's record, newest first. */
export async function listCodes(store) {
  const { blobs } = await store.list();
  const recs = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  return recs.filter(Boolean).sort((a, b) => String(b.made).localeCompare(String(a.made)));
}
/** Uses a code for an account. The same answer for a code that never existed, was used, was turned off, has ended or is
    for another account, so a guess learns nothing. Single use holds under two tries at once: the write only lands on the record as it was read. */
export async function redeemCode(store, code, user, now = Date.now()) {
  const bad = new Error("That code is not valid, or it was already used.");
  if (normalise(code).length !== 12) throw bad;
  const id = await codeId(code), got = await store.getWithMetadata(id, { type: "json" });
  const rec = got && got.data;
  if (!rec || rec.off || rec.usedBy || (rec.until && Date.parse(rec.until) <= now) || (rec.forUid && rec.forUid !== String(user.id))) throw bad;
  const next = { ...rec, usedBy: { uid: user.id, email: user.email || "" }, usedAt: new Date(now).toISOString() };
  const r = await store.setJSON(id, next, got.etag ? { onlyIfMatch: got.etag } : {});
  if (r && r.modified === false) throw bad;
  return next;
}
/** Turns a code off. Returns the record, so the caller can take Full away from the account that used it. */
export async function revokeCode(store, id) {
  if (!/^[0-9a-f]{32}$/.test(String(id))) throw new Error("No such code.");
  const rec = await store.get(id, { type: "json" });
  if (!rec) throw new Error("No such code.");
  const next = { ...rec, off: true };
  await store.setJSON(id, next);
  return next;
}
/** Turns a code off and takes Full away from the account that used it, if that account's grant is still this code.
    `ids` is the Identity admin API ({ getUser, updateUser }). Returns { rec, cleared, user } (user = the account that used
    it, as Identity returned it, or null). Shared by the owner's in-app list (netlify/functions/osap-codes.mjs) and the team
    site's Users page (netlify/functions/osap-staff-users.mjs). */
export async function turnOffCode(store, ids, id) {
  const rec = await revokeCode(store, id);
  let cleared = false, user = null;
  if (rec.usedBy && rec.usedBy.uid) {
    user = await ids.getUser(rec.usedBy.uid).catch(() => null);
    const m = (user && (user.appMetadata || user.app_metadata)) || {};
    if (user && m.osap_beta && m.osap_beta.id === rec.id) {
      const { osap_beta, ...rest } = m;
      await ids.updateUser(rec.usedBy.uid, { app_metadata: { ...rest, osap_beta: null } });
      cleared = true;
    }
  }
  return { rec, cleared, user };
}
/** A record as the owner's list shows it: the note, the code's last four characters, dates and who used it. */
export function codeRow(rec, now = Date.now()) {
  const state = rec.off ? "off" : rec.until && Date.parse(rec.until) <= now ? "ended" : rec.usedBy ? "in use" : "not used yet";
  return { id: rec.id, note: rec.note || "", forEmail: rec.forEmail || null, last4: rec.last4 || "", made: rec.made, until: rec.until, usedBy: rec.usedBy ? rec.usedBy.email : null, usedAt: rec.usedAt, state };
}
/** One line about a code for the admin audit log: never the code, only its last four characters, its note and its end. */
export function codeDetail(rec) {
  return "code ..." + (rec.last4 || "") + (rec.note ? ", for " + rec.note : "") + ", ends " + (rec.until ? String(rec.until).slice(0, 10) : "never");
}
