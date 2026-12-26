// One question to people outside the company, asked once: "What did you come here to do?" (owner 2026-12-25, "Yes to all
// recomended actions in the ceo brief"). netlify/functions/osap-why.mjs carries it out, assets/osap-why.js shows it.
//
// SWITCHED OFF until the owner has approved the exact words. The environment variable OSAP_WHY_ASK must hold APPROVAL below, a
// fingerprint of WORDS. Unset, or set for other words, nobody is asked: changing one letter of WORDS switches the question off
// until the new words are approved. See the fingerprint: node tools/why_ask.mjs
//
// Asked once per account, on whichever device comes first. The record is written just before the card is drawn, so a second
// tab or device, a skip or a closed page never brings it back. Nothing in it is about price.
//   w/<hash of the account id>   { id, state: "shown" | "skipped", at }                       no words, no email
//                                { id, state: "answered", at, email, joined, text }           once an answer is sent
// Kept in the Netlify Blobs store "osap-why", never in the repository or a log. Only the owner can read the answers. An
// account's record goes when the account is deleted (netlify/functions/osap-delete-account.mjs); the owner can delete any.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { qaRole } from "./qa_notes.mjs";
import { cleanText } from "./reviews.mjs";

export const STORE = "osap-why";
export const SWITCH = "OSAP_WHY_ASK";
export const MAX_TEXT = 300;

/** Every word the person sees. The page draws these and has no words of its own. */
export const WORDS = Object.freeze({
  title: "What did you come here to do?",
  intro: "A few words is plenty. Your answer helps us decide what to build next.",
  note: "We ask once. Only Axiom staff read your answer, and they see your account email with it. Please leave out anything sensitive.",
  privacy: "Privacy",
  send: "Send",
  skip: "Skip",
  empty: "Type a few words, or press Skip.",
  thanks: "Thank you. We have your answer.",
  failed: "That did not send. Your words are still here, so please try again.",
});
export const fingerprint = (words) => createHash("sha256").update(JSON.stringify(words)).digest("hex").slice(0, 12);
export const APPROVAL = fingerprint(WORDS);
export const switchedOn = (get) => String(get(SWITCH) || "").trim() === APPROVAL;

/** An account made less than a day ago is new: it is asked after its first few minutes. Everyone else is asked soon after opening OSAP. */
export const NEW_FOR_MS = 24 * 3600e3, WAIT_NEW_S = 240, WAIT_S = 25;
const createdOf = (u) => u.created_at || u.createdAt || null;
export function waitFor(u, now = Date.now()) {
  const made = Date.parse(createdOf(u) || "");
  return made && now - made < NEW_FOR_MS ? WAIT_NEW_S : WAIT_S;
}

const COMPANY = /@axiom-intelligence-systems\.com$/i;
/** Someone outside the company: not the owner, support or QA staff, and not a company mailbox. */
export function isOutside(u, ownersCsv) {
  return !!(u && u.id) && !qaRole(u, ownersCsv) && !COMPANY.test(String(u.email || "").trim());
}

export class WhyError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const whyId = (uid) => createHash("sha256").update("osap-why:" + String(uid)).digest("hex").slice(0, 32);
const keyOf = (uid) => "w/" + whyId(uid);

/** Whether to ask this account: null, or the words and how long to wait first. */
export async function offer(store, u, now = Date.now()) {
  if (await store.get(keyOf(u.id), { type: "json" })) return null;
  return { words: WORDS, max: MAX_TEXT, wait: waitFor(u, now) };
}
/** Take the one time this account is asked. True for the first caller only. */
export async function claim(store, u, now = Date.now()) {
  const w = await store.setJSON(keyOf(u.id), { id: whyId(u.id), state: "shown", at: new Date(now).toISOString() }, { onlyIfNew: true });
  return !(w && w.modified === false);
}
/** The account skipped, or sent its answer. Only after the question was shown to it, and an answer is never overwritten. */
export async function reply(store, u, body, now = Date.now()) {
  const key = keyOf(u.id), cur = await store.get(key, { type: "json" });
  if (!cur) throw new WhyError(409, "The question was not asked.");
  if (cur.state === "answered") return cur; // a repeat of a send whose answer got lost on the way back
  const at = new Date(now).toISOString();
  let rec;
  if (body.skip === true) rec = { id: cur.id, state: "skipped", at };
  else {
    const raw = typeof body.answer === "string" ? body.answer : "";
    const text = cleanText(raw);
    if (!text) throw new WhyError(400, WORDS.empty);
    if (text.length > MAX_TEXT) throw new WhyError(400, "Keep it under " + MAX_TEXT + " characters.");
    rec = { id: cur.id, state: "answered", at, email: u.email || "", joined: createdOf(u), text };
  }
  await store.setJSON(key, rec);
  return rec;
}
/** For the owner: every answer, newest first, and how many people were asked. */
export async function listAnswers(store) {
  const { blobs } = await store.list({ prefix: "w/" });
  const recs = (await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })))).filter(Boolean);
  const answers = recs.filter((r) => r.state === "answered").sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { asked: recs.length, skipped: recs.filter((r) => r.state === "skipped").length, answers };
}
/** The owner deletes one answer (someone asked us to). The note that they were asked stays, so they are not asked again. */
export async function removeAnswer(store, id, now = Date.now()) {
  if (!/^[0-9a-f]{32}$/.test(String(id))) throw new WhyError(400, "No such answer.");
  const cur = await store.get("w/" + id, { type: "json" });
  if (!cur || cur.state !== "answered") throw new WhyError(404, "No such answer.");
  await store.setJSON("w/" + id, { id: cur.id, state: "shown", at: new Date(now).toISOString() });
}
/** Everything kept about one account, when the account is deleted. */
export async function forgetWhy(store, uid) { await store.delete(keyOf(uid)); }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(Object.entries(WORDS).map(([k, v]) => k + ": " + v).join("\n") + "\n\n" + SWITCH + "=" + APPROVAL);
}
