// Bundles of small fixes (tools/bundle_merge.mjs), against a stand-in for GitHub that keeps real branches and commits: gathered three
// times a day, merged as one, split in half until the planted bad fix is found. Run from the repo root: node tests/bundle_merge.test.mjs
import { slotAt, slotName, parseName, branchName, nextStep, halves, pausesOthers, runBundles, MAX_MEMBERS, PAUSE_MIN, STRANDED_HOURS } from "../tools/bundle_merge.mjs";
import { codeCommitsMissing, checksWord, greenHours } from "../tools/auto_merge.mjs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const T = (s) => Date.parse("2026-12-25T" + s + ":00Z");

// when
ok(["05:10", "13:10", "21:10"].every((h) => slotAt(T(h))?.open), "a bundle starts three hours before each release: 05, 13 and 21 UTC");
ok(slotAt(T("06:30")) && !slotAt(T("06:30")).open, "an hour later no new one starts");
ok(["00:30", "04:59", "08:10", "12:00"].every((h) => !slotAt(T(h))), "outside the window: none");
ok(slotAt(T("10:00"), true).open, "started by hand: any time");
ok(slotName(slotAt(T("21:10")).release) === "2026-12-26T00Z", "named after its release, over midnight too");
ok(parseName("refs/heads/" + branchName("2026-12-25T08Z", "rab", 3)).path === "rab" && !parseName("refs/heads/bundle/notes") && !parseName("refs/heads/claude/x"), "only its own branches are read");
ok(pausesOthers([branchName("2026-12-25T08Z", "r", 1)], T("05:40")) && !pausesOthers([branchName("2026-12-25T08Z", "ra", 1)], T("05:00") + (PAUSE_MIN + 1) * 6e4) && !pausesOthers([], T("05:40")), "other merges wait only in the first round");
ok(STRANDED_HOURS > 8 + 3, "a small fix is let into the one-at-a-time line only after a whole bundle has passed it by");

// one step
const B = (o) => nextStep({ members: [{ n: 1 }, { n: 2 }], checks: "green", ageMin: 40, stale: false, gone: [], mainRed: false, ...o });
ok(B({}) === "merge" && B({ stale: true }) === "rebuild" && B({ gone: [2] }) === "rebuild" && B({ gone: [1, 2] }) === "drop", "green: merges only when current and whole");
ok(B({ checks: "red" }) === "split" && B({ checks: "red", mainRed: true }) === "drop", "red: split, unless main itself is red");
const one = (o) => B({ members: [{ n: 1 }], checks: "red", ...o });
ok(one({}) === "blame" && one({ stale: true }) === "rebuild" && one({ mainRed: true }) === "drop", "one fix is blamed only on a current, healthy main");
ok(B({ checks: "running" }) === "wait" && B({ checks: "running", ageMin: 300 }) === "drop" && B({ checks: "none" }) === "start" && B({ checks: "none", ageMin: 5 }) === "wait", "running, stuck and never started");
ok(halves([1, 2, 3]).map((x) => x.length).join() === "2,1", "halves");
const run = (name, conclusion, status = "completed") => ({ name, conclusion, status, started_at: "2026-12-25T05:00:00Z", completed_at: "2026-12-25T05:30:00Z" });
const three = ["map-smoke", "required-lines", "carry-webkit"];
ok(checksWord(three.map((n) => run(n, "success"))) === "green" && checksWord([]) === "none" && checksWord([run(three[0], "success")]) === "running" && checksWord([run(three[0], null, "in_progress"), run("x", "failure")]) === "red" && checksWord([run(three[0], "cancelled")]) === "red", "checks in a word");
ok(greenHours(three.map((n) => run(n, "success")), T("17:30")) === 12, "how long a green one has waited");
ok(codeCommitsMissing([{ sha: "a", author: { login: "github-actions[bot]" }, commit: { message: "Fix (#1)\n\nBundle-PR: #1 " + "a".repeat(40) } }]).length === 1, "a bundled fix on main counts as code, though the bot made the commit");

