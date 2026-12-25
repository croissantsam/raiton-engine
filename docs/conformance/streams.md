# `streams/` conformance

[Back to the conformance index](README.md)

11 test files: 0 pass, 11 fail, 0 skip, 0 not run. Remaining: 11 (0.0 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `streams/` | 1 | 0 | 1 | 0 |
| `streams/piping` | 3 | 0 | 0 | 3 |
| `streams/readable-byte-streams` | 4 | 0 | 0 | 4 |
| `streams/readable-streams` | 5 | 0 | 1 | 4 |
| `streams/transferable` | 10 | 0 | 9 | 1 |
| **Total** | **23** | **0** | **11** | **12** |

## Commands

```sh
tests/tools/run-subdir.sh --list streams
tests/tools/run-subdir.sh streams/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.streams.expectations`.
