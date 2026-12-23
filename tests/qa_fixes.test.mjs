// What happened to each QA note (tools/qa_fixes.mjs, netlify/functions/osap-qa-fixes.mjs): who may write a fix, an answer or a
// verdict; that "live" comes only from GitHub plus the live build; that a verdict needs a live fix; that "Still broken"
// reopens the note; that nothing a tester sees names a locked feature; records saved once; notes never changed.
// Run from the repo root after `npm ci --prefix netlify`: node tests/qa_fixes.test.mjs
import { memoryStore } from "./codes_store.mjs";
import { makeFix, makeReply, makeVerdict, noteStatus, prState, prFinal, namesLocked } from "../tools/qa_fixes.mjs";
import { LOCKED } from "../tools/locked.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
function throws(f, status, m) {
  try { f(); ok(false, m + " (did not refuse)"); } catch (e) { ok(e.status === status, m + (e.status === status ? "" : " (got " + e.status + " " + e.message + ")")); }
}
const NID = "8999999999999999-abcdef012345", NID2 = "8999999999999998-abcdef012346";
const SHA_M = "a".repeat(40), SHA_LIVE = "b".repeat(40), SHA_OLD = "c".repeat(40);

/* ---------- records ---------- */
const f = makeFix({ note: NID, pr: 1200, summary: "  The Route button\nno longer zooms out. " });
ok(f.type === "fix" && f.pr === 1200 && f.summary === "The Route button no longer zooms out." && f.by === "daily-run", "a fix record keeps the note, the PR and one plain sentence");
throws(() => makeFix({ note: NID, summary: "Fixed the route button" }), 400, "a fix without a PR number is refused");
throws(() => makeFix({ note: "../x", pr: 1, summary: "Fixed the route button" }), 400, "a malformed note id is refused");
throws(() => makeFix({ note: NID, pr: 1, summary: "short" }), 400, "a fix needs a real sentence");
throws(() => makeFix({ note: NID, pr: 1, summary: "Fixed the radar emitters layer legend" }), 400, "a fix that names a locked feature is refused (testers must not see it)");
for (const l of LOCKED) ok(namesLocked("Fixed " + l.id + " today"), "locked id '" + l.id + "' is caught");
ok(!namesLocked("Fixed the weather panel scrolling"), "ordinary words pass");
throws(() => makeReply({ note: NID, status: "fixed", summary: "Something here" }), 400, "a reply status not on the list is refused");
ok(makeReply({ note: NID, status: "not-a-bug", summary: "The plans sheet opens on purpose here." }).type === "reply", "a reply record");
throws(() => makeVerdict({ note: NID, pr: 1, verdict: "maybe", by: "robin" }), 400, "a verdict must be held or broken");
throws(() => makeVerdict({ note: NID, pr: 1, verdict: "broken", by: "robin", text: "" }), 400, "Still broken needs a few words");
throws(() => makeVerdict({ note: NID, pr: 1, verdict: "held", by: "Pat Smith!" }), 400, "who checked it is a plain team-site name");

/* ---------- pull request state ---------- */
const live = { commit: SHA_LIVE, built_at: "2026-12-07T08:03:00Z" };
ok(prState({ number: 5, state: "open", title: "x" }, null, live).state === "open", "open PR = open");
ok(prState({ number: 5, state: "closed", title: "x" }, null, live).state === "closed", "closed without merge = closed");
const merged = { number: 5, state: "closed", title: "x", merged_at: "2026-12-07T01:00:00Z", merge_commit_sha: SHA_M };
ok(prState(merged, false, live).state === "merged", "merged but not in the live build = merged, not live");
ok(prState(merged, null, null).state === "merged", "merged and the live build unknown = not live");
const ls = prState(merged, true, live);
ok(ls.state === "live" && ls.live.commit === SHA_LIVE && ls.live.builtAt === live.built_at, "merged and in the live build = live, with the deploy");
ok(prFinal(ls) && !prFinal(prState(merged, false, live)), "only live or closed is final");

