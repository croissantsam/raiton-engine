#!/usr/bin/env bash
# Writes a baseline expectation file for each WPT area given.
#
# Usage: tests/tools/baseline-areas.sh AREA [AREA...]
#
# One run per area. The results file and the runner log go to target/. The
# expectation file goes to tests/zip-expectations/wpt.<slug>.expectations.
# Set FORCE=1 to replace an existing expectation file.
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: $0 AREA [AREA...]" >&2
  exit 2
fi

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

for area in "$@"; do
  slug=${area//\//-}
  results="target/wpt.${slug}.results"
  log="target/wpt.${slug}.log"
  expectations="tests/zip-expectations/wpt.${slug}.expectations"
  echo "== ${area}: run"
  if ! cargo run -q -p zip-wpt-harness -- "$area" --out "$results" --details 2>"$log"; then
    echo "== ${area}: run failed, no baseline" >&2
    continue
  fi
  echo "== ${area}: baseline"
  if [ "${FORCE:-0}" = "1" ]; then
    cargo run -q -p zip-conformance -- baseline \
      --results "$results" \
      --expectations "$expectations" \
      --owner "@wpt.${slug}" \
      --log "$log" \
      --force
  else
    cargo run -q -p zip-conformance -- baseline \
      --results "$results" \
      --expectations "$expectations" \
      --owner "@wpt.${slug}" \
      --log "$log"
  fi
  # Support files under resources/, support/ and reference/ are outside the
  # record scope, so a baseline does not list them.
  awk '!/^skip [^ ]*\/(resources|support|reference)\//' "$expectations" > "$expectations.tmp"
  mv "$expectations.tmp" "$expectations"
done
