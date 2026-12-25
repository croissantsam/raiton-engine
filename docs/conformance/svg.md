# `svg/` conformance

[Back to the conformance index](README.md)

1,587 test files: 1,365 pass, 74 fail, 148 skip, 0 not run. Remaining: 222 (0.7 % of all remaining).

Run of 2026-12-24 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

<details>
<summary>26 scopes (from the last area run)</summary>

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Testharness (pass / fail / skip) | Reftests (pass / fail / skip) |
|---|---:|---:|
| `svg/` | 2 / 0 / 0 | — |
| `svg/animations` | 308 / 0 / 31 | 16 / 0 / 5 |
| `svg/as-image` | 0 / 0 / 8 | 0 / 1 / 3 |
| `svg/coordinate-systems` | 12 / 0 / 31 | 19 / 6 / 6 |
| `svg/crashtests` | 0 / 0 / 26 | — |
| `svg/embedded` | 4 / 0 / 34 | 15 / 8 / 10 |
| `svg/extensibility` | 8 / 0 / 19 | 10 / 6 / 3 |
| `svg/fonts` | 3 / 0 / 1 | 1 / 0 / 0 |
| `svg/geometry` | 61 / 0 / 25 | 21 / 0 / 4 |
| `svg/import` | 0 / 0 / 513 | — |
| `svg/interact` | 44 / 0 / 2 | 0 / 0 / 1 |
| `svg/layout` | 0 / 0 / 13 | 7 / 2 / 4 |
| `svg/linking` | 26 / 0 / 73 | 62 / 5 / 5 |
| `svg/painting` | 71 / 0 / 154 | 117 / 20 / 14 |
| `svg/path` | 50 / 0 / 25 | 23 / 1 / 0 |
| `svg/print` | 0 / 0 / 1 | 1 / 0 / 0 |
| `svg/pservers` | 12 / 0 / 42 | 32 / 6 / 4 |
| `svg/render` | 3 / 0 / 30 | 25 / 3 / 2 |
| `svg/scripted` | 10 / 0 / 1 | 1 / 0 / 0 |
| `svg/shapes` | 7 / 0 / 29 | 23 / 0 / 6 |
| `svg/struct` | 36 / 0 / 58 | 50 / 4 / 2 |
| `svg/styling` | 20 / 0 / 102 | 66 / 11 / 22 |
| `svg/svg-in-svg` | 1 / 0 / 0 | — |
| `svg/text` | 58 / 0 / 99 | 34 / 1 / 54 |
| `svg/top-level-document` | 0 / 0 / 1 | 0 / 0 / 1 |
| `svg/types` | 106 / 0 / 2 | — |
| **Total** | **842 / 0 / 1320** | **523 / 74 / 146** |

</details>

## Commands

```sh
tests/tools/run-subdir.sh --list svg
tests/tools/run-subdir.sh svg/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.svg-reftest.expectations`, `tests/zip-expectations/wpt.svg.expectations`.
