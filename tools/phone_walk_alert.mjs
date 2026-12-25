// A red phone walk (tools/phone_walk.mjs, .github/workflows/phone-walk.yml): one message to the OSAP health channel and one comment
// on the pull request merged last before the deploy, naming the steps that failed. DRY=1 prints both and sends nothing.
// Run: node tools/phone_walk_alert.mjs walk.json      (needs GH_TOKEN, GH_REPO, RUN)
import { readFileSync } from "node:fs";
const SITE = "https://osap.axiom-intelligence-systems.com", { GH_TOKEN, GH_REPO, RUN = "", DRY } = process.env;

/** what to say; walk is null when the walk stopped before writing its result */
export function message(walk, pr) {
  const bad = walk ? walk.rows.filter((r) => !r.pass).map((r) => r.step + (r.detail ? " (" + r.detail + ")" : "")) : ["the walk stopped before it finished"];
  if (walk && !bad.length && walk.partial) return { alert: false, title: "", body: "", lines: ["Only the signed-out part ran: WALK_EMAIL and WALK_PASSWORD are not set."] };
  return { alert: true, title: "OSAP: the phone walk failed after a deploy", body: bad.slice(0, 4).join("\n") + (pr ? `\nShipped last: PR ${pr}` : ""), lines: bad };
}
/** the pull request merged last at or before the build */
export function shippedLast(prs, builtAt) {
  const t = Date.parse(builtAt); if (!isFinite(t)) return null;
  return prs.filter((x) => x.merged_at && Date.parse(x.merged_at) <= t).sort((a, b) => Date.parse(b.merged_at) - Date.parse(a.merged_at))[0] || null;
}
/** the other pull requests that reached main with it, in one bundle of small fixes (tools/bundle_merge.mjs): merged within a minute */
export function shippedWith(prs, pr) {
  return prs.filter((x) => pr && x.number !== pr.number && x.merged_at && Math.abs(Date.parse(x.merged_at) - Date.parse(pr.merged_at)) <= 60e3).map((x) => x.number).sort((a, b) => a - b);
}
const gh = (path, body) => fetch("https://api.github.com/repos/" + GH_REPO + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000),
  headers: { authorization: "Bearer " + GH_TOKEN, accept: "application/vnd.github+json" } }).then((r) => { if (!r.ok) throw new Error("GitHub answered " + r.status + " for " + path.split("?")[0]); return r.json(); });

async function main() {
  let walk = null; try { walk = JSON.parse(readFileSync(process.argv[2], "utf8")); } catch { /* the walk stopped early */ }
  let pr = null, others = [], failed = 0;
  try {
    const build = await (await fetch(SITE + "/build.json", { cache: "no-store", signal: AbortSignal.timeout(20000) })).json();
    const prs = await gh("/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=50");
    pr = shippedLast(prs, build.built_at); others = shippedWith(prs, pr);
  } catch (e) { console.log("::warning::could not find what shipped last: " + e.message); }
  const m = message(walk, pr && pr.number);
  if (!m.alert) { console.log(m.lines.join("\n")); return; }
  const text = `**Phone walk failed on the live site after this deploy.**\n\n${m.lines.map((x) => "- " + x).join("\n")}\n\nThis is the last pull request merged before the deploy, so please check it first: fix the cause, or revert if the fix will take long.${others.length ? ` It reached main together with ${others.map((n) => "#" + n).join(", ")}, so the cause may be one of those; each can be reverted alone.` : ""} [Run](${RUN})\n\n_Automatic: \`tools/phone_walk_alert.mjs\`, rules phonewalk-v1._`;
  if (DRY) { console.log(m.title + "\n" + m.body + "\n---\n" + (pr ? "PR " + pr.number + "\n" + text : "no pull request")); return; }
  const { topic } = JSON.parse(readFileSync(new URL("./health.json", import.meta.url), "utf8"));
  await fetch("https://ntfy.sh/", { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ topic, title: m.title, message: m.body, tags: ["warning", "phone-walk"], priority: 4, click: RUN || SITE }) })
    .then((r) => { if (!r.ok) throw new Error("ntfy answered " + r.status); }).catch((e) => { failed++; console.log("::error::" + e.message); });
  if (pr) await gh("/issues/" + pr.number + "/comments", { body: text }).catch((e) => { failed++; console.log("::error::" + e.message); });
  process.exit(failed ? 1 : 0);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) await main();
