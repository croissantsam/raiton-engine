# `close-watcher/` conformance

[Back to the conformance index](README.md)

53 test files: 3 pass, 50 fail, 0 skip, 0 not run. Remaining: 50 (0.2 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `close-watcher/` | 5 | 0 | 5 | 0 |
| `close-watcher/esc-key` | 5 | 0 | 5 | 0 |
| `close-watcher/iframes` | 6 | 0 | 6 | 0 |
| `close-watcher/user-activation` | 37 | 3 | 34 | 0 |
| **Total** | **53** | **3** | **50** | **0** |

## Commands

```sh
tests/tools/run-subdir.sh --list close-watcher
tests/tools/run-subdir.sh close-watcher/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.close-watcher.expectations`.
