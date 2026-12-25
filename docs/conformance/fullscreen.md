# `fullscreen/` conformance

[Back to the conformance index](README.md)

92 test files: 4 pass, 82 fail, 6 skip, 0 not run. Remaining: 88 (0.3 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `fullscreen/api` | 66 | 2 | 64 | 0 |
| `fullscreen/crashtests` | 6 | 0 | 0 | 6 |
| `fullscreen/model` | 12 | 0 | 12 | 0 |
| `fullscreen/rendering` | 14 | 0 | 8 | 6 |
| **Total** | **98** | **2** | **84** | **12** |

## Commands

```sh
tests/tools/run-subdir.sh --list fullscreen
tests/tools/run-subdir.sh fullscreen/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.fullscreen.expectations`.
