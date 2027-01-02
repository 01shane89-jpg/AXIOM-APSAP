// Analyst links between claims and incident records: the record of an analyst deciding that a claim in a claim ledger (one
// headline: a party's statement as an outlet carried it) and an incident record (tools/incident_registry_lib.mjs, the source's own
// account: UKMTO, NGA ASAM ...) describe the same incident, or that they do not. assets/osap-incident-match.js proposes pairs by
// fixed rules (imatch-v1); this file only reads, checks and stores what a person decided. It never decides, and nothing here is
// ever written by AI or by a job on its own.
//
// Where decisions come from: a GitHub issue the repository owner opens from a claim ledger ("Same incident", "Not the same",
// "Take back"). The page fills the issue in; the owner writes a reason and submits it. tools/claim_links.mjs (workflow
// record-claim-links.yml, run when an issue is opened) reads open issues, keeps only the owner's, checks each one against these
// rules and the job's own files (the ledgers in data/live/ledger, the registry in data/live/incidents/maritime.js), and appends
// one record per accepted issue. Every issue it read is then answered and closed (tools/decisions_close.mjs). Issue text is
// untrusted: only the fenced JSON block and the "Reason:" line are read, both checked field by field. A title of its own
// ("OSAP claim link decision:"), so the conflict-tab and Deep South decision jobs never answer these issues, nor this job theirs.
//
// Actions (claim: the headline's link, as listed in the ledger; incident: the record's id and fingerprint, as shown):
//   link_incident         { cc, ledger, claim, incident: { id, fp } }   same incident (a reason is required)
//   reject_incident_link  { cc, ledger, claim, incident: { id, fp } }   not the same: the proposal is not shown again
//   unlink_incident       { cc, ledger, claim, incident: { id, fp } }   takes back an earlier link or rejection
// A link says the claim and the record are about one incident. It does not make the claim true, the record's account true, or
// either source's figures, causes or attributions agreed: "the IRGC says a mine" and "UKMTO says an unknown projectile" both
// stay as each source gives them. It never names a ship that neither source names, and is never joined to AIS tracks.
// The record keeps copies of the claim and of the incident record as they stood when it was recorded (from the job's files, never
// from the issue), the job's own measure of the pair under the proposal rules (or that the pair is outside them: an analyst may
// link what the rules did not propose), and the link status in force just before, so each decision says what it changed.
//
// Store: data/decisions/claim-links/<YYYY-MM-DD>/<HHMM>.ndjson, append-only, never pruned (tools/capture_lib.mjs write());
// index.json maps decision_id -> 1. decision_id is "cldec-issue-<number>", so an issue is recorded once however often it is read.
import crypto from "node:crypto";
import { readBody } from "./decision_lib.mjs";
import MATCH from "../assets/osap-incident-match.js";

export const SCHEMA = "osap-claim-incident-link/1";
export const TITLE = "OSAP claim link decision:";
export const STATUS = { link_incident: "same_incident", reject_incident_link: "not_same", unlink_incident: "none" };
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const FP = /^[0-9a-f]{64}$/, CC = /^[a-z]{2,3}$/, LDG = /^ldg-[0-9a-f]{8,40}$/, INC = /^inc-[a-z]{2,10}-[a-z0-9-]{1,60}$/;
export const claimId = (link) => "clm-" + sha(String(link)).slice(0, 20);
export { readBody };

