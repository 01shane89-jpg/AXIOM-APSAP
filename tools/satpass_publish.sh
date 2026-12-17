#!/usr/bin/env bash
# Publish Check this pass files to the live-satpass branch (refresh-satpass.yml and satpass-request.yml).
#   TARGET=live-satpass OSAP_OWNER_KEY=... tools/satpass_publish.sh <one.json|-> <out dir>
# Two jobs can write the branch at once (a nightly run and an on-demand request, or two requests), so each push starts from
# the newest published files: fetch, open, merge this run's files and its request result in (tools/satpass_adsb.mjs --merge),
# seal, and push only if the branch has not moved since the fetch (--force-with-lease); otherwise try again, up to 5 times.
set -uo pipefail
one="$1"; out="$2"; wt=/tmp/spwt-$$
git worktree add -q --detach "$wt"
for i in 1 2 3 4 5; do
  cur=$(mktemp -d); pub=$(mktemp -d); sha=""
  if git fetch -q --depth=1 origin "$TARGET" 2>/dev/null; then sha=$(git rev-parse FETCH_HEAD); git archive FETCH_HEAD | tar -x -C "$cur"; fi
  node tools/seal_owner.mjs --open --drop "$cur" || exit 1
  cp "$out"/satpass-*.json "$pub"/ 2>/dev/null || true
  node tools/satpass_adsb.mjs --merge "$one" "$cur" "$pub" || exit 1
  node tools/seal_owner.mjs "$pub" && node tools/seal_owner.mjs --check "$pub" || exit 1
  ( cd "$wt" && git checkout -q --orphan "satpass-$i" && { git rm -rfq . 2>/dev/null; true; } && cp "$pub"/satpass-*.json . && git add satpass-*.json &&
    git commit -qm "Check this pass $(date -u +%FT%H:%MZ)" ) || exit 1
  if (cd "$wt" && git push -q "--force-with-lease=refs/heads/$TARGET:$sha" origin "HEAD:refs/heads/$TARGET"); then echo "published to $TARGET"; exit 0; fi
  echo "live-satpass moved during this run; merging again ($i)"; sleep $((i * 10))
done
echo "::error::could not publish to $TARGET after 5 tries"; exit 1
