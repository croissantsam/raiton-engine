# `websockets/` conformance

[Back to the conformance index](README.md)

127 test files: 37 pass, 90 fail, 0 skip, 0 not run. Remaining: 90 (0.3 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `websockets/` | 3 | 0 | 3 | 0 |
| `websockets/binary` | 4 | 0 | 4 | 0 |
| `websockets/closing-handshake` | 3 | 0 | 3 | 0 |
| `websockets/constructor` | 19 | 5 | 14 | 0 |
| `websockets/cookies` | 9 | 0 | 9 | 0 |
| `websockets/interfaces` | 73 | 30 | 43 | 0 |
| `websockets/keeping-connection-open` | 1 | 0 | 1 | 0 |
| `websockets/multi-globals` | 4 | 0 | 2 | 2 |
| `websockets/opening-handshake` | 6 | 1 | 5 | 0 |
| `websockets/security` | 2 | 1 | 1 | 0 |
| `websockets/unload-a-document` | 10 | 0 | 5 | 5 |
| **Total** | **134** | **37** | **90** | **7** |

## Commands

```sh
tests/tools/run-subdir.sh --list websockets
tests/tools/run-subdir.sh websockets/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.websockets.expectations`.
