# `dom/` conformance

[Back to the conformance index](README.md)

693 test files: 618 pass, 69 fail, 5 skip, 1 not run. Remaining: 75 (0.2 % of all remaining).

Run of 2026-12-25 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From the recorded area results. Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results credit every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `dom/` | 10 | 9 | 0 | 1 |
| `dom/abort` | 5 | 2 | 0 | 3 |
| `dom/collections` | 12 | 11 | 0 | 1 |
| `dom/crashtests` | 4 | 0 | 0 | 4 |
| `dom/events` | 175 | 132 | 35 | 8 |
| `dom/lists` | 5 | 5 | 0 | 0 |
| `dom/nodes` | 477 | 372 | 33 | 72 |
| `dom/observable` | 3 | 1 | 2 | 0 |
| `dom/ranges` | 74 | 56 | 12 | 6 |
| `dom/traversal` | 17 | 17 | 0 | 0 |
| **Total** | **782** | **605** | **82** | **95** |

`zip-wpt-harness` serves `tests/wpt` over loopback HTTP, loads each document
test, extracts its scripts, and runs `testharness.js` plus the test scripts
through `zip-engine` on V8. It discovers `.html` and `.htm` documents, `.xhtml`,
`.svg` and `.xml` documents, and the `.any.js` and `.window.js` script tests.
It writes one result per test file. A file passes only when it declares a test,
every test passes and no script throws.

A test fails when the page API it calls does not exist. It times out when it
waits for an event or a promise that never settles. The usual missing APIs:

- A frame has a realm of its own and one node has one wrapper for the whole
  page, so a frame loads `../common.js`. The Range content and move matrices
  pass whole.
- `DOMException` carries its legacy constants, and they are enumerable, because
  `dom/common.js` names the code of a thrown exception with `for (var prop in
  e)`. Without them, the `Range-surroundContents` checks report the wrong
  error.
- The three `TreeWalker` realm files still fail: they need a realm for a
  document that no `iframe` owns.
- The harness loads `.xhtml`, `.svg` and `.xml` as test documents through the
  XML parser, and the document root is XML kind, so an element name keeps its
  case and the content type is XML. Most XML files under `dom/nodes` pass; a
  small group fails. A support document with no harness is a skip, not a failure.
  What is left: `matchesTag` lowercases the argument for every element, a node
  name ignores the kind of the root, `lookupPrefix` is
  missing, `document.contains()` with no argument does not throw,
  `CDATASection` needs a node type in the `dom-tree` brick.
- The two `Document-characterSet-normalization` files pass whole. The harness
  serves `encoding.py`, and the document name comes from the first `meta`
  declaration, or from `http-equiv`, as a canonical encoding name. The name
  follows the declaration, but the decoder still reads UTF-8 and windows-1252
  only, and the 1,024-byte pre-scan window is not applied yet.
- The selector matcher has `:target`, read from the fragment of the document URL, so `Element-matches` and `Element-webkitMatchesSelector` pass whole. It still lacks `:has()`, `:host` and `:scope` in a detached SVG document, and a lone surrogate in a selector does not match the replaced character the document stores. That costs checks in `ParentNode-querySelector-All`.
- A trusted input event (`touchstart`, `touchmove`, `wheel`, `mousewheel`) becomes non-cancelable when a passive listener sits on its path, and the harness sends trusted input events and a trusted click. All 42 files of `dom/events/non-cancelable-when-passive` pass. `Element.click()` dispatches a trusted event, and `XMLHttpRequest` inherits `EventTarget`.
- A frame starts its navigation when a script writes its `src` or `srcdoc` content attribute, through the property, through `setAttribute` or through the HTML attribute reflection, so its `load` event fires and its document arrives. A fragment write to the location of a frame stays in its document, fires the navigation event of the frame and a `hashchange` event, and keeps the loaded document; `location.hash` also routes through it.
- `Element.outerHTML` has a getter and a setter that parses in the context of the parent and keeps the position of the node. `Node.isConnected` walks through shadow hosts. One `DOMImplementation` exists per document, and `createDocumentType` accepts every name except one with a NUL, ASCII whitespace or `>`.
- A shadow tree has slots: `assignedNodes`, `assignedElements`, `assignedSlot`, `slotchange` and `ShadowRoot.getElementById` exist, and the range content and extraction around a shadow root pass. The tentative `Range.expand` and `getSelection().setBaseAndExtent` are still missing.
- A range clone or extraction keeps one container per level: the content of an
  element that the range only covers in part goes into a clone of that element,
  so a text limit nested in `div > span` gives `<div><span>…</span></div>`.
  `Range-cloneContents-around-shadow` passes 25 of 25 and
  `Range-extractContents-around-shadow` 44 of 44.
