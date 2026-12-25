# `eventsource/` conformance

[Back to the conformance index](README.md)

16 test files: 8 pass, 8 fail, 0 skip, 0 not run. Remaining: 8 (0.0 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `eventsource/` | 2 | 0 | 2 | 0 |
| `eventsource/dedicated-worker` | 7 | 4 | 3 | 0 |
| `eventsource/shared-worker` | 7 | 4 | 3 | 0 |
| **Total** | **16** | **8** | **8** | **0** |

## Commands

```sh
tests/tools/run-subdir.sh --list eventsource
tests/tools/run-subdir.sh eventsource/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.eventsource.expectations`.
