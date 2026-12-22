// Team claim watch planted case (tools/claim_proof.mjs): the case file, how the alerts are judged, and the full replay through the
// real ledger builder and push job, once as they are and once per broken copy, which must go red.
// Run from the repo root: node tests/claim_proof.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readCase, judge, replay, lastOk, KINDS, SCHEMA } from "../tools/claim_proof.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const throws = (f) => { try { f(); return false; } catch (e) { return true; } };
const clone = (o) => JSON.parse(JSON.stringify(o));

// the case file
const raw = JSON.parse(fs.readFileSync("tools/claim_proof_case.json", "utf8")), fx = readCase(raw);
ok(Object.keys(KINDS).every((k) => fx.steps.some((s) => s.expect.includes(k))), "the case expects each kind of change: " + Object.keys(KINDS).join(", "));
let bad = clone(raw); bad.start[0].outlet = "Reuters";
ok(throws(() => readCase(bad)), "a planted report that names a real outlet is refused");
bad = clone(raw); bad.steps = bad.steps.filter((s) => !s.expect.includes("quiet"));
ok(throws(() => readCase(bad)), "a case that never expects a quiet spell is refused");
bad = clone(raw); bad.steps = bad.steps.filter((s) => !(s.add && !s.expect.length));
ok(throws(() => readCase(bad)), "a case without a report that must not alert is refused");
bad = clone(raw); bad.steps[1].h = 0;
ok(throws(() => readCase(bad)), "steps out of time order are refused");
ok(throws(() => readCase({ schema: "other" })), "a file that is not a case is refused");

// the real programs, as they are
const got = await replay(fx), r = judge(fx, got);
r.checks.forEach((c) => ok(c.ok, "replay: " + c.what));
ok(r.ok && r.checks.length === fx.steps.length, "the planted case fires on today's ledger builder and push job");
ok(got.flatMap((g) => g.alerts).every((t) => /Sources' claims, not verified/.test(t)), "every alert says it is the sources' claims, not verified");
ok(!judge(fx, []).ok && !judge(fx, null).ok, "a replay that ran nothing: red");

// broken copies: the proof must notice each one
async function broken(edits, what, want) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "osap-broken-"));
  try {
    for (const n of fs.readdirSync(".")) if (!/^(tools|\.git|node_modules)$/.test(n)) fs.symlinkSync(path.resolve(n), path.join(root, n));
    fs.mkdirSync(path.join(root, "tools"));
    for (const n of fs.readdirSync("tools")) if (/\.(mjs|js)$/.test(n)) fs.copyFileSync(path.join("tools", n), path.join(root, "tools", n)); else fs.symlinkSync(path.resolve("tools", n), path.join(root, "tools", n));
    for (const [file, from, to] of edits) {
      const f = path.join(root, "tools", file), src = fs.readFileSync(f, "utf8"), out = src.replace(from, to);
      if (out === src) return ok(false, `${what}: the line to break was not found in ${file}`);
      fs.writeFileSync(f, out);
    }
    let j; try { j = judge(fx, await replay(fx, path.join(root, "tools"))); } catch (e) { j = { ok: false, checks: [{ ok: false, what: e.message }] }; }
    ok(!j.ok && j.checks.some((c) => !c.ok && want.test(c.what)), `${what}: red (${j.checks.filter((c) => !c.ok).map((c) => c.what).join("; ").slice(0, 160)})`);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
await Promise.all([
  broken([["claim_watch_lib.mjs", "const cur = snapshot(l, now), out = [];", "return []; const cur = snapshot(l, now), out = [];"]], "a watch that never sees a change", /official line is alerted/),
  broken([["claim_watch_lib.mjs", "export const LEDGER_STALE_H = 3;", "export const LEDGER_STALE_H = 999;"]], "a push job that trusts a stopped ledger", /not been rebuilt/),
  broken([["ledger_lib.mjs", 'if (DISPUTE.test(r.title)) role[i] += "d";', 'if (false) role[i] += "d";']], "a ledger that no longer marks disputes", /first dispute/),
  broken([["ledger_lib.mjs", "return sh >= 2 || (n >= 3 && sh >= 1);", "return true;"], ["claim_ledger.mjs", "if (n < 2) continue;", ""]], "a ledger that joins any report", /another story/),
]);

// last proved able to fire
const at = "2026-12-22T22:55:00.000Z";
ok(lastOk({ ok: true, at }, null) === at, "a run that fired is the new last_ok");
ok(lastOk({ ok: false, at }, { schema: SCHEMA, last_ok: "2026-12-21T22:55:00.000Z" }) === "2026-12-21T22:55:00.000Z", "a failed run keeps the last day it fired");
ok(lastOk({ ok: false, at }, { schema: "osap-area-proof/1", last_ok: "2026-12-21T22:55:00.000Z" }) === null, "another detector's result is never read as this one's");

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
