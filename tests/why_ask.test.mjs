// The one question (tools/why_ask.mjs, netlify/functions/osap-why.mjs): off until its exact words are approved, only accounts
// outside the company, once per account, answers for the owner only, gone with the account, covered by the Privacy Policy.
// Netlify Identity and Netlify Blobs are stand-ins. Run from the repo root: node tests/why_ask.test.mjs
import { readFileSync } from "node:fs";
import { memoryStore } from "./codes_store.mjs";
import { WORDS, APPROVAL, SWITCH, MAX_TEXT, WAIT_NEW_S, WAIT_S, fingerprint, switchedOn, isOutside, waitFor, claim, offer, whyId } from "../tools/why_ask.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

/* ---------- the switch and the words ---------- */
const sw = (v) => switchedOn((k) => (k === SWITCH ? v : undefined));
ok(!sw(undefined) && !sw("") && !sw("on") && !sw("true") && !sw("1"), "off when unset, and \"on\" is not enough");
ok(sw(APPROVAL), "on only with the fingerprint of these words");
ok(fingerprint({ ...WORDS, title: WORDS.title + " " }) !== APPROVAL, "changing the words changes the fingerprint, so the old approval no longer counts");
ok(!/price|pay|cost|plan\b|upgrade|subscri|\$/i.test(Object.values(WORDS).join(" ")), "nothing about price in any of the words");

/* ---------- who and when ---------- */
const U = (id, email, over = {}) => ({ id, email, created_at: "2026-11-01T00:00:00Z", confirmed_at: "2026-11-01T00:05:00Z", app_metadata: { roles: [] }, ...over });
const own = "boss@test";
ok(isOutside(U("a", "a@test"), own) && isOutside(U("a", "a@test", { app_metadata: { roles: ["full"] } }), own), "an outside account, free or paid, is asked");
ok(!isOutside(U("o", "boss@test"), own) && !isOutside(U("s", "s@test", { app_metadata: { roles: ["support"] } }), own) && !isOutside(U("q", "q@test", { app_metadata: { roles: ["qa"] } }), own) &&
  !isOutside(U("c", "Someone@Axiom-Intelligence-Systems.com"), own) && !isOutside(null, own), "the owner, support, QA staff, company mailboxes and nobody are not");
ok(isOutside(U("x", "x@axiom-intelligence-systems.com.evil.test"), own), "a look-alike domain is outside");
const now = Date.parse("2026-12-25T06:00:00Z");
ok(waitFor(U("n", "n@test", { created_at: "2026-12-25T05:59:00Z" }), now) === WAIT_NEW_S && WAIT_NEW_S >= 180, "a new account is asked after its first few minutes");
ok(waitFor(U("a", "a@test"), now) === WAIT_S && waitFor(U("a", "a@test", { created_at: null }), now) === WAIT_S, "an older account soon after it opens OSAP");
{
  const S = memoryStore(), a = U("a", "a@test"), got = await Promise.all([claim(S, a, now), claim(S, a, now), claim(S, a, now)]);
  ok(got.filter(Boolean).length === 1 && (await offer(S, a, now)) === null, "three tabs at once: one is given the question, then none");
}

