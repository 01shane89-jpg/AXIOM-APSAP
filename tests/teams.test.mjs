// Team, Organisation and paid pilot (tools/tiers.mjs quote, tools/teams.mjs, netlify/functions/osap-teams.mjs): prices and
// seats, roles, team isolation, decision records, the launch offer, the pilot credit, billing events (twice, late), seats on
// Identity accounts, the tie to team cases, team checkout refused while Stripe is not set up, and with it set up: the Stripe
// checkout and seat change the function asks for, and Stripe's events through the webhook into the team and every seat.
// Netlify Identity and Netlify Blobs are stand-ins.
// Run from the repo root: node tests/teams.test.mjs
import { memoryStore } from "./codes_store.mjs";
import { quote, BUSINESS, LAUNCH } from "../tools/tiers.mjs";
import { planOf, seatActive } from "../tools/owner.mjs";
import { tierOfRoles } from "../tools/tiers.mjs";
import { run, mine, readLog, actorOf, applyBilling, seatOf, writeSeats, dropTestTeam } from "../tools/teams.mjs";
import { run as caseRun, getCase, listMine, actorOf as caseActor } from "../tools/cases.mjs";
import { TERMS_VERSION, termsRecord } from "../tools/terms.mjs";

let fails = 0, n = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function refused(p, status, m) {
  try { await p; ok(false, m + " (allowed)"); } catch (e) { ok(e.status === status, m + ": " + (e.status || "") + " " + e.message); }
}
const op = () => "op-team-" + String(++n).padStart(4, "0");
const acct = (id, email, confirmed = true) => actorOf({ id, email, confirmed_at: confirmed ? "2026-10-01T00:00:00Z" : null });
const NOW = Date.parse("2026-10-25T01:00:00Z"), DAY = 86400e3;
// a billing event as applyBilling takes it (the processor's webhook reads and verifies its own events first)
const bev = (team, id, status, at, seats, extra = {}) => ({ kind: "subscription", event: "evt_" + id, at, team, subscription: "sub_1", status,
  plan: "team", interval: "year", seats, periodEnds: "2027-10-25T01:00:00Z", launch: true, credit: false, ...extra });

/* ---------- prices ---------- */
ok(quote("team", "year", 3).total === 117000 && quote("team", "month", 3).total === 11700, "Team: US$390 a seat a year, US$39 a month, 3 seats = US$1,170 / US$117");
ok(quote("team", "year", 2) === null && quote("team", "week", 5) === null && quote("team", "year", "x") === null, "Team: fewer than 3 seats, an unknown interval or a non-number is refused");
ok(quote("org", "year", 25).total === 1200000 && quote("org", "year", 30).total === 1200000 + 5 * 40000 && quote("org", "year", 24) === null, "Organisation: US$12,000 for 25 seats, US$400 each over 25");
ok(quote("org", "month", 25) === null, "Organisation is yearly only");
ok(quote("pilot", "once").total === 250000 && quote("pilot", "once").seats === 25, "pilot: US$2,500 once, 25 seats");
const ql = quote("team", "year", 5, { launch: true });
ok(ql.discount.cents === 58500 && ql.total === 136500 && ql.discount.percent === 30 && ql.discount.recurIntervals === 1, "launch offer: 30% off a yearly Team's first year");
const qm = quote("team", "month", 4, { launch: true });
ok(qm.discount.percent === 30 && qm.discount.recurIntervals === 12, "launch offer on a monthly Team: 30% off each of the first 12 months");
const qc = quote("org", "year", 25, { launch: true, credit: true });
ok(qc.discount.cents === 360000 + 250000 && qc.discount.percent === null && qc.total === 1200000 - 610000, "Organisation after a pilot, with the launch offer: 30% plus the US$2,500 credit, as one flat amount");
ok(quote("pilot", "once", 0, { launch: true }).discount === null, "the launch offer is not for pilots");
ok(LAUNCH.customers === 10 && LAUNCH.percent === 30 && BUSINESS.pilot.days === 60, "launch offer: first 10 customers, 30%; pilot: 60 days");

/* ---------- a seat gives Full ---------- */
ok(planOf({ email: "a@test", app_metadata: { osap_seat: { team: "team-x", until: new Date(Date.now() + DAY).toISOString() } } }, "", tierOfRoles) === "full", "an open seat gives Full");
ok(planOf({ email: "a@test", app_metadata: { osap_seat: { team: "team-x", until: new Date(Date.now() - 1000).toISOString() } } }, "", tierOfRoles) === "free", "a seat past its paid-through date gives nothing");
ok(!seatActive({ osap_seat: { until: "2099-01-01T00:00:00Z" } }) && !seatActive({}), "a seat without a team, or no seat, is not a seat");

