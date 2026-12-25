# markup-validator

## Responsibility

Checks the conformance of one HTML document and reports diagnostics with the
message text that the WPT `conformance-checkers/` suite expects. It parses the
document with the `dom-tree` brick and owns its own diagnostics. It does no
I/O, no layout, no script and no engine work.

This crate is a brick of the project: one spec area, one suite, no engine
dependency. Its suite is `conformance-checkers/` of the Web Platform Tests at
pin `3d7a5a5`.

## Public API

- `check_html(source)`: checks one HTML document and returns a `Report`.
- `check_xhtml(source)`: checks one XHTML document parsed as XML and returns a
  `Report`.
- `Report`: the diagnostics, the number of elements and URL attributes
  inspected, and the identifiers of the rules that ran.
- `Diagnostic`: severity, rule identifier and message text.
- `Severity`: `Error`, `Warning`, `Info`.
- The rule identifiers `RULE_CHARACTERS`, `RULE_URL_ATTRIBUTES`, `RULE_MIME`,
  `RULE_DATETIME`, `RULE_TIME_DATETIME`, `RULE_SRCSET`, `RULE_SIZES`,
  `RULE_AUTOCOMPLETE`, `RULE_MEDIA_QUERY`, `RULE_REQUIRED_ATTRIBUTES`,
  `RULE_SCHEMA`, `RULE_SYNTAX`, `RULE_XML` and `RULE_HREF_A`.

Everything else is private to the crate.

## Suite and rules

The suite runner in the Zip workspace is `zip-wpt-validator`. It classifies
each file by its path (`novalid`, `haswarn`, `hasinfo`, otherwise valid),
compares the first diagnostic with the expected text in `messages.json`, and
reports a skip for every rule family that is not implemented here.

Implemented rule families:

- `characters`: forbidden code points, zero and forbidden numeric character
  references, and the Unicode normalization warning.
- `url.*`, `mime.*`, `datetime.*`, `srcset.*`, `sizes.*`,
  `autocomplete.*`, `media-query` and SVG path data: the URL attributes,
  microsyntaxes and path data with the message texts of `messages.json`.
- `schema`: the HTML, SVG and RDFa attributes, required attributes and
  children, content models (`dl`, `menu`, `picture`, `ruby`, `select`, `table`,
  ...), obsolete elements, ARIA roles and warnings, RDFa `prefix` and `role`
  values and language tags.
- `syntax`: the source-level HTML parse errors that the tree builder does not
  expose (stray end tags, self-closing syntax, implied `p` end tags, open
  elements at the end of file, input in table).
- `xml`: the XML parser and the XHTML entry point: XML parsing into a
  `dom-tree` document, default and prefixed namespaces, custom entities
  declared in the DOCTYPE internal subset, XHTML attributes, and
  the XHTML schema differences (`menu`, `figure`, `iframe`, meter/progress
  values, table structure, `img` ancestor rules and `data-*` names).

`html-its/` is ignored as upstream does.

## Limitations

- The XML parser is not validating. It reports the first well-formedness error
  and stops.
- It reads XML 1.0 only.
- Custom entities are internal general entities with simple ASCII names.
  External entities (`SYSTEM`, `PUBLIC`) and parameter entities (`%name`) are
  skipped and never resolved. Markup declarations are not validated.
- The replacement text of an entity is inserted as text, not parsed as markup.
  A `<` that comes from an entity inside an attribute value is not rejected.
- Nested custom entity references stop at 16 levels, and one expanded value
  stops at 1 MiB.
- CDATA sections, comments and processing instructions have no nested
  constructs.
- The WPT `conformance-checkers/` suite has no file that uses a custom entity;
  `tests/xml_entities.rs` covers the entity rules with local cases.

## Layout

- `src/lib.rs`: crate docs, re-exports and rule identifiers.
- `src/diagnostic.rs`: `Severity`, `Diagnostic` and `Report`.
- `src/characters.rs`: forbidden code points and character references.
- `src/data_uri.rs`: the media type syntax of a `data:` URI.
- `src/url.rs`: the strict URL checker and its messages.
- `src/mime.rs`, `src/datetime.rs`, `src/time_datetime.rs`, `src/autocomplete.rs`,
  `src/srcset.rs`, `src/sizes.rs`, `src/media_query.rs`: microsyntaxes.
- `src/xml.rs`: the XML parser for XHTML documents.
- `src/xml_entities.rs`: DOCTYPE internal subset and custom entity references.
- `src/schema.rs`: the HTML, SVG and RDFa schema checks.
- `src/syntax.rs`: the source-level HTML parse errors.
- `src/check.rs`: parses the document, walks its elements and orders diagnostics.

## Performance and memory

The checker walks one document once. Avoid building intermediate strings for
messages that already match the expected text, keep XML depth and entity
expansion limits in force, and never hold the whole suite in memory. Measure a
change with a filtered suite run before and after it.

## Testing discipline

- Run the smallest affected file first, then the related rule family before a
  commit; the full suite runs in CI or nightly.
- Track passed, failed, skipped and timed-out files separately; never count a
  skipped file as passed.
- Never edit the copied suite files or `messages.json`.
- Measure run time and memory when a checker change affects a large family.

## Tests

`tests/suite.rs` runs the copied slice of the suite: `html/elements/a/href`
and `html/elements/a/href-isvalid.html` with the expected messages of
`messages.json` at the same pin. The slice files and `messages.json` are
upstream data and stay read-only. The rest of the suite is not copied yet.

`tests/xml_entities.rs` runs the local conformance-checker cases for XML
entities: predefined and numeric references, skipped parameter and external
entities, duplicate declarations, PUBLIC and SYSTEM DOCTYPEs, recursion,
depth and expansion limits, invalid declarations and special characters.

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```
