# `workers/` conformance

[Back to the conformance index](README.md)

232 test files: 224 pass, 8 fail, 0 skip, 0 not run. Remaining: 8 (0.0 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `workers/` | 96 | 89 | 6 | 1 |
| `workers/baseurl` | 7 | 7 | 0 | 0 |
| `workers/constructors` | 32 | 32 | 0 | 0 |
| `workers/examples` | 1 | 1 | 0 | 0 |
| `workers/interfaces` | 53 | 53 | 0 | 0 |
| `workers/modules` | 17 | 17 | 0 | 0 |
| `workers/multi-globals` | 3 | 1 | 0 | 2 |
| `workers/non-automated` | 4 | 0 | 0 | 4 |
| `workers/semantics` | 30 | 24 | 2 | 4 |
| **Total** | **243** | **224** | **8** | **11** |

## Commands

```sh
tests/tools/run-subdir.sh --list workers
tests/tools/run-subdir.sh workers/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.workers.expectations`.
