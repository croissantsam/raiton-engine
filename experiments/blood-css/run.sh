#!/bin/sh
# Build and measure the Blood CSS parser prototype against the Rust baseline.
# Usage: ./run.sh [outdir]
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/results}
mkdir -p "$OUT"
WORK=$(mktemp -d /tmp/blood-css-run.XXXXXX)
trap 'rm -rf "$WORK"' EXIT

export PATH="$HOME/.blood/bin:$PATH"
ENGINE=$(cd "$HERE/../.." && pwd)

# Corpus: the first 200 non-empty <style> blocks in sorted WPT HTML files.
mkdir -p "$WORK/corpus"
python3 - "$ENGINE" "$WORK" <<'PY'
import pathlib, re, sys
engine, work = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
files = sorted((engine / "tests/wpt").rglob("*.html"))
pattern = re.compile(r"<style[^>]*>(.*?)</style>", re.S | re.I)
lines = []
for path in files:
    if len(lines) >= 200:
        break
    try:
        text = path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        continue
    for block in pattern.findall(text):
        if len(lines) >= 200:
            break
        if not block.strip():
            continue
        target = work / "corpus" / f"{len(lines):04d}.css"
        target.write_text(block, encoding="utf-8")
        lines.append(str(target))
(work / "corpus.list").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"corpus files: {len(lines)}")
PY
echo "corpus files: $(wc -l < "$WORK/corpus.list" | tr -d ' ')" | tee "$OUT/corpus.txt"

now() { python3 -c 'import time; print(time.time())'; }
elapsed() { python3 -c "print(f'{$2 - $1:.2f}')"; }

# --- compile time and binary size ---
echo "== compile time ==" | tee "$OUT/build.txt"
T0=$(now)
(cd "$HERE/rust-baseline" && CARGO_TARGET_DIR="$WORK/rust-target" cargo build --release -q)
T1=$(now)
RUST_BIN="$WORK/rust-target/release/rust-css-baseline"
echo "rust-baseline (fresh release build, zip-css + driver): $(elapsed "$T0" "$T1") s" | tee -a "$OUT/build.txt"

T0=$(now)
(cd "$HERE/blood" && blood build css.main -o "$WORK/blood-css" > /dev/null)
T1=$(now)
BLOOD_BIN="$WORK/blood-css"
echo "blood-css (blood build, cache state as on this machine): $(elapsed "$T0" "$T1") s" | tee -a "$OUT/build.txt"

echo "== binary size ==" | tee "$OUT/size.txt"
echo "rust-baseline: $(stat -f%z "$RUST_BIN" 2>/dev/null || stat -c%s "$RUST_BIN") bytes" | tee -a "$OUT/size.txt"
echo "blood-css:     $(stat -f%z "$BLOOD_BIN" 2>/dev/null || stat -c%s "$BLOOD_BIN") bytes" | tee -a "$OUT/size.txt"
cp "$RUST_BIN" "$WORK/rust-strip"; cp "$BLOOD_BIN" "$WORK/blood-strip"
strip -x "$WORK/rust-strip" 2>/dev/null || true; strip -x "$WORK/blood-strip" 2>/dev/null || true
echo "rust-baseline stripped: $(stat -f%z "$WORK/rust-strip" 2>/dev/null || stat -c%s "$WORK/rust-strip") bytes" | tee -a "$OUT/size.txt"
echo "blood-css stripped:     $(stat -f%z "$WORK/blood-strip" 2>/dev/null || stat -c%s "$WORK/blood-strip") bytes" | tee -a "$OUT/size.txt"

# --- source size ---
echo "== source lines ==" | tee "$OUT/lines.txt"
echo "blood parser (token+tokenizer+parser, no driver/tests): $(cat "$HERE"/blood/css/token.blood "$HERE"/blood/css/tokenizer.blood "$HERE"/blood/css/parser.blood | wc -l | tr -d ' ') lines" | tee -a "$OUT/lines.txt"
echo "blood total (driver and tests included): $(cat "$HERE"/blood/css/*.blood | wc -l | tr -d ' ') lines" | tee -a "$OUT/lines.txt"
echo "rust baseline driver: $(wc -l < "$HERE/rust-baseline/src/main.rs" | tr -d ' ') lines (zip-css parser modules: $(cat "$ENGINE"/zip-css/src/token.rs "$ENGINE"/zip-css/src/tokenizer/*.rs "$ENGINE"/zip-css/src/parser/*.rs | wc -l | tr -d ' ') lines)" | tee -a "$OUT/lines.txt"

