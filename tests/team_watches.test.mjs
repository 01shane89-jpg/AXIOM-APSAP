// Team alert areas (tools/team_watches.mjs, netlify/functions/osap-team-watches.mjs, the push job's list in
// netlify/functions/osap-push.mjs): roles from the team record, deny by default across teams, locked layers refused, op ids,
// decision records, alerts only while seats are open, a removed member or area sends nothing, and the push job's copies pass
// the push job's own check (tools/push_lib.mjs validate). Netlify Identity and Netlify Blobs are stand-ins.
// Run from the repo root: node tests/team_watches.test.mjs
import { memoryStore } from "./codes_store.mjs";
import { run as teamRun, actorOf, applyBilling } from "../tools/teams.mjs";
import { run, list, readLog, alertsFor, cleanWatch, cleanClaim, MAX_WATCHES, MAX_CLAIMS } from "../tools/team_watches.mjs";
import { validate } from "../tools/push_lib.mjs";
import { LOCKED } from "../tools/locked.mjs";

let fails = 0, n = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function refused(p, status, m) {
  try { await p; ok(false, m + " (allowed)"); } catch (e) { ok(e.status === status, m + ": " + (e.status || "") + " " + e.message); }
}
const op = () => "op-tw-" + String(++n).padStart(4, "0");
const acct = (id, email) => actorOf({ id, email, confirmed_at: "2026-10-01T00:00:00Z" });
const DAY = 86400e3, NOW = Date.now();
const bev = (team, id, status, seats) => ({ kind: "subscription", event: "evt_" + id, at: new Date(NOW).toISOString(), team, subscription: "sub_" + id, status,
  plan: "team", interval: "month", seats, periodEnds: new Date(NOW + 30 * DAY).toISOString() });
const AREA = [[14.8, 100.6], [14.8, 100.7], [14.9, 100.7], [14.9, 100.6]];
const CH = { topic: "osap-abcdefghijklmnop1234", tz: "Asia/Bangkok" };

/* ---------- two teams: A (paid) and B ---------- */
const T = memoryStore(), W = memoryStore();
const ADM = acct("u-adm", "adm@a.org"), MEM = acct("u-mem", "mem@a.org"), OUT = acct("u-out", "out@b.org");
const A = (await teamRun(T, ADM, { cmd: "create", op: op(), name: "Desk A", plan: "team", interval: "month", seats: 3, call: "Lead" })).view.id;
await teamRun(T, ADM, { cmd: "invite", op: op(), team: A, email: "mem@a.org" });
await teamRun(T, MEM, { cmd: "accept", op: op(), team: A, call: "Two" });
const B = (await teamRun(T, OUT, { cmd: "create", op: op(), name: "Desk B", plan: "team", interval: "month", seats: 3 })).view.id;

/* ---------- checking a watch ---------- */
const locked = LOCKED[0].id;
const cw = cleanWatch({ name: "Lop Buri <b>base</b>", cc: "th", area: AREA, layers: ["news", locked, "BAD ID", "news"], kw: ["drone", "drone", ""], minSev: 2 });
ok(cw.layers.length === 1 && cw.layers[0] === "news", "a locked feature (" + locked + ") or a bad layer id is never a team watch's layer");
ok(!/[<>]/.test(cw.name) && cw.kw.length === 1 && cw.minSev === 2, "names and words are cleaned");
for (const [w, m] of [[null, "no watch"], [{ cc: "Thailand" }, "a bad country"], [{ cc: "th", area: [[1, 2]] }, "an area of 1 point"], [{ cc: "th", area: [[1, 2], [3, 4], [95, 1]] }, "a point out of range"], [{ cc: "th", q: "x".repeat(700) }, "words too long"]])
  await refused(Promise.resolve().then(() => cleanWatch(w)), 400, m + " is refused");

/* ---------- roles ---------- */
await refused(run(T, W, null, { cmd: "add", op: op(), team: A, watch: { cc: "th" } }), 401, "signed out: refused");
await refused(run(T, W, MEM, { cmd: "add", op: op(), team: A, watch: { cc: "th", area: AREA } }), 403, "a member cannot add a team watch area");
await refused(run(T, W, OUT, { cmd: "add", op: op(), team: A, watch: { cc: "th", area: AREA } }), 404, "another team's admin cannot add to this team (No such team)");
await refused(list(T, W, OUT, A), 404, "another team's member cannot list this team's areas");
await refused(list(T, W, ADM, "team-" + "0".repeat(32)), 404, "a team that does not exist: the same 404");
await refused(list(T, W, ADM, "../t/x"), 404, "a malformed team id: 404");
await refused(run(T, W, ADM, { cmd: "add", team: A, watch: { cc: "th" } }), 400, "a change without an op id is refused");