/* ---------- note status ---------- */
const t = (m) => new Date(Date.parse("2026-12-07T00:00:00Z") + m * 60e3).toISOString();
ok(noteStatus([], {}).status === "new" && noteStatus([], {}).open, "no records: new and open for the run");
const fx = { ...f, at: t(0) };
ok(noteStatus([fx], { 1200: { state: "open" } }).status === "fix-in-review", "fix with an open PR: in review, no buttons");
const wm = noteStatus([fx], { 1200: prState(merged, false, live) });
ok(wm.status === "fixed-waiting-deploy" && !wm.canVerify && /next update/.test(wm.text), "merged, not deployed: says when to check, no buttons yet");
const lv = noteStatus([fx], { 1200: ls });
ok(lv.status === "fixed-live" && lv.canVerify && lv.prUrl.endsWith("/pull/1200") && /2026-12-07 08:03 Zulu/.test(lv.text), "live: buttons on, PR link, fixed-in deploy time");
const held = noteStatus([fx, { type: "verdict", note: NID, pr: 1200, verdict: "held", by: "robin", text: "", at: t(5) }], { 1200: ls });
ok(held.status === "fix-held" && !held.open && !held.canVerify, "Fix held closes the note");
const br = noteStatus([fx, { type: "verdict", note: NID, pr: 1200, verdict: "broken", by: "robin", text: "still zooms out on iPhone", at: t(5) }], { 1200: ls });
ok(br.status === "reopened" && br.open && /still zooms out/.test(br.text), "Still broken reopens the note for the next run");
ok(noteStatus([fx], { 1200: { state: "closed" } }).open, "a dropped fix goes back to the run");
ok(noteStatus([{ ...makeReply({ note: NID, status: "needs-owner", summary: "Changes what Free users can see." }), at: t(1) }], {}).status === "needs-owner", "needs owner is its own status");
ok(noteStatus([{ type: "reply", note: NID, status: "needs-x", summary: "Old reply.", at: t(1) }], {}).status === "needs-owner", "an older needs-... reply reads as needs owner");
ok(noteStatus([{ type: "verdict", pr: 1, verdict: "held", by: "robin", at: t(9) }, fx], {}).status === "fix-held", "records are read in time order, not list order");

/* ---------- the function, end to end ---------- */
const env = {};
globalThis.Netlify = { env: { get: (k) => env[k] } };
const mod = await import("../netlify/functions/osap-qa-fixes.mjs");
const notes = memoryStore(), fixes = memoryStore();
mod.useStores(() => notes, () => fixes);
await notes.setJSON("n/" + NID, { schema: "osap-qa-note/1", id: NID, at: t(-60), feature: "tool-route", text: "route zooms out", path: "/" });
await notes.setJSON("n/" + NID2, { schema: "osap-qa-note/1", id: NID2, at: t(-50), feature: "", text: "other note", path: "/" });
const notesBefore = JSON.stringify([...notes.m.entries()]);
let ghCalls = 0, prJson = { number: 1200, state: "open", title: "Route button" }, inLive = false, buildOk = true;
mod.useFetch(async (url) => {
  const u = String(url);
  if (u.endsWith("/build.json")) return buildOk ? Response.json(live) : new Response("x", { status: 500 });
  if (u.startsWith("https://api.github.com/repos/01shane89-jpg/AXIOM-APSAP/")) {
    ghCalls++;
    if (u.includes("/pulls/")) return Response.json(prJson);
    if (u.includes("/compare/" + SHA_M + "..." + SHA_LIVE)) return Response.json({ status: inLive ? "ahead" : "diverged" });
  }
  return new Response("{}", { status: 404 });
});
const RUN = "r".repeat(40), TEAM = "t".repeat(40), BASE = "https://osap.example";
const call = async (tok, body, method = "POST") => {
  const r = await mod.default(new Request(BASE + "/api/osap-qa-fixes", { method, headers: tok ? { authorization: "Bearer " + tok } : {}, body: method === "POST" ? JSON.stringify(body) : undefined }));
  return { status: r.status, j: await r.json() };
};
const read = (tok = TEAM) => call(tok, null, "GET");
const statusOf = async (id = NID) => (await read()).j.notes.find((n) => n.id === id).fix;
let opn = 0;
const op = () => "op-fix-" + String(++opn).padStart(4, "0");
const logs = []; const log0 = console.log; console.log = (...a) => { logs.push(a.join(" ")); log0(...a); };

