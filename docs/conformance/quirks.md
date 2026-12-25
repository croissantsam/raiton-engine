# `quirks/` conformance

[Back to the conformance index](README.md)

56 test files: 4 pass, 17 fail, 35 skip, 0 not run. Remaining: 52 (0.2 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `quirks/` | 45 | 3 | 9 | 33 |
| `quirks/crashtests` | 1 | 0 | 0 | 1 |
| `quirks/hashless-hex-color` | 3 | 0 | 3 | 0 |
| `quirks/historical` | 2 | 0 | 0 | 2 |
| `quirks/text-decoration-doesnt-propagate-into-tables` | 2 | 0 | 0 | 2 |
| `quirks/unitless-length` | 6 | 1 | 5 | 0 |
| **Total** | **59** | **4** | **17** | **38** |

## Commands

```sh
tests/tools/run-subdir.sh --list quirks
tests/tools/run-subdir.sh quirks/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.quirks.expectations`.
