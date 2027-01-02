// What happened to each QA note (owner 2026-12-06: "Daily check and run the fixes. They still go to the ops lead and even tell her
// what you fixed and she can click and see if the fix held").
//
// A QA note (tools/qa_notes.mjs) is never changed. What happens to it is a separate, append-only list of records in the
// Netlify Blobs store "osap-qa-fixes" (netlify/functions/osap-qa-fixes.mjs), each one attributable to who made it:
//   fix      the daily QA run (Claude) wrote a fix for the note: the pull request number and one plain sentence
//   reply    the daily run answered the note without code: not a bug, a question answered, a duplicate, needs owner, ...
//   verdict  the tester checked the fix on the live app: "held" closes the note, "broken" reopens it for the next run
// Who may write which record is decided by which server token the caller holds, never by what the body says:
//   QA_RUN_TOKEN    the daily run: reads notes, writes fix and reply records. It cannot write a verdict.
//   QA_NOTES_TOKEN  the team site's QA page (after its own Google sign-in check): reads notes, writes verdicts. It cannot
//                   say a note was fixed.
// Whether a fix is merged and live is never taken from a record: it is read from GitHub (the pull request) and from the live
// site's /build.json (tools/netlify_build.mjs), so the page can only say "live" once the deploy really carries the fix.
//
// the ops lead sees these records. They must never name an owner-only locked feature (tools/locked.mjs): makeFix and makeReply
// refuse text that does, and the QA checklist never lists one, so a tester's note is never about one.
import { LOCKED } from "./locked.mjs";
import { REPO } from "./repo_home.mjs";

export const FIX = "osap-qa-fix/1";
export { REPO };
export const SUMMARY_MIN = 8, SUMMARY_MAX = 240, VERDICT_TEXT_MAX = 500;
export const REPLY_STATUSES = ["not-a-bug", "answered", "duplicate", "cant-reproduce", "needs-owner", "later"];
export const VERDICTS = ["held", "broken"];
export const EVENTS_MAX = 3000;
export const PR_RECHECK_MS = 10 * 60e3; // a pull request that is not final is read from GitHub at most every 10 minutes
export const PR_CHECKS_PER_READ = 8;    // and at most this many per page load (GitHub's anonymous limit is 60 an hour)

export class FixError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new FixError(400, m);

function line(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
// Locked feature words, the same list tests/qa_notes.test.mjs keeps off the checklist, plus every locked feature id.
const LOCKED_WORDS = /emitter|\brfi\b|triangulat|jamming|gps interference|gone quiet|dark.?ship|orbit|racetrack|planes in sentinel|nobody.s reporting|radar|blind spot|nisar|l-band|sigint|masint|gnss/i;
export function namesLocked(text) {
  const t = String(text || "");
  return LOCKED_WORDS.test(t) || LOCKED.some((l) => new RegExp("\\b" + l.id.replace(/[^a-z0-9-]/gi, "") + "\\b", "i").test(t));
}
function summary(s) {
  const t = line(s, SUMMARY_MAX + 1);
  if (t.length < SUMMARY_MIN) throw bad("Say in one plain sentence what changed.");
  if (t.length > SUMMARY_MAX) throw bad("Keep it under " + SUMMARY_MAX + " characters.");
  if (namesLocked(t)) throw bad("This text names an owner-only feature. Testers must not see it.");
  return t;
}
export function noteId(s) {
  const t = String(s || "");
  if (!/^[0-9]{16}-[0-9a-f]{4,16}$/.test(t)) throw bad("Unknown note.");
  return t;
}
export function opKey(who, op) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(op || ""))) throw bad("Missing op id.");
  return "o/" + who + "/" + op;
}
/** Newest first in a store listing, like the notes. */
export function eventKey(now, rand) {
  return "e/" + String(9e15 - now).padStart(16, "0") + "-" + rand;
}

/** The daily run wrote a fix for a note. */
export function makeFix(b, now = Date.now()) {
  const pr = Number(b && b.pr);
  if (!Number.isInteger(pr) || pr < 1 || pr > 1e7) throw bad("A fix needs its pull request number.");
  return { schema: FIX, type: "fix", note: noteId(b.note), pr, summary: summary(b.summary), at: new Date(now).toISOString(), by: "daily-run" };
}
/** The daily run answered a note without a code change. */
export function makeReply(b, now = Date.now()) {
  const status = String(b && b.status || "");
  if (!REPLY_STATUSES.includes(status)) throw bad("Unknown reply status.");
  return { schema: FIX, type: "reply", note: noteId(b.note), status, summary: summary(b.summary), at: new Date(now).toISOString(), by: "daily-run" };
}
/** The tester checked a live fix. `by` is the team site's own name for the signed-in person (it checked the sign-in). */
export function makeVerdict(b, now = Date.now()) {
  const verdict = String(b && b.verdict || "");
  if (!VERDICTS.includes(verdict)) throw bad("Say whether the fix held.");
  const pr = Number(b.pr);
  if (!Number.isInteger(pr) || pr < 1) throw bad("Which fix?");
  const by = String(b.by || "");
  if (!/^[a-z]{2,20}$/.test(by)) throw bad("Who checked it?");
  const text = String(b.text == null ? "" : b.text).replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim().slice(0, VERDICT_TEXT_MAX + 1);
  if (text.length > VERDICT_TEXT_MAX) throw bad("Keep it under " + VERDICT_TEXT_MAX + " characters.");
  if (verdict === "broken" && text.length < 4) throw bad("Say what is still wrong, in a few words.");
  return { schema: FIX, type: "verdict", note: noteId(b.note), pr, verdict, text, at: new Date(now).toISOString(), by };
}

