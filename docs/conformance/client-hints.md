# `client-hints/` conformance

[Back to the conformance index](README.md)

107 test files: 45 pass, 62 fail, 0 skip, 0 not run. Remaining: 62 (0.2 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `client-hints/` | 18 | 8 | 10 | 0 |
| `client-hints/accept-ch` | 9 | 2 | 7 | 0 |
| `client-hints/accept-ch-stickiness` | 36 | 26 | 10 | 0 |
| `client-hints/clear-site-data` | 16 | 8 | 8 | 0 |
| `client-hints/critical-ch` | 2 | 0 | 2 | 0 |
| `client-hints/inner-delegation` | 5 | 1 | 4 | 0 |
| `client-hints/permissions-policy` | 6 | 0 | 6 | 0 |
| `client-hints/sandbox` | 7 | 0 | 7 | 0 |
| `client-hints/service-workers` | 5 | 0 | 4 | 1 |
| `client-hints/viewport-size` | 4 | 0 | 4 | 0 |
| **Total** | **108** | **45** | **62** | **1** |

## Commands

```sh
tests/tools/run-subdir.sh --list client-hints
tests/tools/run-subdir.sh client-hints/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.client-hints.expectations`.
