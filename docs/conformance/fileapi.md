# `FileAPI/` conformance

[Back to the conformance index](README.md)

40 test files: 4 pass, 35 fail, 1 skip, 0 not run. Remaining: 36 (0.1 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `FileAPI/` | 5 | 0 | 5 | 0 |
| `FileAPI/BlobURL` | 6 | 1 | 5 | 0 |
| `FileAPI/FileReader` | 5 | 0 | 5 | 0 |
| `FileAPI/blob` | 4 | 1 | 1 | 2 |
| `FileAPI/file` | 9 | 1 | 8 | 0 |
| `FileAPI/filelist-section` | 3 | 1 | 2 | 0 |
| `FileAPI/reading-data-section` | 3 | 0 | 3 | 0 |
| `FileAPI/url` | 8 | 0 | 6 | 2 |
| **Total** | **43** | **4** | **35** | **4** |

## Commands

```sh
tests/tools/run-subdir.sh --list FileAPI
tests/tools/run-subdir.sh FileAPI/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.fileapi.expectations`.
