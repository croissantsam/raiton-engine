# CSS integration — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- CSS integration lives in `src/style/` (`mod.rs` joins the `js/` parts in
  `values`, `properties`, `cssom`, `attributes`, `hints`, `computed`,
  `declaration`, `typed-om` and `worklets`). An inline style, a stylesheet
  attribute, a linked sheet, a presentation attribute, a style write through
  `setAttribute` or a `<?xml-stylesheet?>` processing instruction fetches its
  CSS through `__zipFetchCss` with `exactReferrer` and reads the response
  `Referrer-Policy` without the CORS filter, then fetches `@import` rules and
  `url()` values with the page URL (never the base URL) as referrer and the
  sheet policy. Pseudo-attributes of a processing instruction decode XML
  entities in `href`. A frame document parses its stylesheets and processing
  instructions through `__zipProcessDocumentStylesheets` in the frame realm.
- `zoom` accepts `normal`, a non-negative number or a non-negative percentage,
  plus `calc()`; negative values and other keywords are invalid. The computed
  value is a number: `normal` and zero compute to `1`, percentages divide by
  100, and `calc()` mixes numbers, percentages and `sign()` as fractions
  (`values/core/zoom-value.ts` resolves lengths, angles and `cqw` for the
  sign comparison). The realm computed style always carries `zoom`, defaulting
  to `1`. Computed `line-height`, `text-indent`, `word-spacing`,
  `letter-spacing` and `tab-size` resolve lengths, percentages and the
  inherited `lh`/`rlh` line heights, and resolve `inherit`/`initial`
  (`values/core/text-lengths.ts`). CSS-wide keywords on any declared property
  resolve to the parent computed value or the property initial value; the
  `filter` property accepts CSS filter functions on SVG elements and
  `CSS.supports` accepts CSS-wide keywords for any known property. Computed
  style flattens an `@media` block whose query matches the window, including
  the `horizontal-viewport-segments` / `vertical-viewport-segments` features,
  and resolves `env(viewport-segment-*)` from the window viewport segments
  (`values/core/env.ts`); the stylesheet cache key includes the display
  features, so a feature change recomputes the style.
