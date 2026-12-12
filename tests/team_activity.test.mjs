// Team activity log (tools/team_activity.mjs, netlify/functions/osap-team-activity.mjs): admins only (members and other teams
// get 404), records from the team, its alert areas and its linked cases in one newest-first list, people by call sign and never
// by email, a case the admin has left is left out rather than read, and a CSV that no spreadsheet runs as a formula.
// Netlify Identity and Netlify Blobs are stand-ins. Run from the repo root: node tests/team_activity.test.mjs
import { memoryStore } from "./codes_store.mjs";
import { run as teamRun, actorOf, applyBilling } from "../tools/teams.mjs";
import { run as twRun } from "../tools/team_watches.mjs";
import { run as caseRun } from "../tools/cases.mjs";
import { activity, toCsv } from "../tools/team_activity.mjs";

let fails = 0, n = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function refused(p, status, m) { try { await p; ok(false, m + " (allowed)"); } catch (e) { ok(e.status === status, m + ": " + (e.status || "") + " " + e.message); } }
const op = () => "op-ta-" + String(++n).padStart(4, "0");
const acct = (id, email) => actorOf({ id, email, confirmed_at: "2026-10-01T00:00:00Z" });
const S = { teams: memoryStore(), watches: memoryStore(), cases: memoryStore() };
const ADM = acct("u-adm", "adm@a.org"), MEM = acct("u-mem", "mem@a.org"), OUT = acct("u-out", "out@b.org");
let t0 = Date.parse("2026-12-06T01:00:00Z");
const now = () => (t0 += 60000);

const A = (await teamRun(S.teams, ADM, { cmd: "create", op: op(), name: "Desk A", plan: "team", interval: "month", seats: 3, call: "Lead" }, { now: now() })).view.id;
const K = (await caseRun(S.cases, ADM, { cmd: "create", op: op(), name: "Deep South cells", call: "Lead" }, { plan: "full" })).view.id;
await teamRun(S.teams, ADM, { cmd: "link", op: op(), team: A, case: K, reason: "desk case" }, { now: now(), leads: async () => true });
await teamRun(S.teams, ADM, { cmd: "invite", op: op(), team: A, email: "mem@a.org", reason: "new analyst" }, { now: now() });
await teamRun(S.teams, MEM, { cmd: "accept", op: op(), team: A, call: "Two" }, { now: now() });
await twRun(S.teams, S.watches, ADM, { cmd: "add", op: op(), team: A, watch: { name: "Lop Buri", cc: "th" }, reason: "base" }, { now: now() });
await caseRun(S.cases, ADM, { cmd: "invite", op: op(), case: K, email: "mem@a.org", role: "analyst", reason: "case access" });
await caseRun(S.cases, MEM, { cmd: "accept", op: op(), case: K, call: "Two" });
await applyBilling(S.teams, { kind: "subscription", event: "evt_1", at: new Date(now()).toISOString(), team: A, subscription: "sub_1", status: "active", plan: "team", interval: "month", seats: 3, periodEnds: "2027-01-06T00:00:00Z" }, t0);

await refused(activity(S, null, A), 401, "signed out: refused");
await refused(activity(S, MEM, A), 404, "a member (not admin) gets No such team");
await refused(activity(S, OUT, A), 404, "another team's account gets No such team");
await refused(activity(S, ADM, "team-" + "0".repeat(32)), 404, "a team that does not exist: the same 404");