// ctx.ledgers: Map cc -> Map ledger id -> ledger (the job's files). ctx.incidents: Map incident id -> record.
// Returns { action, cc, ledger, claim, row, incident } or { why }.
export function check(data, ctx) {
  if (!data || data.osap_decision !== 1) return { why: "not an OSAP decision (osap_decision must be 1)" };
  if (!STATUS[data.action]) return { why: "unknown action (link_incident, reject_incident_link or unlink_incident)" };
  if (typeof data.cc !== "string" || !CC.test(data.cc)) return { why: "cc must be a country code" };
  if (typeof data.ledger !== "string" || !LDG.test(data.ledger)) return { why: "ledger must be a claim ledger id" };
  const L = ctx.ledgers.get(data.cc) && ctx.ledgers.get(data.cc).get(data.ledger);
  if (!L) return { why: "no claim ledger " + data.ledger + " on file for " + data.cc + " (it may have closed; open the ledger again)" };
  if (typeof data.claim !== "string" || data.claim.length > 1000 || !/^https?:\/\//.test(data.claim)) return { why: "claim must be the headline's link as the ledger lists it" };
  const row = (L.rows || []).find((r) => Array.isArray(r) && r[4] === data.claim);
  if (!row) return { why: "that headline is not in ledger " + data.ledger + " now" };
  const i = data.incident;
  if (!i || typeof i !== "object" || typeof i.id !== "string" || !INC.test(i.id) || typeof i.fp !== "string" || !FP.test(i.fp)) return { why: "incident needs the record's id and fingerprint" };
  const inc = ctx.incidents.get(i.id);
  if (!inc) return { why: "incident record " + i.id + " is not on file" };
  if (inc.fp !== i.fp) return { why: "incident record " + i.id + " has changed since it was shown (fingerprint differs); open the ledger again" };
  return { action: data.action, cc: data.cc, ledger: data.ledger, claim: data.claim, row, incident: inc };
}

// what a record keeps of the claim and of the incident, copied from the job's files
function claimSnap(row) { return { outlet: String(row[0] || "").slice(0, 120), kind: String(row[1] || "").slice(0, 20), date: String(row[3] || "").slice(0, 20), link: String(row[4] || "").slice(0, 1000), title: String(row[5] || "").slice(0, 400), mt: !!row[6] }; }
function incSnap(r) { const { versions, on_list, first_seen, last_seen, ...o } = r; return { ...o, first_seen, last_seen }; }

// The link status in force for each claim and incident, in the order the decisions were made. Returns
// { by: { claim link: [{ inc, s, l, d, at, r }] } (links and rejections), inc: { incident id: [{ claim, cc, ledger, s, d, at, title,
// outlet, date }] } (links only), count }.
export function linksInForce(decisions) {
  const ds = decisions.filter((d) => d && d.schema === SCHEMA && d.type === "claim_link" && d.incident && d.claim_link)
    .sort((a, b) => (a.decided_at < b.decided_at ? -1 : a.decided_at > b.decided_at ? 1 : a.decision_id < b.decision_id ? -1 : 1));
  const by = {}, last = new Map();
  for (const d of ds) {
    const k = d.claim_link, l = (by[k] || []).filter((x) => x.inc !== d.incident.id);
    if (d.status !== "none") l.push({ inc: d.incident.id, s: d.status, l: d.link_id, d: d.decision_id, at: d.decided_at, r: String(d.reason || "").slice(0, 300) });
    if (l.length) by[k] = l; else delete by[k];
    last.set(k + "\n" + d.incident.id, d);
  }
  const inc = {};
  for (const d of last.values()) {
    if (d.status !== "same_incident") continue;
    (inc[d.incident.id] || (inc[d.incident.id] = [])).push({ claim: d.claim_link, cc: d.cc, ledger: d.ledger, s: d.status, d: d.decision_id, at: d.decided_at,
      title: d.claim_copy ? d.claim_copy.title : "", outlet: d.claim_copy ? d.claim_copy.outlet : "", date: d.claim_copy ? d.claim_copy.date : "" });
  }
  return { by, inc, count: ds.length };
}

// issues: the GitHub API's open issues. owner: the repository owner's login. ctx: see check(), plus prior: the decisions already
// stored (for "previous"). index: the store's index. Pure. Returns { records, index, replies: [{ number, recorded, text }] }.
export function plan(issues, owner, ctx, index, recorded) {
  const records = [], next = { ...index }, replies = [], all = (ctx.prior || []).slice();
  const mine = issues.filter((i) => !i.pull_request && String(i.title || "").startsWith(TITLE))
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.number - b.number));
  for (const i of mine) {
    const id = "cldec-issue-" + i.number;
    // only the repository owner's own issues count; anyone else's (a bot, an app, another account) are left alone
    if (!i.user || i.user.type === "Bot" || String(i.user.login).toLowerCase() !== String(owner).toLowerCase()) continue;
    if (next[id]) { replies.push({ number: i.number, recorded: true, text: "Recorded earlier as " + id + "." }); continue; }
    const b = readBody(i.body);
    const c = b.why ? b : check(b.data, ctx);
    if (!c.action) { replies.push({ number: i.number, recorded: false, text: "Not recorded: " + c.why + ". Nothing changed. Open a new decision from the app to try again." }); continue; }
    if (c.action === "link_incident" && !b.reason) { replies.push({ number: i.number, recorded: false, text: "Not recorded: a link needs a reason on the Reason line. Nothing changed. Open a new decision from the app to try again." }); continue; }
    const before = linksInForce(all).by[c.claim] || [], was = before.find((x) => x.inc === c.incident.id);
    const m = MATCH.pair(c.row, c.incident);
    const rec = { schema: SCHEMA, type: "claim_link", decision_id: id, action: c.action, status: STATUS[c.action], previous: was ? was.s : "none",
      cc: c.cc, ledger: c.ledger, claim_id: claimId(c.claim), claim_link: c.claim, incident: { id: c.incident.id, fp: c.incident.fp },
      link_id: "cil-" + sha(c.claim + "|" + c.incident.id).slice(0, 20), reason: b.reason,
      measure: { rules: MATCH.RULES, within_rules: !!m, ...(m ? { hours: m.hours, km: m.km, place: m.place, unlocated: m.unlocated, type: m.type, score: m.score } : {}), hints: MATCH.hints(c.row, c.incident) },
      claim_copy: claimSnap(c.row), incident_copy: incSnap(c.incident),
      actor: { login: i.user.login, authority: ctx.authority || "repository owner (opened the decision issue)" },
      source: { issue: i.number, url: i.html_url, created_at: i.created_at, body_sha: sha(String(i.body || "")) },
      decided_at: i.created_at, recorded };
    records.push(rec); all.push(rec); next[id] = 1;
    replies.push({ number: i.number, recorded: true, text: "Recorded as " + id + " (" + (c.action === "link_incident" ? "linked to " + c.incident.ref : c.action === "reject_incident_link" ? "not the same incident as " + c.incident.ref : "earlier decision about " + c.incident.ref + " taken back") + "). It shows in the app within a few minutes." });
  }
  return { records, index: next, replies };
}
