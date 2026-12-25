# `webmcp/` conformance

[Back to the conformance index](README.md)

85 test files: 1 pass, 84 fail, 0 skip, 0 not run. Remaining: 84 (0.3 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `webmcp/` | 2 | 0 | 2 | 0 |
| `webmcp/declarative` | 26 | 0 | 26 | 0 |
| `webmcp/imperative` | 62 | 1 | 56 | 5 |
| **Total** | **90** | **1** | **84** | **5** |

## Commands

```sh
tests/tools/run-subdir.sh --list webmcp
tests/tools/run-subdir.sh webmcp/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.webmcp.expectations`.
