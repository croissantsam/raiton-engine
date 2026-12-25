# `content-security-policy/` conformance

[Back to the conformance index](README.md)

899 test files: 729 pass, 161 fail, 9 skip, 0 not run. Remaining: 170 (0.5 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

<details>
<summary>40 scopes (from the last area run)</summary>

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `content-security-policy/` | 1 | 0 | 0 | 1 |
| `content-security-policy/base-uri` | 6 | 6 | 0 | 0 |
| `content-security-policy/blob` | 6 | 6 | 0 | 0 |
| `content-security-policy/child-src` | 9 | 9 | 0 | 0 |
| `content-security-policy/connect-src` | 31 | 28 | 3 | 0 |
| `content-security-policy/default-src` | 4 | 3 | 1 | 0 |
| `content-security-policy/embedded-enforcement` | 22 | 19 | 3 | 0 |
| `content-security-policy/font-src` | 7 | 5 | 2 | 0 |
| `content-security-policy/form-action` | 13 | 13 | 0 | 0 |
| `content-security-policy/frame-ancestors` | 34 | 29 | 5 | 0 |
| `content-security-policy/frame-src` | 11 | 10 | 1 | 0 |
| `content-security-policy/gen` | 260 | 258 | 2 | 0 |
| `content-security-policy/generic` | 28 | 19 | 8 | 1 |
| `content-security-policy/img-src` | 22 | 10 | 6 | 6 |
| `content-security-policy/inheritance` | 27 | 3 | 24 | 0 |
| `content-security-policy/inside-worker` | 10 | 0 | 10 | 0 |
| `content-security-policy/media-src` | 10 | 2 | 8 | 0 |
| `content-security-policy/meta` | 5 | 5 | 0 | 0 |
| `content-security-policy/navigation` | 8 | 3 | 5 | 0 |
| `content-security-policy/nonce-hiding` | 8 | 7 | 1 | 0 |
| `content-security-policy/object-src` | 14 | 12 | 2 | 0 |
| `content-security-policy/parsing` | 3 | 1 | 2 | 0 |
| `content-security-policy/plugin-types` | 2 | 2 | 0 | 0 |
| `content-security-policy/report-hash` | 1 | 0 | 1 | 0 |
| `content-security-policy/reporting` | 31 | 26 | 5 | 0 |
| `content-security-policy/reporting-api` | 16 | 13 | 3 | 0 |
| `content-security-policy/resource-hints` | 9 | 0 | 9 | 0 |
| `content-security-policy/sandbox` | 17 | 14 | 3 | 0 |
| `content-security-policy/script-src` | 93 | 72 | 21 | 0 |
| `content-security-policy/script-src-attr-elem` | 8 | 8 | 0 | 0 |
| `content-security-policy/securitypolicyviolation` | 42 | 38 | 4 | 0 |
| `content-security-policy/style-src` | 45 | 44 | 1 | 0 |
| `content-security-policy/style-src-attr-elem` | 7 | 7 | 0 | 0 |
| `content-security-policy/svg` | 8 | 5 | 0 | 3 |
| `content-security-policy/unsafe-eval` | 19 | 18 | 1 | 0 |
| `content-security-policy/unsafe-hashes` | 24 | 24 | 0 | 0 |
| `content-security-policy/wasm-unsafe-eval` | 1 | 1 | 0 | 0 |
| `content-security-policy/webrtc` | 5 | 0 | 5 | 0 |
| `content-security-policy/worker-src` | 31 | 8 | 23 | 0 |
| `content-security-policy/xslt` | 3 | 0 | 3 | 0 |
| **Total** | **901** | **728** | **162** | **11** |

</details>

## Commands

```sh
tests/tools/run-subdir.sh --list content-security-policy
tests/tools/run-subdir.sh content-security-policy/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.content-security-policy.expectations`.
