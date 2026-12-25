# `paint-timing/` conformance

[Back to the conformance index](README.md)

55 test files: 2 pass, 53 fail, 0 skip, 0 not run. Remaining: 53 (0.2 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `paint-timing/` | 9 | 0 | 9 | 0 |
| `paint-timing/fcp-only` | 37 | 2 | 35 | 0 |
| `paint-timing/first-paint-only` | 5 | 0 | 5 | 0 |
| `paint-timing/with-lcp` | 2 | 0 | 2 | 0 |
| `paint-timing/with-paint-timing-mixin` | 2 | 0 | 2 | 0 |
| **Total** | **55** | **2** | **53** | **0** |

## Commands

```sh
tests/tools/run-subdir.sh --list paint-timing
tests/tools/run-subdir.sh paint-timing/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.paint-timing.expectations`.
