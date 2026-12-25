# `ai/` conformance

[Back to the conformance index](README.md)

6 test files: 0 pass, 6 fail, 0 skip, 0 not run. Remaining: 6 (0.0 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `ai/language-model` | 1 | 0 | 1 | 0 |
| `ai/language_detection` | 2 | 0 | 1 | 1 |
| `ai/rewriter` | 1 | 0 | 1 | 0 |
| `ai/semantic_embedder` | 1 | 0 | 1 | 0 |
| `ai/summarizer` | 1 | 0 | 1 | 0 |
| `ai/writer` | 1 | 0 | 1 | 0 |
| **Total** | **7** | **0** | **6** | **1** |

## Commands

```sh
tests/tools/run-subdir.sh --list ai
tests/tools/run-subdir.sh ai/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.ai.expectations`.
