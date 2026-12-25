# DOM core, nodes, queries and collections — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- A script sees one wrapper object per node for the life of its realm, so two
  reads of the same node compare equal. `document` is the wrapper of the root
  node, so it has the node methods and properties too.
- `childNodes` is a live `NodeList`: it reads the tree on each access, keeps
  one object per node, and reports indices, `length`, `item` and the array
  iteration helpers.
- `CharacterData` (`Text` and `Comment`) has `data`, `nodeValue`, `textContent`,
  `length`, `substringData`, `appendData`, `insertData`, `deleteData` and
  `replaceData`. Offsets and counts follow the WebIDL `unsigned long` rule, so
  `-1` becomes 4294967295 and a huge count clamps at the data length. An offset
  past the length throws `IndexSizeError` with code 1; a missing argument throws
  `TypeError`; extra arguments are ignored. A wrapper keeps the JavaScript
  string, so a lone surrogate survives a round trip, while the document stores
  its UTF-8 form. Each read of a character node compares the stored copy with
  the document, so a change made outside the bindings, such as the text merge of
  `document.write`, reaches the script.
- `Element`, `Document` and a document fragment have `querySelector` and
  `querySelectorAll`. `Element` also has `matches`, `closest` and the legacy
  `webkitMatchesSelector` alias. A bad selector throws a `SyntaxError`
  `DOMException` with code 12, and a missing argument throws `TypeError`.
  `querySelectorAll` returns a static `NodeList`.
- `Element`, `Document` and a document fragment have `append` and `prepend`,
  which take nodes and strings. A document fragment passed to `appendChild`,
  `insertBefore`, `append` or `prepend` inserts its children and is left empty.
  A document is its own parent for these methods, so a created document whose
  `body` is null still takes a child. `replaceChildren` removes the children
  and then inserts, so one mutation is   two operations. `Element` also has
  `insertAdjacentElement` and `insertAdjacentText`, which check the position
  before the argument type.
- `Element.insertAdjacentHTML` parses its markup with the element as context in
  every position, so a sibling position parses the same way as the content,
  and the parsed nodes go in one at a time, so a text node never merges with
  the text next to it. A position outside the four names throws `SyntaxError`
  before the markup is read. A sibling position whose parent is missing, or is
  a document, throws `NoModificationAllowedError`. A script in the markup never
  runs.
- `document.characterSet`, `charset` and `inputEncoding` read the first `meta`
  that declares a charset, or `http-equiv`, in tree order, and answer its
  canonical encoding name. UTF-8 answers when nothing declares one. The decoder
  still reads UTF-8 and windows-1252 only, and the 1,024-byte pre-scan window
  is not applied.
- `document.open` empties an HTML document and puts a fresh `html`, `head` and
  `body` in place, so a write that follows lands in the body, and
  `document.close` is a no-op there. Both throw `InvalidStateError` on an XML
  document, which has no input stream.

- A DOM member brand-checks its receiver. `node_from_object` accepts only the
  wrapper itself (`__node` is an own property) and refuses a `Proxy`; the pass
  `src/bindings/dom-receivers.ts` runs at the end of page and frame realm setup
  and wraps DOM prototype members and own wrapper members with the `TypeError`
  of the realm that owns the receiver's node document. The three
  `[LegacyLenientThis]` handler attributes (`onreadystatechange`,
  `onmouseenter`, `onmouseleave`) stay lenient. `nodeType` lives on
  `Node.prototype` and `innerHTML` on `Element.prototype`; their wrapper
  templates keep only the hidden aliases (`__zip$nodeType`, `__zip$innerHTML`).

- `tagName` reads the owner document of a detached element, so an element that
  an XHTML document created keeps its case.
- `Element` has an `innerHTML` setter. It parses the markup with the element
  as context, so `innerHTML` on a `table` keeps its `tbody` insert, and it
  replaces the children. `textContent` follows the node kind: character data
  (a processing instruction included) reads and writes its own data, a document
  and a doctype read `null` and ignore the write, and an element or a fragment
  joins the text of its text descendants. `Text.wholeText` joins the data of
  adjacent text siblings.
- `new Text`, `new Comment` and `new DocumentFragment` make nodes. A document
  fragment has the `DocumentFragment` prototype, which inherits `Node`.
