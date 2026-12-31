// Small approved fixes cross together (owner, 25 Dec 2026, "Yes to all recommended actions", on the 24 Dec CEO brief). Before, every
// change was brought up to date, checked again (about 35 minutes) and merged one at a time. Rules bundle-v1, run by
// tools/auto_merge.mjs, so one bot in one queue does every merge.
//
//   1. Three times a day, LEAD_HOURS before each release (00, 08, 16 UTC, tools/netlify_ignore.mjs), the small fixes that meet the
//      ready bar are gathered: oldest first, at most MAX_MEMBERS. What may ride: tools/small_fix.mjs. Being behind main is fine:
//      the bundle itself is built on the newest main.
//   2. The bundle is a branch, bundle/<release>/<name>, made of main plus ONE MERGE COMMIT PER FIX. The whole of "Check index.html"
//      runs on it. A fix that conflicts with the ones before it is left for the next bundle.
//   3. Green, and main's code has not moved: the bundle merges into main. Each fix keeps its own merge commit there, so any one
//      can be taken out alone: git revert -m 1 <that commit> (listed in the bundle's commit message). GitHub marks its pull
//      request as merged.
//      Main's code moved, or a member changed, went on hold or closed: rebuilt on the newest main and checked again.
//   4. Red: split in half, both halves checked on the newest main, and so on. A single fix that is red on a current main is the
//      bad one: it gets a red "bundle" status on that commit (so nothing merges it until its thread pushes a fix) and a comment.
//      When main itself is red the bundle is dropped and nobody is blamed.
//   - An express-lane change goes first: nothing here merges or starts while one holds the queue.
//   - Bundles only ever live under bundle/. Nothing else is created or deleted.
import { blockStart, BLOCK_HOURS } from "./netlify_ignore.mjs";

export const LEAD_HOURS = 3;        // how long before a release a bundle is gathered (one split still fits)
export const OPEN_MIN = 60;         // a new bundle starts only in the first hour of that window: three a day, not one a run
export const MAX_MEMBERS = 10;
export const PAUSE_MIN = 100;       // while the first round is checked, other merges wait, or each would send it back to the start
export const DROP_HOURS = 4;        // checks that never finish: drop the branch, the fixes are gathered again next time
export const RESTART_MIN = 20;      // no check has shown up on the branch: start them again
export const STRANDED_HOURS = 12;   // a small fix no bundle has taken for this long goes through the one-at-a-time line
const PREFIX = "bundle/";
const NAME = /^bundle\/(\d{4}-\d\d-\d\dT\d\dZ)\/(r[ab]*)\.(\d+)$/;
const MEMBER = /^Bundle-PR: #(\d+) ([0-9a-f]{40})$/m;

