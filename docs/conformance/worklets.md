# `worklets/` conformance

[Back to the conformance index](README.md)

20 test files: 16 pass, 4 fail, 0 skip, 0 not run. Remaining: 4 (0.0 % of all remaining).

Run of 2026-12-25 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `worklets/` | 21 | 16 | 5 | 0 |
| **Total** | **21** | **16** | **5** | **0** |

The 12 import, credentials, CSP and referrer files of the four worklet types
pass whole. The 4 service-worker interception files fail 2 of 3 tests each
because the engine has no service-worker fetch interception yet. The
`idlharness` file fails because upstream WPT has no `/interfaces/worklets.idl`.

## Commands

```sh
tests/tools/run-subdir.sh --list worklets
tests/tools/run-subdir.sh worklets/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.worklets.expectations`.
