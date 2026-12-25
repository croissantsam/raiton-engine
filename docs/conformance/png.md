# `png/` conformance

[Back to the conformance index](README.md)

65 test files: 65 pass, 0 fail, 0 skip, 0 not run. Remaining: 0 (0.0 % of all remaining).

Run of 2026-12-23 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Testharness (pass / fail / skip) | Reftests (pass / fail / skip) |
|---|---:|---:|
| `png/` | 3 / 0 / 1 | 1 / 0 / 0 |
| `png/apng` | 0 / 0 / 37 | 29 / 0 / 0 |
| `png/errors` | 1 / 0 / 2 | 2 / 0 / 0 |
| `png/progressive` | 0 / 0 / 29 | 29 / 0 / 0 |
| **Total** | **4 / 0 / 69** | **61 / 0 / 0** |

## Commands

```sh
tests/tools/run-subdir.sh --list png
tests/tools/run-subdir.sh png/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.png-reftest.expectations`, `tests/zip-expectations/wpt.png.expectations`.
