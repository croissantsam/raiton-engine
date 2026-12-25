#!/usr/bin/env bash
# Runs one WPT subfolder scope and compares it with its expectation file.
#
# Usage:
#   tests/tools/run-subdir.sh --list ZONE
#   tests/tools/run-subdir.sh SCOPE [RUNNER OPTIONS...]
#
# A scope is a subfolder such as html/canvas, or DIRECTORY/ for the test files
# directly in one WPT directory. `--list` prints the scopes of one zone, and
# `zip-wpt-harness --list ZONE` prints the same list.
#
# Every runner that owns cases in the scope runs on it, the comparison is
# restricted to the scope with `compare --scope`, and `--complete` makes every
# expectation of the scope count. Results go to
# target/wpt.<scope-slug>.results, where the scope slug joins path parts with
# `.` (for example `html.canvas`). Each scope result is compared alone; there
# is no whole-area merge. Extra options go to the harness, such as `--jobs 4`
# or `--timeout 60`.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

usage() {
  echo "usage: $0 --list ZONE | SCOPE [RUNNER OPTIONS...]" >&2
  exit 2
}

if [ "$#" -lt 1 ]; then
  usage
fi
if [ "$1" = "--list" ]; then
  [ "$#" -eq 2 ] || usage
  cargo run -q -p zip-wpt-harness -- --list "$2"
  exit 0
fi
if [ "$1" = "-h" ] || [ "$1" = "--help" ]; then
  usage
fi

scope="$1"
shift
user_args=("$@")
dir="${scope%/}"
if [ -z "$dir" ] || [[ "$dir" == /* ]] || [[ "$dir" == *..* ]]; then
  usage
fi
direct=0
if [ "$scope" != "$dir" ]; then
  direct=1
fi

area="${dir%%/*}"
area_slug=$(printf '%s' "$area" | tr 'A-Z' '-a-z')
if [ "$area" = "webtransport" ] && [ -z "${ZIP_WEBTRANSPORT_PYTHON:-}" ]; then
  ZIP_WEBTRANSPORT_PYTHON=$(tests/tools/webtransport-python.sh)
  export ZIP_WEBTRANSPORT_PYTHON
fi
scope_slug=$(printf '%s' "$dir" | tr 'A-Z' 'a-z' | sed 's|/|.|g')
results_dir="target"
ran=0
reftest_skipped=0

is_longtail=0
if grep -qxF "$area" tests/tools/longtail-areas.txt; then
  is_longtail=1
fi

compare_scope() {
  local expectations="$1"
  local results="$2"
  echo "== compare ${scope} with ${expectations}"
  cargo run -q -p zip-conformance -- compare \
    --expectations "$expectations" \
    --results "$results" \
    --scope "$scope" --complete
}

run_harness() {
  local expectations="$1"
  local results="${results_dir}/wpt.${scope_slug}.harness.results"
  local args=(run -q -p zip-wpt-harness -- "$dir" --out "$results")
  if [ "$direct" -eq 1 ]; then
    args+=(--direct)
  fi
  if [ "$is_longtail" -eq 1 ]; then
    args+=(--timeout 20)
  fi
  echo "== harness ${scope}"
  cargo "${args[@]}" ${user_args[@]+"${user_args[@]}"}
  compare_scope "$expectations" "$results"
  ran=$((ran + 1))
}

run_reftest() {
  # Reftests run only in CI. GitHub Actions sets CI and GITHUB_ACTIONS.
  if [ -z "${CI:-}" ] && [ -z "${GITHUB_ACTIONS:-}" ]; then
    echo "== reftest ${scope}: skipped (reftests run only in CI)"
    reftest_skipped=1
    return 0
  fi
  # gif/, avif/ and apng/ hold their reftests directly in the area root, so
  # the scope `gif/`, `avif/` or `apng/` is the whole area; other areas with
  # reftests keep the direct guard.
  if [ "$direct" -eq 1 ] && [ "$area" != "gif" ] && [ "$area" != "avif" ] && [ "$area" != "apng" ]; then
    return 0
  fi
  local expectations="$1"
  local results="${results_dir}/wpt.${scope_slug}.reftest.results"
  echo "== reftest ${scope}"
  cargo run -q -p zip-wpt-reftest -- --filter "$dir" --out "$results" ${user_args[@]+"${user_args[@]}"}
  compare_scope "$expectations" "$results"
  ran=$((ran + 1))
}

run_validator() {
  local expectations="tests/zip-expectations/wpt.conformance-checkers.expectations"
  local results="${results_dir}/wpt.${scope_slug}.validator.results"
  echo "== validator ${scope}"
  cargo run -q -p zip-wpt-validator -- --filter "${dir}/" --out "$results" ${user_args[@]+"${user_args[@]}"}
  compare_scope "$expectations" "$results"
  ran=$((ran + 1))
}

run_url_cases() {
  if [ "$direct" -ne 1 ]; then
    return 0
  fi
  local expectations="tests/zip-expectations/wpt.url.expectations"
  local results="${results_dir}/wpt.${scope_slug}.url.results"
  echo "== url cases ${scope}"
  cargo run -q -p zip-wpt-url -- --out "$results" ${user_args[@]+"${user_args[@]}"}
  compare_scope "$expectations" "$results"
  ran=$((ran + 1))
}

# The harness owns most areas. `url/` has its own harness expectation file and
# `conformance-checkers/` is run by the validator instead.
if [ "$area" != "conformance-checkers" ]; then
  case "$area" in
    url) harness_expectations="tests/zip-expectations/wpt.url-harness.expectations" ;;
    *) harness_expectations="tests/zip-expectations/wpt.${area_slug}.expectations" ;;
  esac
  if [ -f "$harness_expectations" ]; then
    run_harness "$harness_expectations"
  fi
fi

# Reftests share an area with the harness: css, mathml, svg and webvtt.
case "$area" in
  apng) run_reftest "tests/zip-expectations/wpt.apng-reftest.expectations" ;;
  avif) run_reftest "tests/zip-expectations/wpt.avif-reftest.expectations" ;;
  css) run_reftest "tests/zip-expectations/wpt.reftest.expectations" ;;
  gif) run_reftest "tests/zip-expectations/wpt.gif-reftest.expectations" ;;
  mathml) run_reftest "tests/zip-expectations/wpt.mathml-reftest.expectations" ;;
  png) run_reftest "tests/zip-expectations/wpt.png-reftest.expectations" ;;
  svg) run_reftest "tests/zip-expectations/wpt.svg-reftest.expectations" ;;
  webvtt) run_reftest "tests/zip-expectations/wpt.webvtt-reftest.expectations" ;;
esac

if [ "$area" = "conformance-checkers" ]; then
  run_validator
fi
if [ "$area" = "url" ]; then
  run_url_cases
fi

if [ "$ran" -eq 0 ]; then
  if [ "$reftest_skipped" -eq 1 ]; then
    echo "run-subdir: reftests for ${scope} run only in CI" >&2
    exit 1
  fi
  echo "run-subdir: no runner owns ${scope}; see tests/tools/run-subdir.sh" >&2
  exit 1
fi
