// Hold labels (tools/hold_watch.mjs): off by themselves once what they wait for has happened, a flag after 30 minutes otherwise,
// and never off by themselves when they wait for a person. Run from the repo root: node tests/hold_watch.test.mjs
import { parseHold, holdAction, watchHolds, flagMark } from "../tools/hold_watch.mjs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const NOW = Date.parse("2026-12-25T06:00:00Z");
const facts = (o = {}) => ({ now: NOW, heldMin: 60, draft: false, flagged: false, checks: false, merged: () => false, ...o });
const act = (body, o) => holdAction(parseHold(body), facts(o)).act;

ok(act("Hold until: #1400 merged", { merged: () => true }) === "clear", "#1400 merged: the label comes off");
ok(act("**Hold until:** PR #1400 is merged.", { merged: () => true }) === "clear", "bold, with a full stop: read the same");
ok(act("Hold until: #1400 merged") === "flag", "#1400 still open after 30 minutes: a flag");
ok(act("Hold until: #1400 merged", { heldMin: 29 }) === "wait", "before 30 minutes: nothing");
ok(act("Hold until: #1400 merged", { merged: () => "closed" }) === "flag", "#1400 closed without merging has not happened: a flag, not off");
ok(act("Hold until: checks green", { checks: true }) === "clear" && act("Hold until: checks green") === "flag", "checks green");
ok(act("Hold until: 2026-12-25 05:59Z") === "clear" && act("Hold until: 2026-12-25 06:01Z") === "flag", "a time");
ok(act("Hold until: #1 merged and checks green", { merged: () => true }) === "flag" && act("Hold until: #1 merged and checks green", { merged: () => true, checks: true }) === "clear", "two things: both must have happened");
ok(act("Hold until: #1 merged\nHold until: checks green", { merged: () => true }) === "flag", "two lines: both count");

// a person's decision never clears, whatever else is true
const all = { merged: () => true, checks: true, heldMin: 1e6 };
for (const b of ["Hold until: Shane approves the wording", "Hold until: the owner says yes", "Hold until: #1400 merged and Shane's OK", "Hold until: checks green, then Kelsea reads it",
  "Hold until: wording approval", "Hold until: decision card answered", "Hold until: the legal answer", "Hold until: it feels right", "Hold until:", "", "On hold for now.", "Hold until: #1400", "Hold until: after #1400 merged or so"]) {
  const a = act(b, all);
  ok(b === "Hold until: #1400" ? a === "clear" : a === "flag", `"${b}" -> ${a}`);
}
ok(holdAction(parseHold("Hold until: #1400 merged", true), facts(all)).act === "flag", 'a body that also says "do not merge" is never cleared');
ok(act("Hold until: Shane approves", { flagged: true, ...{} }) === "wait" && act("Hold until: Shane approves", { draft: true }) === "wait", "flagged once only, and never on a draft");

// one pass against a stand-in for GitHub
function world(prs, merged = []) {
  const calls = [], comments = {}, told = [];
  const api = async (path, opt = {}) => {
    const method = opt.method || "GET"; if (method !== "GET") calls.push(method + " " + path);
    let m;
    if ((m = /^\/pulls\/(\d+)$/.exec(path))) return { ok: true, status: 200, json: { merged: merged.includes(+m[1]), state: merged.includes(+m[1]) ? "closed" : "open" } };
    if ((m = /^\/issues\/(\d+)\/comments$/.exec(path)) && method === "POST") { (comments[m[1]] = comments[m[1]] || []).push(JSON.parse(opt.body)); return { ok: true, status: 201, json: {} }; }
    return { ok: true, status: 200, json: {} };
  };
  const pages = async (path) => { const m = /^\/issues\/(\d+)\/(events|comments)$/.exec(path); return m[2] === "events" ? [{ event: "labeled", label: { name: "hold" }, created_at: "2026-12-25T04:00:00Z" }] : comments[m[1]] || []; };
  const run = () => watchHolds(prs, { api, pages, checksGreen: async () => false, tell: async (...a) => told.push(a), hard: (b) => /do not merge/i.test(b), repo: "o/r", now: NOW, log: () => {} });
  return { run, calls, comments, told };
}
const P = (number, body, o = {}) => ({ number, title: "T" + number, body, draft: false, labels: [{ name: "hold" }], head: { repo: { full_name: "o/r" }, sha: "s" + number }, html_url: "u", ...o });
{
  const a = P(10, "Hold until: #9 merged"), b = P(11, "Hold until: Shane approves the wording"), d = P(12, "Hold until: Shane approves", { draft: true }), e = P(13, "Hold until: #9 merged", { head: { repo: { full_name: "x/fork" }, sha: "s" } });
  const w = world([a, b, d, e], [9]);
  await w.run();
  ok(w.calls.filter((c) => c.startsWith("DELETE")).join() === "DELETE /issues/10/labels/hold" && !a.labels.length, "only #10's label is taken off, and the same run sees it gone");
  ok(b.labels.length === 1 && w.comments[11].length === 1 && w.comments[11][0].body.includes(flagMark("2026-12-25T04:00:00Z")) && /2 hours/.test(w.comments[11][0].body), "#11 keeps its label and gets one flag");
  ok(w.told.length === 1 && w.told[0][0].includes("PR 11"), "the health channel hears about #11 only");
  await w.run(); await w.run();
  ok(w.comments[11].length === 1 && w.told.length === 1 && b.labels.length === 1, "said once, not every 20 minutes; the label stays");
  ok(!w.comments[12] && !w.comments[13] && e.labels.length === 1, "a draft and a fork are left alone");
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
