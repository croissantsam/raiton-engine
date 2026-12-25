# `custom-elements/` conformance

[Back to the conformance index](README.md)

212 test files: 48 pass, 160 fail, 4 skip, 0 not run. Remaining: 164 (0.5 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `custom-elements/` | 61 | 6 | 45 | 10 |
| `custom-elements/form-associated` | 31 | 0 | 28 | 3 |
| `custom-elements/htmlconstructor` | 2 | 0 | 2 | 0 |
| `custom-elements/parser` | 18 | 2 | 16 | 0 |
| `custom-elements/reactions` | 57 | 35 | 22 | 0 |
| `custom-elements/registries` | 40 | 5 | 34 | 1 |
| `custom-elements/state` | 6 | 0 | 6 | 0 |
| `custom-elements/upgrading` | 7 | 0 | 7 | 0 |
| **Total** | **222** | **48** | **160** | **14** |

## Commands

```sh
tests/tools/run-subdir.sh --list custom-elements
tests/tools/run-subdir.sh custom-elements/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.custom-elements.expectations`.