const aop = op();
const add = await run(T, W, ADM, { cmd: "add", op: aop, team: A, watch: { name: "Lop Buri base", cc: "th", area: AREA, layers: ["news"], kw: ["drone"] }, reason: "base security" });
const WID = add.view.watches[0].id;
ok(/^tw[0-9a-f]{12}$/.test(WID) && add.view.watches.length === 1 && add.view.watches[0].by === "Lead", "an admin adds a team watch area; it carries the admin's call sign");
ok(add.decision.action === "watch.add" && add.decision.actor === "u-adm" && add.decision.authority === "admin" && add.decision.prev === 0 && add.decision.version === 1 && add.decision.reason === "base security", "adding writes a decision record");
ok(!JSON.stringify(add.decision).includes("drone") && !JSON.stringify(add.decision).includes("100.6") && add.decision.detail.name === "Lop Buri base", "the decision record holds the area's name and counts, not the area or the words");
const rep = await run(T, W, ADM, { cmd: "add", op: aop, team: A, watch: { cc: "th", area: AREA } });
ok(rep.repeat && (await list(T, W, ADM, A)).watches.length === 1, "the same op twice adds one area");
const ml = await list(T, W, MEM, A);
ok(ml.watches.length === 1 && ml.role === "member" && ml.watches[0].on === undefined, "a member sees the team's areas, not who has alerts on");
ok(!ml.open, "an unpaid team: the page is told alerts do not go out");
await refused(run(T, W, ADM, { cmd: "edit", op: op(), team: A, id: WID, version: 0, watch: { cc: "th" } }), 409, "an edit against an old version is refused");
const ed = await run(T, W, ADM, { cmd: "edit", op: op(), team: A, id: WID, watch: { name: "Lop Buri wide", cc: "th", area: AREA, flash: true } });
ok(ed.view.watches[0].name === "Lop Buri wide" && ed.view.watches[0].flash && ed.view.watches[0].kw.length === 0 && ed.decision.prev === 1, "an admin changes an area");
await refused(run(T, W, MEM, { cmd: "remove", op: op(), team: A, id: WID }), 403, "a member cannot remove an area");
await refused(run(T, W, ADM, { cmd: "remove", op: op(), team: A, id: "tw000000000000" }), 400, "removing an area that is not there is refused");

/* ---------- alerts ---------- */
await refused(run(T, W, MEM, { cmd: "alerts", op: op(), team: A, on: [WID], channel: { topic: "not-ours" } }), 400, "a channel the app does not make is refused");
await refused(run(T, W, MEM, { cmd: "alerts", op: op(), team: A, on: [WID], channel: { ...CH, wp: { endpoint: "https://evil.test/x", keys: {} } }, }, { okSub: () => null }), 400, "a push subscription that does not check is refused");
await refused(run(T, W, OUT, { cmd: "alerts", op: op(), team: A, on: [WID], channel: CH }), 404, "someone outside the team cannot switch on its alerts");
const al = await run(T, W, MEM, { cmd: "alerts", op: op(), team: A, on: [WID, "tw999999999999"], channel: CH });
ok(al.view.mine.length === 1 && al.view.mine[0] === WID && al.decision.action === "alerts" && al.decision.authority === "member", "a member switches on alerts for a team area (an area not in the team is dropped)");
ok(!JSON.stringify(al.decision).includes(CH.topic), "the decision record does not hold the channel");
await run(T, W, ADM, { cmd: "alerts", op: op(), team: A, on: [WID], channel: { topic: "osap-zzzzzzzzzzzzzzzz0000" } });
ok((await list(T, W, ADM, A)).watches[0].on === 2, "the admin sees how many members have an area's alerts on");
ok((await alertsFor(T, W)).length === 0, "an unpaid team's alerts are not sent");

await applyBilling(T, bev(A, "a1", "active", 3));
let job = await alertsFor(T, W);
ok(job.length === 2 && job.every((w) => w.plan === "full" && w.name === "Team: Lop Buri wide" && w.flash), "a paid team: each member with alerts on gets their own copy");
ok(new Set(job.map((w) => w.id)).size === 2 && job.every((w) => /^wt[0-9a-f]{8}-[0-9a-f]{12}$/.test(w.id)), "each copy has its own id, never one a personal watch could have");
ok(JSON.stringify((await alertsFor(T, W)).map((w) => w.id)) === JSON.stringify(job.map((w) => w.id)), "the ids stay the same between runs");
const v = validate(job.find((w) => w.topic === CH.topic));
ok(v.watch && v.watch.topic === CH.topic && v.watch.tz === "Asia/Bangkok" && v.watch.area.length === 4 && v.watch.plan === "full", "a copy passes the push job's own check");
ok((await list(T, W, MEM, A)).open, "a paid team: the page is told alerts go out");

