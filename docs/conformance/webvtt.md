# `webvtt/` conformance

[Back to the conformance index](README.md)

328 test files: 241 pass, 32 fail, 55 skip, 0 not run. Remaining: 87 (0.3 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Testharness (pass / fail / skip) | Reftests (pass / fail / skip) |
|---|---:|---:|
| `webvtt/api` | 25 / 0 / 0 | — |
| `webvtt/parsing` | 49 / 0 / 0 | — |
| `webvtt/rendering` | 0 / 0 / 258 | 167 / 32 / 55 |
| **Total** | **74 / 0 / 258** | **167 / 32 / 55** |

## Commands

```sh
tests/tools/run-subdir.sh --list webvtt
tests/tools/run-subdir.sh webvtt/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.webvtt-reftest.expectations`, `tests/zip-expectations/wpt.webvtt.expectations`.
