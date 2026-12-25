#!/bin/sh
# Measure the C ABI interop cost of the Blood HTML parser.
# Usage: ./run.sh [outdir]
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/results}
mkdir -p "$OUT"
WORK=$(mktemp -d /tmp/blood-interop-run.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

export PATH="$HOME/.blood/bin:$PATH"
ENGINE=$(cd "$HERE/../../.." && pwd)

now() { python3 -c 'import time; print(time.time())'; }
elapsed() { python3 -c "print(f'{$2 - $1:.2f}')"; }

# --- build the Blood static library ---
echo "== Blood static library ==" | tee "$OUT/build.txt"
T0=$(now)
(cd "$HERE/../blood" && blood build html.cabi --emit staticlib --emit-header "$WORK/blood_html.h" -o "$WORK/libblood_html.a" > /dev/null)
T1=$(now)
echo "blood build html.cabi --emit staticlib (cache state as on this machine): $(elapsed "$T0" "$T1") s" | tee -a "$OUT/build.txt"
echo "libblood_html.a: $(stat -f%z "$WORK/libblood_html.a" 2>/dev/null || stat -c%s "$WORK/libblood_html.a") bytes" | tee -a "$OUT/build.txt"

# --- build the Rust host with and without the library ---
export BLOOD_LIB_DIR="$WORK"
export CARGO_TARGET_DIR="$WORK/target"
T0=$(now)
(cd "$HERE" && cargo build --release -q)
T1=$(now)
echo "rust host with Blood (release, zip-dom + v8 linked): $(elapsed "$T0" "$T1") s" | tee -a "$OUT/build.txt"
cp "$WORK/target/release/blood-html-interop" "$WORK/with-blood"
(cd "$HERE" && cargo build --release -q --no-default-features)
cp "$WORK/target/release/blood-html-interop" "$WORK/without-blood"
BIN="$WORK/with-blood"

# --- binary size added by the library ---
echo "== binary size ==" | tee "$OUT/size.txt"
WITH=$(stat -f%z "$WORK/with-blood" 2>/dev/null || stat -c%s "$WORK/with-blood")
WITHOUT=$(stat -f%z "$WORK/without-blood" 2>/dev/null || stat -c%s "$WORK/without-blood")
cp "$WORK/with-blood" "$WORK/with-strip"; cp "$WORK/without-blood" "$WORK/without-strip"
strip -x "$WORK/with-strip" 2>/dev/null || true; strip -x "$WORK/without-strip" 2>/dev/null || true
WS=$(stat -f%z "$WORK/with-strip" 2>/dev/null || stat -c%s "$WORK/with-strip")
WOS=$(stat -f%z "$WORK/without-strip" 2>/dev/null || stat -c%s "$WORK/without-strip")
echo "rust host + blood: $WITH bytes" | tee -a "$OUT/size.txt"
echo "rust host only:    $WITHOUT bytes" | tee -a "$OUT/size.txt"
echo "added by linking:  $((WITH - WITHOUT)) bytes (stripped: $((WS - WOS)) bytes)" | tee -a "$OUT/size.txt"

# --- glue size ---
echo "== glue lines ==" | tee "$OUT/glue.txt"
GLUE_BLOOD=$(wc -l < "$HERE/../blood/html/cabi.blood" | tr -d ' ')
GLUE_FFI=$(wc -l < "$HERE/src/blood_ffi.rs" | tr -d ' ')
GLUE_REPLAY=$(python3 - "$HERE/src/main.rs" <<'PY'
import sys
lines = open(sys.argv[1]).read().splitlines()
start = next(i for i, l in enumerate(lines) if "binary event stream reader" in l)
end = next(i for i, l in enumerate(lines) if l.startswith("fn direct("))
print(end - start)
PY
)
echo "blood export and event writer (cabi.blood): $GLUE_BLOOD lines" | tee -a "$OUT/glue.txt"
echo "rust C ABI wrapper and trap checks (blood_ffi.rs): $GLUE_FFI lines" | tee -a "$OUT/glue.txt"
echo "rust stream reader and TreeSink replay: $GLUE_REPLAY lines" | tee -a "$OUT/glue.txt"
echo "total glue: $((GLUE_BLOOD + GLUE_FFI + GLUE_REPLAY)) lines" | tee -a "$OUT/glue.txt"

# --- trap boundary ---
echo "== trap ==" | tee "$OUT/trap.txt"
"$BIN" trap 2>&1 | tee -a "$OUT/trap.txt"

# --- corpus: 200 WPT DOM pages ---
find "$ENGINE/tests/wpt/dom" -name '*.html' -type f 2>/dev/null | LC_ALL=C sort | head -200 > "$WORK/corpus.list"
echo "== DOM dump check on WPT pages ==" | tee "$OUT/check.txt"
echo "corpus files: $(wc -l < "$WORK/corpus.list" | tr -d ' ')" | tee -a "$OUT/check.txt"
"$BIN" check $(cat "$WORK/corpus.list") 2>&1 | tee -a "$OUT/check.txt"

# --- benchmark ---
echo "== bench (same workloads as the HTML experiment; zip-dom TreeSink) ==" | tee "$OUT/bench.txt"
"$BIN" benchall "$WORK/corpus.list" 2>&1 | tee -a "$OUT/bench.txt"

# --- source size note ---
echo "== source lines ==" | tee "$OUT/lines.txt"
echo "rust host total (main.rs + blood_ffi.rs + build.rs): $(cat "$HERE"/src/*.rs "$HERE"/build.rs | wc -l | tr -d ' ') lines (includes the workloads copied from rust-baseline)" | tee -a "$OUT/lines.txt"
echo "blood static library sources: $(cat "$HERE"/../blood/html/*.blood | wc -l | tr -d ' ') lines (parser + driver + tests + export)" | tee -a "$OUT/lines.txt"
