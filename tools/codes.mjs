// Beta tester codes (owner 2026-10-18: "I need full unlock access codes for my beta testers"). The owner makes a code in
// Settings > Users; a signed-in account that enters it gets Full until the code's end date or until the owner turns it off.
// Each code works once, and only for the account the owner picked from the existing users when making it (owner
// 2026-10-27: "Have the email it's for field only populate from the existing users"), so a forwarded code is no use to
// anyone else. Codes made before that have no account and still go to the first account that uses them. Only a hash of
// the code is stored (netlify/functions/osap-codes.mjs keeps the records in Netlify
// Blobs), so the store never holds a usable code, and nothing about codes is in the public repo. The grant is
// app_metadata.osap_beta on the account, which tools/owner.mjs planOf() reads; the Stripe webhook keeps it (tools/stripe.mjs applyPlan).
//
// Two kinds of code (owner 2026-12-28: "For beta testers- I want a specific code for them and they get the QA button. And if
// they go inactive or don't submit a QA for 7 consecutive days there code expires"):
//   OSAP-…  Full only, until its end date or until it is turned off, as before
//   BETA-…  a beta tester: Full and the QA button (tools/qa_notes.mjs qaRole), for as long as a QA note comes in at least every
//           TESTER_DAYS days. The clock starts when the code is used and starts again with each note. A note can only be sent
//           from inside the app, so someone who stops opening OSAP runs out by the same clock.
// The end is worked out from the times on the account each time it is read, so nothing has to run for a code to end, and an
// ended code stays ended: the person needs a new one. A tester never reaches the owner-only locked features.
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 letters and digits, without 0/O and 1/I, so a code reads out loud
export const MAX_CODES = 500;
export const TESTER_DAYS = 7;
const rnd = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** A new code, OSAP-XXXX-XXXX-XXXX (BETA-… for a beta tester): 12 random characters, 60 bits. */
export function newCode(rand = rnd, tester = false) {
  let s = "";
  for (const x of rand(12)) s += ALPHA[x & 31];
  return (tester ? "BETA-" : "OSAP-") + s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8, 12);
}
/** The code as typed, without dashes, spaces, case or the OSAP- or BETA- prefix. */
export function normalise(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(?:OSAP|BETA)(?=[A-Z0-9]{12}$)/, "");
}
/** The record's key: the code's SHA-256, never the code itself. */
export async function codeId(code) {
  const h = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode("osap-code:" + normalise(code))));
  return Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}
/** What a used code puts on the account (app_metadata.osap_beta). */
export function grantOf(rec) {
  return { id: rec.id, until: rec.until, at: rec.usedAt, ...(rec.tester ? { tester: true } : {}) };
}
/** When a beta tester's access ends, in ms: TESTER_DAYS after the last QA note (or after the code was used, before the first
    note), or the code's end date when that is sooner. NaN when the times cannot be read, which counts as ended. */
export function testerEnds(b) {
  const last = Date.parse((b && (b.qaAt || b.at)) || ""), end = b && b.until ? Date.parse(b.until) : Infinity;
  return Math.min(last + TESTER_DAYS * 864e5, end);
}
/** A beta grant that is still on. */
export function betaActive(meta, now = Date.now()) {
  const b = meta && meta.osap_beta;
  if (!b || !b.id) return false;
  return b.tester ? testerEnds(b) > now : !b.until || Date.parse(b.until) > now;
}
/** A beta tester whose code is still on: Full and the QA button. */
export function testerActive(meta, now = Date.now()) {
  return !!(meta && meta.osap_beta && meta.osap_beta.tester) && betaActive(meta, now);
}
/** When a beta tester's code ended (ISO), or null: not a tester, or still on. */
export function testerEnded(meta, now = Date.now()) {
  const b = meta && meta.osap_beta;
  if (!b || !b.id || !b.tester || betaActive(meta, now)) return null;
  const t = testerEnds(b);
  return new Date(Number.isFinite(t) ? t : now).toISOString();
}
/** A QA note came in: starts the tester's TESTER_DAYS again. The account is read afresh, so a code turned off or run out a
    moment ago stays that way. Returns false when there is no tester code on to extend; throws when the account does not save. */
export async function stampTester(ids, uid, now = Date.now()) {
  const u = await ids.getUser(uid), m = (u && (u.appMetadata || u.app_metadata)) || {};
  if (!testerActive(m, now)) return false;
  await ids.updateUser(uid, { app_metadata: { ...m, osap_beta: { ...m.osap_beta, qaAt: new Date(now).toISOString() } } });
  return true;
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
export async function makeCode(store, { note, until, tester }, forUser, now = Date.now(), rand = rnd) {
  if (!forUser || !forUser.uid || !forUser.email) throw new Error("Pick the account the code is for.");
  const { blobs } = await store.list();
  if (blobs.length >= MAX_CODES) throw new Error("There are already " + MAX_CODES + " codes. Turn off old ones first.");
  const code = newCode(rand, tester === true), id = await codeId(code);
  const rec = { id, note: String(note || "").trim().slice(0, 80), last4: code.slice(-4), made: new Date(now).toISOString(), until: endOf(until, now), forUid: String(forUser.uid), forEmail: String(forUser.email), usedBy: null, usedAt: null, off: false, ...(tester === true ? { tester: true } : {}) };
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
/** The accounts' own osap_beta for the beta tester codes in use, by code id: that is where the last QA note is kept. An
    account that cannot be read is left out, and its row says so. */
export async function testerGrants(ids, recs) {
  const out = new Map();
  await Promise.all(recs.filter((r) => r.tester && r.usedBy && !r.off).map(async (r) => {
    try { const u = await ids.getUser(r.usedBy.uid); out.set(r.id, (u && (u.appMetadata || u.app_metadata) || {}).osap_beta || null); } catch (e) { /* the row says not checked */ }
  }));
  return out;
}
/** A record as the owner's list shows it: the note, the code's last four characters, dates and who used it. For a beta
    tester's code, `grants` (testerGrants) gives the last QA note and when the code runs out. */
export function codeRow(rec, now = Date.now(), grants = null) {
  let state = rec.off ? "off" : rec.until && Date.parse(rec.until) <= now ? "ended" : rec.usedBy ? "in use" : "not used yet", lastNote = null, runsOut = null;
  if (rec.tester && state === "in use") {
    const g = grants && grants.get(rec.id);
    if (g == null && !(grants && grants.has(rec.id))) state = "not checked";
    else if (!g || g.id !== rec.id) state = "ended"; // another code took its place on the account
    else {
      lastNote = g.qaAt || null; runsOut = new Date(testerEnds(g) || now).toISOString();
      if (!betaActive({ osap_beta: g }, now)) state = "expired";
    }
  }
  return { tester: !!rec.tester, lastNote, runsOut, id: rec.id, note: rec.note || "", forEmail: rec.forEmail || null, last4: rec.last4 || "", made: rec.made, until: rec.until, usedBy: rec.usedBy ? rec.usedBy.email : null, usedAt: rec.usedAt, state };
}
/** One line about a code for the admin audit log: never the code, only its last four characters, its note and its end. */
export function codeDetail(rec) {
  return (rec.tester ? "beta tester code ..." : "code ...") + (rec.last4 || "") + (rec.note ? ", for " + rec.note : "") + ", ends " + (rec.until ? String(rec.until).slice(0, 10) : "never");
}
