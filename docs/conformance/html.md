# `html/` conformance

[Back to the conformance index](README.md)

8,949 test files: 3,949 pass, 3,038 fail, 1,962 skip, 0 not run. Remaining: 5,000 (15.7 % of all remaining).

Run of 2026-12-26 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

The html5lib parser cases (`html/syntax/parsing/resources/*.dat`) run through `zip-wpt-html-parser`, not the harness; they are outside the test-file score. See [parser.md](parser.md). The work plan to 100 % is [`html-plan.md`](../plan/html-plan.md).

## By subfolder

<details>
<summary>19 scopes (from the last area run)</summary>

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `html/browsers` | 889 | 158 | 446 | 285 |
| `html/canvas` | 3159 | 2126 | 402 | 631 |
| `html/capability-delegation` | 7 | 0 | 7 | 0 |
| `html/cross-origin-embedder-policy` | 52 | 4 | 46 | 2 |
| `html/cross-origin-opener-policy` | 118 | 6 | 112 | 0 |
| `html/document-isolation-policy` | 33 | 1 | 32 | 0 |
| `html/dom` | 376 | 143 | 93 | 140 |
| `html/editing` | 1015 | 54 | 136 | 825 |
| `html/infrastructure` | 51 | 8 | 40 | 3 |
| `html/interaction` | 216 | 53 | 153 | 10 |
| `html/links` | 16 | 6 | 0 | 10 |
| `html/meta` | 1 | 1 | 0 | 0 |
| `html/obsolete` | 27 | 14 | 1 | 12 |
| `html/rendering` | 553 | 46 | 114 | 393 |
| `html/semantics` | 3165 | 908 | 1381 | 876 |
| `html/syntax` | 280 | 58 | 177 | 45 |
| `html/the-xhtml-syntax` | 16 | 13 | 0 | 3 |
| `html/user-activation` | 55 | 3 | 52 | 0 |
| `html/webappapis` | 311 | 98 | 185 | 28 |
| **Total** | **10340** | **3700** | **3377** | **3263** |

</details>

## Commands

```sh
tests/tools/run-subdir.sh --list html
tests/tools/run-subdir.sh html/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.html.expectations`.