// another team's admin cannot reach team A's alerts through its own team
const bw = await run(T, W, OUT, { cmd: "add", op: op(), team: B, watch: { cc: "th", area: AREA } });
await refused(run(T, W, OUT, { cmd: "alerts", op: op(), team: B, on: [WID], channel: CH }), 400, "an area id from another team is not this team's");
ok(bw.view.watches.length === 1 && (await list(T, W, ADM, A)).watches.length === 1, "each team sees only its own areas");

// removed from the team: no more alerts, without anyone touching the watch areas
await teamRun(T, ADM, { cmd: "remove", op: op(), team: A, member: "u-mem" });
job = await alertsFor(T, W);
ok(job.length === 1 && job[0].topic !== CH.topic, "someone removed from the team gets no more team alerts");
await refused(list(T, W, MEM, A), 404, "and can no longer see the team's areas");

// switching off, and an area removed
const off = await run(T, W, ADM, { cmd: "alerts", op: op(), team: A, on: [] });
ok(off.view.mine.length === 0 && (await alertsFor(T, W)).length === 0, "switching alerts off stops them");
await run(T, W, ADM, { cmd: "alerts", op: op(), team: A, on: [WID], channel: CH });
await run(T, W, ADM, { cmd: "remove", op: op(), team: A, id: WID, reason: "op ended" });
ok((await alertsFor(T, W)).length === 0 && (await list(T, W, ADM, A)).watches.length === 0, "a removed area sends nothing");

// the team's seats end
const C2 = acct("u-c2", "c2@c.org");
const TC = (await teamRun(T, C2, { cmd: "create", op: op(), name: "Desk C", plan: "team", interval: "month", seats: 3 })).view.id;
await applyBilling(T, bev(TC, "c1", "active", 3));
const cw2 = await run(T, W, C2, { cmd: "add", op: op(), team: TC, watch: { cc: "th" } });
await run(T, W, C2, { cmd: "alerts", op: op(), team: TC, on: [cw2.view.watches[0].id], channel: CH });
ok((await alertsFor(T, W)).length === 1, "a paid team's alert goes out");
await applyBilling(T, { ...bev(TC, "c2", "canceled", 3), at: new Date(NOW + 1000).toISOString() });
ok((await alertsFor(T, W, NOW + 2000)).length === 0, "once the team's seats end, its alerts stop");

/* ---------- limits and the log ---------- */
for (let i = (await list(T, W, C2, TC)).watches.length; i < MAX_WATCHES; i++) await run(T, W, C2, { cmd: "add", op: op(), team: TC, watch: { cc: "th" } });
await refused(run(T, W, C2, { cmd: "add", op: op(), team: TC, watch: { cc: "th" } }), 400, "a team keeps up to " + MAX_WATCHES + " areas");
const lg = await readLog(T, W, ADM, A);
ok(lg.length >= 6 && lg[0].action === "watch.remove" && lg[0].reason === "op ended" && lg.every((d, i) => i === 0 || d.version === lg[i - 1].version - 1), "the admin reads every decision, newest first, versions unbroken");
await refused(readLog(T, W, OUT, A), 404, "another team cannot read the log");

/* ---------- team claim watch (2026-12-07): pin a claim ledger, unpin, alerts ---------- */
const D1 = acct("u-d1", "d1@d.org"), D2 = acct("u-d2", "d2@d.org"), D3 = acct("u-d3", "d3@d.org");
const TD = (await teamRun(T, D1, { cmd: "create", op: op(), name: "Desk D", plan: "team", interval: "month", seats: 3, call: "Dee" })).view.id;
for (const [a, e, c] of [[D2, "d2@d.org", "Two"], [D3, "d3@d.org", "Three"]]) { await teamRun(T, D1, { cmd: "invite", op: op(), team: TD, email: e }); await teamRun(T, a, { cmd: "accept", op: op(), team: TD, call: c }); }
const LG = "ldg-0123456789ab";
for (const [c, m] of [[null, "no claim"], [{ cc: "Iran", ledger: LG }, "a bad country"], [{ cc: "ir", ledger: "ldg-xyz" }, "a ledger id the app does not make"], [{ cc: "ir", ledger: "../../x" }, "a path for a ledger id"]])
  await refused(Promise.resolve().then(() => cleanClaim(c)), 400, "claim: " + m + " is refused");
