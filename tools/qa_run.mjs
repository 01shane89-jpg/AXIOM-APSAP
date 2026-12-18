// The daily QA run's side of netlify/functions/osap-qa-fixes.mjs (owner 2026-12-06: "Daily check and run the fixes").
// Needs QA_RUN_TOKEN in the environment (the same value as the OSAP site's variable). Prints no note words to any log
// other than the run's own terminal.
//   node tools/qa_run.mjs open                         notes the run should work on (new, reopened, dropped fix), grouped by feature
//   node tools/qa_run.mjs all                          every note with its status
//   node tools/qa_run.mjs fix   <note> <pr> "<one plain sentence>"
//   node tools/qa_run.mjs reply <note> <status> "<one plain sentence>"   status: not-a-bug answered duplicate cant-reproduce needs-shane later
// The sentence is what the ops lead reads: plain words, what changed for her, never an owner-only feature.
import { REPLY_STATUSES } from "./qa_fixes.mjs";

const SITE = process.env.OSAP_SITE || "https://osap.axiom-intelligence-systems.com";
const TOKEN = String(process.env.QA_RUN_TOKEN || "").trim();
/* The token is a secret, so in the cloud run it is not an environment variable: owner saves it once as a Network secret on
   the run's cloud environment (host osap.axiom-intelligence-systems.com, header Authorization, value "Bearer <QA_RUN_TOKEN>"),
   and the session's network proxy adds it to every request to that host; this script never sees it. A QA_RUN_TOKEN in the
   environment still works (a laptop run). Without either the endpoint answers 401 and the run says what is missing. */
if (TOKEN && TOKEN.length < 32) { console.error("QA_RUN_TOKEN is set but shorter than 32 characters."); process.exit(2); }
const H = TOKEN ? { authorization: "Bearer " + TOKEN, "content-type": "application/json" } : { "content-type": "application/json" };
const NO_AUTH = "401: no QA run token reached the site. Save it as a Network secret on the cloud environment (host osap.axiom-intelligence-systems.com, header Authorization, value Bearer <QA_RUN_TOKEN>), or set QA_RUN_TOKEN.";
const op = () => "run-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

async function get() {
  const r = await fetch(SITE + "/api/osap-qa-fixes", { headers: H });
  if (r.status === 401) throw new Error(NO_AUTH);
  if (!r.ok) throw new Error("read failed: " + r.status);
  return r.json();
}
async function post(body) {
  const r = await fetch(SITE + "/api/osap-qa-fixes", { method: "POST", headers: H, body: JSON.stringify({ op: op(), ...body }) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error(NO_AUTH);
  if (!r.ok) throw new Error(r.status + " " + (j.error || ""));
  return j;
}

const [cmd, a, b, c] = process.argv.slice(2);
if (cmd === "open" || cmd === "all") {
  const j = await get();
  const list = j.notes.filter((n) => cmd === "all" || n.fix.open);
  const groups = new Map();
  for (const n of list) { const k = n.featureName || "(no feature picked)"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); }
  console.log("live build:", j.live ? j.live.commit.slice(0, 8) + " " + j.live.builtAt : "unknown", "| notes:", list.length + "/" + j.notes.length);
  for (const [k, ns] of groups) {
    console.log("\n## " + k);
    for (const n of ns) {
      console.log("- " + n.id + " [" + n.kind + "] " + n.at + " " + (n.view || n.screen || "") + " " + (n.device || "") + " v" + (n.version || "?"));
      console.log("  " + String(n.text).replace(/\n/g, "\n  "));
      console.log("  status: " + n.fix.status + (n.fix.pr ? " PR #" + n.fix.pr : "") + " - " + n.fix.text);
      if (n.shot) console.log("  screenshot: yes (osap-qa ?shot=" + n.id + ", team token)");
    }
  }
} else if (cmd === "fix" && a && b && c) {
  console.log(await post({ cmd: "fix", note: a, pr: Number(b), summary: c }));
} else if (cmd === "reply" && a && REPLY_STATUSES.includes(b) && c) {
  console.log(await post({ cmd: "reply", note: a, status: b, summary: c }));
} else {
  console.error("usage: open | all | fix <note> <pr> \"<sentence>\" | reply <note> <" + REPLY_STATUSES.join("|") + "> \"<sentence>\"");
  process.exit(2);
}
