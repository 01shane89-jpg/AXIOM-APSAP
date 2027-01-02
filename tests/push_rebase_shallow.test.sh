#!/usr/bin/env bash
# tools/push_rebase.sh from a depth-1 checkout whose origin/main ref was moved by an earlier fetch must not roll the branch
# back. On 24 Nov 2026 refresh-ai.yml ran `git fetch origin main` before pushing; the replay then took the checkout's whole
# tree with "theirs" and undid three code PRs merged after the run had checked out (#920, #921, #922).
# Also checks that the fetch refresh-ai.yml now uses (--refmap=) leaves origin/main alone.
# Run from the repo root: bash tests/push_rebase_shallow.test.sh
set -u
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
root=$(pwd); t=$(mktemp -d); fails=0
ok() { if [ "$1" = 0 ]; then echo "PASS $2"; else echo "FAIL $2"; fails=$((fails + 1)); fi; }
g() { git -c user.name=t -c user.email=t@t -c init.defaultBranch=main "$@"; }
g init -q --bare "$t/origin.git"
g clone -q "$t/origin.git" "$t/seed" 2>/dev/null
cd "$t/seed" && echo v1 > code.js && echo d1 > data.txt && g add . && g commit -qm A && g push -q origin HEAD:main
run() {  # $1 = how the run fetches main before pushing
  rm -rf "$t/run" && g clone -q --depth=1 "file://$t/origin.git" "$t/run" 2>/dev/null
  cd "$t/seed" && g pull -q origin main && echo "v$2" > code.js && g commit -qam "code $2" && g push -q origin HEAD:main
  cd "$t/run" && echo "d$2" > data.txt && g commit -qam "data $2"
  local before; before=$(git rev-parse refs/remotes/origin/main)
  eval "$1" >/dev/null 2>&1
  moved=$([ "$(git rev-parse refs/remotes/origin/main)" = "$before" ] && echo no || echo yes)
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t bash "$root/tools/push_rebase.sh" main theirs 1 >/dev/null 2>&1
  pushed=$?
  cd "$t/seed" && g pull -q origin main 2>/dev/null
  code=$(cat code.js); data=$(cat data.txt)
}
run 'git fetch -q origin main' 2
ok $pushed "the push goes through after a fetch moved origin/main (moved: $moved)"
[ "$code" = v2 ] && [ "$data" = d2 ]; ok $? "main keeps its newer code and gets the run's data (code $code, data $data)"
run 'git fetch -q --depth=1 --refmap= origin main' 3
[ "$moved" = no ]; ok $? "fetch with --refmap= leaves origin/main where the checkout put it"
[ "$code" = v3 ] && [ "$data" = d3 ]; ok $? "and the push keeps main's code (code $code, data $data)"
# 28 Dec 2026: a full run that built its news at 13:14Z pushed at 13:41Z, two minutes after the news lane's build of 13:35Z, and its
# older news went back over the newer. Newer news files stay (tools/keep_newer.mjs); everything else in the run's commit goes in.
news() { mkdir -p data/live/stories data/live/news-index; for f in breaking stories news-index stories/cu; do echo "window.X={\"asof\":\"2026-12-28 $1Z\",\"v\":\"$2\"};" > data/live/$f.js; done; echo "$2" > data/live/news-index/2026-12-28.js; }
race() {  # $1 = when the lane built its news, $2 = when the full run did; the lane pushes first
  cd "$t/seed" && g pull -q origin main 2>/dev/null; news 12:00 start; echo s0 > social.txt; g add . && g commit -qm start --allow-empty && g push -q origin HEAD:main
  rm -rf "$t/run" && g clone -q --depth=1 "file://$t/origin.git" "$t/run" 2>/dev/null
  news "$1" lane; g commit -qam lane && g push -q origin HEAD:main
  cd "$t/run" && news "$2" full && echo "s$2" > social.txt && g add . && g commit -qm full
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t bash "$root/tools/push_rebase.sh" main theirs 1 >/dev/null 2>&1
  pushed=$?; cd "$t/seed" && g pull -q origin main 2>/dev/null
  got="$(grep -ho '"v":"[a-z]*"' data/live/breaking.js data/live/stories.js data/live/stories/cu.js data/live/news-index.js | sort | uniq -c | xargs) day:$(cat data/live/news-index/2026-12-28.js) $(cat social.txt)"
}
race 13:35 13:14
[ $pushed = 0 ] && [ "$got" = '4 v:lane day:lane s13:14' ]; ok $? "a slow run's older news does not go back over the newer; its other data goes in ($got)"
race 13:35 13:50
[ $pushed = 0 ] && [ "$got" = '4 v:full day:full s13:50' ]; ok $? "a run with newer news replaces it ($got)"
rm -rf "$t"
exit $fails