// ---- a small GitHub: commits have parents and the set of fixes in them; a check run fails when bad(fixes) says so
function hub({ fixes, bad = () => false, clash = [], noOwnCommit = false }) {
  let id = 0; const commits = new Map(), refs = new Map(), statuses = new Map(), comments = [], checks = new Map(), log = [];
  const hex = () => (++id).toString(16).padStart(40, "0");
  const put = (parents, set, message, login = "01shane89-jpg") => { const sha = hex(); commits.set(sha, { sha, parents: parents.map((s) => ({ sha: s })), set, author: { login }, commit: { message, committer: { date: new Date(h.now).toISOString() }, author: { name: login } } }); return sha; };
  const h = { now: T("05:05"), commits, refs, statuses, comments, checks, log, mainRed: false, held: null, runs: 0, merges: 0 };
  const root = put([], new Set(), "start"); refs.set("main", root);
  const prs = new Map(fixes.map((n) => [n, { number: n, title: "Fix " + n, state: "open", head: { sha: put([root], new Set([n]), "work on " + n) } }]));
  h.prs = prs; h.push = (n) => { prs.get(n).head = { sha: put([root], new Set([n]), "fixed " + n) }; };
  h.land = (msg, login) => refs.set("main", put([refs.get("main")], new Set([...commits.get(refs.get("main")).set, msg]), msg, login));
  const anc = (sha) => { const seen = new Set(), todo = [sha]; while (todo.length) { const s = todo.pop(); if (seen.has(s)) continue; seen.add(s); commits.get(s).parents.forEach((p) => todo.push(p.sha)); } return seen; };
  h.has = (n) => anc(refs.get("main")).has(prs.get(n).head.sha);
  const R = (status, json) => ({ ok: status < 300, status, json });
  h.api = async (path, opt = {}) => {
    const body = opt.body && JSON.parse(opt.body), method = opt.method || "GET"; let m;
    if (path === "/git/matching-refs/heads/bundle") return R(200, [...refs].filter(([k]) => k.startsWith("bundle")).map(([k, v]) => ({ ref: "refs/heads/" + k, object: { sha: v } })));
    if (path === "/git/ref/heads/main") return R(200, { object: { sha: refs.get("main") } });
    if (path === "/git/refs" && method === "POST") { refs.set(body.ref.replace("refs/heads/", ""), body.sha); return R(201, {}); }
    if ((m = /^\/git\/refs\/heads\/(.+)$/.exec(path)) && method === "DELETE") { if (!m[1].startsWith("bundle/")) throw new Error("deleted " + m[1]); refs.delete(m[1]); return R(204, null); }
    if ((m = /^\/commits\/(\w+)$/.exec(path))) return R(200, commits.get(m[1]));
    if (path === "/merges") {
      const base = commits.get(refs.get(body.base)), head = commits.get(body.head);
      if (body.base !== "main" && clash.some(([a, b]) => base.set.has(a) && head.set.has(b))) return R(409, { message: "Merge conflict" });
      const sha = put(noOwnCommit ? [base.sha] : [base.sha, head.sha], new Set([...base.set, ...head.set]), body.commit_message, "github-actions[bot]");
      refs.set(body.base, sha); if (body.base === "main") { h.merges++; for (const p of prs.values()) if (anc(sha).has(p.head.sha)) p.state = "closed"; }
      return R(201, commits.get(sha));
    }
    if (/dispatches$/.test(path)) { h.runs++; checks.set(refs.get(body.ref), { at: h.now }); return R(204, null); }
    if ((m = /^\/statuses\/(\w+)$/.exec(path))) { statuses.set(m[1], body); return R(201, {}); }
    if ((m = /^\/issues\/(\d+)\/comments$/.exec(path))) { comments.push({ n: +m[1], body: body.body }); return R(201, {}); }
    throw new Error("unexpected " + method + " " + path);
  };
  const ready = async (n) => { const p = prs.get(n); return p && p.state === "open" && !p.hold && !statuses.has(p.head.sha) ? p : null; };
  h.tick = (min = 20) => { h.now += min * 6e4; return runBundles({ api: h.api, ready, candidates: async () => (await Promise.all([...prs.keys()].map(ready))).filter(Boolean),
    checksOf: async (sha) => { const c = checks.get(sha); return !c ? "none" : h.now - c.at < 35 * 6e4 ? "running" : bad(commits.get(sha).set) ? "red" : "green"; },
    missing: async (sha) => { const has = anc(sha); return codeCommitsMissing([...anc(refs.get("main"))].filter((s) => !has.has(s)).map((s) => commits.get(s))); },
    mainRed: h.mainRed, heldByLane: h.held, now: h.now, repoUrl: "https://x/o/r", log: (l) => log.push(l) }); };
  h.until = async (done, most = 30) => { let i = 0; while (!done() && i++ < most) { const r = await h.tick(); if (r.failed) h.failed = (h.failed || 0) + r.failed; } return done(); };
  h.branches = () => [...refs.keys()].filter((k) => k !== "main");
  return h;
}
const quiet = (h) => h.branches().length === 0;

