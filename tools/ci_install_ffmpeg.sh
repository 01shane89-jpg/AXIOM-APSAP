#!/usr/bin/env bash
# Installs ffmpeg (and ffprobe) on a GitHub runner for the tests that need it (tests/transcribe.test.mjs).
# Why: `apt-get update` exits 0 when a package index fails to download, so after a bad mirror moment the install that follows
# failed with "E: Unable to locate package ffmpeg" (ffmpeg is in Ubuntu's universe index): required-lines on PR #1177 (13 Dec
# 2026) and a re-run on 9 Dec. Here a failed index download counts as a failure (--error-on=any), and the update + install is
# tried up to 4 times, 20 s apart, each apt call capped, after waiting for any apt still holding the lock (as carry-webkit does).
set -u
if command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null; then echo "ffmpeg already on the runner"; exit 0; fi
SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo"
APT="-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30"
for i in 1 2 3 4; do
  $SUDO timeout 600 bash -c 'while fuser /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock >/dev/null 2>&1; do echo "waiting for another apt to finish"; sleep 10; done' || true
  if $SUDO timeout 300 apt-get $APT update -qq --error-on=any && $SUDO timeout 600 apt-get $APT install -y -qq ffmpeg >/dev/null \
     && command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null; then
    echo "ffmpeg installed (attempt $i)"; exit 0
  fi
  echo "::warning::ffmpeg install attempt $i failed (package mirror); trying again in 20 s"; sleep 20
done
echo "::error::ffmpeg could not be installed from Ubuntu's package mirror after 4 attempts"
exit 1
