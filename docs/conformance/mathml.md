# `mathml/` conformance

[Back to the conformance index](README.md)

500 test files: 378 pass, 110 fail, 12 skip, 0 not run. Remaining: 122 (0.4 % of all remaining).

Run of 2026-12-25 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Testharness (pass / fail / skip) | Reftests (pass / fail / skip) |
|---|---:|---:|
| `mathml/crashtests` | 0 / 0 / 114 | — |
| `mathml/presentation-markup` | 102 / 16 / 189 | 118 / 43 / 27 |
| `mathml/relations` | 75 / 24 / 97 | 40 / 45 / 10 |
| **Total** | **177 / 40 / 400** | **158 / 88 / 37** |

## Commands

```sh
tests/tools/run-subdir.sh --list mathml
tests/tools/run-subdir.sh mathml/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.mathml-reftest.expectations`, `tests/zip-expectations/wpt.mathml.expectations`.
