#!/usr/bin/env bash
# Free sources on the owner's account (docs/LOCKED_FEATURES.md): seal the owner's full copy of every file this job just wrote that
# holds non-commercial (nc) records, and force-push the sealed copies to an owner branch that
# netlify/edge-functions/osap-data.js serves to the owner's account only (its TWINS list).
#   bash tools/owner_twin_publish.sh <branch> <path>...
# - Run it AFTER the job's own pull steps and BEFORE its "Strip non-commercial sources" step, so the nc records are still there.
# - Only files this run changed or added under <path> are looked at (git ls-files -m -o), so a big data folder is not re-read.
# - Off main it publishes to <branch>-test, never to the branch the site reads.
# - It never commits to the job's own branch and never changes a working file: the strip and commit steps after it run as before.
# - Sealing needs no secret (tools/seal_owner.mjs, the owner's public key); tools/owner_twin.mjs refuses SIPRI and OpenSky files.
set -euo pipefail
BR="$1"; shift
[ "${GITHUB_REF:-}" = "refs/heads/main" ] || BR="$BR-test"
mapfile -t files < <(git ls-files -m -o --exclude-standard -- "$@" | grep -E '\.(js|json|geojson)$' || true)
echo "owner copies: ${#files[@]} changed files under $*"
[ "${#files[@]}" -gt 0 ] || { echo "nothing changed: the owner branch keeps its last copies"; exit 0; }
W=$(mktemp -d)
mkdir -p "$W/prev"
if git fetch -q --depth=1 origin "refs/heads/$BR:refs/remotes/origin/$BR" 2>/dev/null; then git archive "origin/$BR" | tar -x -C "$W/prev"; fi
node tools/owner_twin.mjs --out "$W/twin" --prev "$W/prev" "${files[@]}"
n=$(node -e 'console.log(require(process.argv[1]).files.length)' "$W/twin/_manifest.json")
[ "$n" -gt 0 ] || { echo "no nc records in this run: the owner branch keeps its last copies"; rm -rf "$W"; exit 0; }
node tools/seal_owner.mjs --check $(cd "$W/twin" && find . -type f ! -name _manifest.json | sed "s|^\./|$W/twin/|")
git config user.name "asap-ownerfree[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git worktree add -q --detach "$W/wt"
( cd "$W/wt" && git checkout -q --orphan "ownerfree-$$-$RANDOM" && (git rm -rfq . 2>/dev/null || true) && cp -r "$W/twin/." . && git add -A &&
  git commit -qm "Owner copies ($BR) $(date -u +%FT%H:%MZ)" && git push -q -f origin "HEAD:refs/heads/$BR" )
git worktree remove --force "$W/wt"
echo "owner copies: $n sealed files pushed to $BR"
rm -rf "$W"