ok(!/[<>]/.test(cleanClaim({ cc: "ir", ledger: LG, title: "<script>x</script> Tankers hit" }).title), "claim: the title is cleaned");
await refused(run(T, W, OUT, { cmd: "pin", op: op(), team: TD, claim: { cc: "ir", ledger: LG } }), 404, "claim: someone outside the team cannot pin to it (No such team)");
const pin = await run(T, W, D2, { cmd: "pin", op: op(), team: TD, claim: { cc: "ir", ledger: LG, title: "Two oil tankers catch fire in Strait of Hormuz" }, reason: "shipping desk" });
const CID = pin.view.claims[0].id;
ok(/^tc[0-9a-f]{12}$/.test(CID) && pin.view.claims[0].by === "Two" && pin.view.claims[0].mine, "claim: a member pins a claim for the team; it carries their call sign");
ok(pin.decision.action === "claim.pin" && pin.decision.authority === "member" && pin.decision.target.kind === "claim" && pin.decision.reason === "shipping desk", "claim: pinning writes a decision record");
await refused(run(T, W, D3, { cmd: "pin", op: op(), team: TD, claim: { cc: "ir", ledger: LG } }), 400, "claim: the same ledger is pinned once");
ok(!(await list(T, W, D3, TD)).claims[0].mine && (await list(T, W, D3, TD)).claims.length === 1, "claim: every member sees the team's pinned claims");
await refused(list(T, W, OUT, TD), 404, "claim: another team cannot list them");
await refused(run(T, W, D3, { cmd: "unpin", op: op(), team: TD, id: CID }), 403, "claim: another member cannot unpin someone else's claim");
await refused(run(T, W, OUT, { cmd: "unpin", op: op(), team: TD, id: CID }), 404, "claim: someone outside the team cannot unpin it");
await refused(run(T, W, OUT, { cmd: "alerts", op: op(), team: B, on: [CID], channel: CH }), 400, "claim: a claim id from another team is not that team's");
await run(T, W, D3, { cmd: "alerts", op: op(), team: TD, on: [CID], channel: CH });
ok((await alertsFor(T, W)).filter((w) => w.kind === "claim").length === 0, "claim: an unpaid team's claim alerts are not sent");
await applyBilling(T, bev(TD, "d1", "active", 3));
let cj = (await alertsFor(T, W)).filter((w) => w.kind === "claim");
const cv = validate(cj[0] || {});
ok(cj.length === 1 && /^wc[0-9a-f]{8}-[0-9a-f]{12}$/.test(cj[0].id) && cj[0].ledger === LG && cj[0].brief === false, "claim: a paid team: the member who switched it on gets a claim watch copy, left out of morning briefs");
ok(cv.watch && cv.watch.kind === "claim" && cv.watch.ledger === LG && cv.watch.area === null && cv.watch.topic === CH.topic, "claim: the copy passes the push job's own check and stays a claim watch");
ok(validate({ ...cj[0], ledger: "ldg-bad" }).error && validate({ ...cj[0], id: "wabc-123" }).error, "claim: a claim watch with a bad ledger or an id the server does not make is refused");
ok((await list(T, W, D1, TD)).claims[0].on === 1, "claim: the admin sees how many members follow a claim's alerts");
await teamRun(T, D1, { cmd: "remove", op: op(), team: TD, member: "u-d3" });
ok((await alertsFor(T, W)).filter((w) => w.kind === "claim").length === 0, "claim: someone removed from the team gets no more claim alerts");
const un = await run(T, W, D1, { cmd: "unpin", op: op(), team: TD, id: CID, reason: "story closed" });
ok(un.decision.action === "claim.unpin" && un.decision.authority === "admin" && un.view.claims.length === 0, "claim: an admin unpins any claim, with a decision record");
for (let i = 0; i < MAX_CLAIMS; i++) await run(T, W, D2, { cmd: "pin", op: op(), team: TD, claim: { cc: "ir", ledger: "ldg-" + String(i).padStart(12, "0") } });
await refused(run(T, W, D2, { cmd: "pin", op: op(), team: TD, claim: { cc: "ir", ledger: "ldg-ffffffffffff" } }), 400, "claim: a team follows up to " + MAX_CLAIMS + " claims");

