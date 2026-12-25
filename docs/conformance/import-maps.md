# `import-maps/` conformance

[Back to the conformance index](README.md)

49 test files: 6 pass, 43 fail, 0 skip, 0 not run. Remaining: 43 (0.1 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `import-maps/` | 16 | 4 | 12 | 0 |
| `import-maps/acquiring` | 6 | 0 | 6 | 0 |
| `import-maps/csp` | 7 | 1 | 6 | 0 |
| `import-maps/data-driven` | 1 | 0 | 1 | 0 |
| `import-maps/multiple-import-maps` | 10 | 1 | 9 | 0 |
| `import-maps/not-overridden` | 9 | 0 | 9 | 0 |
| **Total** | **49** | **6** | **43** | **0** |

## Commands

```sh
tests/tools/run-subdir.sh --list import-maps
tests/tools/run-subdir.sh import-maps/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.import-maps.expectations`.
