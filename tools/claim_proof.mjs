// Planted case for Team claim watch (tools/claim_watch_lib.mjs, rules cwatch-v1): proves that the ledger builder and the push job
// still tell a team when the record around a pinned claim changes, and stay silent when it does not. CEO rules 16 Dec 2026, item 1:
// every detector gets a known positive replayed through the REAL rule on a schedule, and no flag means the job goes red, because a
// quiet claim cannot be told from a broken watch otherwise.
//
// What is replayed (tools/claim_proof_case.json): a constructed story, step by step, in a temporary folder. At each step the two
// real programs run as they do on main, one after the other, with the clock set to that step's hour:
//   1. tools/claim_ledger.mjs builds the claim ledger from a planted thread and headline index (rules ledger-v1), and
//   2. tools/push_watches.mjs compares it with what it remembered and sends to a stand-in for ntfy on this machine.
// The alerts the stand-in received are judged against the step: the right kind of change, once, and nothing on the quiet steps.
//
// Team claim watch is not a locked feature; the case and the result are public and name no real person. Nothing leaves this
// machine, and nothing is written to data/ except the result file.
//
//   node tools/claim_proof.mjs [case.json] [out.json]
//     prints one line per check, writes the result to out.json when given (keeping that file's last_ok when this run fails),
//     exits 1 when the case did not fire as it should.
// Result (osap-claim-proof/1): { schema, at, case, ok, last_ok, checks: [{ ok, what }], ms }. .github/workflows/proof-claim.yml
// runs it every day and commits it as data/live/claim-proof.json; the Team claim watch block (assets/osap-team-alerts.js) shows
// "Claim alerts last proved on <day>", or in red that the self-test failed.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lastOk as lastOkOf } from "./flash_proof.mjs";

export const SCHEMA = "osap-claim-proof/1", CASE_SCHEMA = "osap-claim-proof-case/1";
const HERE = path.dirname(fileURLToPath(import.meta.url)), H = 36e5;
// how each kind of change opens its line in an alert (tools/claim_watch_lib.mjs changes)
export const KINDS = { official: /^· New official line/m, dispute: /^· First headline with dispute words/m, figure: /^· [^\n]*: now \d+ \(was \d+\)/m, quiet: /^· No new report OSAP holds for 3 days/m };

/** The case file, checked. Throws when it is not one. */
export function readCase(fx) {
  if (!fx || fx.schema !== CASE_SCHEMA || !/^[a-z]{2}$/.test(fx.cc || "")) throw new Error("not a claim planted case file");
  if (!Array.isArray(fx.words) || fx.words.length < 3) throw new Error("the case needs at least three story words");
  if (!Array.isArray(fx.start) || fx.start.length < 3) throw new Error("the story needs at least three reports to start (a ledger needs three outlets)");
  if (!Array.isArray(fx.steps) || !fx.steps.length) throw new Error("the case needs steps");
  const reps = fx.start.concat(fx.steps.filter((s) => s.add).map((s) => ({ h: s.h, ...s.add })));
  if (!reps.every((r) => isFinite(r.h) && r.title && /^Planted test outlet/.test(r.outlet || ""))) throw new Error("every report needs an hour, a title and a test outlet's name");
  if (fx.steps.some((s, i) => !isFinite(s.h) || !s.what || !Array.isArray(s.expect) || (i && s.h <= fx.steps[i - 1].h))) throw new Error("every step needs a later hour, what it proves and what it expects");
  if (!fx.steps.every((s) => s.expect.every((k) => KINDS[k]))) throw new Error("a step expects a kind of change the watch does not have");
  for (const k of Object.keys(KINDS)) if (!fx.steps.some((s) => s.expect.includes(k))) throw new Error(`no step expects "${k}"`);
  if (!fx.steps.some((s) => s.add && !s.expect.length)) throw new Error("the case needs a new report that must not alert");
  return fx;
}

/** Judge the steps. got: per step { alerts: [message text], code, out }. Returns { ok, checks } */
export function judge(fx, got) {
  const checks = [], add = (ok, what) => checks.push({ ok: !!ok, what });
  fx.steps.forEach((s, i) => {
    const g = (got || [])[i];
    if (!g) return add(false, `${s.what} (the step did not run)`);
    const kinds = Object.keys(KINDS).filter((k) => g.alerts.some((t) => KINDS[k].test(t)));
    const right = g.alerts.length === (s.expect.length ? 1 : 0) && kinds.join() === Object.keys(KINDS).filter((k) => s.expect.includes(k)).join();
    // a stale ledger must turn the push job red; every other step must leave it green
    const code = s.stale ? g.code !== 0 && /SILENT ZERO: claims/.test(g.out || "") : g.code === 0;
    add(right && code, s.what + (right ? "" : ` (${g.alerts.length} sent: ${kinds.join(", ") || "none of the known kinds"})`) + (code ? "" : ` (push job exit ${g.code})`));
  });
  return { ok: checks.length > 0 && checks.every((c) => c.ok), checks };
}

export const lastOk = (res, prev) => lastOkOf(res, prev && prev.schema === SCHEMA ? { ...prev, schema: "osap-flash-proof/1" } : null);

function child(args, opt) {
  return new Promise((done) => {
    const c = spawn(process.execPath, args, { ...opt, timeout: 60000 });
    let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
    c.on("error", (e) => done({ code: 1, out: String(e.message) })); c.on("close", (code) => done({ code, out }));
  });
}