/* ---------- create and roles ---------- */
const S = memoryStore(), C = memoryStore();
const ADM = acct("u-adm", "adm@test.org"), MEM = acct("u-mem", "mem@test.org"), OUT = acct("u-out", "out@test.org"), UNC = acct("u-unc", "unc@test.org", false);
await refused(run(S, null, { cmd: "create", op: op(), name: "X", plan: "team", seats: 3 }), 401, "signed out: cannot create a team");
await refused(run(S, UNC, { cmd: "create", op: op(), name: "X", plan: "team", seats: 3 }), 403, "an unconfirmed email cannot create a team");
await refused(run(S, ADM, { cmd: "create", op: op(), name: "X", plan: "team", seats: 2 }), 400, "a Team of 2 is refused");
await refused(run(S, ADM, { cmd: "create", op: op(), name: "X", plan: "gov", seats: 3 }), 400, "an unknown plan is refused");
await refused(run(S, ADM, { cmd: "create", name: "X", plan: "team", seats: 3 }), 400, "a change without an op id is refused");
const cop = op();
const made = await run(S, ADM, { cmd: "create", op: cop, name: "Bangkok desk", plan: "team", interval: "year", seats: 3, launch: true }, { now: NOW });
const T = made.view.id;
ok(/^team-[0-9a-f]{32}$/.test(T) && made.view.role === "admin" && made.view.status === "unpaid" && made.view.seats === 3 && made.view.used === 1, "the creator is admin and takes a seat; the team is unpaid");
ok(made.decision.action === "create" && made.decision.actor === "u-adm" && made.decision.authority === "admin" && made.decision.prev === 0 && made.decision.version === 1, "creating writes a decision record");
ok((await run(S, ADM, { cmd: "create", op: cop, name: "Bangkok desk", plan: "team", seats: 3 })).repeat, "the same op twice makes one team");
await refused(run(S, ADM, { cmd: "create", op: op(), name: "Second", plan: "team", seats: 3 }), 400, "an account holds one team");
ok(seatOf((await S.get("t/" + T)), NOW) === null, "an unpaid team gives no seat");
const T2 = (await run(S, OUT, { cmd: "create", op: op(), name: "Other", plan: "team", seats: 3 })).view.id;

/* ---------- team isolation ---------- */
await refused(readLog(S, MEM, T), 404, "a stranger cannot read the team's records");
await refused(run(S, OUT, { cmd: "invite", op: op(), team: T, email: "out@test.org" }), 404, "admin of team B cannot invite into team A");
await refused(run(S, OUT, { cmd: "accept", op: op(), team: T }), 404, "an account that was not invited cannot join");
await refused(run(S, ADM, { cmd: "rename", op: op(), team: "../t/" + T2, name: "x" }), 404, "a path in the team id is refused");
await refused(run(S, OUT, { cmd: "plan", op: op(), team: T, plan: "team", seats: 10 }), 404, "a stranger cannot change (or learn about) team A");
ok((await mine(S, OUT)).team.id === T2 && (await mine(S, ADM)).team.id === T, "each account sees only its own team");

/* ---------- invites and seats ---------- */
await refused(run(S, ADM, { cmd: "invite", op: op(), team: T, email: "nope" }), 400, "a bad email is refused");
await run(S, ADM, { cmd: "invite", op: op(), team: T, email: "mem@test.org" });
await run(S, ADM, { cmd: "invite", op: op(), team: T, email: "unc@test.org" });
await refused(run(S, ADM, { cmd: "invite", op: op(), team: T, email: "four@test.org" }), 400, "a fourth person in 3 seats is refused");
ok((await mine(S, MEM)).invites.some((i) => i.id === T), "the invited account sees the team invite");
ok(!(await mine(S, UNC)).invites.length, "an unconfirmed email sees no invite");
const acc = await run(S, MEM, { cmd: "accept", op: op(), team: T, call: "Mem" }, { now: NOW });
ok(acc.view.role === "member" && acc.seats.length === 1 && acc.seats[0].seat === null, "joining an unpaid team: a member, but no seat yet");
await refused(run(S, MEM, { cmd: "invite", op: op(), team: T, email: "x@test.org" }), 403, "a member cannot invite");
await refused(run(S, MEM, { cmd: "remove", op: op(), team: T, member: "u-adm" }), 403, "a member cannot remove the admin");
await refused(run(S, MEM, { cmd: "plan", op: op(), team: T, plan: "team", seats: 10 }), 403, "a member cannot change the plan");
ok(!(await mine(S, MEM)).team.members.some((m) => m.email), "members see call signs, not emails");
ok((await mine(S, ADM)).team.members.some((m) => m.email === "mem@test.org"), "the admin sees emails");
await refused(run(S, ADM, { cmd: "leave", op: op(), team: T }), 400, "the only admin cannot leave a team with members");