const a = await activity(S, ADM, A);
const src = new Set(a.lines.map((l) => l.source));
ok(src.has("team") && src.has("alerts") && src.has("case"), "the log holds the team's, the alert areas' and the linked case's records (" + [...src].join(", ") + ")");
ok(a.lines.every((l, i) => i === 0 || String(l.at) <= String(a.lines[i - 1].at)), "newest first");
ok(a.lines.some((l) => l.source === "team" && l.action === "billing" && l.who === "billing"), "billing events are named as billing");
const acc = a.lines.find((l) => l.source === "team" && l.action === "accept");
ok(acc && acc.who === "Two" && acc.target.label === "" && a.lines.some((l) => l.action === "accept" && l.source === "case"), "people are named by call sign (someone joining is not named twice)");
ok(!JSON.stringify(a).includes("@a.org"), "no email appears anywhere in the log");
ok(a.lines.some((l) => l.source === "alerts" && l.action === "watch.add" && l.said === "added the alert area" && l.target.label === "Lop Buri" && l.reason === "base" && l.where === "Team alert areas"), "an alert area's record names the area in plain words and keeps its reason");
{
  const wid = a.lines.find((l) => l.action === "watch.add").target;
  const ws = await S.watches.get("w/" + A), id = Object.keys(ws.watches)[0];
  await twRun(S.teams, S.watches, ADM, { cmd: "remove", op: op(), team: A, id, reason: "done" }, { now: now() });
  const g = (await activity(S, ADM, A)).lines.filter((l) => l.source === "alerts");
  ok(g.every((l) => l.target.label === "Lop Buri") && g.some((l) => l.said === "removed the alert area"), "a removed area is still named in the log (" + wid.label + ")");
}
ok(a.lines.some((l) => l.source === "case" && l.where === "Deep South cells" && l.action === "invite" && l.target.label === "someone by email"), "a case record names the case; an invite is not shown by email");
ok(a.lines.every((l) => l.id && l.version >= 1 && l.prev === l.version - 1), "each line keeps its record id and versions, so it can be traced back");

// the admin leaves the case: the case is left out, not read past the case's own rule
await caseRun(S.cases, MEM, { cmd: "role", op: op(), case: K, member: "u-mem", role: "lead" }).catch(() => {});
await caseRun(S.cases, ADM, { cmd: "role", op: op(), case: K, member: "u-mem", role: "lead" });
await caseRun(S.cases, ADM, { cmd: "leave", op: op(), case: K });
const b = await activity(S, ADM, A);
ok(b.unreadable === 1 && !b.lines.some((l) => l.source === "case"), "a linked case the admin is no longer in is left out and counted");

/* ---------- CSV ---------- */
const csv = toCsv([{ at: "2026-12-06T01:00:00.000Z", source: "team", where: "=HYPERLINK(\"x\")", action: "rename", who: "+Lead", role: "admin", target: { kind: "team", label: "t" }, detail: { name: "A, B" }, reason: "line1\nline2 -x", prev: 1, version: 2, id: "team-x:2" }]);
const rows = csv.trim().split("\r\n");
ok(rows[0].startsWith("time_utc,source,where,action,what,by,role") && rows.length === 2, "a header row, then one row per line");
ok(rows[1].includes("\"'=HYPERLINK(\"\"x\"\")\"") && rows[1].includes(",'+Lead,") && rows[1].includes("\"name=A, B\""), "cells that start a formula are defused; commas and quotes are quoted");
ok(!/\n/.test(rows[1]), "a reason with a line break stays on one row");

/* ---------- the function ---------- */
globalThis.Netlify = { env: { get: () => "" } };
const users = { "tok-a": { id: "u-adm", email: "adm@a.org" }, "tok-m": { id: "u-mem", email: "mem@a.org" } };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o = {}) => {
  if (String(u).endsWith("/.netlify/identity/user")) {
    const w = users[String((o.headers || {}).authorization || "").replace(/^Bearer /, "")];
    return w ? Response.json({ ...w, confirmed_at: "2026-10-01T00:00:00Z" }) : new Response("{}", { status: 401 });
  }
  return realFetch(u, o);
};
const fn = await import("../netlify/functions/osap-team-activity.mjs");
fn.useStores(() => S);
const call = (tok, qs, method = "GET") => fn.default(new Request("https://osap.test/api/osap-team-activity" + qs, { method, headers: tok ? { authorization: "Bearer " + tok } : {} }));
ok((await call(null, "?team=" + A)).status === 401, "function: signed out is refused");
ok((await call("tok-m", "?team=" + A)).status === 404, "function: a member gets 404");
ok((await call("tok-a", "?team=" + A, "POST")).status === 405, "function: read only");
const j = await (await call("tok-a", "?team=" + A)).json();
ok(j.lines.length > 5 && j.name === "Desk A", "function: the admin gets the lines");
const c = await call("tok-a", "?team=" + A + "&csv=1");
ok(c.status === 200 && /text\/csv/.test(c.headers.get("content-type")) && /attachment; filename="team-activity-/.test(c.headers.get("content-disposition")) && (await c.text()).startsWith("time_utc,"), "function: the CSV downloads as a file");
globalThis.fetch = realFetch;

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
