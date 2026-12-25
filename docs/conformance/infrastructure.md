# `infrastructure/` conformance

[Back to the conformance index](README.md)

150 test files: 13 pass, 81 fail, 56 skip, 0 not run. Remaining: 137 (0.4 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

<details>
<summary>12 scopes (from the last area run)</summary>

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `infrastructure/` | 1 | 0 | 0 | 1 |
| `infrastructure/assumptions` | 10 | 1 | 3 | 6 |
| `infrastructure/channels` | 6 | 0 | 3 | 3 |
| `infrastructure/crash-tests` | 2 | 0 | 0 | 2 |
| `infrastructure/crashtests` | 2 | 0 | 0 | 2 |
| `infrastructure/expected-fail` | 10 | 2 | 8 | 0 |
| `infrastructure/reftest` | 48 | 0 | 0 | 48 |
| `infrastructure/server` | 4 | 0 | 4 | 0 |
| `infrastructure/testdriver` | 76 | 9 | 59 | 8 |
| `infrastructure/testharness` | 2 | 1 | 1 | 0 |
| `infrastructure/window` | 2 | 0 | 2 | 0 |
| `infrastructure/wpt-metadata` | 7 | 0 | 1 | 6 |
| **Total** | **170** | **13** | **81** | **76** |

</details>

## Commands

```sh
tests/tools/run-subdir.sh --list infrastructure
tests/tools/run-subdir.sh infrastructure/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.infrastructure.expectations`.
