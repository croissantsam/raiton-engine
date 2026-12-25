# `navigation-api/` conformance

[Back to the conformance index](README.md)

494 test files: 356 pass, 138 fail, 0 skip, 0 not run. Remaining: 138 (0.4 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

<details>
<summary>12 scopes (from the last area run)</summary>

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `navigation-api/currententrychange-event` | 23 | 21 | 2 | 0 |
| `navigation-api/focus-reset` | 8 | 0 | 8 | 0 |
| `navigation-api/navigate-event` | 164 | 100 | 60 | 4 |
| `navigation-api/navigation-activation` | 17 | 10 | 7 | 0 |
| `navigation-api/navigation-history-entry` | 41 | 27 | 14 | 0 |
| `navigation-api/navigation-methods` | 118 | 103 | 15 | 0 |
| `navigation-api/ordering-and-transition` | 40 | 16 | 24 | 0 |
| `navigation-api/per-entry-events` | 13 | 8 | 5 | 0 |
| `navigation-api/precommit-handler` | 22 | 21 | 1 | 0 |
| `navigation-api/scroll-behavior` | 33 | 33 | 0 | 0 |
| `navigation-api/state` | 9 | 8 | 1 | 0 |
| `navigation-api/updateCurrentEntry-method` | 10 | 9 | 1 | 0 |
| **Total** | **498** | **356** | **138** | **4** |

</details>

## Commands

```sh
tests/tools/run-subdir.sh --list navigation-api
tests/tools/run-subdir.sh navigation-api/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.navigation-api.expectations`.
