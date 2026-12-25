#!/bin/sh
# Build and measure the Blood HTML parser prototype against the Rust baseline.
# Usage: ./run.sh [outdir]
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/results}
mkdir -p "$OUT"
WORK=$(mktemp -d /tmp/blood-html-run.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

export PATH="$HOME/.blood/bin:$PATH"
ENGINE=$(cd "$HERE/../.." && pwd)

# Corpus list for the 200-file workload, same selection rule as bench/.
find "$ENGINE/tests/wpt/dom" -name '*.html' -type f 2>/dev/null | LC_ALL=C sort | head -200 > "$WORK/corpus.list"
echo "corpus files: $(wc -l < "$WORK/corpus.list" | tr -d ' ')" | tee "$OUT/corpus.txt"

now() { python3 -c 'import time; print(time.time())'; }
elapsed() { python3 -c "print(f'{$2 - $1:.2f}')"; }

# --- compile time and binary size ---
echo "== compile time ==" | tee "$OUT/build.txt"
T0=$(now)
(cd "$HERE/rust-baseline" && CARGO_TARGET_DIR="$WORK/rust-target" cargo build --release -q)
T1=$(now)
RUST_BIN="$WORK/rust-target/release/rust-html-baseline"
echo "rust-baseline (fresh release build, html5lib-parser + driver): $(elapsed "$T0" "$T1") s" | tee -a "$OUT/build.txt"

T0=$(now)
(cd "$HERE/blood" && blood build html.main -o "$WORK/blood-html" > /dev/null)
T1=$(now)
BLOOD_BIN="$WORK/blood-html"
echo "blood-html (blood build, cache state as on this machine): $(elapsed "$T0" "$T1") s" | tee -a "$OUT/build.txt"

echo "== binary size ==" | tee "$OUT/size.txt"
echo "rust-baseline: $(stat -f%z "$RUST_BIN" 2>/dev/null || stat -c%s "$RUST_BIN") bytes" | tee -a "$OUT/size.txt"
echo "blood-html:    $(stat -f%z "$BLOOD_BIN" 2>/dev/null || stat -c%s "$BLOOD_BIN") bytes" | tee -a "$OUT/size.txt"

# --- source size (development cost proxy) ---
echo "== source lines ==" | tee "$OUT/lines.txt"
echo "blood parser + driver: $(cat "$HERE"/blood/html/*.blood | wc -l | tr -d ' ') lines" | tee -a "$OUT/lines.txt"
echo "rust baseline (driver + sink + workloads): $(wc -l < "$HERE/rust-baseline/src/main.rs" | tr -d ' ') lines (html5lib-parser brick itself: $(find "$ENGINE/third-party/html5lib-parser/src" -name '*.rs' | xargs cat | wc -l | tr -d ' ') lines)" | tee -a "$OUT/lines.txt"

# --- dump comparison ---
echo "== dump comparison ==" | tee "$OUT/dump.txt"
for sample in "$HERE"/samples/*.html; do
    name=$(basename "$sample")
    "$BLOOD_BIN" dump "$sample" > "$WORK/blood.dump"
    "$RUST_BIN" dump "$sample" > "$WORK/rust.dump"
    if diff -q "$WORK/blood.dump" "$WORK/rust.dump" > /dev/null; then
        echo "$name: identical element tree" | tee -a "$OUT/dump.txt"
    else
        echo "$name: DIFFERENT" | tee -a "$OUT/dump.txt"
        diff -u "$WORK/rust.dump" "$WORK/blood.dump" | head -20 | tee -a "$OUT/dump.txt"
    fi
done

# --- speed ---
echo "== speed (MB/s of input, 2 s best pass) ==" | tee "$OUT/speed.txt"
for w in article adoption table nested corpus; do
    "$RUST_BIN" speed "$w" "$WORK/corpus.list" | sed 's/^/rust  /' | tee -a "$OUT/speed.txt"
    "$BLOOD_BIN" speed "$w" "$WORK/corpus.list" | sed 's/^/blood /' | tee -a "$OUT/speed.txt"
done

# --- memory (peak RSS from the OS, tree kept alive) ---
echo "== memory (peak RSS via /usr/bin/time -l, parse once and keep tree) ==" | tee "$OUT/mem.txt"
for w in article adoption table nested corpus; do
    for pair in "rust:$RUST_BIN" "blood:$BLOOD_BIN"; do
        label=${pair%%:*}
        bin=${pair#*:}
        /usr/bin/time -l "$bin" mem "$w" "$WORK/corpus.list" > "$WORK/out.txt" 2> "$WORK/time.txt"
        rss=$(awk '/maximum resident set size/ {print $1}' "$WORK/time.txt")
        stats=$(cat "$WORK/out.txt")
        echo "$label $w: peak_rss_kib=$((rss / 1024)) | $stats" | tee -a "$OUT/mem.txt"
    done
done
