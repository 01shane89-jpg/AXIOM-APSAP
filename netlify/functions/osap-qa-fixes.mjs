// What happened to each QA note: fixes, answers and the tester's "Fix held" / "Still broken" (tools/qa_fixes.mjs decides who
// may write what; this file only carries it out). Server to server only; no browser ever calls it.
//   GET  Authorization: Bearer <QA_NOTES_TOKEN or QA_RUN_TOKEN>
//        { notes: [ note + { fix: noteStatus } ], live } newest first. The note's own fields are exactly as tools/qa_notes.mjs saved them.
//   POST Bearer QA_RUN_TOKEN    {cmd:"fix",   op, note, pr, summary}          the daily run fixed a note in a pull request
//                               {cmd:"reply", op, note, status, summary}      the daily run answered a note without code
//   POST Bearer QA_NOTES_TOKEN  {cmd:"verdict", op, note, pr, verdict, by, text}   the tester's check, from the team site
// Either token unset or short: that caller is refused (503 when neither is set). Records live in the Netlify Blobs store
// "osap-qa-fixes", append-only; QA notes themselves (store "osap-qa") are only read here. Function logs carry the command and
// the result only, never a note's words or a summary.
import { getStore } from "@netlify/blobs";
import { tokenOk, TOKEN_MIN } from "../../tools/ceo_metrics.mjs";
import { FixError, REPO, EVENTS_MAX, PR_RECHECK_MS, PR_CHECKS_PER_READ, makeFix, makeReply, makeVerdict, noteId, opKey, eventKey,
  prState, prFinal, noteStatus } from "../../tools/qa_fixes.mjs";
import { FEED_MAX } from "../../tools/qa_notes.mjs";

const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let notesStore = () => getStore({ name: "osap-qa", consistency: "strong" });
let fixStore = () => getStore({ name: "osap-qa-fixes", consistency: "strong" });
let fetchImpl = (...a) => fetch(...a);
/** tests only: stand-ins for Netlify Blobs and the network */
export function useStores(notes, fixes) { notesStore = notes; fixStore = fixes; }
export function useFetch(f) { fetchImpl = f; }
const env = (k) => Netlify.env.get(k);
const set = (k) => String(env(k) || "").trim().length >= TOKEN_MIN;
const rand = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");

/** "run", "team" or null, from the token alone. */
function caller(req) {
  const a = req.headers.get("authorization");
  if (tokenOk(a, env("QA_RUN_TOKEN"))) return "run";
  if (tokenOk(a, env("QA_NOTES_TOKEN"))) return "team";
  return null;
}

async function listJson(store, prefix, max) {
  const { blobs } = await store.list({ prefix });
  const keys = blobs.map((b) => b.key).sort().slice(0, max);
  return (await Promise.all(keys.map((k) => store.get(k, { type: "json" })))).filter(Boolean);
}

