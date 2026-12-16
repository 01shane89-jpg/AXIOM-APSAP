// Merges open PRs on their own once they meet the ready bar (Shane, 11 Dec 2026: "Merges need to be automatic",
// then "Every green PR" on the scope card). Run by .github/workflows/auto-merge.yml; read-only on the PR's code,
// it only reads the GitHub API and squash-merges.
//
// A PR merges when ALL of these hold on its current head:
//   - open, based on main, not a draft, head branch in this repository (never a fork)
//   - mergeable_state "clean" (no conflicts; GitHub's "unknown" waits for the next run). One exception: "unstable" is
//     accepted when the only thing making it so is this bot's own update push. That push (as github-actions[bot]) starts
//     a pull_request run of "Check index.html" that GitHub parks at action_required; the bot runs the same checks by
//     workflow_dispatch instead (below). Then every check run on the head must be finished and green by our own rules.
//     (16 Dec: #1205, #1210, #1218 sat at "unstable" forever after their update.)
//   - map-smoke, required-lines and carry-webkit finished "success" on the head commit
//   - no check run on the head commit failed, timed out or needs action
//   - its checks ran on top of every code change on main (16 Dec 2026 CEO brief, Shane "action all"): if a person's
//     commit or a merged PR landed on main after the branch's base, the PR waits. Data-bot refreshes ([bot] authors
//     such as asap-flood-refresh) do not count, or no PR would ever be current. The bot then brings ONE waiting PR up
//     to date per run (update-branch) and starts "Check index.html" on it, because a push made with the workflow token
//     starts no pull_request run. Reason: 15 Dec #1199 and #1151 were each green alone, merged 5 s apart, and together
//     hung a browser check; main was red ~5 h.
//   - no "hold" / "do not merge" label, and no merge-order note in the body that is still open:
//     "do not merge", "never merge" and "hold this" always stop it; "after #N", "stacked on #N", "depends on #N"
//     stop it until every #N named there is merged or closed.
//
// GitHub does not start other workflows from a merge made with the workflow token, so after merging this dispatches
// "Set sw.js VERSION" and "Check index.html" on main by hand (both have workflow_dispatch).
//
// Env: GITHUB_TOKEN, GITHUB_REPOSITORY. Flags: --dry-run (decide and print, merge nothing), --max N (default 1: one
// merge per run, so every other PR must prove itself again on the new main before it merges).
export const REQUIRED = ["map-smoke", "required-lines", "carry-webkit"];
const BAD = new Set(["failure", "timed_out", "action_required", "startup_failure"]);
const HOLD_LABEL = /^(hold|on hold|do not merge|don't merge|no auto-?merge|wip)$/i;
const HARD_HOLD = /\b(do not|don't|never|must not)\s+(auto-?)?merge\b|\bhold (this|off|the merge)\b/i;
const BEHIND = "behind main";

// Commits on main that the PR's head does not have and that change code: anything not authored by a [bot] account.
// commits = the "commits" array of GET compare/{head}...main. Returns short labels, e.g. "1a2b3c4 Fix the dock (#1199)".
export function codeCommitsMissing(commits) {
  return (commits || [])
    .filter((c) => !/\[bot\]$/i.test(c.author?.login || c.commit?.author?.name || ""))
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

// The decision for one PR. pr = pulls/N JSON; runs = check runs on the head; state(n) = "open"|"closed"|"merged".
// missing = codeCommitsMissing(...) for the head (undefined = not checked, e.g. older callers).
// ownParked = the head's only action_required workflow runs are this bot's own pushes (see ownPushParked).
export function decide(pr, runs, state, repo, missing, ownParked = false) {
  const why = [];
  if (pr.state !== "open") why.push("not open");
  if (pr.draft) why.push("draft");
  if (pr.base?.ref !== "main") why.push("based on " + pr.base?.ref + ", not main");
  if (pr.head?.repo?.full_name !== repo) why.push("from a fork");
  const unstableOk = pr.mergeable_state === "unstable" && ownParked;
  if (pr.mergeable_state !== "clean" && !unstableOk) why.push("mergeable_state " + pr.mergeable_state);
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
  if (unstableOk) for (const r of latest.values()) if (r.status !== "completed") why.push(r.name + " still running");
  const reasons = [...new Set(why)];
  // Bring it up to date only when being behind is the one thing left besides checks that never ran on this head.
  const rest = reasons.filter((w) => !w.startsWith(BEHIND));
  return { merge: reasons.length === 0, why: reasons, update: reasons.length > 0 && rest.length === 0 };
}

// workflowRuns = GET actions/runs?head_sha=<head>. True when there is at least one action_required run and every one is a
// pull_request run started by github-actions[bot] (the bot's own update push), and no run failed.
export function ownPushParked(workflowRuns) {
  const parked = (workflowRuns || []).filter((w) => w.conclusion === "action_required");
  if (!parked.length) return false;
  if ((workflowRuns || []).some((w) => w.status === "completed" && BAD.has(w.conclusion) && w.conclusion !== "action_required")) return false;
  return parked.every((w) => w.event === "pull_request" && w.actor?.login === "github-actions[bot]");
}

// The head is the bot's own "bring up to date" merge and no check run exists on it yet: start the checks by hand.
export function needsDispatch(pr, runs, headCommit) {
  const byBot = /github-actions\[bot\]/i.test(headCommit?.author?.login || "") && /^Merge branch 'main'/.test(headCommit?.commit?.message || "");
  return byBot && !runs.some((r) => REQUIRED.includes(r.name));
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
  const list = await api("/pulls?state=open&base=main&per_page=100");
  if (!list.ok) { console.error("cannot list PRs: HTTP " + list.status); process.exit(1); }
  const cache = new Map();
  const state = (n) => cache.get(n) || "open"; // filled below; unknown numbers count as open (safe side)
  for (const p of list.json) cache.set(p.number, "open");
  const named = new Set(list.json.flatMap((p) => orderNotes(p.body).waitsOn).filter((n) => !cache.has(n)));
  for (const n of named) { const r = await api("/issues/" + n); if (r.ok) cache.set(n, r.json.state); } // a merged PR is "closed"
  let merged = 0, failed = 0, updated = 0;
  for (const p0 of list.json.sort((a, b) => a.number - b.number)) {
    if (merged >= max) break;
    if (p0.draft) { console.log(`#${p0.number} skip: draft`); continue; }
    let pr = (await api("/pulls/" + p0.number)).json;
    if (pr.mergeable_state === "unknown") { await new Promise((r) => setTimeout(r, 5000)); pr = (await api("/pulls/" + p0.number)).json; } // GitHub computes it on the first ask
    const runs = [];
    for (let page = 1; page <= 5; page++) {
      const r = await api(`/commits/${pr.head.sha}/check-runs?per_page=100&page=${page}`);
      if (!r.ok) break;
      runs.push(...r.json.check_runs);
      if (r.json.check_runs.length < 100) break;
    }
    const cmp = await api(`/compare/${pr.head.sha}...main`);
    // compare lists at most 250 commits; past that (or if it fails) count it as behind, the safe side
    const missing = !cmp.ok || cmp.json.total_commits > (cmp.json.commits || []).length ? ["(more than the compare API lists)"] : codeCommitsMissing(cmp.json.commits);
    let parked = false;
    if (pr.mergeable_state === "unstable") { const w = await api(`/actions/runs?head_sha=${pr.head.sha}&per_page=100`); parked = w.ok && ownPushParked(w.json.workflow_runs); }
    let d = decide(pr, runs, state, repo, missing, parked);
    if (!d.merge && !pr.draft && pr.head?.repo?.full_name === repo && !missing.length) {
      const head = (await api(`/commits/${pr.head.sha}`)).json;
      if (needsDispatch(pr, runs, head)) {
        if (dry) console.log(`#${pr.number} WOULD START Check index.html on ${pr.head.ref}`);
        else { const r = await api(`/actions/workflows/check-index.yml/dispatches`, { method: "POST", body: JSON.stringify({ ref: pr.head.ref }) }); console.log(`#${pr.number} checks started on the updated head: ${r.ok ? "ok" : "HTTP " + r.status}`); if (!r.ok) failed++; }
        continue;
      }
    }
    if (!d.merge && d.update && updated < 1) {
      // only the oldest waiting PR per run, so the runners are not flooded and each proves itself on the newest main
      if (dry) { console.log(`#${pr.number} WOULD UPDATE from main: ${d.why.join("; ")}`); updated++; continue; }
      const u = await api(`/pulls/${pr.number}/update-branch`, { method: "PUT", body: JSON.stringify({ expected_head_sha: pr.head.sha }) });
      if (!u.ok) { failed++; console.log(`#${pr.number} update from main refused: HTTP ${u.status} ${u.json?.message || ""}`); continue; }
      updated++;
      let sha = pr.head.sha;
      for (let i = 0; i < 12 && sha === pr.head.sha; i++) { await new Promise((r) => setTimeout(r, 5000)); sha = (await api("/pulls/" + pr.number)).json?.head?.sha || sha; }
      if (sha === pr.head.sha) { console.log(`#${pr.number} updating from main; checks start on the next run`); continue; }
      const r = await api(`/actions/workflows/check-index.yml/dispatches`, { method: "POST", body: JSON.stringify({ ref: pr.head.ref }) });
      console.log(`#${pr.number} brought up to date (${sha.slice(0, 7)}), checks ${r.ok ? "started" : "not started: HTTP " + r.status}`);
      if (!r.ok) failed++;
      continue;
    }
    if (!d.merge) { console.log(`#${pr.number} skip: ${d.why.join("; ")}`); continue; }
    if (dry) { console.log(`#${pr.number} WOULD MERGE: ${pr.title}`); continue; }
    const m = await api(`/pulls/${pr.number}/merge`, { method: "PUT", body: JSON.stringify({ merge_method: "squash", sha: pr.head.sha, commit_title: `${pr.title} (#${pr.number})` }) });
    if (m.ok && m.json?.merged) { merged++; cache.set(pr.number, "merged"); console.log(`#${pr.number} MERGED ${m.json.sha}: ${pr.title}`); }
    else { failed++; console.log(`#${pr.number} merge refused: HTTP ${m.status} ${m.json?.message || ""}`); }
  }
  if (merged && !dry) {
    for (const wf of ["sw-version.yml", "check-index.yml"]) {
      const r = await api(`/actions/workflows/${wf}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main" }) });
      console.log(`dispatch ${wf}: ${r.ok ? "started" : "HTTP " + r.status}`);
      if (!r.ok) failed++;
    }
  }
  console.log(`auto-merge: ${merged} merged, ${updated} brought up to date, ${failed} refused or failed`);
  if (failed) process.exitCode = 1;
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
