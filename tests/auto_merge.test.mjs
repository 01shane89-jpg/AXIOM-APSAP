// Unit checks of the auto-merge decision (tools/auto_merge.mjs): only PRs that meet the ready bar merge on their own.
// Run from the repo root: node tests/auto_merge.test.mjs
import { decide, orderNotes, codeCommitsMissing, needsDispatch, ownPushParked } from "../tools/auto_merge.mjs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const REPO = "o/r";
const run = (name, conclusion = "success", status = "completed", started_at = "2026-12-11T08:00:00Z") => ({ name, conclusion, status, started_at });
const green = [run("map-smoke"), run("required-lines"), run("carry-webkit"), run("map-smoke shard 1/6"), run("Pages changed - axiom-osap", "neutral")];
const pr = (o = {}) => ({ number: 10, state: "open", draft: false, base: { ref: "main" }, head: { repo: { full_name: REPO } }, mergeable_state: "clean", labels: [], body: "Fixes the card gap.", ...o });
const open = () => "open", closed = () => "closed";

ok(decide(pr(), green, open, REPO).merge, "green, clean, on main, not draft: merges");
ok(!decide(pr({ draft: true }), green, open, REPO).merge, "draft: waits");
ok(!decide(pr({ base: { ref: "claude/x" } }), green, open, REPO).merge, "stacked on another branch: waits");
ok(!decide(pr({ head: { repo: { full_name: "someone/fork" } } }), green, open, REPO).merge, "fork PR: never");
ok(!decide(pr({ mergeable_state: "dirty" }), green, open, REPO).merge, "conflict: waits");
ok(!decide(pr({ mergeable_state: "unknown" }), green, open, REPO).merge, "mergeability not computed yet: waits");
ok(!decide(pr(), green.filter((r) => r.name !== "carry-webkit"), open, REPO).merge, "carry-webkit missing: waits");
ok(!decide(pr(), [...green.filter((r) => r.name !== "map-smoke"), run("map-smoke", null, "in_progress")], open, REPO).merge, "map-smoke running: waits");
ok(!decide(pr(), [...green.filter((r) => r.name !== "map-smoke"), run("map-smoke", "failure")], open, REPO).merge, "map-smoke red: waits");
ok(!decide(pr(), [...green, run("probe-x", "failure")], open, REPO).merge, "any other red check: waits");
ok(decide(pr(), [...green, run("probe-x", "skipped"), run("Header rules", "neutral")], open, REPO).merge, "skipped and neutral checks do not block");
ok(decide(pr(), [...green.filter((r) => r.name !== "map-smoke"), run("map-smoke", "failure", "completed", "2026-12-11T07:00:00Z"), run("map-smoke", "success", "completed", "2026-12-11T09:00:00Z")], open, REPO).merge, "a re-run that passed counts, not the older red one");
ok(!decide(pr({ labels: [{ name: "hold" }] }), green, open, REPO).merge, "hold label: waits");
ok(!decide(pr({ body: "Never merge the lock before its key is in Netlify." }), green, open, REPO).merge, "\"never merge\" in the body: waits");
ok(!decide(pr({ body: "Do not merge until Shane has checked the copy." }), green, closed, REPO).merge, "\"do not merge\" in the body: waits even when nothing is open");

// merge-order notes (the real bodies of #1144 and #1146, 11 Dec 2026)
const b1144 = "Approved in the 11 Dec CEO brief.\n\nWill be rebased onto main after #1141 merges (both touch the loop's end-of-run log lines).";
const b1146 = "PR B of the 11 Dec brief actions. **Stacked on #1145** (it uses the names list); it moves to main once #1145 merges.";
ok(orderNotes(b1144).waitsOn.includes(1141), "#1144's note waits on #1141");
ok(orderNotes(b1146).waitsOn.includes(1145), "#1146's note waits on #1145");
ok(!decide(pr({ number: 1144, body: b1144 }), green, (n) => (n === 1141 ? "open" : "closed"), REPO).merge, "#1144 waits while #1141 is open");
ok(decide(pr({ number: 1144, body: b1144 }), green, (n) => (n === 1141 ? "closed" : "open"), REPO).merge, "#1144 merges once #1141 is merged");
ok(orderNotes("Found while testing #1130's map; the fix for #1120 stays.").waitsOn.length === 0, "a #N mention that is not about merging is not a merge-order note");
ok(!orderNotes("Spike plans on hold in the feature text.").hard, "\"on hold\" in feature text is not a hold");

