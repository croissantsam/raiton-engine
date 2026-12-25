# `uievents/` conformance

[Back to the conformance index](README.md)

73 test files: 16 pass, 57 fail, 0 skip, 0 not run. Remaining: 57 (0.2 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `uievents/` | 3 | 1 | 2 | 0 |
| `uievents/click` | 7 | 2 | 5 | 0 |
| `uievents/constructors` | 2 | 0 | 2 | 0 |
| `uievents/focusevents` | 1 | 0 | 1 | 0 |
| `uievents/interface` | 5 | 0 | 5 | 0 |
| `uievents/keyboard` | 8 | 1 | 5 | 2 |
| `uievents/legacy` | 1 | 0 | 1 | 0 |
| `uievents/legacy-domevents-tests` | 47 | 4 | 0 | 43 |
| `uievents/mouse` | 20 | 1 | 18 | 1 |
| `uievents/order-of-events` | 17 | 7 | 10 | 0 |
| `uievents/textInput` | 8 | 0 | 8 | 0 |
| **Total** | **119** | **16** | **57** | **46** |

## Commands

```sh
tests/tools/run-subdir.sh --list uievents
tests/tools/run-subdir.sh uievents/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.uievents.expectations`.
