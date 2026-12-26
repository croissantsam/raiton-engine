# `speculation-rules/` conformance

[Back to the conformance index](README.md)

211 test files: 22 pass, 189 fail, 0 skip, 0 not run. Remaining: 189 (0.6 % of all remaining).

Run of 2026-12-26 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `speculation-rules/` | 6 | 5 | 1 | 0 |
| `speculation-rules/activation-header` | 2 | 0 | 2 | 0 |
| `speculation-rules/prefetch` | 55 | 16 | 39 | 0 |
| `speculation-rules/prerender` | 126 | 1 | 125 | 0 |
| `speculation-rules/prerender-until-script` | 2 | 0 | 2 | 0 |
| `speculation-rules/speculation-measurement` | 10 | 0 | 10 | 0 |
| `speculation-rules/speculation-tags` | 10 | 0 | 10 | 0 |
| **Total** | **211** | **22** | **189** | **0** |

## Commands

```sh
tests/tools/run-subdir.sh --list speculation-rules
tests/tools/run-subdir.sh speculation-rules/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.speculation-rules.expectations`.