/* ---------- what the admin is shown to pay (checkout itself is not open) ---------- */
const vq = (await mine(S, ADM, NOW)).team.quote;
ok(vq && vq.lines.length === 1 && vq.lines[0].key === "team_year" && vq.lines[0].qty === 3 && vq.discount && vq.discount.percent === 30 && vq.discount.recurIntervals === 1, "the admin sees 3 yearly Team seats with the launch offer");
ok((await mine(S, MEM, NOW)).team.quote === undefined, "a member is not shown the price");

/* ---------- billing events ---------- */
const e1 = bev(T, 1, "active", "2026-10-25T01:05:00Z", 3);
const a1 = await applyBilling(S, e1, NOW);
const t1 = await S.get("t/" + T);
ok(a1 && t1.status === "active" && t1.until === "2027-10-28T01:00:00.000Z" && a1.seats.length === 2 && a1.seats.every((s) => s.seat && s.seat.team === T), "paid: active until the period ends plus 3 days' grace; every member gets a seat");
ok(t1.last.actor === "billing" && t1.last.authority === "billing" && t1.last.detail.before.status === "unpaid", "the payment is a decision record by billing, with the state before");
ok(((await S.get("launch")) || {}).teams.includes(T), "the team took one of the launch places");
ok((await applyBilling(S, e1, NOW)) === null, "the same event delivered twice changes nothing");
ok((await applyBilling(S, bev(T, 0, "canceled", "2026-10-25T01:00:00Z", 3), NOW)) === null, "an event older than the last one applied changes nothing");
ok((await applyBilling(S, { ...e1, event: "evt_x", team: null, subscription: "sub_unknown" }, NOW)) === null, "an event for no known team changes nothing");
await refused(run(S, ADM, { cmd: "plan", op: op(), team: T, plan: "team", seats: 5 }), 400, "seats on a paid team are not changed by a team command");
await applyBilling(S, bev(T, 2, "active", "2026-10-25T02:00:00Z", 5), NOW);
ok((await S.get("t/" + T)).seats === 5, "billing's word sets the seats: 5 after the change was paid");
// the launch discount taken off in Stripe and the place handed back (metadata osap_launch "0"): the place is free again
await applyBilling(S, bev(T, "lb", "active", "2026-10-25T03:00:00Z", 5, { launch: false, launchBack: true }), NOW);
ok(!((await S.get("launch")) || { teams: [] }).teams.includes(T) && (await S.get("t/" + T)).status === "active", "a handed-back launch place is freed; the team stays paid");
await applyBilling(S, bev(T, "lb2", "active", "2026-10-25T03:30:00Z", 5, { launch: false }), NOW);
ok(!((await S.get("launch")) || { teams: [] }).teams.includes(T), "a later event without the offer does not take the place again");
// the identity side: writing seats
const meta = { "u-adm": { roles: [] }, "u-mem": { roles: ["mid"], osap_beta: null } };
const ID = { getUser: async (id) => { if (!meta[id]) throw new Error("gone"); return { id, appMetadata: meta[id] }; }, updateUser: async (id, b) => { meta[id] = b.app_metadata; } };
const w = await writeSeats(ID, a1.seats);
ok(w === 2 && meta["u-mem"].osap_seat.team === T && meta["u-mem"].roles[0] === "mid", "seats are written to Identity, other metadata kept");
ok((await writeSeats(ID, a1.seats)) === 0, "writing the same seats again writes nothing");
ok(planOf({ email: "mem@test.org", app_metadata: meta["u-mem"] }, "", tierOfRoles) === "full", "the member now has Full");
// a seat that starts calls the hook once (it cancels the person's own plan, tools/stripe.mjs seatReplacesPlan)
{
  const m2 = { "u-x": { roles: [], osap_plan: { tier: "mid", status: "active", subscription: "sub_x" } }, "u-y": { osap_seat: { team: T, until: "2099-01-01T00:00:00Z" } } };
  const ID2 = { getUser: async (id) => ({ id, appMetadata: m2[id] }), updateUser: async (id, b) => { m2[id] = b.app_metadata; } };
  const hooked = [];
  const hook = async (u, seat) => { hooked.push([u.id, seat.team, !!(u.appMetadata || {}).osap_plan]); };
  const sx = { team: T, until: "2099-01-01T00:00:00.000Z" };
  await writeSeats(ID2, [{ uid: "u-x", seat: sx }], hook);
  ok(hooked.length === 1 && hooked[0][0] === "u-x" && hooked[0][1] === T && hooked[0][2], "a new seat calls the hook once, with the account as it was (its own plan visible)");
  await writeSeats(ID2, [{ uid: "u-x", seat: sx }], hook);
  await writeSeats(ID2, [{ uid: "u-x", seat: { ...sx, until: "2099-02-01T00:00:00.000Z" } }], hook);
  ok(hooked.length === 1, "the same seat again, or a seat renewed, does not call it again");
  await writeSeats(ID2, Object.assign([{ uid: "u-y", seat: null }], { team: T }), hook);
  ok(hooked.length === 1, "a seat taken away never calls it");
  await writeSeats(ID2, [{ uid: "u-y", seat: sx }], async () => { throw new Error("stripe down"); });
  ok(m2["u-y"].osap_seat && m2["u-y"].osap_seat.team === T, "a failing hook never undoes the seat");
}