/**
 * Where a pull request stands, from GitHub's answer and the live build. pr: GitHub's pull request JSON (or null);
 * included: true when the live deploy's commit contains the merge commit, false when not, null when unknown.
 */
export function prState(pr, included, live, now = Date.now()) {
  if (!pr) return { state: "unknown", checkedAt: new Date(now).toISOString() };
  const base = { title: line(pr.title, 200), url: "https://github.com/" + REPO + "/pull/" + pr.number, checkedAt: new Date(now).toISOString() };
  if (pr.merged_at) {
    const s = { ...base, state: "merged", mergeSha: String(pr.merge_commit_sha || ""), mergedAt: pr.merged_at };
    if (included && live && live.commit) return { ...s, state: "live", live: { commit: live.commit, builtAt: live.built_at || null, seenAt: new Date(now).toISOString() } };
    return s;
  }
  return { ...base, state: pr.state === "closed" ? "closed" : "open" };
}
/** A state that will not change any more needs no further GitHub reads. */
export const prFinal = (s) => !!s && (s.state === "live" || s.state === "closed");

const zulu = (iso) => {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 16).replace("T", " ") + " Zulu" : "";
};
const REPLY_WORDS = {
  "not-a-bug": "Checked: this works as designed.",
  answered: "Answered.",
  duplicate: "Same problem as another note; it is followed there.",
  "cant-reproduce": "Could not make it happen. If you see it again, add a note with the steps.",
  "needs-owner": "Waiting for owner to decide.",
  later: "Noted for later; not fixed yet.",
};

/**
 * One note's status for the QA page and the daily run. events: this note's records, any order. prs: { [n]: prState }.
 * Returns { status, open, text, canVerify, pr, prUrl, summary, liveSince, history }.
 *   status: new | fix-in-review | fixed-waiting-deploy | fixed-live | fix-held | reopened | fix-dropped | <reply status>
 *   open:   the daily run should work on it (new, reopened, a dropped fix)
 */
export function noteStatus(events, prs) {
  const ev = (events || []).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const history = ev.map((e) => ({ type: e.type, at: e.at, pr: e.pr || null, status: e.status || e.verdict || null, summary: e.summary || e.text || "", by: e.by }));
  const last = ev[ev.length - 1];
  if (!last) return { status: "new", open: true, text: "Not looked at yet.", canVerify: false, history };
  if (last.type === "reply") {
    /* replies saved before 19 Dec 2026 used an older "needs-..." name for "needs-owner" */
    const st = /^needs-/.test(last.status) ? "needs-owner" : last.status;
    return { status: st, open: false, text: REPLY_WORDS[st] + " " + last.summary, canVerify: false, summary: last.summary, history };
  }
  if (last.type === "verdict") {
    if (last.verdict === "held") return { status: "fix-held", open: false, text: "Fix held (checked by " + last.by + ", " + zulu(last.at) + ").", canVerify: false, pr: last.pr, history };
    return { status: "reopened", open: true, text: "Still broken (" + last.by + ", " + zulu(last.at) + "): " + last.text, canVerify: false, pr: last.pr, history };
  }
  // the latest record is a fix
  const s = (prs && prs[last.pr]) || { state: "unknown" };
  const out = { pr: last.pr, prUrl: "https://github.com/" + REPO + "/pull/" + last.pr, summary: last.summary, history };
  if (s.state === "live") {
    return { ...out, status: "fixed-live", open: false, canVerify: true, liveSince: s.live.builtAt || s.live.seenAt,
      text: "Fixed: " + last.summary + " Live in the app update built " + zulu(s.live.builtAt || s.live.seenAt) + ". Please check it." };
  }
  if (s.state === "merged") {
    return { ...out, status: "fixed-waiting-deploy", open: false, canVerify: false,
      text: "Fixed: " + last.summary + " It reaches the app with the next update (00:00, 08:00 or 16:00 Zulu); check it after that." };
  }
  if (s.state === "closed") return { ...out, status: "fix-dropped", open: true, canVerify: false, text: "The planned fix was dropped; it will be looked at again." };
  return { ...out, status: "fix-in-review", open: false, canVerify: false, text: "Fix written: " + last.summary + " Waiting for review before it goes in." };
}