{ // all good
  const h = hub({ fixes: [1, 2, 3, 4] });
  await h.tick(5); ok(h.branches().length === 1 && h.runs === 1, "four small fixes: one bundle, one run of the checks");
  ok(await h.until(() => quiet(h)) && h.merges === 1 && [1, 2, 3, 4].every(h.has) && !h.failed, "green: one merge brings all four to main");
  const tip = h.commits.get(h.refs.get("main")), own = [...h.commits.values()].filter((c) => /^Bundle-PR/m.test(c.commit.message));
  ok(own.length === 4 && own.every((c) => c.parents.length === 2 && tip.commit.message.includes(c.sha.slice(0, 12))), "each fix is its own merge commit, named in the bundle's message, so it can be taken out alone");
  ok([1, 2, 3, 4].every((n) => h.prs.get(n).state === "closed"), "every pull request's own commits are on main, which is what GitHub marks as merged");
}
for (const [size, badOne] of [[4, 3], [8, 1], [8, 8], [10, 5], [1, 1]]) { // a planted bad fix
  const fixes = Array.from({ length: size }, (_, i) => i + 1), h = hub({ fixes, bad: (s) => s.has(badOne) });
  await h.tick(5); const start = h.now; await h.until(() => quiet(h));
  ok(!h.has(badOne) && fixes.filter((n) => n !== badOne).every(h.has), `planted bad fix ${badOne} of ${size}: the others are on main, it is not (${((h.now - start) / 36e5).toFixed(1)} h, ${h.runs} runs of the checks)`);
  ok(h.comments.length === 1 && h.comments[0].n === badOne && h.statuses.size === 1 && h.statuses.has(h.prs.get(badOne).head.sha) && !h.failed, "  only its own pull request is marked and told");
}
{ // two bad ones, and it comes back once fixed
  const fixedNow = new Set(), h = hub({ fixes: [1, 2, 3, 4, 5, 6], bad: (s) => (s.has(2) && !fixedNow.has(2)) || s.has(5) });
  await h.tick(5); await h.until(() => quiet(h));
  ok([1, 3, 4, 6].every(h.has) && !h.has(2) && !h.has(5) && h.comments.map((c) => c.n).sort().join() === "2,5", "two bad fixes in one bundle: both found, the other four merged");
  h.now = T("13:00"); const before = h.runs; await h.tick(5); ok(quiet(h) && h.runs === before, "next window: the marked ones are not tried again as they are");
  fixedNow.add(2); h.push(2); h.now = T("21:00"); await h.tick(5); await h.until(() => quiet(h)); ok(h.has(2) && !h.has(5), "a new commit clears the mark: fixed, gathered, merged");
}
{ // each green alone, red together (15 Dec: #1199 and #1151)
  const h = hub({ fixes: [1, 2, 3, 4], bad: (s) => s.has(1) && s.has(4) });
  await h.tick(5); await h.until(() => quiet(h));
  ok([2, 3].every(h.has) && h.has(1) !== h.has(4) && h.comments.length === 1, "two that only break together: one goes in, the other is held back and told");
}
{ // main moves meanwhile
  const h = hub({ fixes: [1, 2] }); await h.tick(5); h.land("Refresh the news", "asap-flood-refresh[bot]"); await h.tick(40);
  ok(h.has(1) && h.runs === 1, "a data refresh on main does not send the bundle back");
  const k = hub({ fixes: [1, 2] }); await k.tick(5); k.land("Sign-in fix (#9)"); await k.tick(40);
  ok(!k.has(1) && k.runs === 2 && k.branches().join().endsWith("r.2"), "a code change on main does: rebuilt on it and checked again"); await k.until(() => quiet(k)); ok(k.has(1) && k.has(2), "  and then merged");
}
{ // a member changes its mind
  const h = hub({ fixes: [1, 2, 3] }); await h.tick(5); h.prs.get(2).hold = true; h.push(3); await h.tick(40);
  ok(!h.has(1), "a member put on hold or pushed to while checked: the bundle does not merge as it was"); await h.until(() => quiet(h));
  ok(h.has(1) && !h.has(2) && !h.has(3), "  it is rebuilt with what is left; the new commit waits for the next one");
}
{ // main red, express lane, conflicts, nothing to do
  const h = hub({ fixes: [1, 2], bad: () => true }); await h.tick(5); h.mainRed = true; await h.tick(40);
  ok(quiet(h) && !h.comments.length && !h.statuses.size, "main itself is red: the bundle is dropped and nobody is blamed"); await h.tick(5); ok(quiet(h), "  and none starts");
  const e = hub({ fixes: [1] }); e.held = 77; await e.tick(5); ok(quiet(e), "an express-lane change holds the queue: no bundle starts");
  e.held = null; await e.tick(5); e.held = 77; await e.tick(40); ok(!e.has(1) && e.branches().length === 1, "  and a green one waits for it");
  const c = hub({ fixes: [1, 2, 3], clash: [[1, 2]] }); await c.tick(5); await c.tick(40); ok(c.has(1) && c.has(3) && !c.has(2) && !c.comments.length, "a fix that conflicts with one before it waits for the next bundle, unblamed");
  const n = hub({ fixes: [] }); const r = await n.tick(5); ok(quiet(n) && !r.paused && !r.failed, "nothing ready: nothing happens");
  const big = hub({ fixes: Array.from({ length: 14 }, (_, i) => i + 1) }); await big.tick(5); await big.tick(40); ok([...big.prs.values()].filter((p) => p.state === "closed").length === MAX_MEMBERS, "at most " + MAX_MEMBERS + " in one bundle, oldest first");
  const x = hub({ fixes: [1, 2], noOwnCommit: true }); const y = await x.tick(5); ok(quiet(x) && y.failed > 0 && !x.runs, "a fix that cannot keep its own commit stops the bundle, loudly");
  const w = hub({ fixes: [1] }); w.now = T("09:00"); await w.tick(5); ok(quiet(w), "outside the hours: none starts");
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
