# `web-animations/` conformance

[Back to the conformance index](README.md)

162 test files: 26 pass, 118 fail, 18 skip, 0 not run. Remaining: 136 (0.4 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `web-animations/animation-model` | 35 | 3 | 24 | 8 |
| `web-animations/animation-trigger` | 4 | 0 | 4 | 0 |
| `web-animations/crashtests` | 42 | 0 | 0 | 42 |
| `web-animations/interfaces` | 47 | 8 | 37 | 2 |
| `web-animations/responsive` | 46 | 1 | 39 | 6 |
| `web-animations/timing-model` | 34 | 14 | 14 | 6 |
| **Total** | **208** | **26** | **118** | **64** |

## Commands

```sh
tests/tools/run-subdir.sh --list web-animations
tests/tools/run-subdir.sh web-animations/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.web-animations.expectations`.
