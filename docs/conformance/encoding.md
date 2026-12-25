# `encoding/` conformance

[Back to the conformance index](README.md)

116 test files: 3 pass, 109 fail, 4 skip, 0 not run. Remaining: 113 (0.4 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `encoding/` | 14 | 2 | 8 | 4 |
| `encoding/legacy-mb-japanese` | 67 | 0 | 51 | 16 |
| `encoding/legacy-mb-korean` | 37 | 0 | 26 | 11 |
| `encoding/legacy-mb-schinese` | 2 | 0 | 2 | 0 |
| `encoding/legacy-mb-tchinese` | 30 | 1 | 22 | 7 |
| `encoding/streams` | 2 | 0 | 0 | 2 |
| **Total** | **152** | **3** | **109** | **40** |

## Commands

```sh
tests/tools/run-subdir.sh --list encoding
tests/tools/run-subdir.sh encoding/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.encoding.expectations`.