- A method that `frame/` wraps must report the parameter count of the method
  it wraps, because a case reads `parent.moveBefore.length > 1` to pick the
  arguments it passes. The wrapper carries that count now.
- The page global answers a name: `frames`, the `id` of an element and its
  `name`, in that order. The handler is `NON_MASKING`, so a real global such as
  `test` or `Array` always wins, and an absent name stays absent instead of
  throwing. It does not answer the `in` operator, and `frames === window` is
  false, because the engine has no window proxy.
- A host that gave a frame loader gets the frame document as soon as the page
  reads `contentDocument`, because the host loads at once; a host without one
  navigates the frame and reports no document until it arrives.
- `addEventListener` reads its `signal` option, so a listener with an aborted
  signal is removed. An event with `composed: true` walks out of a shadow tree
  through its host. `Node.contains` and `Node.isSameNode` take the IDL `Node?`,
  so an absent argument raises `TypeError`.
- `relatedTarget` follows the retargeting rules: a target inside a shadow tree
  reports its host, and a `relatedTarget` inside a shadow tree of the target
  becomes null. A listener runs in the realm where `addEventListener` saw it,
  so an exception of a listener reaches the global of that realm. `window.event`
  answers only to the global of the page.
- `XPathResult` and `document.evaluate` exist, over paths, predicates, unions,
  the node-set comparisons and the core functions, and the detached-nodes file
  passes 19 of 19 in 5 s.
- An insertion no longer costs time in the size of its parent: the wrappers of
  `range/` read the position of each moved node in one pass per parent, they
  keep no record until a page has read a `Range`, and a fragment empties in one
  step (`take_children` of the brick). A move of 1,000 children fell from about
  1,000 ms to 35 ms, and 10,000 insertions take 468 ms.
- `Node-lookupPrefix` passes 11 of 11: the XML parser keeps `xmlns` and
  `xmlns:*` in the XMLNS namespace, so a prefix declaration is found.
- `XMLSerializer` exists: it keeps the prefix of a declaration, ignores an
  `xmlns` declaration the HTML parser wrote without a namespace, and makes a
  `ns1` for a namespace that nothing declares. It passes 31 of the 33 cases.
- A document a page gets from `DOMParser` carries the URL of the document that
  owns the parser, so `baseURI` follows it. An HTML parse without a doctype is
  in quirks mode, and the `parsererror` element sits in its own namespace.
- A node list keeps its nodes outside the object: `length` and `item` sit on
  `NodeList.prototype` and read a weak map, so a page that tampers with the
  prototype changes `length`, and a walk of the own keys sees the indices only.
  All 8 `NodeList-*` files pass.
- A page answers `window.parent` and `window.top` with itself, so a script that
  walks up from a frame reaches the page and stops there.
- The partial-update methods exist: `appendHTML`, `prependHTML`, `beforeHTML`,
  `afterHTML`, `replaceWithHTML`, their `Unsafe` twins, and `setHTML`. An inside
  position parses in the context of the receiver and a sibling position in the
  context of the parent, so a `<td>` survives in a `<tr>` and drops in a `<div>`.
  A `template` context keeps its children in its contents node, and the first
  token picks the mode, so a `<td>` survives there too. The safe family removes
  scripts, and `options.sanitizer.removeElements` removes more. A sibling
  position on a direct child of a `template` element throws
  `HierarchyRequestError`, while a child of `template.content` accepts the
  insert. The partial-update files pass whole, including the parser-options
  and Trusted Types files: `createParserOptions` vets the options before any
  hierarchy check, and `createHTML` handles the markup when it is absent.
- `<template for>` patches run for markup inserted by the parser, `setHTMLUnsafe`, `streamAppendHTMLUnsafe` and the streaming parser: `<?start>` and `<?end>` markers, `contentmethod`, `shadowrootmode`, sanitizer rules, custom element upgrades, and patch finalization at the end of a stream. The remaining template-for files need pagehide or navigation, cross-document moves, scoped custom element registries or `activeTemplateAttributeFilter`.
- A `<template shadowrootmode>` in inserted markup becomes the shadow root of its parent, and the template leaves the tree. A script that lands in the contents of a template never runs, and one that lands in an inserted shadow root's host markup runs as usual. Declarative shadow roots also attach when the parser reads a page or frame, when a node is cloned or imported, and in `Document.parseHTMLUnsafe`, with the host record, slot assignment and `ElementInternals` available. `Element.prototype.getHTML` and `ShadowRoot.prototype.getHTML` serialize the shadow trees with their options.
- The navigation API constructors validate their dictionaries, `navigation.reload()` exists, multiple `intercept()` handlers run in order and reject as one promise, `intercept()` rejects a detached frame, and `history.pushState`, `history.replaceState` and fragment links announce their navigations through the navigation events. `updateCurrentEntry()` checks its active-frame, opaque-origin and serialization conditions in order. A committed same-document navigation updates `location`, `document.URL` and the error event fields. Same-document navigations keep the entry list in step: `navigation.navigate()` and location writes push or replace, replace keeps the entry key, fragment navigations carry the navigation API state, `navigation.back()`, `forward()` and `traverseTo()` update the location and fire the traversal events, history traversal restores entries and `history.pushState` and `replaceState` update the entries only when the navigate event is not canceled. Keys and ids are UUIDs. Precommit handlers hold the commit until their promises settle, a new navigation aborts the pending one with `navigateerror`, redirects validate their options and keep the history mode, `navigation.transition` follows the commitment, `window.stop()` cancels a pending precommit, and focus reset follows focus changes during interception. Cross-window `window.open()` reuses a named frame, `window.open()` with a reserved target navigates this window, `sourceElement` is cleared across origins, `javascript:` URLs stop a pending navigation, a removed frame detaches its entries, and a pruned forward entry fires `dispose` and aborts a pending traversal.
- A processing instruction has an attribute list: `data` carries the attributes
  as character references, a clone re-parses it, and `setAttribute`,
  `removeAttribute`, `hasAttributes` and `getAttributeNames` answer. A live
  range inside the data collapses on the write.