/** Replay the case through the real ledger builder and the real push job (their folder: `tools`). Returns one result per step. */
export async function replay(fx, tools = HERE) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "osap-claim-")), base = Math.floor((Date.now() - 5 * 24 * H) / 6e4) * 6e4;
  const at = (h) => new Date(base + h * H).toISOString().slice(0, 16), live = path.join(dir, "data/live");
  let inbox = [];
  const srv = http.createServer((q, s) => { let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => { try { inbox.push(JSON.parse(b)); } catch (e) {} s.end("{}"); }); });
  try {
    for (const d of ["news", "ledger", "threads", "news-index"]) fs.mkdirSync(path.join(live, d), { recursive: true });
    // everything else the programs read (country outlines, outlet lists) is the repository's own, linked in; data/live is not
    for (const [from, to, skip] of [[path.dirname(tools), dir, /^(data|tools|\.git|node_modules)$/], [path.join(path.dirname(tools), "data"), path.join(dir, "data"), /^live$/]])
      for (const n of fs.readdirSync(from)) if (!skip.test(n)) fs.symlinkSync(path.join(from, n), path.join(to, n));
    fs.symlinkSync(tools, path.join(dir, "tools"));
    fs.writeFileSync(path.join(live, "news", fx.cc + ".js"), "");
    // the programs read the clock with Date.now(); this sets it to the step's hour and leaves everything else alone
    const clock = path.join(dir, "clock.mjs");
    fs.writeFileSync(clock, "const t0 = Date.now(), at = +process.env.PROOF_NOW; const real = Date.now; Date.now = () => at + (real() - t0);\n");
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const row = (r, i) => ({ ...r, link: `https://planted.osap.invalid/claim-${fx.cc}/${i}` });
    const reps = fx.start.map(row), got = [];
    const thread = { id: "planted0claim", t: reps[0].title, u: reps[0].link, d0: at(reps[0].h), d: at(reps[reps.length - 1].h), n: reps.length, w: fx.words,
      fig: [["missing", "missing", []]], rows: reps.map((r) => [r.outlet, "other", "dom", fx.cc, at(r.h), r.link, r.title, 0, 0]) };
    fs.writeFileSync(path.join(live, "threads", fx.cc + ".js"), "window.OSAP_THREADS=" + JSON.stringify({ threads: [thread] }) + ";\n");
    let pin = null;
    for (const s of fx.steps) {
      if (s.add) reps.push(row({ h: s.h, ...s.add }, reps.length));
      if (!s.stale) {
        const days = {}; for (const r of reps) (days[at(r.h).slice(0, 10)] ||= []).push([fx.cc, at(r.h), r.title, "", r.outlet, r.link, "", "", "", ""]);
        for (const [d, l] of Object.entries(days)) fs.writeFileSync(path.join(live, "news-index", d + ".js"), `window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY["${d}"]=` + JSON.stringify(l) + ";\n");
        const b = await child([path.join(tools, "claim_ledger.mjs")], { cwd: dir, env: { ...process.env, LEDGER_IX: "", LEDGER_THREADS: "", LEDGER_OUT: "", LEDGER_END: at(s.h) + "Z" } });
        if (b.code) throw new Error("the ledger builder stopped: " + (b.out.match(/^\w*Error: .*/m) || [b.out.trim().split("\n").pop()])[0]);
      }
      if (!pin) {
        const t = fs.existsSync(path.join(live, "ledger", fx.cc + ".js")) ? fs.readFileSync(path.join(live, "ledger", fx.cc + ".js"), "utf8") : "";
        const l = t && JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;$/, "")).ledgers[0];
        if (!l) throw new Error("the ledger builder made no claim ledger from the planted story");
        pin = l.id;
        fs.writeFileSync(path.join(dir, "list.json"), JSON.stringify({ watches: [{ id: "wc00000000-000000000001", kind: "claim", ledger: pin, title: l.t, name: "Team claim: planted", cc: fx.cc, topic: "osap-plantedclaimproof01", minSev: 1 }] }));
      }
      inbox = [];
      const p = await child(["--import", pathToFileURL(clock).href, path.join(tools, "push_watches.mjs")], { cwd: dir, env: { ...process.env, PROOF_NOW: String(base + s.h * H), PUSH_LIST: path.join(dir, "list.json"),
        PUSH_STATE: path.join(dir, "state/s.json"), PUSH_NTFY: `http://127.0.0.1:${srv.address().port}`, PUSH_BRIEF: "0", PUSH_TEST: "", PUSH_DRY: "" } });
      got.push({ alerts: inbox.map((m) => String(m.message || "")), code: p.code, out: p.out });
    }
    return got;
  } finally { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

const safeJson = (t) => { try { return JSON.parse(t); } catch (e) { return null; } };
async function main() {
  const [casePath = path.join(HERE, "claim_proof_case.json"), outPath] = process.argv.slice(2);
  const t0 = Date.now(), res = { schema: SCHEMA, at: new Date().toISOString(), case: null, ok: false, checks: [] };
  try {
    const fx = readCase(JSON.parse(fs.readFileSync(casePath, "utf8")));
    res.case = fx.id;
    Object.assign(res, judge(fx, await replay(fx)));
  } catch (e) { res.checks.push({ ok: false, what: "could not run the case: " + String(e.message || e).split("\n")[0] }); }
  res.ms = Date.now() - t0;
  res.last_ok = lastOk(res, outPath && fs.existsSync(outPath) ? safeJson(fs.readFileSync(outPath, "utf8")) : null);
  if (outPath) fs.writeFileSync(outPath, JSON.stringify(res, null, 1) + "\n");
  for (const c of res.checks) console.log(`claim proof: ${c.ok ? "ok  " : "FAIL"} ${c.what}`);
  console.log(`claim proof: ${res.ok ? "FIRED" : "DID NOT FIRE as it should"} (${res.case || "no case"}, ${(res.ms / 1000).toFixed(1)} s); last proved able to fire ${res.last_ok || "never"}`);
  process.exit(res.ok ? 0 : 1);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
