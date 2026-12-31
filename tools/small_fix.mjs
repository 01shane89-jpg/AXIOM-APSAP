// Which pull requests may ride in a bundle (tools/bundle_merge.mjs). Owner, 25 Dec 2026, on the 24 Dec CEO brief: "Yes to all
// recommended actions": small approved fixes cross together; "anything touching money, accounts, privacy or the locked
// features never rides in a bundle. It crosses alone, with its own decision line".
// Rules smallfix-v1. It leans one way on purpose: whatever this cannot place goes alone, which is only slower.
import { LOCKED, lockedData, lockedAsset } from "./locked.mjs";

export const ALONE_LABEL = /^goes alone$/i;
export const MAX_FILES = 15, MAX_LINES = 400; // lines added + removed outside tests/
export const DECISION = /^[\s>*_#-]*(Decision|Owner approved)\b/im;

// Only these places can hold a small fix. Everything else (netlify/, .github/, android/, desktop/, sw.js, the legal pages,
// new top-level files) goes alone: that is the server's gate, the workflows, the apps and the terms.
const PLACES = /^(assets|tools|tests|docs|source|data)\/|^index\.html$/;

// Money, accounts, privacy, and the machinery that seals, checks and merges, by file name. A test named after one of these counts too.
const NAMES = [
  ["money", /(tier|stripe|(^|[\/_-])plans?\b|checkout|paywall|price|refund|invoice|billing|paid|teams?\b|team[-_]|codes?_store|\/codes|promo|osap-commission|osap-sold|sold_)/i],
  ["accounts", /(account|identity|sign-?in|owner|staff|support|osap-(sync|work|wipe|usage|leave|install|start)\b|sync|wipe|carry|preview_pass|users|reviews|report_requests|qa_(notes|fixes|run)|cases|case[-_])/i],
  ["privacy", /(privacy|privscan|protect|mail|push[-_.]|push$|vault|crypto|embargo|hidden|osap-lock|usage|locate|safety)/i],
  ["a locked feature", /(locked|seal|LOCKED|MASINT|rfi|radar|nisar|gnss|jam|airdark|darkship|darkfleet|s1[-_]?ship|s1_|idtrick|tipcue|answerkey|msscore|thinning|exercue|satpass|satplane|planes|planeref|milpat|orbit|ugf|presence|quiet|ownerfree|seis|trackday|photoplace|warzone|refresh_air|air_rows|air_tracks|refresh_drones|osap-drones|ais_|vessel_sanctions|nc_strip|s2planes)/i],
  ["the checks or the merge bot", /(auto_merge|bundle_merge|small_fix|hold_watch|check_index|smoke_shard|run_unit_list|required-in-index|push_rebase|sw_version|netlify_|ci_install|phone_walk|retry_once|package(-lock)?\.json)/i],
];
// The same, by what the changed lines say (index.html and the big shared scripts hold a bit of everything).
const WORDS = [
  ["money", /\b(stripe|checkout|subscri(be|ption)s?|billing|refund\w*|paywall|OSAP_TIER|TIER_\w+|PRICES|BUSINESS|coupon|promo code)\b|US\$\d/i],
  ["accounts", /\b(sign(ed)?[- ]?(in|up|out)|log(ged)?[- ]?(in|out)|passwords?|access_token|refresh_token|netlifyIdentity|isOwner|app_metadata|authorization|cookies?)\b|\.netlify\/identity/i],
  ["privacy", /\b(privacy|protected mode|geolocation|telemetry|encrypt\w*|decrypt\w*|secrets?\.\w+)\b|process\.env\.\w*(KEY|TOKEN|SECRET|PASSWORD)/i],
  ["a locked feature", /OSAP_LOCKED|LOCKED_|OWNER_ONLY|owner[- ]only|\/locked\/|\b(SIGINT|MASINT|ELINT|jamming|triangulat\w+|dark (ship|fleet|aircraft)s?|gone[- ]quiet|radar emitters?)\b/i],
];
const LIVE = LOCKED.flatMap((f) => Object.entries(f.live || {}).flatMap(([b, files]) => files.map((x) => b + "/" + x)));

/** Why this file must cross alone, or null. */
export function fileAlone(path) {
  if (!PLACES.test(path)) return "it changes " + path;
  if (lockedAsset(path) || lockedData(path) || path.startsWith("data/locked/")) return "it touches a locked feature (" + path + ")";
  for (const [what, re] of NAMES) if (re.test(path)) return "it touches " + what + " (" + path + ")";
  return null;
}
// The two lists of tests that run: a small fix may add its own test to them, never take one out.
export const TEST_LISTS = ["tests/map-smoke.txt", "tests/unit.txt"];

/** Why these changed lines must cross alone, or null. */
export function linesAlone(path, patch) {
  if (TEST_LISTS.includes(path) && /^-/m.test(patch)) return "it takes a line out of " + path;
  for (const l of String(patch).split("\n")) {
    if (!/^[+-]/.test(l)) continue;
    for (const [what, re] of WORDS) { const m = re.exec(l); if (m) return `it touches ${what} ("${m[0]}" in ${path})`; }
    const live = LIVE.find((x) => l.includes(x));
    if (live) return `it touches a locked feature (${live} in ${path})`;
  }
  return null;
}

/** May this pull request ride in a bundle? files = the "files" API rows. { small, why } */
export function smallFix(pr, files) {
  const no = (why) => ({ small: false, why });
  if ((pr.labels || []).some((l) => ALONE_LABEL.test(l.name))) return no('it has the label "goes alone"');
  if (/\[deploy now\]/i.test(pr.title || "")) return no("[deploy now] in its title");
  if (!DECISION.test(String(pr.body || ""))) return no("no decision line in its body");
  if (!files || !files.length) return no("its changed files are not known");
  if (pr.changed_files != null && pr.changed_files !== files.length) return no("not all of its changed files could be read");
  if (files.length > MAX_FILES) return no(files.length + " changed files (at most " + MAX_FILES + ")");
  const lines = files.filter((f) => !f.filename.startsWith("tests/")).reduce((s, f) => s + (f.additions || 0) + (f.deletions || 0), 0);
  if (lines > MAX_LINES) return no(lines + " changed lines outside tests (at most " + MAX_LINES + ")");
  for (const [what, re] of WORDS) { const m = re.exec(pr.title || ""); if (m) return no(`its title names ${what} ("${m[0]}")`); }
  for (const f of files) for (const p of [f.filename, f.previous_filename].filter(Boolean)) { const w = fileAlone(p); if (w) return no(w); }
  for (const f of files) {
    if (f.patch == null) { if ((f.additions || 0) + (f.deletions || 0) === 0 && f.status === "renamed") continue; return no("the change in " + f.filename + " cannot be read"); }
    const w = linesAlone(f.filename, f.patch); if (w) return no(w);
  }
  return { small: true, why: "" };
}