/* ---------- team cases ---------- */
const cADM = caseActor({ id: "u-adm", email: "adm@test.org", confirmed_at: "x" }), cMEM = caseActor({ id: "u-mem", email: "mem@test.org", confirmed_at: "x" });
const cOUT = caseActor({ id: "u-out", email: "out@test.org", confirmed_at: "x" });
const K1 = (await caseRun(C, cADM, { cmd: "create", op: op(), name: "Case one" }, { plan: "full" })).view.id;
const KX = (await caseRun(C, cOUT, { cmd: "create", op: op(), name: "Not theirs" }, { plan: "full" })).view.id;
const leads = (who) => async (c) => (await getCase(C, who, c).catch(() => null))?.role === "lead";
await refused(run(S, ADM, { cmd: "link", op: op(), team: T, case: KX }, { leads: leads(cADM) }), 403, "an admin cannot link a case they do not lead (or know)");
await refused(run(S, MEM, { cmd: "link", op: op(), team: T, case: K1 }, { leads: leads(cMEM) }), 403, "a member cannot link cases");
await run(S, ADM, { cmd: "link", op: op(), team: T, case: K1 }, { leads: leads(cADM) });
const inv = await run(S, ADM, { cmd: "invite", op: op(), team: T, email: "new@test.org", cases: [{ case: K1, role: "analyst" }, { case: KX, role: "analyst" }, { case: K1, role: "lead" }] });
ok(inv.cases.length === 1 && inv.cases[0].case === K1 && inv.cases[0].role === "analyst", "a seat invite carries only linked cases, and never the lead role");
// the function runs those as case commands by the admin; a member removed from the team is removed from linked cases
await caseRun(C, cADM, { cmd: "invite", op: op(), case: K1, email: "mem@test.org", role: "viewer" });
await caseRun(C, cMEM, { cmd: "accept", op: op(), case: K1 });
const rm = await run(S, ADM, { cmd: "remove", op: op(), team: T, member: "u-mem" }, { now: NOW });
ok(rm.seats[0].uid === "u-mem" && rm.seats[0].seat === null && rm.cases.some((c) => c.cmd === "remove" && c.case === K1 && c.member === "u-mem"), "removing a seat takes the seat away and removes them from the team's cases");
for (const c of rm.cases) await caseRun(C, cADM, { ...c, op: op() });
await refused(getCase(C, cMEM, K1), 404, "after removal the former member cannot open the team case");
ok((await mine(S, MEM)).team === null && (await mine(S, MEM)).seat === null, "the former member has no team and should hold no seat");
await writeSeats(ID, Object.assign(rm.seats, { team: T }));
ok(meta["u-mem"].osap_seat === null && planOf({ email: "mem@test.org", app_metadata: meta["u-mem"] }, "", tierOfRoles) === "mid", "their account is back on its own plan (Mid)");
const log = await readLog(S, ADM, T);
ok(log.length >= 8 && log[0].action === "remove" && log.every((d, i) => i === 0 || d.version === log[i - 1].version - 1), "the team's decision records are complete and in order");

/* ---------- ended ---------- */
const end = await applyBilling(S, bev(T, 3, "canceled", "2026-11-25T00:00:00Z", 5), NOW);
ok((await S.get("t/" + T)).status === "ended" && end.seats.every((s) => s.seat === null), "a cancelled subscription ends the team and closes every seat");

