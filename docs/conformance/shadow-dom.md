# `shadow-dom/` conformance

[Back to the conformance index](README.md)

396 test files: 168 pass, 200 fail, 28 skip, 0 not run. Remaining: 228 (0.7 % of all remaining).

Run of 2026-12-25 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `shadow-dom/` | 110 | 52 | 21 | 37 |
| `shadow-dom/crashtests` | 27 | 0 | 0 | 27 |
| `shadow-dom/declarative` | 58 | 15 | 42 | 1 |
| `shadow-dom/focus` | 41 | 28 | 10 | 3 |
| `shadow-dom/focus-navigation` | 126 | 31 | 95 | 0 |
| `shadow-dom/leaktests` | 4 | 1 | 3 | 0 |
| `shadow-dom/reference-target` | 16 | 0 | 16 | 0 |
| `shadow-dom/untriaged` | 59 | 40 | 14 | 5 |
| **Total** | **441** | **167** | **201** | **73** |

## Commands

```sh
tests/tools/run-subdir.sh --list shadow-dom
tests/tools/run-subdir.sh shadow-dom/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.shadow-dom.expectations`.
