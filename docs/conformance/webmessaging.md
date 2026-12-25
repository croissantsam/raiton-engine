# `webmessaging/` conformance

[Back to the conformance index](README.md)

106 test files: 42 pass, 64 fail, 0 skip, 0 not run. Remaining: 64 (0.2 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `webmessaging/` | 30 | 11 | 19 | 0 |
| `webmessaging/broadcastchannel` | 10 | 3 | 7 | 0 |
| `webmessaging/message-channels` | 2 | 0 | 2 | 0 |
| `webmessaging/multi-globals` | 4 | 2 | 2 | 0 |
| `webmessaging/with-options` | 9 | 5 | 4 | 0 |
| `webmessaging/with-ports` | 24 | 9 | 15 | 0 |
| `webmessaging/without-ports` | 29 | 12 | 15 | 2 |
| **Total** | **108** | **42** | **64** | **2** |

## Commands

```sh
tests/tools/run-subdir.sh --list webmessaging
tests/tools/run-subdir.sh webmessaging/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.webmessaging.expectations`.
