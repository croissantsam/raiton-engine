# The html5lib parser cases

[Back to README.md](README.md)


`zip-wpt-html-parser` reads `html/syntax/parsing/resources/*.dat`. WPT itself
drives those files through a browser and `test.js`. Zip reads the same files,
parses each case with `html5lib-parser` and compares the tree dump.

The parser is the brick `third-party/html5lib-parser`, in a repository of its
own. Its own `cargo test` runs the same cases against the copy of the pin that
it carries. This runner is the host's copy: it reads the WPT checkout and
reports through `zip-conformance`. A parser gap is fixed in the brick, suite first,
and not in the runner.

- The dump follows the same harness: `#document` on the first line, one space of
  padding per level after the `|`, attributes on their own lines sorted by name,
  text in quotes, comments as `<!-- data -->`.
- A case marked `#script-on` runs its `script` elements through a small V8
  runtime in the runner, so `document.write` output and script-made DOM changes
  land in the tree as a browser puts them.
- Fragment parsing, the scripting flag and parse-time scripts exist, so no case
  is skipped and the expectation file has no entry.
- One result is written per `.dat` file, which is WPT's own granularity. A file
  passes only when all of its cases pass.

This part is complete and stays green.

