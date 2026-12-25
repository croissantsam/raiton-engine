#!/usr/bin/env bash
# Small local control before a push: format, clippy, then each WPT scope.
#
# Usage:
#   tests/tools/pre-push.sh SCOPE [SCOPE...]
#   tests/tools/pre-push.sh --auto
#
# Example:
#   tests/tools/pre-push.sh html/semantics css/css-grid
#
# With --auto, the scopes come from the local diff with main and the rules in
# tests/tools/scope-map.json. Reftests are skipped locally by run-subdir.sh
# and still run only in CI.
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "usage: $0 SCOPE [SCOPE...]" >&2
  echo "       $0 --auto" >&2
  exit 2
fi

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

echo "== cargo fmt --all -- --check"
cargo fmt --all -- --check

echo "== cargo clippy --workspace --all-targets -- -D warnings"
cargo clippy --workspace --all-targets -- -D warnings

if [ "$1" = "--auto" ]; then
  if [ "$#" -ne 1 ]; then
    echo "pre-push: --auto takes no other arguments" >&2
    exit 2
  fi
  list=$(mktemp)
  trap 'rm -f "$list"' EXIT
  if ! python3 tests/tools/affected-scopes.py --base main --worktree > "$list"; then
    exit 1
  fi
  mapfile -t targets < "$list"
  if [ "${#targets[@]}" -eq 0 ]; then
    echo "== no WPT scope affected by the local diff"
    exit 0
  fi
  for target in "${targets[@]}"; do
    if [ "$target" = "parser" ]; then
      echo "== parser cases"
      cargo run -p zip-wpt-html-parser -- --out target/wpt.results
      cargo run -p zip-conformance -- compare \
        --expectations tests/zip-expectations/wpt.expectations \
        --results target/wpt.results --complete
    else
      echo "== local scope ${target}"
      tests/tools/run-subdir.sh "$target"
    fi
  done
  exit 0
fi

for scope in "$@"; do
  echo "== local scope ${scope}"
  tests/tools/run-subdir.sh "$scope"
done
