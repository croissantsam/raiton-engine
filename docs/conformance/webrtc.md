# `webrtc/` conformance

[Back to the conformance index](README.md)

225 test files: 64 pass, 161 fail, 0 skip, 0 not run. Remaining: 161 (0.5 % of all remaining).

Run of 2026-12-25 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `webrtc/` | 159 | 53 | 106 | 0 |
| `webrtc/legacy` | 5 | 0 | 5 | 0 |
| `webrtc/protocol` | 48 | 11 | 37 | 0 |
| `webrtc/simulcast` | 13 | 0 | 13 | 0 |
| **Total** | **225** | **64** | **161** | **0** |

## Commands

```sh
tests/tools/run-subdir.sh --list webrtc
tests/tools/run-subdir.sh webrtc/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.webrtc.expectations`.