/* ---------- pilot, then Organisation with the credit ---------- */
const PIL = acct("u-pil", "pil@test.org");
const P = (await run(S, PIL, { cmd: "create", op: op(), name: "Ministry pilot", plan: "pilot" }, { now: NOW })).view.id;
const ps = (await mine(S, PIL, NOW)).team.quote;
ok(ps.lines[0].key === "pilot" && ps.lines[0].qty === 1 && ps.total === 250000 && !ps.discount, "pilot: one US$2,500 charge, no launch offer");
const pe = { kind: "pilot", event: "evt_p1", at: "2026-10-25T01:10:00Z", team: P, transaction: "txn_p" };
await applyBilling(S, pe, NOW);
let tp = await S.get("t/" + P);
ok(tp.status === "active" && tp.seats === 25 && tp.pilot.ends === "2026-12-24T01:10:00.000Z" && tp.until === tp.pilot.ends, "a paid pilot: 25 seats for 60 days");
ok((await applyBilling(S, { ...pe, event: "evt_p2" }, NOW)) === null, "the pilot's transaction again does not start a second pilot");
await refused(run(S, PIL, { cmd: "plan", op: op(), team: P, plan: "pilot" }), 400, "a team has one pilot");
await run(S, PIL, { cmd: "plan", op: op(), team: P, plan: "org", seats: 30, launch: true });
const os = (await mine(S, PIL, NOW + DAY)).team.quote;
ok(os.lines.length === 2 && os.lines[1].key === "org_seat" && os.lines[1].qty === 5 && os.discount.parts.some((x) => x.kind === "pilot"), "Organisation after the pilot: 25 seats plus 5, with the pilot credit");
ok(os.discount.percent === null && os.discount.cents === Math.round(1400000 * 0.3) + 250000, "the credit and the launch offer come off as one flat US$ amount");
const late = (await mine(S, PIL, Date.parse(tp.pilot.ends) + 31 * DAY)).team.quote;
ok(!(late.discount && late.discount.parts.some((x) => x.kind === "pilot")), "more than 30 days after the pilot ended, the credit has lapsed");
await applyBilling(S, { kind: "subscription", event: "evt_o1", at: "2026-10-26T00:00:00Z", team: P, subscription: "sub_o", status: "active", plan: "org", interval: "year", seats: 30,
  periodEnds: "2027-10-26T00:00:00Z", launch: true, credit: true }, NOW);
tp = await S.get("t/" + P);
ok(tp.plan === "org" && tp.seats === 30 && tp.pilot.used && tp.status === "active", "the Organisation year is on: 30 seats, the credit used");

/* ---------- the last person on a paid team cannot leave it billing with nobody on it ---------- */
{
  const LS = memoryStore(), solo = acct("u-solo", "solo@test.org");
  const sid = (await run(LS, solo, { cmd: "create", op: op(), name: "Solo", plan: "team", seats: 3 })).view.id;
  await applyBilling(LS, bev(sid, "solo1", "active", "2026-10-25T01:05:00Z", 3), NOW);
  await refused(run(LS, solo, { cmd: "leave", op: op(), team: sid }, { now: NOW }), 400, "the last person on a paid team cannot leave it billing with nobody on it");
  const other = acct("u-solo2", "solo2@test.org"), sid2 = (await run(LS, other, { cmd: "create", op: op(), name: "Unpaid", plan: "team", seats: 3 })).view.id;
  ok(!!(await run(LS, other, { cmd: "leave", op: op(), team: sid2 }, { now: NOW })), "an unpaid team can still be left by its last person");
}
/* ---------- launch places run out ---------- */
const L = memoryStore();
await L.setJSON("launch", { teams: Array.from({ length: 10 }, (_, i) => "team-" + String(i).padStart(32, "0")) });
const late11 = (await run(L, acct("u-11", "e11@test.org"), { cmd: "create", op: op(), name: "Eleventh", plan: "team", seats: 3, launch: true })).view.id;
const m11 = await mine(L, acct("u-11", "e11@test.org"));
ok(!m11.team.quote.discount && m11.launchLeft === 0, "the 11th customer pays the full price");

/* ---------- payment test accounts (tools/test_accounts.mjs) ---------- */
{
  const TS = memoryStore(), qa = acct("u-qa", "qa@test.org");
  const tid = (await run(TS, qa, { cmd: "create", op: op(), name: "QA team", plan: "team", seats: 3, launch: true })).view.id;
  await applyBilling(TS, bev(tid, "qa1", "active", "2026-10-25T01:05:00Z", 3, { test: true }), NOW);
  ok((await TS.get("t/" + tid)).status === "active" && !(((await TS.get("launch")) || {}).teams || []).includes(tid), "a test payment opens the test team's seats but never takes a launch place");
  await refused(dropTestTeam(TS, qa, () => false), 403, "reset: a team with someone who is not a test account is not taken down");
  const d = await dropTestTeam(TS, qa, (e) => e === "qa@test.org");
  ok(d && d.team === tid && d.subscription === "sub_1" && d.seats.length === 1 && d.seats[0].seat === null && !(await TS.get("t/" + tid)) && !(await TS.get("p/sub_1")) && !(await mine(TS, qa)).team,
    "reset: the test team, its lookups and its billing link are gone, and the seats are cleared");
  ok((await dropTestTeam(TS, qa, () => true)) === null, "reset again: nothing left to take down");
}

