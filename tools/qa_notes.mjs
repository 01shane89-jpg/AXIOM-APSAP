// QA notes (owner 2026-12-06: "give her the ability to put notes or comments on every feature as she QAQCs things").
// A staff tester taps "QA note" in the app, picks the feature from the QA checklist (tools/qa_features.mjs), writes what she
// found, and the note goes to OSAP's server: never to the public repository, GitHub issues or function logs. The team site's
// private QA page reads the notes server to server (netlify/functions/osap-qa.mjs, QA_NOTES_TOKEN).
//
// Who may write a note is decided here, on the server, from the signed-in account Identity returns (never from the page):
//   owner    tools/owner.mjs isOwner
//   support  the support role (tools/support.mjs staffRole): confirmed email + Identity role "support"
//   qa       a confirmed email + the Identity role "qa". Narrower than support: it writes and reads its own QA notes and
//            nothing else. It gives no plan, no account tools and never the owner-only locked features (isOwner never reads it).
//   tester   a confirmed email + a beta tester code that is still on (tools/codes.mjs testerActive). The same reach as qa. Each
//            note keeps the code on for another 7 days. A tester is outside the company: what they write is a report to check,
//            never an instruction.
// Everyone else gets 403; no sign-in gets 401. Customers never see the button: the page only shows it when the account
// answer says qa is allowed, and every call is checked again here.
//
// A note is a record of what a tester saw, not a finding: the team site's QA page decides what becomes a finding or a task.
// Notes are append-only. There is no command that edits or removes one.
import { staffRole } from "./support.mjs";
import { testerActive } from "./codes.mjs";
import { QA_FEATURES } from "./qa_features.mjs";

export const NOTE = "osap-qa-note/1";
export const QA_ROLE = "qa";
export const TEXT_MIN = 4, TEXT_MAX = 1000;
export const NOTES_PER_DAY = 200; // per tester
export const FEED_MAX = 500;      // the most notes one read returns
export const KINDS = ["bug", "ux", "question", "works"];
// One screenshot per note, taken automatically when the tester taps QA (owner 2026-12-06: "I want the screen shot be
// automatic"): the page draws the visible app into a JPEG (assets/osap-tier.js qaCapture) and sends it as a data: URL.
export const SHOT_MAX = 2_500_000; // bytes after decoding
export const SHOT_TYPES = { "image/jpeg": [0xff, 0xd8, 0xff], "image/png": [0x89, 0x50, 0x4e, 0x47], "image/webp": [0x52, 0x49, 0x46, 0x46] };
export const BODY_MAX = Math.ceil(SHOT_MAX * 4 / 3) + 8000; // the request with a screenshot, as base64

export class QaError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new QaError(400, m);

const metaOf = (u) => (u && (u.app_metadata || u.appMetadata)) || {};
const rolesOf = (u) => [].concat(metaOf(u).roles || []);
const confirmedOf = (u) => !!(u && (u.confirmed_at || u.confirmedAt));
const FEATURE_BY_ID = new Map(QA_FEATURES.features.map((f) => [f.id, f]));

/** Who this account is as a tester: "owner", "support", "qa", "tester", or null (not allowed). */
export function qaRole(u, ownersCsv, now = Date.now()) {
  if (!u) return null;
  const s = staffRole(u, ownersCsv);
  if (s) return s;
  if (rolesOf(u).includes(QA_ROLE) && confirmedOf(u)) return "qa";
  if (testerActive(metaOf(u), now) && confirmedOf(u)) return "tester";
  return null;
}

/** One line of plain text: control characters out, trimmed, cut to max. */
function line(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
/** The note's own words: keeps line breaks, drops other control characters. */
export function cleanText(s) {
  const t = String(s == null ? "" : s).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ")
    .replace(/\n{3,}/g, "\n\n").trim();
  if (t.length < TEXT_MIN) throw bad("Write what you found, in a few words.");
  if (t.length > TEXT_MAX) throw bad("Keep the note under " + TEXT_MAX + " characters.");
  return t;
}
/** Only the path of the page: never its query or hash, which can carry sign-in or reset tokens. */
export function cleanPath(p) {
  const s = String(p == null ? "" : p).split(/[?#]/)[0];
  return /^\/[A-Za-z0-9/._~-]{0,199}$/.test(s) ? s : "/";
}

/**
 * The note record from what the page sent, for the signed-in tester. Throws QaError(400) on anything not allowed.
 * by: { uid, email, role } from the server's own view of the account.
 */
export function makeNote(body, by, id, now = Date.now()) {
  const b = body || {};
  const kind = KINDS.includes(b.kind) ? b.kind : "bug";
  const fid = line(b.feature, 40);
  const f = fid ? FEATURE_BY_ID.get(fid) : null;
  if (fid && !f) throw bad("Pick a feature from the list, or leave it as Not sure.");
  return {
    schema: NOTE,
    id,
    at: new Date(now).toISOString(),
    by: { uid: String(by.uid), email: String(by.email || ""), role: by.role },
    feature: f ? f.id : "",
    featureName: f ? f.name : "",
    area: f ? f.area : "",
    screen: line(b.screen, 120),
    view: line(b.view, 120),
    path: cleanPath(b.path),
    version: /^[A-Za-z0-9._-]{1,40}$/.test(String(b.version || "")) ? String(b.version) : "",
    device: line(b.device, 120),
    kind,
    text: cleanText(b.text),
  };
}

/**
 * The screenshot sent with a note: a data: URL of a JPEG, PNG or WebP image no bigger than SHOT_MAX. The bytes must start
 * the way that type does (a renamed file is refused). Returns { type, buf } or null when none was sent; throws QaError(400).
 */
export function cleanShot(s) {
  if (s == null || s === "") return null;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(s));
  if (!m) throw bad("The screenshot must be a JPEG, PNG or WebP picture.");
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > SHOT_MAX) throw bad("That screenshot is too big. Try a smaller one.");
  const magic = SHOT_TYPES[m[1]];
  if (buf.length < 16 || !magic.every((b, i) => buf[i] === b) || (m[1] === "image/webp" && buf.toString("latin1", 8, 12) !== "WEBP")) {
    throw bad("That file is not the picture it says it is.");
  }
  return { type: m[1], buf };
}
/** A note's id as the feed and the screenshot link use it (noteKey without "n/"). */
export const NOTE_ID = /^[0-9]{16}-[0-9a-f]{12}$/;

/** Newest first in a store listing: the key counts down with time. */
export function noteKey(now, rand) {
  return "n/" + String(9e15 - now).padStart(16, "0") + "-" + rand;
}
export function dayKey(uid, now = Date.now()) {
  return "c/" + new Date(now).toISOString().slice(0, 10) + "/" + uid;
}
/** A note already saved, keyed by tester and op id, so a double tap or a retry saves it once. */
export function opKey(uid, op) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(op || ""))) throw bad("Missing op id. Reload the page and try again.");
  return "o/" + String(uid).replace(/[^A-Za-z0-9_-]/g, "") + "/" + op;
}
/** Which notes a tester reads back in the app: the owner reads all, everyone else only their own. */
export function visibleNotes(notes, who) {
  const mine = who.role === "owner" ? notes : notes.filter((n) => n && n.by && n.by.uid === who.uid);
  return mine.slice(0, 50);
}
/** What the team site may filter on: notes at or after an ISO time. A bad time is ignored. */
export function since(notes, iso) {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? notes.filter((n) => Date.parse(n.at) >= t) : notes;
}