- The safe family does nothing when the target is a `<script>` in the HTML or
  SVG namespace, or the neighbour of a script's child. A script in another
  namespace is not a script element for that rule. An `Unsafe` method runs the
  scripts of its markup when the call passes `{runScripts: true}`, in document
  order and in the realm of the page, except when they land in
  `template.content`.
- `Range.createContextualFragment` returns a fragment of the document of its
  start node, and makes no `<body>` when the context is the document root. In an
  XML document it parses as XML and keeps the namespaces in scope at the context
  node, so a prefix declared above the context resolves in the fragment.
- A click runs the activation behavior of one element only: a `submit` or
  `reset` event does not bubble into an ancestor `<form>`, so a form inside a
  form submits once. `Event-dispatch-single-activation-behavior.html` passes 132
  of 132.
- `a.href` and `area.href` resolve against the base URL of the document, and a
  link with an empty own `href` does not follow.
- Every node interface prototype carries its own `Symbol.toStringTag`, and
  `Element.prototype` answers it from the local name of the interface, so
  `Object.prototype.toString` names the node interface. A valid custom element
  name is an `HTMLElement` until a definition upgrades it, and the local name
  table matches the HTML standard: `blockquote` and `q` are `HTMLQuoteElement`,
  `xmp` and `listing` are `HTMLPreElement`, `details` is `HTMLDetailsElement`.
  `interfaces.html` passes whole.
- The XML parser refuses a name with an empty part or a second colon, and a
  reserved `xmlns` or `xml:` prefix, so `<span :test="testing">` is not well
  formed and `DOMParser` answers with a `parsererror`.
- A CDATA section keeps its own node kind: `nodeType` 4, the name
  `#cdata-section`, and `<![CDATA[…]]>` on the way back, clone and import
  included. Its interface sits under `Text`, so it keeps `splitText`, and the
  split of a section gives a text node, which the document of the tree can
  always make. A section that holds `]]>` is refused.
- The `innerHTML` of a node in an XML document uses the XML fragment
  algorithms: the getter writes the `xmlns` declarations and closes an empty
  element with ` />`, and throws `InvalidStateError` for a name or a character
  that XML rejects. The setter parses the markup as XML and throws `SyntaxError`
  when it is not well formed. `innerhtml-01.xhtml`, `innerhtml-03.xhtml` and
  `innerhtml-05.xhtml` pass whole.
- The base URL of a document is the URL of its first HTML `<base href>`,
  resolved against the URL of the document. A copy of a document keeps the URL
  and the base URL of its source, and a `<base>` inserted into the copy wins.
  A node that `adoptNode` takes notes its new document, so a descendant reports
  it. `Document-cloneNode-base-url` passes 10 of its 11 checks; the last needs
  a frame.
- A `DOMParser` keeps the URL of its realm from its construction, so the method
  of a frame called from the page returns the URL of the frame.
- A document the parser makes is a `Document`, even when it holds XML: only
  `DOMImplementation.createDocument` makes an `XMLDocument`, which inherits
  `Document`. The `DOMParser` cases assert that their documents are not
  `XMLDocument`.
- `moveBefore` is a method of `ParentNode`: an element, a fragment and a
  document have it, a text, a comment, a doctype and a processing instruction do
  not, and only an element and character data can move.
- A node removed from a subtree observed with `subtree` stays observed until the
  notification, and the notification drops the transient record.
- The state of an event lives under a well-known symbol, so an event made in a
  frame dispatches into another realm.
