`zip-wpt-url` reads `url/resources/*.json` and runs each case through the
`whatwg-url-parser` brick. One result is written per JSON file, so a file passes only
when all of its cases pass.

- `urltestdata.json` runs. A case marked `"failure": true` passes only when the
  parse returns an error.
- `setters_tests.json` runs through the brick's setters: a case parses `href`,
  applies its setter with `new_value` and compares the members of `expected`.
- `toascii.json` runs through the brick's `domain_to_ascii`: a case passes when
  the result matches its `output`, or when the output is `null` and the call
  fails.
- `percent-encoding.json` builds `?value#value` and compares the query with
  the value in its encoding, and the fragment with its UTF-8 value. A legacy
  encoding comes from `encoding_rs`, and a character that it cannot hold
  becomes a numeric character reference.
- Every `url/` case passes.

The brick carries its own copy of the cases, and the brick's repository runs
them with `cargo test`. Its numbers live in its
`AGENTS.md`.

The `.html` and `.xhtml` documents of `url/` test the URL parts of a link
through the page. `zip-wpt-harness` runs them with the other harness areas,
and `wpt.url-harness.expectations` records `failure.html`, which still fails
919 of its 1,387 checks, and the script tests of the directory.