ok((await read("x".repeat(40))).status === 503, "no tokens set: 503 (fails closed)");
env.QA_RUN_TOKEN = RUN; env.QA_NOTES_TOKEN = TEAM;
ok((await read("wrong")).status === 401 && (await read(null)).status === 401, "a wrong or missing token: 401");
let r = await read();
ok(r.status === 200 && r.j.notes.length === 2 && r.j.notes.every((n) => n.fix.status === "new") && r.j.live.commit === SHA_LIVE, "the team site reads every note with its status and the live build");
ok((await read(RUN)).status === 200, "the daily run reads the notes too");

ok((await call(TEAM, { cmd: "fix", op: op(), note: NID, pr: 1200, summary: "Route button no longer zooms out." })).status === 403, "the team site cannot say a note was fixed");
ok((await call(RUN, { cmd: "verdict", op: op(), note: NID, pr: 1200, verdict: "held", by: "claude" })).status === 403, "the daily run cannot mark its own fix as held");
ok((await call(RUN, { cmd: "fix", op: op(), note: "8999999999999990-ffff", pr: 1200, summary: "Route button no longer zooms out." })).status === 404, "a fix for a note that does not exist is refused");
ok((await call(RUN, { cmd: "fix", op: op(), note: NID, pr: 1200, summary: "Radar coverage panel fixed" })).status === 400, "a fix naming a locked feature is refused");
const fop = op();
r = await call(RUN, { cmd: "fix", op: fop, note: NID, pr: 1200, summary: "Route button no longer zooms out." });
const r2 = await call(RUN, { cmd: "fix", op: fop, note: NID, pr: 1200, summary: "Route button no longer zooms out." });
ok(r.status === 200 && r2.status === 200 && [...fixes.m.keys()].filter((k) => k.startsWith("e/")).length === 1, "the same fix sent twice is saved once");

let s = await statusOf();
ok(s.status === "fix-in-review" && !s.canVerify, "open PR: fix in review, no buttons");
ok((await call(TEAM, { cmd: "verdict", op: op(), note: NID, pr: 1200, verdict: "held", by: "robin" })).status === 409, "a verdict before the fix is live is refused");

prJson = { number: 1200, state: "closed", title: "Route button", merged_at: t(10), merge_commit_sha: SHA_M };
const before = ghCalls;
s = await statusOf();
ok(s.status === "fix-in-review" && ghCalls === before, "a PR read less than 10 minutes ago is not read again");
await fixes.setJSON("p/1200", { ...(await fixes.get("p/1200")), checkedAt: t(-600) });
s = await statusOf();
ok(s.status === "fixed-waiting-deploy" && !s.canVerify, "merged but not in the live build: waiting for the update, no buttons");

inLive = true;
await fixes.setJSON("p/1200", { ...(await fixes.get("p/1200")), checkedAt: t(-600) });
s = await statusOf();
ok(s.status === "fixed-live" && s.canVerify && s.liveSince === live.built_at, "in the live build: fixed live, buttons on, fixed-in deploy shown");
const g = ghCalls; await statusOf();
ok(ghCalls === g, "a live fix is final: GitHub is not asked again");

ok((await call(TEAM, { cmd: "verdict", op: op(), note: NID, pr: 999, verdict: "held", by: "robin" })).status === 409, "a verdict for a different fix is refused");
ok((await call(TEAM, { cmd: "verdict", op: op(), note: NID, pr: 1200, verdict: "broken", by: "robin", text: "Still zooms out on iPhone" })).status === 200, "the tester says Still broken");
s = await statusOf();
ok(s.status === "reopened" && s.open, "Still broken reopens the note for the next run");
ok((await call(TEAM, { cmd: "verdict", op: op(), note: NID, pr: 1200, verdict: "held", by: "robin" })).status === 409, "a reopened note takes no more verdicts until a new fix is live");

ok(JSON.stringify([...notes.m.entries()]) === notesBefore, "the QA notes themselves were never changed");
ok(!logs.some((l) => /zooms out|Route button|iPhone|robin/.test(l)), "function logs carry no note words, summaries or names");

buildOk = false;
r = await read();
ok(r.status === 200 && r.j.live === null, "the live build unreachable: the page still loads");
ok((await call(TEAM, { cmd: "erase", op: op(), note: NID })).status === 400, "there is no command to change or remove a record");
ok((await call(TEAM, null, "PUT")).status === 405, "other methods: 405");

console.log = log0;
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