/* ---------- the functions, end to end ---------- */
const env = { OSAP_OWNERS: "" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const users = { "tok-a": { id: "f-adm", email: "fa@test.org" }, "tok-b": { id: "f-mem", email: "fb@test.org" }, "tok-c": { id: "f-out", email: "fc@test.org" } };
const fmeta = { "f-adm": {}, "f-mem": {}, "f-out": {} };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  const url = String(u);
  if (url.endsWith("/.netlify/identity/user")) {
    const who = users[String((o.headers || {}).authorization || "").replace(/^Bearer /, "")];
    return who ? Response.json({ ...who, confirmed_at: "2026-10-01T00:00:00Z", app_metadata: fmeta[who.id] }) : new Response("{}", { status: 401 });
  }
  return realFetch(u, o);
};
const fn = await import("../netlify/functions/osap-teams.mjs");
const FS = memoryStore(), FC = memoryStore();
fn.useStores(() => ({ teams: FS, cases: FC }));
const FID = { getUser: async (id) => ({ id, appMetadata: fmeta[id] }), updateUser: async (id, b) => { fmeta[id] = b.app_metadata; } };
fn.useIdentity(() => FID);
const call = async (tok, body) => {
  const r = await fn.default(new Request("https://osap.test/api/osap-teams", body ? { method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: tok ? { authorization: "Bearer " + tok } : {} }));
  return { status: r.status, j: await r.json() };
};
ok((await call(null)).status === 401, "function: signed out is refused");
const fc = await call("tok-a", { cmd: "create", op: op(), name: "Function team", plan: "team", interval: "month", seats: 4, launch: true });
const FT = fc.j.team.id;
ok(fc.status === 200 && fc.j.decision.action === "create", "function: an admin creates a team");
const before = await FS.get("t/" + FT);
const co = await call("tok-a", { cmd: "checkout", team: FT });
ok(co.status === 503 && /not switched on/.test(co.j.error) && (await FS.get("t/" + FT)).version === before.version, "function: team checkout is refused while it is not open, and nothing changes");
ok((await call("tok-a", { cmd: "seats", team: FT, seats: 9 })).status === 503, "function: a seat change is refused the same way");
ok((await call("tok-a")).j.payments === null, "function: the team page is told payments are not open");
// Stripe set up (sandbox key): the function builds the checkout from the team record, never from the page
const stripeCalls = [];
fn.useEnv((k) => ({ ...env, STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_FULL: "price_f", STRIPE_MANAGED: "on" })[k]);
fn.useFetch(async (u, o = {}) => {
  const url = String(u), b = new URLSearchParams(o.body || "");
  stripeCalls.push({ url, method: o.method, b, auth: (o.headers || {}).authorization, version: (o.headers || {})["stripe-version"] });
  if (url.endsWith("/coupons")) return Response.json({ id: "coupon_1" });
  if (url.endsWith("/checkout/sessions")) return Response.json({ id: "cs_1", url: "https://checkout.stripe.test/cs_1" });
  if (url.endsWith("/subscriptions/sub_1") && o.method === "GET") return Response.json({ id: "sub_1", items: { data: [{ id: "si_1", quantity: 4, price: { unit_amount: 3900, product: "prod_1" } }] } });
  if (url.endsWith("/subscriptions/sub_1")) return Response.json({ id: "sub_1" });
  return Response.json({ error: { code: "not_here" } }, { status: 404 });
});
ok((await call("tok-a")).j.payments && (await call("tok-a")).j.payments.test === true, "function: with Stripe set up the team page is told payments are open (test keys)");
const noTerms = await call("tok-a", { cmd: "checkout", team: FT });
ok(noTerms.status === 403 && /Terms/.test(noTerms.j.error) && !stripeCalls.length, "function: an admin who has not agreed to the Terms cannot open checkout, and Stripe is not asked");
fmeta["f-adm"] = { ...fmeta["f-adm"], osap_terms: termsRecord("prompt") };
ok((await call("tok-b", { cmd: "checkout", team: FT })).status === 404 && !stripeCalls.length, "function: someone outside the team cannot open its checkout, and Stripe is not asked");
const co2 = await call("tok-a", { cmd: "checkout", team: FT, seats: 1, price: 1 });
const cp = stripeCalls.find((c) => c.url.endsWith("/coupons")), cs = stripeCalls.find((c) => c.url.endsWith("/checkout/sessions"));
ok(co2.status === 200 && co2.j.url === "https://checkout.stripe.test/cs_1" && co2.j.test === true, "function: the admin gets Stripe's checkout page");
ok(cp && cp.b.get("percent_off") === "30" && cp.b.get("duration") === "repeating" && cp.b.get("duration_in_months") === "12" && cp.b.get("max_redemptions") === "1", "the launch offer is a one-use coupon: 30% off for 12 monthly charges");
ok(cs && cs.b.get("mode") === "subscription" && cs.b.get("line_items[0][quantity]") === "4" && cs.b.get("line_items[0][price_data][unit_amount]") === "3900" && cs.b.get("line_items[0][price_data][recurring][interval]") === "month",
  "the session charges the team's own 4 monthly seats at US$39, whatever the page sent");
