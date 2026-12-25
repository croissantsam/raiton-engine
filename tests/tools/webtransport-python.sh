#!/usr/bin/env bash
# Builds the Python environment for the WPT WebTransport server and prints the
# interpreter path to use as ZIP_WEBTRANSPORT_PYTHON.
#
# The environment is pinned by tests/wpt/tools/webtransport/requirements.txt
# and lives under target/ so it is never committed. uv is used when present,
# otherwise python3 -m venv and pip. Set ZIP_WEBTRANSPORT_VENV to reuse another
# path.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
venv="${ZIP_WEBTRANSPORT_VENV:-$root/target/webtransport-venv}"
requirements="$root/tests/wpt/tools/webtransport/requirements.txt"

if [ ! -x "$venv/bin/python" ] || ! "$venv/bin/python" -c 'import aioquic' >/dev/null 2>&1; then
  python="${PYTHON:-python3}"
  if command -v uv >/dev/null 2>&1; then
    uv venv "$venv" --python "$python" >/dev/null
    uv pip install --python "$venv/bin/python" -r "$requirements" >/dev/null
  else
    "$python" -m venv "$venv"
    "$venv/bin/python" -m pip install --disable-pip-version-check -q -r "$requirements"
  fi
fi

printf '%s\n' "$venv/bin/python"