# --- dump comparison ---
echo "== dump comparison ==" | tee "$OUT/dump.txt"
for sample in "$HERE"/samples/*.css; do
    name=$(basename "$sample")
    for mode in tokens sheet declarations dump; do
        "$BLOOD_BIN" "$mode" "$sample" > "$WORK/blood.dump"
        "$RUST_BIN" "$mode" "$sample" > "$WORK/rust.dump"
        if diff -q "$WORK/blood.dump" "$WORK/rust.dump" > /dev/null; then
            echo "$name $mode: identical" | tee -a "$OUT/dump.txt"
        else
            echo "$name $mode: DIFFERENT" | tee -a "$OUT/dump.txt"
            diff -u "$WORK/rust.dump" "$WORK/blood.dump" | head -20 | tee -a "$OUT/dump.txt"
        fi
    done
done

# --- corpus parity: every extracted WPT style block, both dumps ---
echo "== corpus sheet dump parity ==" | tee "$OUT/corpus-parity.txt"
same=0; diff_count=0
while IFS= read -r file; do
    [ -z "$file" ] && continue
    "$BLOOD_BIN" sheet "$file" > "$WORK/b.txt"
    "$RUST_BIN" sheet "$file" > "$WORK/r.txt"
    if cmp -s "$WORK/b.txt" "$WORK/r.txt"; then same=$((same + 1)); else diff_count=$((diff_count + 1)); fi
done < "$WORK/corpus.list"
echo "sheet dumps identical: $same, different: $diff_count" | tee -a "$OUT/corpus-parity.txt"

echo "== corpus tokens dump parity (first 200 files) ==" | tee -a "$OUT/corpus-parity.txt"
same=0; diff_count=0; checked=0
while IFS= read -r file; do
    [ -z "$file" ] && continue
    [ "$checked" -ge 200 ] && break
    checked=$((checked + 1))
    "$BLOOD_BIN" tokens "$file" > "$WORK/b.txt"
    "$RUST_BIN" tokens "$file" > "$WORK/r.txt"
    if cmp -s "$WORK/b.txt" "$WORK/r.txt"; then same=$((same + 1)); else diff_count=$((diff_count + 1)); fi
done < "$WORK/corpus.list"
echo "token dumps identical: $same, different: $diff_count" | tee -a "$OUT/corpus-parity.txt"

# --- fuzzing ---
echo "== fuzz (same generated inputs, compare sheet dump hashes) ==" | tee "$OUT/fuzz.txt"
for seed in 1 2 3; do
    r=$( "$RUST_BIN" fuzz "$seed" 2000 )
    b=$( "$BLOOD_BIN" fuzz "$seed" 2000 )
    if [ "$r" = "$b" ]; then
        echo "seed $seed: MATCH $b" | tee -a "$OUT/fuzz.txt"
    else
        echo "seed $seed: DIVERGENCE rust=[$r] blood=[$b]" | tee -a "$OUT/fuzz.txt"
    fi
done

# --- speed ---
echo "== speed (MB/s of input, 2 s best pass) ==" | tee "$OUT/speed.txt"
for w in sheet selectors declarations corpus; do
    "$RUST_BIN" speed "$w" "$WORK/corpus.list" | sed 's/^/rust  /' | tee -a "$OUT/speed.txt"
    "$BLOOD_BIN" speed "$w" "$WORK/corpus.list" | sed 's/^/blood /' | tee -a "$OUT/speed.txt"
done

# --- latency ---
echo "== latency (mean and P99 per input parse) ==" | tee "$OUT/latency.txt"
for w in sheet selectors declarations corpus; do
    "$RUST_BIN" latency "$w" "$WORK/corpus.list" | sed 's/^/rust  /' | tee -a "$OUT/latency.txt"
    "$BLOOD_BIN" latency "$w" "$WORK/corpus.list" | sed 's/^/blood /' | tee -a "$OUT/latency.txt"
done

# --- stats: latency + allocations + heap delta ---
echo "== stats (mean, P99, allocations, heap delta) ==" | tee "$OUT/stats.txt"
for w in sheet selectors declarations corpus; do
    "$RUST_BIN" stats "$w" "$WORK/corpus.list" | sed 's/^/rust  /' | tee -a "$OUT/stats.txt"
    "$BLOOD_BIN" stats "$w" "$WORK/corpus.list" | sed 's/^/blood /' | tee -a "$OUT/stats.txt"
done

# --- memory (peak RSS, parsed result kept alive) ---
echo "== memory (peak RSS via /usr/bin/time -l, parse once and keep result) ==" | tee "$OUT/mem.txt"
for w in sheet selectors declarations corpus; do
    for pair in "rust:$RUST_BIN" "blood:$BLOOD_BIN"; do
        label=${pair%%:*}
        bin=${pair#*:}
        /usr/bin/time -l "$bin" mem "$w" "$WORK/corpus.list" > "$WORK/out.txt" 2> "$WORK/time.txt"
        rss=$(awk '/maximum resident set size/ {print $1}' "$WORK/time.txt")
        stats=$(cat "$WORK/out.txt")
        echo "$label $w: peak_rss_kib=$((rss / 1024)) | $stats" | tee -a "$OUT/mem.txt"
    done
done