ok(!cs.b.has("consent_collection[terms_of_service]"), "Stripe's own Terms box is off unless STRIPE_TOS=on");
ok(cs.b.get("subscription_data[metadata][osap_team]") === FT && cs.b.get("subscription_data[metadata][osap_seats]") === "4" && cs.b.get("discounts[0][coupon]") === "coupon_1", "the team rides on the subscription, with the coupon");
ok(cs.b.get("line_items[0][price_data][product_data][tax_code]") === "txcd_10103001" && cs.b.get("managed_payments[enabled]") === "true" && !cs.b.has("automatic_tax[enabled]") && cs.version === "2025-03-31.basil", "Managed Payments: tax code, no automatic_tax, the API version it needs");
ok(cs.auth === "Bearer sk_test_x" && !JSON.stringify(co2.j).includes("sk_test"), "the key is used to call Stripe and never sent to the page");
ok((await FS.get("t/" + FT)).status === "unpaid", "opening checkout changes nothing until Stripe says it was paid");
// a payment test account (tools/test_accounts.mjs): its team checkout is marked as a test on the sandbox key, and refused with a live key
env.OSAP_TEST_ACCOUNTS = "fa@test.org";
{
  const n0 = stripeCalls.length, ct = await call("tok-a", { cmd: "checkout", team: FT });
  const cst = stripeCalls.slice(n0).find((c) => c.url.endsWith("/checkout/sessions"));
  ok(ct.status === 200 && cst && cst.b.get("subscription_data[metadata][osap_test]") === "1" && cst.b.get("metadata[osap_test]") === "1", "function: a test account's team checkout is marked osap_test on the session and the subscription");
  fn.useEnv((k) => ({ ...env, STRIPE_SECRET_KEY: "sk_live_x", STRIPE_PRICE_FULL: "price_f", STRIPE_MANAGED: "on" })[k]);
  const n1 = stripeCalls.length, lv = await call("tok-a", { cmd: "checkout", team: FT });
  ok(lv.status === 403 && /test account/.test(lv.j.error) && stripeCalls.length === n1, "function: a test account cannot open a live checkout, and Stripe is not asked");
  fn.useEnv((k) => ({ ...env, STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_FULL: "price_f", STRIPE_MANAGED: "on" })[k]);
}
delete env.OSAP_TEST_ACCOUNTS;
// a paid team (as billing would record it), then the member joins and holds a seat
const paidF = await applyBilling(FS, bev(FT, "f1", "active", new Date().toISOString(), 4, { interval: "month", periodEnds: new Date(Date.now() + 30 * DAY).toISOString() }));
await writeSeats(FID, paidF.seats);
ok((await FS.get("t/" + FT)).status === "active" && fmeta["f-adm"].osap_seat.team === FT, "billing opens the team and the admin's seat");
// a new invite on a paid team emails the generic welcome from support@ once (tools/mail.mjs), never the admin's words
const sent = [];
fn.useMail(() => ({ sendMail: async (m) => { sent.push(m); return { messageId: "m1" }; } }));
const noMail = await call("tok-a", { cmd: "invite", op: op(), team: FT, email: "fx@test.org" });
ok(noMail.status === 200 && noMail.j.emailed === "off" && !sent.length, "function: with no mailbox set up the invite still works and says no email went out");
await call("tok-a", { cmd: "uninvite", op: op(), team: FT, email: "fx@test.org" });
const mailEnvOn = (k) => ({ ...env, STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_FULL: "price_f", STRIPE_MANAGED: "on", OSAP_MAIL_USER: "support@test.org", OSAP_MAIL_PASS: "abcd efgh ijkl mnop" })[k];
fn.useEnv(mailEnvOn);
const invOp = op();
const inv1 = await call("tok-a", { cmd: "invite", op: invOp, team: FT, email: "fb@test.org" });
ok(inv1.status === 200 && inv1.j.emailed === "sent" && sent.length === 1 && sent[0].to === "fb@test.org" && sent[0].from === "Axiom Support <support@test.org>" && sent[0].subject === "Welcome to your OSAP Team plan",
  "function: a new invite on a paid team emails the address from support@");
