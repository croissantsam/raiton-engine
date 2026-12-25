# `wasm/` conformance

[Back to the conformance index](README.md)

323 test files: 223 pass, 100 fail, 0 skip, 0 not run. Remaining: 100 (0.3 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `wasm/core` | 260 | 218 | 42 | 0 |
| `wasm/jsapi` | 4 | 0 | 4 | 0 |
| `wasm/proposals` | 15 | 1 | 14 | 0 |
| `wasm/serialization` | 19 | 4 | 15 | 0 |
| `wasm/webapi` | 25 | 0 | 25 | 0 |
| **Total** | **323** | **223** | **100** | **0** |

## Commands

```sh
tests/tools/run-subdir.sh --list wasm
tests/tools/run-subdir.sh wasm/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.wasm.expectations`.
