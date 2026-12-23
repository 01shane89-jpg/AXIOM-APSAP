// Unit checks of the auto-merge decision (tools/auto_merge.mjs): only PRs that meet the ready bar merge on their own.
// Run from the repo root: node tests/auto_merge.test.mjs
import { decide, orderNotes, codeCommitsMissing, needsDispatch, express, holdsQueue, EXPRESS_HOURS } from "../tools/auto_merge.mjs";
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
ok(!decide(pr({ body: "Do not merge until owner has checked the copy." }), green, closed, REPO).merge, "\"do not merge\" in the body: waits even when nothing is open");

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
const c = (login, message, sha = "abcdef1234") => ({ sha, author: login ? { login } : null, commit: { author: { name: login || "owner" }, message } });
const mainSince = [c("asap-flood-refresh[bot]", "Public pulse 2026-12-16 02:23Z"), c("github-actions[bot]", "Refresh GPS interference map"), c("01shane89-jpg", "Details panel follows the feature in use (#1199)\n\nbody")];
ok(codeCommitsMissing(mainSince.slice(0, 2)).length === 0, "data-bot refreshes on main do not make a PR stale");
ok(codeCommitsMissing(mainSince).length === 1 && codeCommitsMissing(mainSince)[0].endsWith("(#1199)"), "a merged PR on main since the branch's base counts, by its first line only");
ok(codeCommitsMissing([c(null, "hand fix")]).length === 1, "a commit with no GitHub login counts as code");
const behind = decide(pr(), green, open, REPO, codeCommitsMissing(mainSince));
ok(!behind.merge && behind.update, "green but behind a merged PR: does not merge, waits for its thread to update it");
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

// express lane (express-v1, 23 Dec 2026 CEO brief)
const YES = "Owner approved: 22 Dec 2026, \"Action your suggestions from the morning brief\"", LBL = [{ name: "express lane" }], CARD = ["assets/osap-tier.js", "tests/tier.test.mjs"];
ok(express(pr({ labels: LBL, body: YES }), CARD).on, "label, the owner's yes and a money-path file: in the lane");
ok(express(pr({ labels: LBL, body: "Decision.\n- **Owner approved:** 22 Dec 2026, sign-in card" }), ["netlify/functions/stripe-checkout.mjs"]).on, "the approval line may be bold or in a list");
ok(!express(pr({ body: YES }), CARD).on, "no label: not in the lane");
ok(!express(pr({ labels: LBL }), CARD).on, "label without the owner's yes: not in the lane");
ok(!express(pr({ labels: LBL, body: "Owner approved:" }), CARD).on, "an empty approval line is not a yes");
ok(!express(pr({ labels: LBL, body: YES }), ["assets/osap-news.js"]).on, "approved, but nothing on the money path: not in the lane");
ok(holdsQueue([], 1) && holdsQueue(["map-smoke still running", "mergeable_state unstable"], 1), "checks running: the others wait");
ok(holdsQueue(decide(pr(), green, open, REPO, codeCommitsMissing(mainSince)).why, 1), "behind main: the others wait, so its update is the last one");
ok(!holdsQueue(["map-smoke failure"], 1) && !holdsQueue(["mergeable_state dirty"], 1) && !holdsQueue(["draft"], 1) && !holdsQueue(["label hold"], 1), "red, in conflict, draft or on hold: the others go on");
ok(!holdsQueue(["map-smoke still running"], EXPRESS_HOURS + 0.1) && !holdsQueue([], null), "after EXPRESS_HOURS, or when the time is not known, the others go on");
ok(!decide(pr({ labels: LBL, body: YES }), [...green, run("probe-x", "failure")], open, REPO).merge, "the lane never lets a red PR merge");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
