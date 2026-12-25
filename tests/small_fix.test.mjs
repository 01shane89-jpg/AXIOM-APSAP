// Which pull requests may ride in a bundle (tools/small_fix.mjs): never money, accounts, privacy or a locked feature.
// Run from the repo root: node tests/small_fix.test.mjs
import { existsSync, readFileSync } from "node:fs";
import { smallFix, fileAlone, MAX_FILES, MAX_LINES } from "../tools/small_fix.mjs";
import { LOCKED } from "../tools/locked.mjs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const f = (filename, patch = "@@ -1 +1 @@\n-a\n+b", o = {}) => ({ filename, status: "modified", additions: 1, deletions: 1, patch, ...o });
const pr = (o = {}) => ({ number: 1, title: "Data badge: stop calling a weeks-old volcano report fresh", labels: [], body: "**Decision line:** small display fix.", ...o });
const rides = (files, p) => smallFix(pr(p), files).small;

ok(rides([f("assets/osap-news.js"), f("tests/news_smoke.mjs")]), "a small display fix with its test rides");
ok(rides([f("tools/mt/ar.json"), f("index.html")]), "a word list and a line of the page ride");
ok(!rides([f("assets/osap-news.js")], { body: "Fixes a gap." }), "no decision line: alone");
ok(!rides([f("assets/osap-news.js")], { labels: [{ name: "goes alone" }] }), 'the label "goes alone": alone');
ok(!rides([f("assets/osap-news.js")], { title: "Fix the badge [deploy now]" }), "[deploy now]: alone");
ok(!rides([]) && !rides([f("assets/osap-news.js")], { changed_files: 2 }), "files not known, or not all of them: alone");
ok(!rides(Array.from({ length: MAX_FILES + 1 }, (_, i) => f(`tests/x${i}_smoke.mjs`))), "too many files: alone");
ok(!rides([f("assets/osap-news.js", undefined, { additions: MAX_LINES })]), "too many lines: alone");
ok(rides([f("assets/osap-news.js"), f("tests/news_fixture.json", undefined, { additions: 2000 })]), "a long test fixture does not count as size");
ok(!rides([f("data/live/news.js", null)]), "a change that cannot be read: alone");

// money, accounts, privacy, server, apps, the checks: by file
for (const p of ["assets/osap-tier.js", "tools/tiers.mjs", "tools/stripe.mjs", "tools/teams.mjs", "tools/codes.mjs", "assets/osap-commission.js", "docs/STRIPE.md",
  "tools/owner.mjs", "tools/support.mjs", "tools/account_delete.mjs", "tools/staff_users.mjs", "assets/osap-sync.js", "assets/osap-wipe.js", "tools/preview_pass.mjs", "tools/cases.mjs",
  "privacy.html", "terms.html", "refunds.html", "reset.html", "assets/osap-protect.js", "assets/osap-push.js", "assets/osap-vault.js", "assets/osap-case-crypto.js", "tools/embargo.mjs", "assets/osap-lock.js",
  "netlify/functions/osap-help.mjs", "netlify/edge-functions/osap-data.js", "netlify.toml", ".github/workflows/refresh-ai.yml", "sw.js", "android/app/build.gradle", "desktop/main.js", ".well-known/assetlinks.json",
  "tools/auto_merge.mjs", "tools/bundle_merge.mjs", "tools/small_fix.mjs", "tools/hold_watch.mjs", "tools/check_index.mjs", "tools/smoke_shard.mjs", "tools/run_unit_list.mjs", "tools/required-in-index.txt", "tools/netlify_build.mjs"])
  ok(!!fileAlone(p), p + " goes alone");

// every locked feature, from the real list, so one added later is covered or this goes red
const SHARED = new Set(["tools/push_rebase.sh"]);
const lockedFiles = new Set(["tools/locked.mjs", "docs/LOCKED_FEATURES.md", "docs/MASINT_CHECKS.md", "tools/owner-key.json", "tools/seal_owner.mjs"]);
for (const x of LOCKED) {
  (x.assets || []).forEach((a) => lockedFiles.add(a));
  for (const j of x.jobs || []) { lockedFiles.add(j); if (existsSync(j)) for (const m of readFileSync(j, "utf8").matchAll(/tools\/[\w./-]+\.(?:mjs|py|sh)/g)) if (!SHARED.has(m[0])) lockedFiles.add(m[0]); }
}
const open = [...lockedFiles].filter((p) => !fileAlone(p));
ok(lockedFiles.size > 60 && !open.length, `all ${lockedFiles.size} files of the locked features and their jobs go alone${open.length ? ": NOT " + open.join(", ") : ""}`);
ok(["data/live/gnss/x.js", "data/cnpresence/hand/ph.json", "data/locked/answerkey.json"].every(fileAlone), "locked data goes alone");

// the same, by what the changed lines say
const line = (l) => rides([f("index.html", "@@ -1 +1 @@\n-x\n+" + l)]);
ok(line("<b>Volcano report, 3 weeks old</b>"), "an ordinary line of the page rides");
for (const l of ['if (OSAP_TIER.tool("medplan")) go();', "Mid is US$5 a month", 'OSAP_LOCKED_TAG("assets/osap-x.js")', "<button>Sign in</button>", "const pw = form.password.value;", "The Privacy Policy says", "process.env.OSAP_AIS_KEY", "GPS jamming near the coast", 'fetch("live-ais/darkships.json")', "navigator.geolocation.watchPosition(f)"])
  ok(!line(l), "goes alone: " + l);
ok(rides([f("index.html", "@@ -1,2 +1 @@\n Sign in\n+<b>x</b>")]), "a word on a line that did not change does not count");
ok(!rides([f("assets/osap-news.js")], { title: "Sign-in screen: move the button" }), "the title counts too");
ok(!rides([f("assets/osap-newname.js", undefined, { previous_filename: "assets/osap-tier.js", status: "renamed" })]), "a renamed file counts under its old name too");

// the lists of tests: a fix may add its own test, never take one out
ok(rides([f("tests/map-smoke.txt", "@@ -1 +1,2 @@\n a\n+tests/new_smoke.mjs"), f("tests/unit.txt", "@@ -1 +1,2 @@\n a\n+tests/new.test.mjs")]), "adding a test to the lists rides");
ok(!rides([f("tests/map-smoke.txt", "@@ -1,2 +1 @@\n a\n-tests/old_smoke.mjs")]), "taking a test out of a list goes alone");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
