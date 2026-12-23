#!/usr/bin/env bash
# Installs ffmpeg (and ffprobe) on a GitHub runner for the tests that need it (tests/transcribe.test.mjs).
# Why: `apt-get update` exits 0 when a package index fails to download, so after a bad mirror moment the install that follows
# failed with "E: Unable to locate package ffmpeg" (ffmpeg is in Ubuntu's universe index): required-lines on PR #1177 (13 Dec
# 2026) and a re-run on 9 Dec. Here a failed index download counts as a failure (--error-on=any), and the update + install is
# tried up to 4 times, after waiting for any apt still holding the lock (as carry-webkit does).
# The caps must fit inside the job's 15 minutes with its other tests: on 22 Dec 2026 one crawling download was given 10 minutes,
# the second try took 2, and required-lines ran out of time on main. The download is now capped at 2 minutes a try and apt keeps
# what it already has, so a new connection goes on from there. Only the download is cut short, never an install half way.
# On 23 Dec 2026 the mirror failed all 4 tries, the second day running that this step turned required-lines red. So the mirror now gets
# 2 tries, and then the same tools come from two pinned npm packages, whose SHA-512 is checked before anything is unpacked.
# They are used by the tests on the runner only and are never shipped with OSAP.
# To test the second source alone: FFMPEG_FROM=npm FFMPEG_BIN=/some/folder bash tools/ci_install_ffmpeg.sh
set -u
FROM="${FFMPEG_FROM:-}"; BIN="${FFMPEG_BIN:-/usr/local/bin}"
if [ "$FROM" != npm ] && command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null; then echo "ffmpeg already on the runner"; exit 0; fi
SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo"
APT="-o Acquire::Retries=3 -o Acquire::http::Timeout=20 -o Acquire::https::Timeout=20"
PKG="--no-install-recommends ffmpeg"
listed=""; tries="1 2"; [ "$FROM" != npm ] || tries=""

# from_npm <ffmpeg|ffprobe> <version> <sha512, base64 as npm lists it>
from_npm() {
  local dir; dir=$(mktemp -d) || return 1
  curl -fsSL --retry 2 --connect-timeout 15 --max-time 90 -o "$dir/p.tgz" "https://registry.npmjs.org/@$1-installer/linux-x64/-/linux-x64-$2.tgz" || return 1
  [ "$(openssl dgst -sha512 -binary "$dir/p.tgz" | base64 -w0)" = "$3" ] || { echo "::error::$1 from npm does not match its pinned checksum"; return 1; }
  tar -xzf "$dir/p.tgz" -C "$dir" "package/$1" && $SUDO install -m 755 "$dir/package/$1" "$BIN/$1" && "$BIN/$1" -version >/dev/null
}

for i in $tries; do
  $SUDO timeout 60 bash -c 'while fuser /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock >/dev/null 2>&1; do echo "waiting for another apt to finish"; sleep 5; done' || true
  [ -n "$listed" ] || { $SUDO timeout -k 5 90 apt-get $APT update -qq --error-on=any && listed=1; }
  if [ -n "$listed" ] && $SUDO timeout -k 5 120 apt-get $APT install -y -qq --download-only $PKG >/dev/null \
     && $SUDO apt-get install -y -qq $PKG >/dev/null && command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null; then
    echo "ffmpeg installed (attempt $i)"; exit 0
  fi
  echo "::warning::ffmpeg install attempt $i failed (package mirror); trying again in 5 s"; sleep 5
done
if from_npm ffmpeg 4.1.0 "Y5BWhGLU/WpQjOArNIgXD3z5mxxdV8c41C+U15nsE5yF8tVcdCGet5zPs5Zy3Ta6bU7haGpIzryutqCGQA/W8A==" \
   && from_npm ffprobe 5.2.0 "D3UeqTLYPNs7pBWPLUYGehPdRVqU8eACox4OZy3pZUZatxye2YKlvBwEfaLdL1v2Z4FOAlLUhms0kY8m8kqSRA=="; then
  echo "ffmpeg installed (pinned npm packages)"; exit 0
fi
echo "::error::ffmpeg could not be installed from Ubuntu's package mirror or from npm"
exit 1
