# `fetch/` conformance

[Back to the conformance index](README.md)

278 test files: 101 pass, 166 fail, 11 skip, 0 not run. Remaining: 177 (0.6 % of all remaining).

Run of 2026-12-25 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

<details>
<summary>19 scopes (from the last area run)</summary>

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `fetch/api` | 52 | 31 | 12 | 9 |
| `fetch/compression-dictionary` | 32 | 3 | 28 | 1 |
| `fetch/connection-pool` | 1 | 0 | 1 | 0 |
| `fetch/content-length` | 1 | 1 | 0 | 0 |
| `fetch/corb` | 22 | 12 | 2 | 8 |
| `fetch/cross-origin-resource-policy` | 4 | 4 | 0 | 0 |
| `fetch/fetch-later` | 8 | 0 | 8 | 0 |
| `fetch/h1-parsing` | 1 | 0 | 1 | 0 |
| `fetch/http-cache` | 3 | 1 | 1 | 1 |
| `fetch/images` | 1 | 0 | 1 | 0 |
| `fetch/local-network-access` | 8 | 0 | 8 | 0 |
| `fetch/metadata` | 119 | 32 | 87 | 0 |
| `fetch/nosniff` | 5 | 5 | 0 | 0 |
| `fetch/orb` | 10 | 7 | 1 | 2 |
| `fetch/range` | 2 | 2 | 0 | 0 |
| `fetch/redirect-navigate` | 2 | 1 | 1 | 0 |
| `fetch/redirects` | 1 | 0 | 1 | 0 |
| `fetch/security` | 11 | 1 | 10 | 0 |
| `fetch/stale-while-revalidate` | 5 | 1 | 4 | 0 |
| **Total** | **288** | **101** | **166** | **21** |

</details>

## Commands

```sh
tests/tools/run-subdir.sh --list fetch
tests/tools/run-subdir.sh fetch/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.fetch.expectations`.
