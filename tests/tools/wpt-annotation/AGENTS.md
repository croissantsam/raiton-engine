# zip-wpt-annotation

## Responsibility

Opt-in diagnostic for the `annotation-protocol/` manual server page. It starts a
small local Web Annotation Protocol server, loads
`annotation-protocol/server/server-manual.html` in the harness realm through
`zip_wpt_harness::run_diagnostic_page`, fills the page's `#uri` and
`#annotation` fields with the local URLs, clicks Go and prints the report of
the page's 45 tests.

It is a diagnostic of Zip's XHR, CORS and response-header path, not a
conformance runner. It writes no results file and no expectation line, and it
never moves the score of the area: the WPT file stays a manual skip in the
record.

## Invariants

- The local server answers only on loopback, over HTTPS with the suite test
  certificate (`tools/certs/web-platform.test.pem`), so the page's SHOULD case
  for HTTPS passes and the engine client trusts it through the suite CA.
- The store is bounded to 256 annotations, the request head to 64 KiB and the
  body to 256 KiB. A full store answers `409`.
- The server answers the container, the two pages and the annotation paths with
  the CORS fields the page lists, `GET`/`HEAD`/`OPTIONS`/`POST`/`PUT`/`DELETE`
  and the minimal-container response. It is a fixed fixture: it does not
  validate annotation JSON-LD and does not serve the `files/annotations/`
  fixtures.
- The page is loaded read-only. The tool fills the form and clicks Go through a
  post-load script in the page realm; it never edits `tests/wpt`.
- The generic manual skip of `zip-wpt-harness` stays in place for every suite
  run. Only the explicit `run_diagnostic_page` call skips it, for this tool.
- A failed test here is a finding, not a pass: fix the engine only through the
  normal rule (a generic WPT case or a gap in `docs/conformance/gaps.md`), and
  never change the area expectation to make this tool green.

## Commands

```sh
cargo run -p zip-wpt-annotation
cargo run -p zip-wpt-annotation -- --suite tests/wpt --timeout 30
cargo clippy -p zip-wpt-annotation --all-targets --no-deps -- -D warnings
```

The default page is `annotation-protocol/server/server-manual.html`. The tool
prints the container and annotation URLs, then one line with the test counts and
one line per failed test. Exit code 0 means the page passed every test; 1 means
a failure or a run error; 2 means a bad argument.

The record of the area is
[`docs/conformance/annotation-protocol.md`](../../../docs/conformance/annotation-protocol.md).