- `NodeFilter`, `document.createTreeWalker` and `document.createNodeIterator`
  exist, with the traversal methods of each. The traversal runs in JavaScript
  over the node wrappers, because the document stays private to the session. A
  filter that calls back into its walker throws `InvalidStateError`.

- `MutationObserver` and `MutationRecord` exist. The queue lives in JavaScript;
  the bindings call `announce_child_list`, `announce_attribute` or
  `announce_character_data` after a successful write, and `observing` keeps a
  write cheap when no observer is registered. The callback runs as a
  microtask.
- `HTMLCollection` is live and has `length`, `item`, `namedItem`, indices,
  names and iteration. `children`, `firstElementChild`, `lastElementChild`,
  `childElementCount`, `nextElementSibling` and `previousElementSibling` read
  the tree on each access. `getElementsByTagName`, `getElementsByTagNameNS` and
  `getElementsByClassName` return an `HTMLCollection`. `document.getElementsByName`
  returns the live collection of HTML elements whose `name` attribute equals its
  argument; it belongs to `Document` alone, so it is not on `Element.prototype`.
- An element keeps its namespace URI and its prefix in `zip-dom`, so
  `namespaceURI`, `prefix`, `localName` and the qualified `tagName` come from
  the node. `createElement` and the parser give the XHTML namespace;
  `createElementNS` validates the qualified name and throws
  `InvalidCharacterError` or `NamespaceError`.
- `Element.attributes`, `Attr` and `NamedNodeMap` live in JavaScript, over four
  host functions that read and write the `zip-dom` attributes. Every one of
  those writes goes through `mutation::announce_attribute`, so an observer
  still sees it.
- `Element.classList` is a live `DOMTokenList` that rewrites the `class`
  attribute through `className`. `relList` reflects `rel` on HTML `a`, `area`,
  `link`, `form` and SVG/MathML `a`; `supports()` lowercases its argument, and
  `link` alone accepts `monetization` (the Web Monetization link type), while
  `a`, `area` and `form` reject it. `form` also has `rel` reflection.
  `DOMImplementation` exists, and `hasFeature`
  returns true for every argument, as the DOM standard now says.
- `Element.dataset` is a live `DOMStringMap` over the `data-*` attributes. The
  map is an object template with a V8 named property handler (`dataset.rs`), not
  a JavaScript `Proxy`: a proxy cannot ignore `configurable: false` on a data
  define, which WebIDL asks of a named property setter. The named helpers live
  on the realm host (`__zipDatasetGet`, `Has`, `Keys`, `Descriptor`, `Set`,
  `Define`, `Delete`).
- Wrapper template accessors are non-enumerable, and the internal markers of
  a wrapper (`__node`, `__zipOwner`, `__zipDefaultRegistry`, the hidden aliases
  and `constructor`, `setAttribute`, `getAttribute`) are non-enumerable own
  properties, so `Object.keys(element)` reports only indexed and named
  properties. The select-element indexed handler has an enumerator
  (`__zipSelectIndexedKeys` returns the indices as numbers).
- A processing instruction keeps no attribute table: its attributes are a view
  of its `data`, parsed on each read and written back on each change. A clone
  copies the data, so it copies the attributes too.
- An `Attr` is still not a `Node`: it has its own prototype in `attrs` and no
  `cloneNode`. It does have `ownerDocument` and `baseURI`, which read the
  document noted on the wrapper (`__zipOwner`) and fall back to the page
  document; without them the four WPT cases of a detached attribute failed.
- A selector query or `matches` evaluates the dynamic pseudo-classes `:hover`,
  `:focus`, `:focus-visible`, `:focus-within`, `:active` and the validity and
  popover states in JavaScript, over any compound of the selector. A compound
  with one of these pseudo-classes strips it and asks the engine for the rest,
  then checks the pseudo on the element of that compound; combinators walk the
  parent, ancestor or sibling candidates. `:focus-within` and `:hover` follow
  the flat tree: a light child reaches its assigned slot, a slot that no longer
  assigns the focused or hovered node stops matching, and a light child of a
  shadow host with no slot leaves the flat tree. The default active element of
  a document with no focused node matches neither pseudo-class. Pointer motion
  events set the top window `hoverTarget` and raise `hoverGeneration`, which is
  part of the computed-style cache key. A removed subtree releases pointer
  capture; `moveBefore` keeps it because the move suppresses the removal hook.
