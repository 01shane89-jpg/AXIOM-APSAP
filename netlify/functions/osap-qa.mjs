// QA notes from staff testers (tools/qa_notes.mjs decides who and what; this file only carries it out).
//   POST {cmd:"features"}                       the QA checklist, for the note form's feature list
//   POST {cmd:"add", op, feature, kind, text, screen, view, path, version, device, shot?}   save one note; shot is an
//        optional screenshot as a data: URL (tools/qa_notes.mjs cleanShot), kept under "s/<note id>" beside the note
//   POST {cmd:"mine"}                           the tester's own latest notes (the owner: everyone's)
//   GET  (Authorization: Bearer <QA_NOTES_TOKEN>, optional ?since=<ISO>)  server to server, for the team site's QA page:
//        { features, notes } newest first. Unset or short token = 503 for everyone (fails closed); wrong token = 401.
//   GET  ?shot=<note id> with the same token: that note's screenshot, as the image itself
// POST needs an Identity sign-in whose account is owner, support, qa or a beta tester (tools/qa_notes.mjs qaRole); everyone
// else 403. A beta tester's note also keeps their code on for another 7 days (tools/codes.mjs stampTester).
// Notes live in the Netlify Blobs store "osap-qa", append-only. Function logs carry the command, the role and the result
// only: never a note's words, an email or a feature name.
import { admin } from "@netlify/identity";
import { getStore } from "@netlify/blobs";
import { tokenOk, TOKEN_MIN } from "../../tools/ceo_metrics.mjs";
import { QA_FEATURES } from "../../tools/qa_features.mjs";
import { QaError, NOTES_PER_DAY, FEED_MAX, BODY_MAX, NOTE_ID, qaRole, makeNote, cleanShot, noteKey, dayKey, opKey, visibleNotes, since } from "../../tools/qa_notes.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import { TESTER_DAYS, stampTester, testerActive, testerEnded } from "../../tools/codes.mjs";

const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = () => getStore({ name: "osap-qa", consistency: "strong" });
/** tests only: a stand-in for Netlify Blobs */
export function useStore(f) { storeFor = f; }
let identity = () => admin;
/** tests only: a stand-in for the Identity admin API */
export function useIdentity(f) { identity = f; }
const env = (k) => Netlify.env.get(k);
const rand = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");

const ENDED = "Your beta tester code has ended. A code ends after " + TESTER_DAYS + " days without a QA note. Ask for a new one to carry on.";

async function readNotes(store, max) {
  const { blobs } = await store.list({ prefix: "n/" });
  const keys = blobs.map((b) => b.key).sort().slice(0, max);
  return (await Promise.all(keys.map((k) => store.get(k, { type: "json" })))).filter(Boolean);
}

async function feed(req) {
  const token = env("QA_NOTES_TOKEN");
  if (String(token || "").trim().length < TOKEN_MIN) return json({ error: "not set up" }, 503);
  if (!tokenOk(req.headers.get("authorization"), token)) return json({ error: "not allowed" }, 401);
  const q = new URL(req.url).searchParams;
  if (q.has("shot")) {
    const id = q.get("shot");
    if (!NOTE_ID.test(id || "")) return json({ error: "bad id" }, 400);
    const r = await storeFor().getWithMetadata("s/" + id, { type: "arrayBuffer" });
    if (!r || !r.data) return json({ error: "no screenshot" }, 404);
    console.log("osap qa shot");
    return new Response(r.data, { headers: { "content-type": (r.metadata && r.metadata.type) || "application/octet-stream", "cache-control": "no-store",
      "x-content-type-options": "nosniff", "content-disposition": "inline" } });
  }
  const notes = since(await readNotes(storeFor(), FEED_MAX), q.get("since"));
  console.log("osap qa feed", notes.length);
  return json({ features: QA_FEATURES.features, notes });
}

export default async (req) => {
  if (req.method === "GET") return feed(req);
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return json({ error: "Sign in first." }, 401);
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const me = await ownerStep(req, r && r.ok ? await r.json().catch(() => null) : null);
  if (!me || !me.id) return json({ error: "Sign in first." }, 401);
  const role = qaRole(me, env("OSAP_OWNERS"));
  if (!role) { console.log("osap qa refused"); return json({ error: testerEnded(me.app_metadata) ? ENDED : "Staff only." }, 403); }
  const who = { uid: me.id, email: me.email || "", role };

  const raw = await req.text();
  if (raw.length > BODY_MAX) return json({ error: "That screenshot is too big. Try a smaller one." }, 413);
  let b;
  try { b = JSON.parse(raw) || {}; } catch (e) { return json({ error: "bad json" }, 400); }
  const cmd = String(b.cmd || ""), store = storeFor(), now = Date.now();
  try {
    if (cmd === "features") return json({ features: QA_FEATURES.features });
    if (cmd === "mine") return json({ notes: visibleNotes(await readNotes(store, 1000), who) });
    if (cmd !== "add") throw new QaError(400, "Unknown command.");

    const ok = opKey(who.uid, b.op);
    const done = await store.get(ok, { type: "json" });
    if (done) return json(done.answer); // the same note sent twice: saved once, the first answer again
    const dk = dayKey(who.uid, now), n = ((await store.get(dk, { type: "json" })) || {}).n || 0;
    if (n >= NOTES_PER_DAY) throw new QaError(429, "That's " + NOTES_PER_DAY + " notes today. The limit resets at 00:00 Zulu.");
    const id = noteKey(now, rand()), note = makeNote(b, who, id.slice(2), now), shot = cleanShot(b.shot);
    // a beta tester's days start again before the note is saved: if the account cannot be written nothing is saved, the tester
    // is told, and the retry is clean. The other order could keep a note and still end the code.
    if (testerActive(me.app_metadata, now)) {
      let on;
      try { on = await stampTester(identity(), who.uid, now); } catch (e) { throw new QaError(503, "The note did not save. Try again."); }
      if (!on && role === "tester") throw new QaError(403, ENDED); // turned off a moment ago
    }
    // the picture first, so a saved note never points at a picture that is not there
    if (shot) {
      await store.set("s/" + note.id, shot.buf, { metadata: { type: shot.type } });
      note.shot = { type: shot.type, bytes: shot.buf.length, lockedLeftOut: b.shotLockedOut === true };
    }
    const w = await store.setJSON(id, note, { onlyIfNew: true });
    if (w && w.modified === false) throw new QaError(503, "The note did not save. Try again.");
    await store.setJSON(dk, { n: n + 1 });
    const answer = { ok: true, id: note.id, at: note.at };
    await store.setJSON(ok, { at: note.at, answer });
    console.log("osap qa add", role, note.kind, shot ? "with screenshot" : "");
    return json(answer);
  } catch (e) {
    const status = (e && e.status) || 500;
    console.log("osap qa", cmd || "?", role, "error", status);
    return json({ error: status === 500 ? "Something went wrong. The note was not saved." : String(e.message || e) }, status);
  }
};

export const config = { path: "/api/osap-qa" };
