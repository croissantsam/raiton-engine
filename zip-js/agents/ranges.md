# Ranges, Selection and moveBefore — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- `element.createValueRange(start, end)` makes a `ValueRange` over the value of
  a `textarea`, or of an `input` of type `text`, `search`, `url`, `tel` or
  `password`. Any other element throws `NotSupportedError`, and an offset past
  the value throws `IndexSizeError`. The offsets follow the value: a write to
  `value` resets the range, and `setRangeText` shifts an offset after the
  replaced segment and pulls one inside it to the start. A control that leaves
  the document, or changes its `type`, disconnects the range.
- `document.createRange` and `new Range()` exist, with the boundary methods,
  the content methods and the `StaticRange` constructor. A range updates on the
  tree mutations it can see. `Range.createContextualFragment` parses its markup
  with the HTML parser in an HTML document, and with the XML parser in an XML
  one, with the namespaces in scope at the start node; the XML path drops the
  `html`, `head` and `body` elements of the HTML namespace and keeps their
  children.

- `Selection` holds exactly one `Range` of `range`, so it inherits the live
  journal and `getRangeAt` returns the same object. `moveBefore` validates like
  the DOM standard, then removes and inserts, so observers and ranges see two
  records. Focus, pointer capture and the hover chain survive the move; a move
  into an inert, hidden or `display:none` subtree schedules the focus fixup,
  which fires `blur` and `focusout` at the rendering update, and a move clears
  the hover target when the hovered node is inside the moved subtree.
