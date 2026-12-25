# `payment-request/` conformance

[Back to the conformance index](README.md)

66 test files: 22 pass, 44 fail, 0 skip, 0 not run. Remaining: 44 (0.1 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `payment-request/` | 38 | 5 | 32 | 1 |
| `payment-request/PaymentAddress` | 1 | 1 | 0 | 0 |
| `payment-request/PaymentMethodChangeEvent` | 2 | 0 | 2 | 0 |
| `payment-request/PaymentRequestUpdateEvent` | 8 | 2 | 6 | 0 |
| `payment-request/PaymentValidationErrors` | 3 | 3 | 0 | 0 |
| `payment-request/payment-response` | 15 | 11 | 4 | 0 |
| **Total** | **67** | **22** | **44** | **1** |

## Commands

```sh
tests/tools/run-subdir.sh --list payment-request
tests/tools/run-subdir.sh payment-request/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.payment-request.expectations`.
