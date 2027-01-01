# The merge bot

One bot does every merge to main (`tools/auto_merge.mjs`, run by `.github/workflows/auto-merge.yml` about every 20 minutes). A pull request is ready when it is open, out of draft, based on main, without conflicts, green on its newest commit and not on hold. **Taking a pull request out of draft means it will merge.**

## Two ways across

**Small approved fixes cross together** (rules `bundle-v1`, owner 25 Dec 2026). Three times a day, from 05:00, 13:00 and 21:00 UTC (14:00, 22:00 and 06:00 in Tokyo), three hours before each release, up to 10 ready small fixes are put on one branch, checked once, and merged once. They do not need to be up to date with main.

- If the bundle is red it is split in half until the bad fix is found. That one gets a red `bundle` mark and a comment, and stays out until its thread pushes a new commit. The others go on without it.
- Finding a bad fix takes two to four hours, so after a red bundle some of the good ones may miss that release and go out with the next.
- Each fix keeps its own merge commit. To take one out alone: `git revert -m 1 <commit>`. The bundle's commit message lists them.

**Everything else goes alone**, exactly as before: brought up to date by its own thread, checked on the newest main, one at a time. An `express lane` change still goes before all others.

## What rides in a bundle

`tools/small_fix.mjs` decides (rules `smallfix-v1`). All of these must be true:

- its description has a decision line;
- at most 15 files and 400 changed lines, tests not counted in the lines;
- it touches nothing to do with money, accounts, privacy or a locked feature, by file name and by what the changed lines say. The locked files are read from `tools/locked.mjs`;
- it does not touch the server (`netlify/`), a workflow, the apps, the legal pages, `sw.js`, or the checks and the merge bot;
- it has no `goes alone` label and no `[deploy now]` in its title.

Whatever the bot cannot place goes alone. If a small fix must not wait for the next bundle, add the label `goes alone`.

**Test machines.** The map tests of pull requests share two lanes, 12 machines in all, so the data jobs always have room (`check-index.yml`). One lane is for pull requests with the label `goes alone` or `express lane`, the other for all the rest. Put the label on before you push: it is read when the run starts. Map tests that show as pending are waiting for their lane and start by themselves; do not cancel or re-run them.

**New unit tests go in `tests/unit.txt`**, and page tests in `tests/map-smoke.txt`, not in a workflow file. A fix may add its test to those lists and still ride.

## Holds

Put the label `hold` on a pull request, and say in its description what it waits for (rules `hold-v1`, `tools/hold_watch.mjs`):

    Hold until: #1234 merged
    Hold until: checks green
    Hold until: 2026-12-26 08:00Z

Join several with "and". When all of it has happened the label comes off by itself, and the pull request can then merge.

**A hold that waits for a person never comes off by itself.** That covers any line that names a person, an approval, a decision or wording, any line the bot cannot read in full, a hold with no such line, and a description that says "do not merge".

A hold still on after 30 minutes raises one flag: a comment on the pull request and a message to the OSAP health channel. Drafts are not flagged.

## By hand

Actions > Auto-merge green PRs > Run workflow. `dry_run` prints every decision and changes nothing. `bundle_now` gathers a bundle outside the usual hours.
