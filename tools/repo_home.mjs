// Where OSAP's code and jobs live on GitHub: the one place that names the repository. Server code and jobs import it.
// Files that cannot import it (page scripts, netlify.toml, the desktop app) are listed in STATIC; tests/repo_home.test.mjs fails when
// any other file names the repository, or when a STATIC file names a different one.
//   node tools/repo_move.mjs <owner>/<name>   moves every one of them at once (then commit, as any change)
// Settings (Netlify environment; read when a deploy starts):
//   OSAP_ALSO_REPO   one more repository whose main-branch jobs may read the alert list and send alerts, for the days when jobs move
//                    from one repository to another. Not set: only REPO. Remove it when the move is over.
// Setting for the jobs (GitHub repository variable):
//   OSAP_DECISION_LOGIN   the GitHub login whose decision issues are recorded. Not set: the repository owner's, as always. An
//                    organization never opens an issue, so a repository owned by one needs it or decisions would be passed over.
export const REPO = "01shane89-jpg/AXIOM-APSAP";
export const SHAPE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
export const pagesOf = (repo) => { const [o, n] = repo.split("/"); return "https://" + o.toLowerCase() + ".github.io/" + n; };
export const RAW = "https://raw.githubusercontent.com/" + REPO, PAGES = pagesOf(REPO), RELEASES = "https://github.com/" + REPO + "/releases/download";

/** the repositories whose main-branch jobs the server trusts: REPO, and OSAP_ALSO_REPO while a move is under way */
export function jobRepos(also) {
  const a = String(also || "").trim();
  return a && SHAPE.test(a) ? [REPO, a] : [REPO];
}
/** the login whose decision issues count, and what the decision record says about its authority */
export function decider(env = process.env) {
  const named = String(env.OSAP_DECISION_LOGIN || "").trim();
  return named ? { login: named, authority: "the repository's decision account (opened the decision issue)" }
    : { login: env.GITHUB_REPOSITORY_OWNER || "", authority: "repository owner (opened the decision issue)" };
}

export const STATIC = ["netlify.toml", "old-address/netlify.toml", "_config.yml", ".github/workflows/probe-3d.yml", "assets/osap-conflicts.js", "assets/osap-ds-review.js",
  "assets/osap-incident-links.js", "assets/osap-protect.js", "desktop/package.json", "desktop/update.js", "desktop/README.md", "README.md", "tools/health.json", "tools/conflicts.json",
  "tools/probe_3d_cache.mjs", "tools/probe_buildings.mjs", "tools/probe_cams.mjs", "tools/probe_flood.sh", "tools/probe_hillshade.mjs", "tools/probe_lidar.mjs", "tools/probe_medplan.sh",
  "tools/probe_population.sh", "tools/probe_preview.sh", "tools/probe_route.sh", "tools/probe_traffic.sh", "tools/probe_weather.sh"];
// not moved: these name the OLD address on purpose, because saved work and phones signed up there still come from it
export const OLD_ADDRESS = ["assets/osap-carry.js", "assets/osap-lock.js", "sw.js", "index.html"];

/** a file's text with one repository's name, in each form it takes (plain, github.io with and without the name), replaced by another's */
export function moved(text, from, to) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const host = (r) => r.split("/")[0].toLowerCase() + ".github.io";
  return text.replace(new RegExp(esc(pagesOf(from).slice(8)), "gi"), pagesOf(to).slice(8)).replace(new RegExp(esc(host(from)), "gi"), host(to)).replace(new RegExp(esc(from) + "(?!(?!\\.git\\b)[A-Za-z0-9._-]*[A-Za-z0-9_-])", "gi"), to);
}
