// Team activity log (thread "Make Team plan worth its price", Shane 2026-12-06): one history, for a team's admins, of what
// was decided in the team. It reads the decision records three places already keep and changes nothing:
//   the team itself          tools/teams.mjs readLog        (seats, invites, admins, plan, billing, linked cases)
//   its alert areas          tools/team_watches.mjs readLog (areas added, changed, removed; members' alerts on or off)
//   the cases it links       tools/cases.mjs readLog        (members, roles, items approved or rejected), each read as this
//                                                           admin, so a case the admin is no longer in is left out, not forced
// Only a team admin gets it: anyone else gets "No such team." (404), as for every other team request. People are named by
// their call sign in the team or case, never by email; "billing" is the payment processor's events. A record's own fields
// (action, role, target kind, reason, versions, time) are kept as they are, so a line can be traced back to its source record.
import { readTeam, roleIn, readLog as teamLog, TeamError, deny } from "./teams.mjs";
import { readLog as watchLog } from "./team_watches.mjs";
import { readCase, readLog as caseLog } from "./cases.mjs";

export const PER_SOURCE = 200;

function callOf(map, uid) {
  if (uid === "billing") return "billing";
  const m = map && Object.prototype.hasOwnProperty.call(map, uid) ? map[uid] : null;
  return m ? m.call || "(no call sign)" : "someone no longer here";
}
function targetOf(d, map, names) {
  const t = d.target || {};
  // joining, leaving or changing one's own call sign: the person is already named as who did it
  if (t.kind === "member") return { kind: "member", label: t.id === d.actor ? "" : callOf(map, t.id) };
  if (t.kind === "invite") return { kind: "invite", label: "someone by email" };
  if (t.kind === "item") return { kind: "item", label: "an item" };
  if (t.kind === "watch") return { kind: "watch", label: (names && names[t.id]) || (d.detail && d.detail.name) || "an alert area" };
  if (t.kind === "claim") return { kind: "claim", label: (d.detail && d.detail.title) || "a claim" };
  // the team or the case itself: the line already says which
  if (t.kind === "team" || t.kind === "case") return { kind: t.kind, label: "" };
  return { kind: String(t.kind || ""), label: String(t.id || "").slice(0, 40) };
}
// what each action did, in plain words, for the page and the CSV (the record's own action name stays in "action")
export const SAID = {
  create: "created it", rename: "renamed it", plan: "changed the plan", invite: "invited", uninvite: "canceled the invite for", accept: "joined", decline: "declined the invite",
  remove: "removed", leave: "left", admin: "made admin", unadmin: "took admin from", call: "changed call sign", link: "linked a case", unlink: "unlinked a case",
  billing: "payment update", role: "changed the role of", approve: "approved", reject: "rejected", "watch.add": "added the alert area", "watch.edit": "changed the alert area",
  "watch.remove": "removed the alert area", alerts: "changed their own alerts", "claim.pin": "started following the claim", "claim.unpin": "stopped following the claim",
};
function line(src, where, d, map, names) {
  return { at: d.at, source: src, where, action: d.action, said: SAID[d.action] || d.action, who: callOf(map, d.actor), role: d.authority || "", target: targetOf(d, map, names),
    detail: d.detail && typeof d.detail === "object" ? d.detail : {}, reason: d.reason || "", prev: d.prev, version: d.version, id: d.id };
}

/** stores: { teams, watches, cases } (Netlify Blobs). Newest first, at most PER_SOURCE records from each source. */
export async function activity(stores, actor, team, limit = PER_SOURCE) {
  if (!actor) throw new TeamError(401, "Sign in first.");
  const r = await readTeam(stores.teams, team);
  if (!r || roleIn(r.t, actor) !== "admin") throw deny();
  const t = r.t, n = Math.min(Math.max(1, limit | 0), PER_SOURCE), out = [], left = [];
  for (const d of await teamLog(stores.teams, actor, team, n)) out.push(line("team", t.name, d, t.members));
  // area names from the team's current areas; one removed since is named from its own record if it can be, else "an alert area"
  const w = await stores.watches.get("w/" + t.id, { type: "json" }).catch(() => null), names = {};
  for (const x of Object.values((w && w.watches) || {})) names[x.id] = x.name;
  const wl = await watchLog(stores.teams, stores.watches, actor, team, n).catch(() => []);
  for (const d of wl.slice().reverse()) if (d.target && d.target.kind === "watch" && d.detail && d.detail.name && !names[d.target.id]) names[d.target.id] = d.detail.name;
  for (const d of wl) out.push(line("alerts", "Team alert areas", d, t.members, names));
  for (const id of t.cases || []) {
    try {
      const c = await readCase(stores.cases, id), list = await caseLog(stores.cases, actor, id, n);
      // a case's own call signs first, then the team's, for anyone who has left the case since
      const map = { ...t.members, ...((c && c.c.members) || {}) };
      for (const d of list) out.push(line("case", (c && c.c.name) || "a team case", d, map));
    } catch (e) { left.push(id); }
  }
  out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { team: t.id, name: t.name, lines: out, unreadable: left.length };
}

/** The lines as CSV for a spreadsheet. A cell that starts with = + - @ or a tab is prefixed with ' so no spreadsheet runs it. */
export function toCsv(lines) {
  const cell = (v) => {
    let s = v == null ? "" : typeof v === "object" ? Object.entries(v).map(([k, x]) => k + "=" + (typeof x === "object" ? JSON.stringify(x) : x)).join("; ") : String(v);
    s = s.replace(/[\r\n]+/g, " ");
    if (/^[=+\-@\t]/.test(s)) s = "'" + s;
    return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const head = ["time_utc", "source", "where", "action", "what", "by", "role", "target_kind", "target", "detail", "reason", "version_before", "version_after", "record_id"];
  return [head.join(",")].concat((lines || []).map((l) => [l.at, l.source, l.where, l.action, l.said, l.who, l.role, l.target && l.target.kind, l.target && l.target.label, l.detail, l.reason, l.prev, l.version, l.id].map(cell).join(","))).join("\r\n") + "\r\n";
}