// one at a time on the newest main (16 Dec 2026 CEO brief): 15 Dec #1199 + #1151 were green alone, merged 5 s apart, broke main
const c = (login, message, sha = "abcdef1234") => ({ sha, author: login ? { login } : null, commit: { author: { name: login || "Shane" }, message } });
const mainSince = [c("asap-flood-refresh[bot]", "Public pulse 2026-12-16 02:23Z"), c("github-actions[bot]", "Refresh GPS interference map"), c("01shane89-jpg", "Details panel follows the feature in use (#1199)\n\nbody")];
ok(codeCommitsMissing(mainSince.slice(0, 2)).length === 0, "data-bot refreshes on main do not make a PR stale");
ok(codeCommitsMissing(mainSince).length === 1 && codeCommitsMissing(mainSince)[0].endsWith("(#1199)"), "a merged PR on main since the branch's base counts, by its first line only");
ok(codeCommitsMissing([c(null, "hand fix")]).length === 1, "a commit with no GitHub login counts as code");
const behind = decide(pr(), green, open, REPO, codeCommitsMissing(mainSince));
ok(!behind.merge && behind.update, "green but behind a merged PR: does not merge, is brought up to date");
ok(decide(pr(), green, open, REPO, []).merge, "green and current with main's code: merges");
ok(decide(pr(), green, open, REPO).merge, "older callers that pass no commit list keep the old rule");
const behindRed = decide(pr(), [...green.filter((r) => r.name !== "map-smoke"), run("map-smoke", "failure")], open, REPO, ["x"]);
ok(!behindRed.merge && !behindRed.update, "behind AND red: not updated (its own fix comes first)");
ok(!decide(pr({ draft: true }), green, open, REPO, ["x"]).update, "behind draft: not updated");
ok(!decide(pr({ labels: [{ name: "hold" }] }), green, open, REPO, ["x"]).update, "behind and on hold: not updated");
const botMerge = { author: { login: "github-actions[bot]" }, commit: { message: "Merge branch 'main' into claude/x" } };
ok(needsDispatch(pr(), [], botMerge), "the bot's own update with no checks yet: start Check index.html on it");
ok(!needsDispatch(pr(), green, botMerge), "checks already on the updated head: no second start");
ok(!needsDispatch(pr(), [], { author: { login: "01shane89-jpg" }, commit: { message: "Merge branch 'main' into claude/x" } }), "a person's own update starts its checks itself: no dispatch");

// the bot's own update push parks a pull_request run at action_required -> "unstable" (16 Dec, #1205 run 49729594387)
const wr = (event, login, conclusion, status = "completed") => ({ event, actor: { login }, conclusion, status });
const own = [wr("pull_request", "github-actions[bot]", "action_required"), wr("workflow_dispatch", "github-actions[bot]", "success")];
ok(ownPushParked(own), "only the bot's own parked pull_request run: counts as the bot's own");
ok(!ownPushParked([wr("pull_request", "someone", "action_required")]), "a stranger's run waiting for approval: not ours");
ok(!ownPushParked([...own, wr("pull_request", "01shane89-jpg", "failure")]), "a red run as well: not ours to excuse");
ok(!ownPushParked([wr("workflow_dispatch", "github-actions[bot]", "success")]), "nothing parked: false");
ok(decide(pr({ mergeable_state: "unstable" }), green, open, REPO, [], true).merge, "unstable only from our own parked run, all green: merges");
ok(!decide(pr({ mergeable_state: "unstable" }), green, open, REPO, [], false).merge, "unstable for any other reason: waits");
ok(!decide(pr({ mergeable_state: "unstable" }), [...green, run("Header rules", null, "queued")], open, REPO, [], true).merge, "unstable path: any check still running waits");
ok(!decide(pr({ mergeable_state: "dirty" }), green, open, REPO, [], true).merge, "a conflict is never excused");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