/* ---------- the functions, end to end ---------- */
globalThis.Netlify = { env: { get: () => "" } };
const users = { "tok-a": { id: "u-adm", email: "adm@a.org" }, "tok-o": { id: "u-out", email: "out@b.org" } };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  if (String(u).endsWith("/.netlify/identity/user")) {
    const who = users[String((o.headers || {}).authorization || "").replace(/^Bearer /, "")];
    return who ? Response.json({ ...who, confirmed_at: "2026-10-01T00:00:00Z" }) : new Response("{}", { status: 401 });
  }
  return realFetch(u, o);
};
const fn = await import("../netlify/functions/osap-team-watches.mjs");
fn.useStores(() => ({ teams: T, watches: W }));
const call = async (tok, body, qs = "") => {
  const r = await fn.default(new Request("https://osap.test/api/osap-team-watches" + qs, body ? { method: "POST", headers: { authorization: "Bearer " + tok }, body: JSON.stringify(body) } : { headers: tok ? { authorization: "Bearer " + tok } : {} }));
  return { status: r.status, j: await r.json() };
};
ok((await call(null, null, "?team=" + A)).status === 401, "function: signed out is refused");
ok((await call("tok-o", null, "?team=" + A)).status === 404, "function: another team gets 404");
const fa = await call("tok-a", { cmd: "add", op: op(), team: A, watch: { name: "Function area", cc: "th", area: AREA } });
ok(fa.status === 200 && fa.j.view.watches.length === 1, "function: an admin adds an area");
ok((await call("tok-a", null, "?team=" + A + "&log=1")).j.log[0].action === "watch.add", "function: the admin reads the log");
ok((await call("tok-a", { cmd: "add", op: op(), team: A, watch: { cc: "th", name: "x".repeat(30000) } })).status === 413, "function: an oversized request is refused");
ok((await call("tok-a", "not json")).status === 400, "function: a body that is not a command is refused");
globalThis.fetch = realFetch;

/* ---------- the push job's list carries team alerts ---------- */
const push = await import("../netlify/functions/osap-push.mjs");
const PS = memoryStore();
await run(T, W, ADM, { cmd: "alerts", op: op(), team: A, on: [fa.j.view.watches[0].id], channel: CH });
push._testTeams(() => ({ teams: T, watches: W }));
// the job's GitHub token check is tests/push_server_smoke.mjs's; here a stand-in signer and its keys
const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const pubk = await crypto.subtle.exportKey("jwk", kp.publicKey);
const b64u = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const now = Math.floor(Date.now() / 1000);
const head = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })), body = b64u(JSON.stringify({ iss: "https://token.actions.githubusercontent.com", aud: "osap-push", repository: "01shane89-jpg/AXIOM-APSAP", ref: "refs/heads/main", iat: now, nbf: now - 5, exp: now + 300 }));
const sig = b64u(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, new TextEncoder().encode(head + "." + body))));
push._test(PS, async () => ({ keys: [{ kty: "RSA", kid: "k1", n: pubk.n, e: pubk.e, alg: "RS256", use: "sig" }] }), async () => []);
const pr = await push.default(new Request("https://osap.test/api/osap-push", { headers: { authorization: "Bearer " + head + "." + body + "." + sig, "x-osap-caller": "actions" } }));
const pj = await pr.json();
const tw = (pj.watches || []).filter((w) => /^wt/.test(w.id));
ok(pr.status === 200 && tw.length === 1 && tw[0].name === "Team: Function area" && tw[0].team === undefined && !!validate(tw[0]).watch, "the push job's list carries the member's team alert, in the push watch shape");
// a personal watch can never make itself a team claim watch: the page's kind and ledger are dropped
{
  const realF = globalThis.fetch;
  globalThis.fetch = async (u, o = {}) => String(u).endsWith("/.netlify/identity/user") ? Response.json({ id: "u-full-0001", email: "f@x.org", app_metadata: { roles: ["full"] } }) : realF(u, o);
  const pp = await push.default(new Request("https://osap.test/api/osap-push", { method: "POST", headers: { authorization: "Bearer tok-f" },
    body: JSON.stringify({ id: "wabc123", topic: CH.topic, cc: "ir", kind: "claim", ledger: LG, title: "x" }) }));
  const pw = ((await pp.json()).watches || [])[0] || {};
  ok(pp.status === 200 && pw.kind === undefined && pw.ledger === undefined, "a personal push watch cannot claim to be a team claim watch");
  globalThis.fetch = realF;
}
push._testTeams(() => { throw new Error("store down"); });
const pr2 = await push.default(new Request("https://osap.test/api/osap-push", { headers: { authorization: "Bearer " + head + "." + body + "." + sig, "x-osap-caller": "actions" } }));
ok(pr2.status === 200, "a team store that cannot be read leaves team alerts out; personal watches still go");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
