# `editing/` conformance

[Back to the conformance index](README.md)

199 test files: 15 pass, 182 fail, 2 skip, 0 not run. Remaining: 184 (0.6 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `editing/` | 1 | 0 | 1 | 0 |
| `editing/crashtests` | 156 | 0 | 0 | 156 |
| `editing/edit-context` | 18 | 0 | 16 | 2 |
| `editing/manual` | 9 | 0 | 0 | 9 |
| `editing/other` | 104 | 12 | 92 | 0 |
| `editing/plaintext-only` | 14 | 1 | 12 | 1 |
| `editing/run` | 45 | 0 | 45 | 0 |
| `editing/whitespaces` | 18 | 2 | 16 | 0 |
| **Total** | **365** | **15** | **182** | **168** |

## Commands

```sh
tests/tools/run-subdir.sh --list editing
tests/tools/run-subdir.sh editing/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.editing.expectations`.