ok(/https:\/\/osap\.test/.test(sent[0].text) && !sent[0].text.includes("Function team") && /Press Join team/.test(sent[0].text), "the email is the generic welcome with the app's address, without the team's name");
ok((await call("tok-a", { cmd: "invite", op: invOp, team: FT, email: "fb@test.org" })).j.emailed === null && sent.length === 1, "the same invite sent twice (a retry) emails once");
await call("tok-a", { cmd: "uninvite", op: op(), team: FT, email: "fb@test.org" });
const inv2 = await call("tok-a", { cmd: "invite", op: op(), team: FT, email: "fb@test.org" });
ok(inv2.j.emailed === "recent" && sent.length === 1, "inviting the same address again within hours sends no second email");
const jn = await call("tok-b", { cmd: "accept", op: op(), team: FT });
ok(jn.status === 200 && fmeta["f-mem"].osap_seat && fmeta["f-mem"].osap_seat.team === FT, "function: a member who joins a paid team gets a seat at once");
fmeta["f-mem"].osap_seat = null; // a seat write that failed
const heal = await call("tok-b");
ok(heal.j.seatChanged && fmeta["f-mem"].osap_seat && fmeta["f-mem"].osap_seat.team === FT, "function: opening the team page puts a missing seat right");
fmeta["f-out"].osap_seat = { team: FT, until: "2099-01-01T00:00:00Z" }; // a seat with no team behind it
await call("tok-c");
ok(fmeta["f-out"].osap_seat === null, "function: a seat for a team the account is not in is taken away");
const lg = await call("tok-b", null);
ok(!JSON.stringify(lg.j).includes("fa@test.org"), "function: a member does not see the admin's email");
// a seat change on the paid team: Stripe's item gets the new quantity, prorated now; the team changes only when Stripe says so
stripeCalls.length = 0;
const sc = await call("tok-a", { cmd: "seats", team: FT, seats: 6 });
const up = stripeCalls.find((c) => c.method === "POST" && c.url.endsWith("/subscriptions/sub_1"));
ok(sc.status === 200 && up && up.b.get("items[0][id]") === "si_1" && up.b.get("items[0][quantity]") === "6" && up.b.get("proration_behavior") === "always_invoice" && up.b.get("metadata[osap_seats]") === "6",
  "function: 6 seats is the subscription item's new quantity, prorated and invoiced now");
ok((await FS.get("t/" + FT)).seats === 4, "the team still has 4 seats until Stripe confirms");
ok((await call("tok-b", { cmd: "seats", team: FT, seats: 9 })).status === 403, "function: a member cannot change seats");
ok((await call("tok-a", { cmd: "seats", team: FT, seats: 1 })).status === 400, "function: fewer seats than people is refused");
ok((await call("tok-a", { cmd: "checkout", team: FT })).status === 400, "function: a paid team is not sent to checkout again");
// Stripe's events through the webhook: the subscription's metadata finds the team; the seat count and paid-through date follow
const wh = await import("../netlify/functions/stripe-webhook.mjs");
wh.useStore(() => FS); wh.useIdentity(() => FID);
const whSecret = "whsec_test_teams";
env.STRIPE_WEBHOOK_SECRET = whSecret; env.STRIPE_PRICE_FULL = "price_f";
async function deliver(evObj) {
  const raw = JSON.stringify(evObj), t = Math.floor(Date.now() / 1000);
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(whSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const v1 = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(t + "." + raw))), (x) => x.toString(16).padStart(2, "0")).join("");
  return (await wh.default(new Request("https://osap.test/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": "t=" + t + ",v1=" + v1 }, body: raw }))).status;
}
const endS = Math.floor(Date.now() / 1000) + 40 * 86400;
const subEv = (id, type, status, seats, created) => ({ id, type, created, data: { object: { id: "sub_1", status, metadata: { osap_team: FT, osap_plan: "team", osap_interval: "month", osap_seats: String(seats) },
  items: { data: [{ id: "si_1", quantity: seats, current_period_end: endS, price: { id: "price_x", unit_amount: 3900 } }] } } } });
const nowS = Math.floor(Date.now() / 1000);
ok((await deliver(subEv("evt_w1", "customer.subscription.updated", "active", 6, nowS + 5))) === 200 && (await FS.get("t/" + FT)).seats === 6, "webhook: Stripe's update gives the team 6 seats");
ok((await FS.get("t/" + FT)).until === new Date((endS + 3 * 86400) * 1000).toISOString(), "webhook: seats stay open to the item's period end plus the grace days");
ok(!(fmeta["f-adm"].roles || []).includes("full") && fmeta["f-adm"].osap_seat && fmeta["f-adm"].osap_seat.team === FT, "webhook: a team's event writes seats, never a personal plan role");
ok((await deliver(subEv("evt_w2", "customer.subscription.deleted", "canceled", 6, nowS + 10))) === 200 && (await FS.get("t/" + FT)).status === "ended" && fmeta["f-mem"].osap_seat === null,
  "webhook: canceling ends the team and takes every seat away");
const bad = { ...subEv("evt_w3", "customer.subscription.updated", "active", 6, nowS + 20) };
const r401 = await wh.default(new Request("https://osap.test/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": "t=1,v1=00" }, body: JSON.stringify(bad) }));
ok(r401.status === 401 && (await FS.get("t/" + FT)).status === "ended", "webhook: an unsigned event changes nothing");
globalThis.fetch = realFetch;

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
