# `selection/` conformance

[Back to the conformance index](README.md)

157 test files: 33 pass, 104 fail, 20 skip, 0 not run. Remaining: 124 (0.4 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `selection/` | 101 | 25 | 66 | 10 |
| `selection/anonymous` | 3 | 2 | 1 | 0 |
| `selection/bidi` | 8 | 0 | 8 | 0 |
| `selection/caret` | 8 | 1 | 3 | 4 |
| `selection/contenteditable` | 10 | 2 | 8 | 0 |
| `selection/crashtests` | 37 | 0 | 0 | 37 |
| `selection/shadow-dom` | 23 | 2 | 12 | 9 |
| `selection/textcontrols` | 7 | 1 | 6 | 0 |
| **Total** | **197** | **33** | **104** | **60** |

## Commands

```sh
tests/tools/run-subdir.sh --list selection
tests/tools/run-subdir.sh selection/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.selection.expectations`.
