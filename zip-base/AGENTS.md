# zip-base

## Responsibility

Dependency-free value types shared by engine crates: identifiers, generational
arenas, string interning and finite units. No DOM, CSS, layout, I/O, engine
policy or platform code belongs here.

## Public API

- `NodeId`: non-zero DOM node identifier.
- `Arena<T>`, `ArenaId`: generational storage with stale-handle rejection.
- `Interner`, `InternedStr`: stable string identifiers, one stored copy.
- `CssPx`, `DevicePx`: always-finite f32 lengths.
- `ViewportSize`: u32 width and height; zero is allowed for hidden viewports.

## Invariants

- A slot generation increments on removal. Old handles never resolve to new
  values. A slot is retired instead of wrapping its generation.
- `Arena::len` equals the number of live values.
- Interned identifiers stay stable for the interner lifetime. The hasher is
  randomly keyed, and strings are compared when hash buckets collide; the hash
  is never trusted alone.
- `CssPx` and `DevicePx` never contain NaN or infinity.
- This crate forbids `unsafe`.

## Performance and memory

This crate sits under every engine allocation path. Keep arena slots compact,
avoid extra copies of interned strings and keep every internal structure
bounded. Measure a change to `Arena` or `Interner` before and after it; do not
optimize on assumption. Report the benchmark command and result with the change.

## Dependencies

None. Do not add engine crates or external dependencies without a measured
need.

## Tests

```sh
cargo test -p zip-base
cargo clippy -p zip-base --all-targets -- -D warnings
```

This crate has no test of its own. Keep it free of allocation patterns that are
not measured and justified (§16).

Run the smallest relevant suite case first, then the related regression
subset. Full WPT runs stay in CI or nightly. Track passed, failed, skipped and
timed-out tests separately; never count a skipped test as passed.
