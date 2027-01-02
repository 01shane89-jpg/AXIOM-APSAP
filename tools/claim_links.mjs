// Records the repository owner's claim-to-incident decisions (tools/claim_link_lib.mjs) and rebuilds the projection the page
// reads (data/live/incidents/links.js, window.OSAP_CLAIM_LINKS). Run by .github/workflows/record-claim-links.yml when an issue is
// opened, and on a schedule to catch any it missed. What to tell each issue goes to a file outside the repo for
// tools/decisions_close.mjs. The projection is rebuilt from the decision store alone, so it can be deleted and rebuilt any time.
// Usage: GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo GITHUB_REPOSITORY_OWNER=owner node tools/claim_links.mjs
//        (no token: no issues are read, only the projection is rebuilt)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { plan, linksInForce, TITLE } from "./claim_link_lib.mjs";
import { readIndex, write } from "./capture_lib.mjs";
import { readPaid, unreadable, paidPath } from "./tier_read.mjs";
import { decider } from "./repo_home.mjs";

const LEDGER_DIR = process.env.CLAIM_LINKS_LEDGERS || paidPath("data/live/ledger"), REG = process.env.CLAIM_LINKS_REGISTRY || "data/live/incidents/maritime.js";
const DEC_DIR = process.env.CLAIM_LINKS_STORE || "data/decisions/claim-links", OUT = process.env.CLAIM_LINKS_OUT || "data/live/incidents/links.js";
export const REPLIES = path.join(process.env.RUNNER_TEMP || os.tmpdir(), "osap-claim-link-replies.json");
const readJs = (f) => { const t = readPaid(f); return JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;\s*$/, "")); };

export function readLedgers(dir = LEDGER_DIR) {
  const m = new Map();
  if (!fs.existsSync(dir)) return m;
  for (const f of fs.readdirSync(dir).filter((x) => /^[a-z]{2,3}\.js$/.test(x)).sort()) {
    let o; try { o = readJs(path.join(dir, f)); } catch (e) { continue; }
    m.set(f.slice(0, -3), new Map((o.ledgers || []).filter((l) => l && l.id).map((l) => [l.id, l])));
  }
  return m;
}
export function readIncidents(f = REG) { try { return new Map((readJs(f).incidents || []).filter((r) => r && r.id).map((r) => [r.id, r])); } catch (e) { return new Map(); } }
export function readDecisions(dir = DEC_DIR) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort())
    for (const f of fs.readdirSync(path.join(dir, d)).filter((x) => x.endsWith(".ndjson")).sort())
      for (const l of fs.readFileSync(path.join(dir, d, f), "utf8").split("\n")) if (l.trim()) try { out.push(JSON.parse(l)); } catch (e) {}
  return out;
}
export function projection(decisions, asof) {
  const p = linksInForce(decisions);
  return "window.OSAP_CLAIM_LINKS=" + JSON.stringify({ schema: "osap-claim-links/1", asof, decisions: p.count, by: p.by, inc: p.inc,
    note: "Links an analyst made between a claim and an incident record. A link says both are about one incident; it does not make the claim or the record's account true." }).replace(/<\//g, "<\\/") + ";\n";
}

async function main() {
  const now = new Date().toISOString(), recorded = now.slice(0, 16);
  const token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPOSITORY, who = decider(), owner = who.login;
  if (token && repo && owner) {
    const url = "https://api.github.com/repos/" + repo + "/issues?state=open&creator=" + encodeURIComponent(owner) + "&per_page=100&sort=created&direction=asc";
    const res = await fetch(url, { headers: { authorization: "Bearer " + token, accept: "application/vnd.github+json", "user-agent": "osap-refresh" }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error("issues HTTP " + res.status);
    const issues = (await res.json()).filter((i) => String(i.title || "").startsWith(TITLE));
    // a sealed ledger this step cannot open would read as no such claim, and the owner's decision would be refused and closed
    const shut = issues.length ? unreadable(LEDGER_DIR) : [];
    if (shut.length) throw new Error(`${shut.length} claim ledgers are sealed and this step cannot open them (is OSAP_TIER_KEY set?)`);
    const ledgers = readLedgers();
    if (issues.length && !ledgers.size) throw new Error("no claim ledger is here, so no decision is read against one");
    const d = plan(issues, owner, { ledgers, incidents: readIncidents(), prior: readDecisions(), authority: who.authority }, readIndex(DEC_DIR), recorded);
    write(DEC_DIR, d.records, d.index, { collected: recorded });
    fs.writeFileSync(REPLIES, JSON.stringify(d.replies));
    console.log(`claim link decisions: ${issues.length} decision issues open, ${d.records.length} recorded, ${d.replies.filter((r) => !r.recorded).length} refused`);
  } else console.log("claim link decisions: no token, issues not read (a local run); projection rebuilt only");
  const decs = readDecisions();
  // asof: when the newest decision was recorded, so a run with nothing new leaves the file unchanged (no empty commits)
  const last = decs.map((d) => String(d.recorded || "")).sort().pop() || "";
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, projection(decs, last ? last.replace("T", " ") + "Z" : ""));
  console.log(`projection: ${decs.length} decisions -> ${OUT}`);
}
if (import.meta.url === "file://" + path.resolve(process.argv[1] || "")) main().catch((e) => { console.error("claim link decisions failed:", e.message); process.exit(1); });