async function gh(path) {
  const r = await fetchImpl("https://api.github.com/repos/" + REPO + path, {
    headers: { accept: "application/vnd.github+json", "user-agent": "osap-qa-fixes" }, signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error("github " + r.status);
  return r.json();
}
/** What the live site says it was built from (tools/netlify_build.mjs), or null. */
async function liveBuild(req) {
  try {
    const r = await fetchImpl(new URL("/build.json", req.url), { signal: AbortSignal.timeout(3000) });
    const j = r.ok ? await r.json() : null;
    return j && /^[0-9a-f]{40}$/.test(String(j.commit || "")) ? j : null;
  } catch (e) { return null; }
}
/** Pull request states for the fixes in view: cached in the store, re-read from GitHub when stale and not final. */
async function prStates(store, prNums, live, now) {
  const out = {};
  let checks = 0;
  for (const n of prNums) {
    const k = "p/" + n, cur = await store.get(k, { type: "json" });
    out[n] = cur || { state: "unknown" };
    if (prFinal(cur) || (cur && now - Date.parse(cur.checkedAt) < PR_RECHECK_MS) || checks >= PR_CHECKS_PER_READ) continue;
    checks++;
    try {
      const pr = await gh("/pulls/" + n);
      let included = null;
      if (pr.merged_at && pr.merge_commit_sha && live) {
        const c = await gh("/compare/" + pr.merge_commit_sha + "..." + live.commit);
        included = c.status === "ahead" || c.status === "identical";
      }
      const s = prState(pr, included, live, now);
      await store.setJSON(k, s);
      out[n] = s;
    } catch (e) { console.log("osap qa-fixes github", String(e.message || e).slice(0, 40)); }
  }
  return out;
}

async function read(req) {
  const now = Date.now(), fs = fixStore();
  const [notes, events, live] = await Promise.all([listJson(notesStore(), "n/", FEED_MAX), listJson(fs, "e/", EVENTS_MAX), liveBuild(req)]);
  const byNote = new Map();
  for (const e of events) { if (!byNote.has(e.note)) byNote.set(e.note, []); byNote.get(e.note).push(e); }
  const want = new Set();
  for (const evs of byNote.values()) {
    const last = evs.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).pop();
    if (last && (last.type === "fix" || last.type === "verdict") && last.pr) want.add(last.pr);
  }
  const prs = await prStates(fs, [...want].sort((a, b) => b - a), live, now);
  const out = notes.map((n) => ({ ...n, fix: noteStatus(byNote.get(n.id) || [], prs) }));
  console.log("osap qa-fixes read", out.length);
  return json({ notes: out, live: live ? { commit: live.commit, builtAt: live.built_at || null } : null });
}

export default async (req) => {
  if (!set("QA_RUN_TOKEN") && !set("QA_NOTES_TOKEN")) return json({ error: "not set up" }, 503);
  const who = caller(req);
  if (!who) return json({ error: "not allowed" }, 401);
  if (req.method === "GET") return read(req);
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const raw = await req.text();
  if (raw.length > 4000) return json({ error: "too large" }, 413);
  let b;
  try { b = JSON.parse(raw) || {}; } catch (e) { return json({ error: "bad json" }, 400); }
  const cmd = String(b.cmd || ""), store = fixStore(), now = Date.now();
  try {
    const allowed = who === "run" ? ["fix", "reply"] : ["verdict"];
    if (!["fix", "reply", "verdict"].includes(cmd)) throw new FixError(400, "Unknown command.");
    if (!allowed.includes(cmd)) throw new FixError(403, "Not allowed for this caller.");
    const ok = opKey(who, b.op);
    const done = await store.get(ok, { type: "json" });
    if (done) return json(done.answer); // sent twice: saved once
    const rec = cmd === "fix" ? makeFix(b, now) : cmd === "reply" ? makeReply(b, now) : makeVerdict(b, now);
    if (!(await notesStore().get("n/" + noteId(rec.note), { type: "json" }))) throw new FixError(404, "Unknown note.");
    if (cmd === "verdict") {
      // a verdict is only for the fix that is on the note now, and only once that fix is live
      const evs = (await listJson(store, "e/", EVENTS_MAX)).filter((e) => e.note === rec.note);
      const prs = {};
      const cur = await store.get("p/" + rec.pr, { type: "json" });
      if (cur) prs[rec.pr] = cur;
      const st = noteStatus(evs, prs);
      if (!st.canVerify || st.pr !== rec.pr) throw new FixError(409, "That fix is not live yet, or the note has moved on. Reload the page.");
    }
    const key = eventKey(now, rand());
    const w = await store.setJSON(key, rec, { onlyIfNew: true });
    if (w && w.modified === false) throw new FixError(503, "Not saved. Try again.");
    const answer = { ok: true, type: rec.type, note: rec.note, at: rec.at };
    await store.setJSON(ok, { at: rec.at, answer });
    console.log("osap qa-fixes", cmd, "ok");
    return json(answer);
  } catch (e) {
    const status = (e && e.status) || 500;
    console.log("osap qa-fixes", cmd || "?", "error", status);
    return json({ error: status === 500 ? "Something went wrong. Nothing was saved." : String(e.message || e) }, status);
  }
};

export const config = { path: "/api/osap-qa-fixes" };