/* ---------- the function ---------- */
const fn = await import("../netlify/functions/osap-why.mjs"), S = memoryStore(); fn.useStore(() => S);
const toks = { a: U("u-a", "a@test"), b: U("u-b", "b@test"), q: U("u-q", "q@test", { app_metadata: { roles: ["qa"] } }), own: U("u-o", "boss@test") };
const env = { OSAP_OWNERS: own }; globalThis.Netlify = { env: { get: (k) => env[k] } };
const realFetch = globalThis.fetch, logs = [], realLog = console.log;
globalThis.fetch = async (u, o) => { const t = ((o && o.headers && o.headers.authorization) || "").replace("Bearer ", ""); return toks[t] ? Response.json(toks[t]) : new Response("{}", { status: 401 }); };
const call = async (tok, body, method = body ? "POST" : "GET") => {
  console.log = (...x) => logs.push(x.join(" "));
  try {
    const r = await fn.default(new Request("https://x.test/api/osap-why", { method, headers: tok ? { authorization: "Bearer " + tok } : {}, body: body ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined }));
    return { s: r.status, j: await r.json(), cache: r.headers.get("cache-control") };
  } finally { console.log = realLog; }
};
ok((await call(null)).s === 401 && (await call(null, { answer: "x" })).s === 401 && (await call("zzz")).s === 401, "signed out: refused");
ok((await call("a", null, "DELETE")).s === 405, "other methods refused");
let r = await call("a");
ok(r.s === 200 && r.j.ask === null && Object.keys(r.j).join() === "ask" && r.cache === "no-store", "switched off: nobody is asked");
ok((await call("a", { shown: true })).j.ok === false && S.m.size === 0, "switched off: the page cannot take the question, nothing is stored");
ok((await call("a", { answer: "hi" })).s === 409 && S.m.size === 0, "an answer to a question never asked is refused");
env[SWITCH] = APPROVAL;
r = await call("a");
ok(r.j.ask && r.j.ask.words.title === "What did you come here to do?" && r.j.ask.max === MAX_TEXT && S.m.size === 0, "switched on: an outside account is offered the words, nothing stored yet");
ok((await call("q")).j.ask === null && (await call("q", { shown: true })).s === 403, "QA staff are not asked");
ok((await call("a", { shown: true })).j.ok === true && (await call("a", { shown: true })).j.ok === false && (await call("a")).j.ask === null, "asked once, then never again");
ok(!JSON.stringify([...S.m.values()]).includes("a@test"), "the note that someone was asked has no email in it");
ok((await call("a", { answer: "  " })).s === 400 && (await call("a", { answer: 7 })).s === 400 && (await call("a", { answer: "x".repeat(MAX_TEXT + 1) })).s === 400 && (await call("a", {})).s === 400, "empty, not text, too long, or nothing: refused");
ok((await call("a", "{")).s === 400 && (await call("a", "x".repeat(5000))).s === 413, "bad JSON and big bodies refused");
r = await call("a", { answer: "Follow the news from <b>Sudan</b>" });
ok(r.s === 200 && Object.keys(r.j).join() === "ok", "an answer is saved, and not echoed back");
ok((await call("a", { answer: "changed" })).s === 200 && (await S.get("w/" + whyId("u-a"))).text === "Follow the news from <b>Sudan</b>", "a repeat never overwrites the first answer");
await call("b", { shown: true }); await call("b", { skip: true });
const rb = await S.get("w/" + whyId("u-b"));
ok(rb.state === "skipped" && !rb.email && !rb.text && (await call("b")).j.ask === null, "skip: kept as a note with no email or words, never asked again");
ok([...S.m.keys()].every((k) => !/u-[ab]/.test(k)), "record names are hashes, not account ids");

/* ---------- who can read ---------- */
for (const t of ["a", "b", "q"]) ok(!("answers" in (await call(t)).j), t + ": is never sent the answers");
r = await call("own");
ok(r.j.ask === null && r.j.on === true && r.j.asked === 2 && r.j.skipped === 1 && r.j.answers.length === 1 && r.j.answers[0].email === "a@test", "the owner reads the answers, and is not asked");
const id = r.j.answers[0].id;
ok((await call("a", { remove: id })).s === 403 && (await call("q", { remove: id })).s === 403, "only the owner deletes an answer");
ok((await call("own", { remove: "../x" })).s === 400 && (await call("own", { remove: "0".repeat(32) })).s === 404, "a bad or unknown id is refused");
ok((await call("own", { remove: id })).s === 200 && (await call("own")).j.answers.length === 0 && !JSON.stringify([...S.m.values()]).includes("Sudan") && (await call("a")).j.ask === null, "deleted: the words and email are gone, and the account is still not asked again");
ok(logs.length > 0 && !/@|Sudan|u-a/.test(logs.join("\n")), "logs hold no words, email or account id: " + [...new Set(logs)].join(" / "));
globalThis.fetch = realFetch;

/* ---------- deleting the account ---------- */
{
  const del = await import("../netlify/functions/osap-delete-account.mjs"), W = memoryStore(), me = U("u-d", "d@test"), other = U("u-e", "e@test");
  await claim(W, me); await claim(W, other);
  const gone = [];
  del.useStores(() => ({ teams: memoryStore(), cases: memoryStore(), deletions: memoryStore(), why: W }));
  del.useIdentity(() => ({ deleteUser: async (x) => { gone.push(x); } })); del.useEnv(() => ""); del.useWho(async () => me);
  const d = await del.default(new Request("https://x.test/api/osap-delete-account", { method: "POST", body: JSON.stringify({ confirm: "DELETE", email: "d@test" }) }));
  ok(d.status === 200 && gone.join() === "u-d" && !W.m.has("w/" + whyId("u-d")) && W.m.has("w/" + whyId("u-e")), "deleting an account deletes its record, and nobody else's");
}

/* ---------- the page and the Privacy Policy ---------- */
const pv = readFileSync("privacy.html", "utf8"), js = readFileSync("assets/osap-why.js", "utf8");
ok(pv.includes(WORDS.title) && /Your answer to one question/.test(pv) && /Deleting your account deletes it/.test(pv), "the Privacy Policy covers the answers");
ok(readFileSync("index.html", "utf8").includes('<script src="assets/osap-why.js"></script>') && readFileSync("sw.js", "utf8").includes('"assets/osap-why.js"'), "loaded by the page and cached by the service worker");
ok(["intro", "note", "thanks", "failed", "empty"].every((k) => !js.includes(WORDS[k])), "the page file holds no copy of the words, so only the approved ones can show");

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
