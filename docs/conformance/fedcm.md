# `fedcm/` conformance

[Back to the conformance index](README.md)

82 test files: 1 pass, 81 fail, 0 skip, 0 not run. Remaining: 81 (0.3 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

<details>
<summary>14 scopes (from the last area run)</summary>

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `fedcm/` | 39 | 0 | 39 | 0 |
| `fedcm/alternative-identifiers` | 1 | 0 | 1 | 0 |
| `fedcm/fedcm-accounts-push` | 5 | 0 | 5 | 0 |
| `fedcm/fedcm-authz` | 8 | 1 | 7 | 0 |
| `fedcm/fedcm-button-and-other-account` | 8 | 0 | 8 | 0 |
| `fedcm/fedcm-delegation` | 1 | 0 | 1 | 0 |
| `fedcm/fedcm-error-attribute` | 1 | 0 | 1 | 0 |
| `fedcm/fedcm-flexible-token` | 3 | 0 | 3 | 0 |
| `fedcm/fedcm-login-status` | 5 | 0 | 5 | 0 |
| `fedcm/fedcm-multi-idp` | 6 | 0 | 6 | 0 |
| `fedcm/fedcm-navigation-interception` | 1 | 0 | 1 | 0 |
| `fedcm/fedcm-register` | 1 | 0 | 1 | 0 |
| `fedcm/fedcm-well-known-validation` | 1 | 0 | 1 | 0 |
| `fedcm/third-party-iframe` | 2 | 0 | 2 | 0 |
| **Total** | **82** | **1** | **81** | **0** |

</details>

## Commands

```sh
tests/tools/run-subdir.sh --list fedcm
tests/tools/run-subdir.sh fedcm/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.fedcm.expectations`.
