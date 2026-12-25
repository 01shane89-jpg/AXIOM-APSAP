// Merges open PRs on their own once they meet the ready bar (owner, 11 Dec 2026: "Merges need to be automatic",
// then "Every green PR" on the scope card). Run by .github/workflows/auto-merge.yml; read-only on the PR's code,
// it only reads the GitHub API and squash-merges.
//
// A PR merges when ALL of these hold on its current head:
//   - open, based on main, not a draft, head branch in this repository (never a fork)
//   - mergeable_state "clean" (no conflicts; GitHub's "unknown" waits for the next run)
//   - map-smoke, required-lines and carry-webkit finished "success" on the head commit
//   - no check run on the head commit failed, timed out or needs action
//   - its checks ran on top of every code change on main (16 Dec 2026 CEO brief, owner "action all"): if a person's
//     commit or a merged PR landed on main after the branch's base, the PR waits. Data-bot refreshes ([bot] authors
//     such as asap-flood-refresh) do not count, or no PR would ever be current. Reason: 15 Dec #1199 and #1151 were
//     each green alone, merged 5 s apart, and together hung a browser check; main was red ~5 h.
//     The bot does NOT bring a waiting PR up to date (16 Dec 2026, owner approved): GitHub refuses the workflow token's
//     update-branch once main has changed a workflow file, and this bot is not given the "workflows" permission. The
//     PR's own thread merges main into its branch; its checks then run as usual and the bot merges it once green.
//     If an older bot update left a head with no checks, the bot still starts "Check index.html" on it.
//   - no "hold" / "do not merge" label, and no merge-order note in the body that is still open:
//     "do not merge", "never merge" and "hold this" always stop it; "after #N", "stacked on #N", "depends on #N"
//     stop it until every #N named there is merged or closed.
//
// Express lane (23 Dec 2026 CEO brief, owner "action all"; rules express-v1): an owner-approved change on the way to paying
// goes first, and nothing else merges until it lands. Reason: 22 Dec #1369 (the sign-in card) was approved at 1030 Tokyo and
// merged at 1601, because smaller PRs kept landing ahead of it and sent it back through its checks.
//   - A PR is in the lane when ALL hold: the label "express lane"; a line "Owner approved: <when and what the owner said>"
//     in its body; at least one changed file on the money path (MONEY below: sign-in, plans, checkout, team and billing).
//     A label without the other two changes nothing and is reported.
//   - The lane changes the order only. The PR still needs every condition above.
//   - It never blocks the queue for nothing: the others go on when the lane PR is a draft, on hold, in conflict, red, or
//     has been in the lane for more than EXPRESS_HOURS. Two PRs in the lane go oldest number first.
//   - To switch the lane off: remove the label. Merges made by hand are not held by it.
//
// Small approved fixes do not go through this line one by one: they cross together, three times a day (tools/bundle_merge.mjs; which
// ones: tools/small_fix.mjs). Everything that touches money, accounts, privacy, a locked feature, the server or the workflows goes
// alone, as above, and so does a pull request with the label "goes alone". Hold labels: tools/hold_watch.mjs. All of it: docs/MERGE_BOT.md.
//
// GitHub does not start other workflows from a merge made with the workflow token, so after merging this dispatches
// "Set sw.js VERSION" and "Check index.html" on main by hand (both have workflow_dispatch).
//
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY. Flags: --dry-run (decide and print, merge nothing), --max N (default 1: one
// merge per run, so every other PR must prove itself again on the new main before it merges), --bundle-now (gather a bundle outside
// the usual hours).
import { readFileSync } from "node:fs";
import { smallFix } from "./small_fix.mjs";
import { runBundles, STRANDED_HOURS } from "./bundle_merge.mjs";
import { watchHolds } from "./hold_watch.mjs";
export const REQUIRED = ["map-smoke", "required-lines", "carry-webkit"];
const BAD = new Set(["failure", "timed_out", "action_required", "startup_failure"]);
const HOLD_LABEL = /^(hold|on hold|do not merge|don't merge|no auto-?merge|wip)$/i;
const HARD_HOLD = /\b(do not|don't|never|must not)\s+(auto-?)?merge\b|\bhold (this|off|the merge)\b/i;
const BEHIND = "behind main";

// Commits on main that the PR's head does not have and that change code: anything not authored by a [bot] account.
// A fix that came in a bundle counts whoever wrote it (its merge commit is the bot's own).
// commits = the "commits" array of GET compare/{head}...main. Returns short labels, e.g. "1a2b3c4 Fix the dock (#1199)".
export function codeCommitsMissing(commits) {
  return (commits || [])
    .filter((c) => /^Bundle-PR: #\d+ /m.test(c.commit?.message || "") || !/\[bot\]$/i.test(c.author?.login || c.commit?.author?.name || ""))
    .map((c) => String(c.sha || "").slice(0, 7) + " " + String(c.commit?.message || "").split("\n")[0]);
}

const ORDER_SENT = /[^.\n]*\b(after|stacked on|depends on|on top of|needs|waits? (for|on)|once)\b[^.\n]*#\d+[^.\n]*/gi;

// Which open PR numbers a body's merge-order notes still wait on. Returns { hard: bool, waitsOn: [N] }.
export function orderNotes(body) {
  const b = String(body || "");
  const hard = HARD_HOLD.test(b);
  const waitsOn = new Set();
  for (const m of b.matchAll(ORDER_SENT)) {
    const s = m[0];
    if (!/\bmerg|\bstacked|\bdepends|\bon top of|\brebase/i.test(s)) continue; // only sentences about merging
    for (const n of s.matchAll(/#(\d+)/g)) waitsOn.add(+n[1]);
  }
  return { hard, waitsOn: [...waitsOn] };
}

// ---- express lane (express-v1) ----
export const EXPRESS_LABEL = /^express lane$/i;
export const EXPRESS_HOURS = 4;
const APPROVED = /^[ \t>*_-]*Owner approved:[*_]*[ \t]*\S.{9,}$/im;
// what a customer meets between arriving and paying: sign-in, plans, checkout, teams and billing
export const MONEY = [
  /^assets\/osap-tier\.js$/,
  /^tools\/(tiers|stripe|teams|owner)\.mjs$/,
  /^netlify\/functions\/(stripe-[\w-]+|osap-account|osap-teams|osap-codes?|identity-[\w-]+)\.mjs$/,
  /^(terms|refunds|reset)\.html$/,
];
// Is this PR in the lane? files = changed paths. Returns { on, why } (why: what is missing when the label is there).
export function express(pr, files) {
  if (!(pr.labels || []).some((l) => EXPRESS_LABEL.test(l.name))) return { on: false, why: [] };
  const why = [];
  if (!APPROVED.test(String(pr.body || ""))) why.push('no "Owner approved:" line in the body');
  if (!(files || []).some((f) => MONEY.some((r) => r.test(f)))) why.push("no changed file on the money path");
  return { on: why.length === 0, why };
}
// Does a lane PR still hold the others? why = its decide() reasons, hours = time since it got the label (null = unknown).
// Waiting for checks, for GitHub to work out mergeability, or for its thread to bring it up to date holds them; anything
// that needs a person or a fix lets them go on.
export function holdsQueue(why, hours) {
  if (hours == null || hours > EXPRESS_HOURS) return false;
  return why.every((w) => w.startsWith(BEHIND) || / (still running|missing)$/.test(w) || /^mergeable_state (unknown|blocked|behind|unstable)$/.test(w));
}

// The decision for one PR. pr = pulls/N JSON; runs = check runs on the head; state(n) = "open"|"closed"|"merged".
// missing = codeCommitsMissing(...) for the head (undefined = not checked, e.g. older callers).
export function decide(pr, runs, state, repo, missing) {
  const why = [];
  if (pr.state !== "open") why.push("not open");
  if (pr.draft) why.push("draft");
  if (pr.base?.ref !== "main") why.push("based on " + pr.base?.ref + ", not main");
  if (pr.head?.repo?.full_name !== repo) why.push("from a fork");
  if (pr.mergeable_state !== "clean") why.push("mergeable_state " + pr.mergeable_state);
  for (const l of pr.labels || []) if (HOLD_LABEL.test(l.name)) why.push("label " + l.name);
  if (missing && missing.length) why.push(BEHIND + " by " + missing.length + " code commit(s): " + missing.slice(0, 3).join(", "));
  const notes = orderNotes(pr.body);
  if (notes.hard) why.push("body says hold / do not merge");
  for (const n of notes.waitsOn) if (n !== pr.number && state(n) === "open") why.push("merge-order note waits on #" + n);
  const latest = new Map(); // newest run per name
  for (const r of runs) { const p = latest.get(r.name); if (!p || (r.started_at || "") > (p.started_at || "")) latest.set(r.name, r); }
  for (const name of REQUIRED) {
    const r = latest.get(name);
    if (!r) why.push(name + " missing");
    else if (r.status !== "completed") why.push(name + " still running");
    else if (r.conclusion !== "success") why.push(name + " " + r.conclusion);
  }
  for (const r of latest.values()) if (r.status === "completed" && BAD.has(r.conclusion)) why.push(r.name + " " + r.conclusion);
  const reasons = [...new Set(why)];
  // update = being behind main is the one thing left (the bot reports it; the PR's thread brings it up to date).
  const rest = reasons.filter((w) => !w.startsWith(BEHIND));
  return { merge: reasons.length === 0, why: reasons, update: reasons.length > 0 && rest.length === 0 };
}

// The required checks of one commit, in a word. runs = its check runs. Red as soon as one is bad, "none" when none has started.
export function checksWord(runs) {
  const latest = new Map();
  for (const r of runs) { const p = latest.get(r.name); if (!p || (r.started_at || "") > (p.started_at || "")) latest.set(r.name, r); }
  const all = [...latest.values()], done = (r) => r && r.status === "completed";
  if (all.some((r) => done(r) && BAD.has(r.conclusion)) || REQUIRED.some((n) => done(latest.get(n)) && latest.get(n).conclusion !== "success")) return "red";
  if (REQUIRED.every((n) => done(latest.get(n)))) return "green";
  return all.length ? "running" : "none";
}
// Hours since the last required check finished (how long a green PR has been waiting), or null.
export function greenHours(runs, now = Date.now()) {
  const t = runs.filter((r) => REQUIRED.includes(r.name) && r.completed_at).map((r) => Date.parse(r.completed_at));
  return t.length ? (now - Math.max(...t)) / 36e5 : null;
}

// The head is the bot's own "bring up to date" merge and no check run exists on it yet: start the checks by hand.
export function needsDispatch(pr, runs, headCommit) {
  const byBot = /github-actions\[bot\]/i.test(headCommit?.author?.login || "") && /^Merge branch 'main'/.test(headCommit?.commit?.message || "");
  return byBot && !runs.some((r) => REQUIRED.includes(r.name));
}

// one message to the OSAP health channel (the one the outage alerts use, tools/health.json); a failure is printed, never fatal
async function tell(title, message, click) {
  try {
    const { topic } = JSON.parse(readFileSync(new URL("./health.json", import.meta.url), "utf8"));
    const r = await fetch("https://ntfy.sh/", { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(20000), body: JSON.stringify({ topic, title, message, tags: ["hold"], priority: 3, click }) });
    if (!r.ok) throw new Error("ntfy answered " + r.status);
  } catch (e) { console.log("::warning::the health channel was not told: " + e.message); }
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN;
  const dry = process.argv.includes("--dry-run");
  const max = +(process.argv[process.argv.indexOf("--max") + 1] || 0) || 1;
  if (!repo || !token) { console.error("GITHUB_REPOSITORY and GITHUB_TOKEN are required"); process.exit(1); }
  const api = async (path, opt = {}) => {
    const r = await fetch("https://api.github.com/repos/" + repo + path, { ...opt, headers: { authorization: "Bearer " + token, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(opt.body ? { "content-type": "application/json" } : {}) } });
    const t = await r.text();
    return { ok: r.ok, status: r.status, json: t ? JSON.parse(t) : null };
  };
  // every row of a list, or null when a page cannot be read; key = the array inside the answer, when it has one
  const pages = async (path, key, most = 10) => {
    const out = [];
    for (let page = 1; page <= most; page++) {
      const r = await api(path + (path.includes("?") ? "&" : "?") + "per_page=100&page=" + page);
      if (!r.ok) return null;
      const rows = key ? r.json[key] : r.json;
      out.push(...rows);
      if (rows.length < 100) break;
    }
    return out;
  };
  const runsOf = async (sha) => (await pages(`/commits/${sha}/check-runs`, "check_runs", 5)) || [];
  // compare lists at most 250 commits; past that (or if it fails) count it as behind, the safe side
  const missingOf = async (sha) => {
    const cmp = await api(`/compare/${sha}...main`);
    return !cmp.ok || cmp.json.total_commits > (cmp.json.commits || []).length ? ["(more than the compare API lists)"] : codeCommitsMissing(cmp.json.commits);
  };
  const getPr = async (n) => {
    let r = await api("/pulls/" + n);
    if (r.ok && r.json.mergeable_state === "unknown") { await new Promise((f) => setTimeout(f, 5000)); r = await api("/pulls/" + n); } // GitHub computes it on the first ask
    return r.ok ? r.json : null;
  };
  const list = await api("/pulls?state=open&base=main&per_page=100");
  if (!list.ok) { console.error("cannot list PRs: HTTP " + list.status); process.exit(1); }
  const cache = new Map();
  const state = (n) => cache.get(n) || "open"; // filled below; unknown numbers count as open (safe side)
  for (const p of list.json) cache.set(p.number, "open");
  const named = new Set(list.json.flatMap((p) => orderNotes(p.body).waitsOn).filter((n) => !cache.has(n)));
  for (const n of named) { const r = await api("/issues/" + n); if (r.ok) cache.set(n, r.json.state); } // a merged PR is "closed"
  let merged = 0, failed = 0, waiting = 0;
  // hold labels first: one that comes off now lets its PR go on in this same run
  failed += await watchHolds(list.json, { api, pages, repo, dry, hard: (b) => orderNotes(b).hard, checksGreen: async (p) => checksWord(await runsOf(p.head.sha)) === "green", tell });
  // the express lane first; every other PR waits while one of them holds the queue
  const lane = new Map(); // number -> hours since the label
  for (const p of list.json.filter((p) => (p.labels || []).some((l) => EXPRESS_LABEL.test(l.name)))) {
    const files = [];
    for (let page = 1; page <= 10; page++) {
      const r = await api(`/pulls/${p.number}/files?per_page=100&page=${page}`);
      if (!r.ok) break;
      files.push(...r.json.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean)));
      if (r.json.length < 100) break;
    }
    const x = express(p, files);
    if (!x.on) { console.log(`#${p.number} has the express label but is not in the lane: ${x.why.join("; ")}`); continue; }
    let at = null;
    for (let page = 1; page <= 10; page++) {
      const r = await api(`/issues/${p.number}/events?per_page=100&page=${page}`);
      if (!r.ok) break;
      for (const e of r.json) if (e.event === "labeled" && EXPRESS_LABEL.test(e.label?.name || "")) at = Date.parse(e.created_at);
      if (r.json.length < 100) break;
    }
    lane.set(p.number, at ? (Date.now() - at) / 36e5 : null);
  }
  let heldBy = null, paused = false;
  const isSmall = async (pr) => smallFix(pr, await pages(`/pulls/${pr.number}/files`, null, 2));
  const one = async (p0) => {
    if (merged >= max) return;
    if (heldBy && !lane.has(p0.number)) { console.log(`#${p0.number} waits: #${heldBy} is in the express lane`); return; }
    if (p0.draft) { console.log(`#${p0.number} skip: draft`); return; }
    const pr = await getPr(p0.number);
    if (!pr) { failed++; console.log(`#${p0.number} cannot be read`); return; }
    const runs = await runsOf(pr.head.sha), missing = await missingOf(pr.head.sha);
    const d = decide(pr, runs, state, repo, missing);
    if (lane.has(pr.number)) {
      const h = lane.get(pr.number), holds = !d.merge && holdsQueue(d.why, h);
      if (holds) heldBy = heldBy || pr.number;
      console.log(`#${pr.number} is in the express lane${h == null ? "" : ` (${h.toFixed(1)} h)`}${d.merge ? "" : holds ? ": the others wait for it" : ": it needs a fix or has waited too long, so the others go on"}`);
    }
    if (!d.merge && !pr.draft && pr.head?.repo?.full_name === repo && !missing.length) {
      const head = (await api(`/commits/${pr.head.sha}`)).json;
      if (needsDispatch(pr, runs, head)) {
        if (dry) console.log(`#${pr.number} WOULD START Check index.html on ${pr.head.ref}`);
        else { const r = await api(`/actions/workflows/check-index.yml/dispatches`, { method: "POST", body: JSON.stringify({ ref: pr.head.ref }) }); console.log(`#${pr.number} checks started on the updated head: ${r.ok ? "ok" : "HTTP " + r.status}`); if (!r.ok) failed++; }
        return;
      }
    }
    if ((d.merge || d.update) && !lane.has(pr.number)) {
      const f = await isSmall(pr), h = greenHours(runs);
      if (f.small && !mainRed && !(h > STRANDED_HOURS)) { console.log(`#${pr.number} small fix: rides in a bundle`); return; }
      console.log(`#${pr.number} goes alone: ${f.small ? (mainRed ? "main is red, so there are no bundles" : `no bundle has taken it for ${Math.round(h)} h`) : f.why}`);
    }
    if (!d.merge && d.update) {
      // Never pushes to a PR branch any more (16 Dec 2026, owner "Do it"): once main changed a workflow file, the
      // workflow token's update-branch was refused (HTTP 403, no "workflows" permission) and every run failed. The PR's
      // own thread brings it up to date; this run only says so and does not count it as a failure.
      waiting++;
      console.log(`#${pr.number} waits for its thread to bring it up to date: ${d.why.join("; ")}`);
      return;
    }
    if (!d.merge) { console.log(`#${pr.number} skip: ${d.why.join("; ")}`); return; }
    if (paused && !lane.has(pr.number)) { console.log(`#${pr.number} waits: a bundle is being checked on this main`); return; }
    if (dry) { console.log(`#${pr.number} WOULD MERGE: ${pr.title}`); return; }
    const m = await api(`/pulls/${pr.number}/merge`, { method: "PUT", body: JSON.stringify({ merge_method: "squash", sha: pr.head.sha, commit_title: `${pr.title} (#${pr.number})` }) });
    if (m.ok && m.json?.merged) { merged++; cache.set(pr.number, "merged"); console.log(`#${pr.number} MERGED ${m.json.sha}: ${pr.title}`); }
    else { failed++; console.log(`#${pr.number} merge refused: HTTP ${m.status} ${m.json?.message || ""}`); }
  };
  // is main itself red? The newest finished "Check index.html" there that says either way.
  const mainRuns = await api("/actions/workflows/check-index.yml/runs?branch=main&status=completed&per_page=20");
  const mainRed = ((mainRuns.json?.workflow_runs || []).find((r) => /^(success|failure|timed_out)$/.test(r.conclusion)) || {}).conclusion !== "success";
  const order = list.json.sort((a, b) => a.number - b.number);
  for (const p of order) if (lane.has(p.number)) await one(p);
  // then the bundles of small fixes, then everything that goes alone
  if (merged < max) {
    // may this PR ride now? the ready bar, except that it may be behind main (the bundle is built on main)
    const ready = async (n) => {
      const pr = lane.has(n) ? null : await getPr(n);
      if (!pr || pr.draft || pr.state !== "open" || !decide(pr, await runsOf(pr.head.sha), state, repo).merge) return null;
      return (await isSmall(pr)).small ? pr : null;
    };
    const candidates = async () => { const out = []; for (const p of order) if (!p.draft) { const pr = await ready(p.number); if (pr) out.push(pr); } return out; };
    const b = await runBundles({ api, pages, checksOf: async (sha) => checksWord(await runsOf(sha)), ready, candidates, missing: missingOf, mainRed, heldByLane: heldBy, force: process.argv.includes("--bundle-now"), dry, repoUrl: "https://github.com/" + repo });
    merged += b.merged; failed += b.failed; paused = b.paused;
  }
  for (const p of order) if (!lane.has(p.number)) await one(p);
  if (merged && !dry) {
    for (const wf of ["sw-version.yml", "check-index.yml"]) {
      const r = await api(`/actions/workflows/${wf}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main" }) });
      console.log(`dispatch ${wf}: ${r.ok ? "started" : "HTTP " + r.status}`);
      if (!r.ok) failed++;
    }
  }
  console.log(`auto-merge: ${merged} merged, ${waiting} waiting to be brought up to date by their thread, ${failed} refused or failed`);
  if (failed) process.exitCode = 1;
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