/** The release (ms) whose gathering window holds `now`, or null; open = a new bundle may still start. */
export function slotAt(now, force = false) {
  const release = blockStart(now) + BLOCK_HOURS * 3600e3, from = release - LEAD_HOURS * 3600e3;
  if (force) return { release, from, open: true };
  return now < from ? null : { release, from, open: now < from + OPEN_MIN * 6e4 };
}
export const slotName = (release) => new Date(release).toISOString().slice(0, 13) + "Z";
export function parseName(ref) {
  const m = NAME.exec(String(ref).replace(/^refs\/heads\//, ""));
  return m && { slot: m[1], path: m[2], build: +m[3], release: Date.parse(m[1].replace("Z", ":00:00Z")) };
}
export const branchName = (slot, path, build) => `${PREFIX}${slot}/${path}.${build}`;
export const memberMessage = (pr) => `${pr.title} (#${pr.number})\n\nBundle-PR: #${pr.number} ${pr.head.sha}`;
/** One fix of a bundle, read back from its merge commit: { n, sha, commit, title }, or null for any other commit. */
export function memberOf(c) {
  const msg = String(c.commit?.message || ""), m = MEMBER.exec(msg);
  return m && (c.parents || []).length === 2 ? { n: +m[1], sha: m[2], commit: c.sha, title: msg.split("\n")[0] } : null;
}
/** Every fix in the bundle whose newest commit is `head`, in the order they went in: down the first parents until main. */
export async function membersFrom(head, commit) {
  const out = [];
  for (let c = head; c && out.length <= MAX_MEMBERS; c = await commit(c.parents[0].sha)) { const m = memberOf(c); if (!m) return out.reverse(); out.push(m); }
  return null; // could not be read to its start
}
export function halves(list) { const k = Math.ceil(list.length / 2); return [list.slice(0, k), list.slice(k)]; }

/** What to do with one bundle branch.
 *  b = { members, checks: "green" | "red" | "running" | "none", ageMin, stale (main's code moved), gone: [numbers no longer ready], mainRed }
 *  -> "merge" | "wait" | "start" | "rebuild" | "split" | "blame" | "drop" */
export function nextStep(b) {
  if (!b.members.length || b.members.length === b.gone.length) return "drop";
  if (b.checks === "none") return b.ageMin > RESTART_MIN ? "start" : "wait";
  if (b.checks === "running") return b.ageMin > DROP_HOURS * 60 ? "drop" : "wait";
  if (b.checks === "red") {
    if (b.mainRed) return "drop";
    if (b.members.length > 1) return "split";
    return b.stale || b.gone.length ? "rebuild" : "blame";
  }
  return b.stale || b.gone.length ? "rebuild" : "merge";
}

/** Do bundles make the other merges wait? names = the branch names under bundle/. */
export function pausesOthers(names, now) {
  return names.map(parseName).some((x) => { const min = x && (now - (x.release - LEAD_HOURS * 3600e3)) / 6e4; return x && min >= 0 && min < PAUSE_MIN; });
}

export function mergeMessage(slot, members) {
  return `Bundle ${slot}: ${members.length} small fix${members.length === 1 ? "" : "es"} (${members.map((m) => "#" + m.n).join(", ")})\n\n`
    + `Checked together on this main. Each is its own merge commit; to take one out alone: git revert -m 1 <commit>\n`
    + members.map((m) => `- ${m.commit.slice(0, 12)} ${m.title}`).join("\n");
}

/** One pass. gh = { api, pages, checksOf(sha) }, ready(n) = the pull request when it may ride now, else null; candidates() = every
 *  pull request that may ride, oldest first; missing(sha) = main's code commits that sha lacks. Returns { merged, failed, paused }. */
export async function runBundles({ api, pages, checksOf, ready, candidates, missing, mainRed, heldByLane, force, dry, repoUrl, now = Date.now(), log = console.log }) {
  let failed = 0, merged = 0;
  const say = (r, what) => { log(`${what}: ${r.ok ? "ok" : "HTTP " + r.status + " " + (r.json?.message || "")}`); if (!r.ok) failed++; return r.ok; };
  const refs = await api("/git/matching-refs/heads/" + PREFIX.slice(0, -1));
  if (!refs.ok) { log("bundles: cannot list them, HTTP " + refs.status); return { merged, failed: 1, paused: true }; }
  let live = refs.json.map((r) => ({ ref: r.ref.replace(/^refs\/heads\//, ""), sha: r.object.sha })).filter((r) => parseName(r.ref));
  const remove = async (b) => { if (say(await api("/git/refs/heads/" + b.ref, { method: "DELETE" }), "  removed " + b.ref)) live = live.filter((x) => x !== b); };
  const start = (ref) => api("/actions/workflows/check-index.yml/dispatches", { method: "POST", body: JSON.stringify({ ref }) });

  // main's newest commit + one merge commit per fix; the branch is removed again if nothing went in
  const build = async (slot, path, n, prs) => {
    const ref = branchName(slot, path, n);
    log(`bundle ${ref}: ${prs.map((p) => "#" + p.number).join(" ")}`);
    if (dry) { log("  WOULD BUILD AND CHECK IT"); return true; }
    const main = await api("/git/ref/heads/main");
    if (!main.ok || !say(await api("/git/refs", { method: "POST", body: JSON.stringify({ ref: "refs/heads/" + ref, sha: main.json.object.sha }) }), "  branch made")) { if (!main.ok) failed++; return false; }
    let sha = main.json.object.sha, inside = 0;
    for (const pr of prs) {
      const m = await api("/merges", { method: "POST", body: JSON.stringify({ base: ref, head: pr.head.sha, commit_message: memberMessage(pr) }) });
      if (m.status === 201 && !memberOf(m.json)) { // not a merge commit of its own: it could not be taken out alone, so no bundle
        failed++; log(`  #${pr.number} did not get its own merge commit: bundle given up`); await remove({ ref, sha }); return false;
      }
      if (m.status === 201) { inside++; sha = m.json.sha; log(`  + #${pr.number} ${m.json.sha.slice(0, 12)}`); }
      else if (m.status === 409) log(`  #${pr.number} conflicts with the fixes before it: left for the next bundle`);
      else if (m.status === 204) log(`  #${pr.number} adds nothing to main`);
      else { failed++; log(`  #${pr.number} left out: HTTP ${m.status} ${m.json?.message || ""}`); }
    }
    const b = { ref, sha }; live.push(b);
    if (!inside) { await remove(b); return false; }
    return say(await start(ref), "  checks started");
  };

  for (const b of [...live].sort((x, y) => x.ref < y.ref ? -1 : 1)) {
    const at = parseName(b.ref), head = await api("/commits/" + b.sha);
    const members = head.ok ? await membersFrom(head.json, async (sha) => { const c = await api("/commits/" + sha); return c.ok ? c.json : null; }) : null, now_ = new Map();
    if (!members) { failed++; log(`bundle ${b.ref}: cannot read it, HTTP ${head.status}`); continue; }
    for (const m of members) { const pr = await ready(m.n); now_.set(m.n, pr && pr.head.sha === m.sha ? pr : null); }
    const gone = members.filter((m) => !now_.get(m.n)).map((m) => m.n), left = members.filter((m) => now_.get(m.n)).map((m) => now_.get(m.n));
    const behind = await missing(b.sha), checks = await checksOf(b.sha);
    const step = nextStep({ members, checks, gone, mainRed, stale: behind.length > 0, ageMin: (now - Date.parse(head.json.commit.committer.date)) / 6e4 });
    log(`bundle ${b.ref} [${members.map((m) => "#" + m.n).join(" ")}] checks ${checks}${behind.length ? ", main has moved" : ""}${gone.length ? ", no longer ready: " + gone.map((n) => "#" + n).join(" ") : ""} -> ${step}`);
    if (step === "wait") continue;
    if (heldByLane && step !== "drop") { log(`  waits: #${heldByLane} is in the express lane`); continue; }
    if (dry) { log("  WOULD " + step.toUpperCase()); continue; }
    if (step === "start") { say(await start(b.ref), "  checks started again"); continue; }
    if (step === "drop") { await remove(b); continue; }
    if (step === "rebuild") { await remove(b); await build(at.slot, at.path, at.build + 1, left); continue; }
    if (step === "split") {
      await remove(b);
      // everything that is still ready is split; if only one is left it is checked alone
      const [x, y] = halves(left);
      await build(at.slot, at.path + "a", 1, x);
      if (y.length) await build(at.slot, at.path + "b", 1, y);
      continue;
    }
    if (step === "blame") {
      const m = members[0];
      const st = await api("/statuses/" + m.sha, { method: "POST", body: JSON.stringify({ state: "failure", context: "bundle", description: "Red on top of the newest main when checked on its own", target_url: `${repoUrl}/commit/${b.sha}` }) });
      // without the red status the next bundle would take it again: keep the branch, and this is tried again next time
      if (!say(st, `  #${m.n} marked as the one that fails`)) continue;
      say(await api(`/issues/${m.n}/comments`, { method: "POST", body: JSON.stringify({ body: `**This fix made a bundle of small fixes fail.** It was then checked on its own, on top of the newest main, and "Check index.html" is still red: [the failing checks](${repoUrl}/commit/${b.sha}/checks).\n\nIts own checks were green, so it most likely clashes with something merged since. Merge main into this branch, run the failing check, and push the fix. It is out of the queue until then, and the other fixes went on without it.\n\n_Automatic: \`tools/bundle_merge.mjs\`, rules bundle-v1._` }) }), "  told its pull request");
      await remove(b); continue;
    }
    // merge: one a run, like every other merge
    if (merged) { log("  waits: one merge a run"); continue; }
    const r = await api("/merges", { method: "POST", body: JSON.stringify({ base: "main", head: b.sha, commit_message: mergeMessage(at.slot, members) }) });
    if (say(r, `  MERGED ${members.map((m) => "#" + m.n).join(" ")}`)) { merged++; await remove(b); }
  }

  const slot = slotAt(now, force);
  if (slot && slot.open && !live.length && !merged) {
    if (heldByLane) log(`bundles: none started, #${heldByLane} is in the express lane`);
    else if (mainRed) log("bundles: none started, main is red");
    else {
      const prs = (await candidates()).slice(0, MAX_MEMBERS);
      if (prs.length) await build(slotName(slot.release), "r", 1, prs); else log("bundles: no small fix is ready");
    }
  }
  return { merged, failed, paused: pausesOthers(live.map((b) => b.ref), now) };
}