- `Observable.from` reads its protocols in the order of the standard:
  `@@asyncIterator`, then `@@iterator`, then the promise. A subscription that
  closed before the read touches no iterator, a normal end calls no `return()`,
  and an abort passes its reason. A failure of the notifier of `takeUntil` ends
  the result, and `EventTarget.when` builds its observable in the realm of the
  target. `observable-from` passes 42 of its 48 checks instead of 31.
- A document in the SVG namespace reports `image/svg+xml`, and a `DOMParser`
  XHTML document makes XHTML elements even without an `xmlns`. A document
  answers `getElementById("")` with null, and `createEvent("TouchEvent")`
  throws `NotSupportedError`.
- A `template` keeps its contents: `content` returns the fragment, and
  `Symbol.unscopables` lists the methods a template shadows. An insertion
  clears the `nonce` of the node, as the standard says, and `moveBefore` puts
  it back.
- The methods of `Document` sit on `Document.prototype`, one set per realm, and
  a node is born in the realm of its document; `createDocument` and
  `createHTMLDocument` work in the realm of their receiver. `contentType` comes
  from the document that made the tree and from the extension of its URL, so an
  XHTML document reports `application/xhtml+xml`. `node-creation-realm` passes
  13 of 13, `Document-createElement-namespace` 51 of 51 and
  `DOMImplementation-createDocument` 434 of 434. The wrapper that gives an
  element its HTML interface wraps `createElement` once per realm, so a
  document object built again for another realm keeps one wrapper per realm and
  the wrapper never calls itself.
- `attributes.html` still fails five checks, and `moveBefore/form-owner-after-move`
  loses most of its checks to the form owner and to the CSS timeline.
- `moveBefore` now updates the form owner and carries the value and the
  selection of a control across the move. Most checks of
  `moveBefore/form-owner-after-move` still fail, and many files of that
  directory wait for the CSS animation and transition timeline.
- `AbortController` and `AbortSignal` exist. `dom/abort` still fails a few
  files: some need `window.iframe` for a named frame, one needs a trusted
  event, and one assertion of `AbortSignal.any` fails.
- `Observable` and `EventTarget.when` exist: about half of the files of
  `dom/observable` pass whole. One file stays in timeout because a
  `setInterval` that fires more than once does not settle the timer driver of
  the harness, not because of the API.
- `element.createValueRange` of the tentative `OpaqueRange` suite exists, and
  8 of its 19 files pass whole. The other 11 fail 80 checks that need the
  geometry of a line and a point, which the bindings do not lay out.
- A shadow tree has slots: `assignedNodes`, `assignedElements`, `assignedSlot`,
  `slot.assign`, `slotchange`, `ShadowRoot.getElementById` and declarative
  shadow roots exist. The flattened tree is not built, which costs the range
  and event files that walk one.
- `MutationObserver` keeps one microtask for the realm and reports observers in
  the order of their creation. A transient observer holds its record until the
  notification, a new `observe` on the same target drops its transients at
  every depth, and a removed node stays observed until that notification.
  `MutationObserver-transient-registered-observers` passes 17 of 17, and
  `MutationObserver-callback-order` 3 of 3. An insertion record reads its
  previous and next sibling in the tree after the insertion, so a moved node
  reports the right sibling, and `MutationObserver-childList` passes whole.
  The HTML and XML parsers run their scripts during the parse, before reading
  the next token, and queue their insertions with the siblings captured at the
  insertion, so `MutationObserver-document` and
  `MutationObserver-xml-parser` pass whole. `Range.deleteContents`,
  `Range.extractContents`, `Range.insertNode` and `Range.surroundContents`
  queue their child-list records through the tree writes and their
  character-data records through the data write of `bindings/node/`, and
  the `outerHTML` setter announces its replacement with the previous and next
  siblings of the removed element. A move is announced as a removal record on
  the old parent and an insertion record on the new parent (`bindings/tree/`).
- The `NamedNodeMap` of an element lists the qualified attribute names in
  `ownKeys` as well as the indices. `setAttributeNS` keeps the prefix of an
  attribute that exists, and `lookupNamespaceURI` starts from the owner
  element of an attribute. `Node-lookupNamespaceURI` passes 75 of 75 and
  `attributes.html` 62 of 67.

The harness skips a file for one of three reasons:

- It is a worker test (`.worker.js`), which needs a worker runtime.
- It is a variant file (`.sub.window.js`, `.sub.any.js`), which another file
  includes.
- It is not a `testharness.js` test.


A skip is a record, not a pass. `tests/zip-expectations/wpt.dom.expectations`
lists every failing and every skipped file with an owner and a reason that names
its case count. A passing file is not listed: an unexpected pass is reported and
does not fail a run.

## Commands

```sh
tests/tools/run-subdir.sh --list dom
tests/tools/run-subdir.sh dom/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.dom.expectations`.
