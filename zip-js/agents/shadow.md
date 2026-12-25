# Shadow trees and slots — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- A shadow root is a `DocumentFragment` of the same document, held by a
  `WeakMap` from its host, so `zip-dom` keeps no shadow edge and a tree walk
  sees only the light tree. `attachShadow` takes `open` and `closed`, a
  `closed` root stays invisible through `shadowRoot`, and the root carries
  `host`, `mode`, `clonable`, `delegatesFocus`, `serializable`,
  `slotAssignment` and `getElementById`. A shadow tree has slots: `slot` and
  `assignedSlot` reflect assignment, `assignedNodes` and `assignedElements`
  read it (with `flatten` for fallback content), `slot.assign` sets a manual
  assignment, and a change fires `slotchange` in a microtask. Declarative
  shadow roots attach from `<template shadowrootmode>` in parsed, cloned and
  inserted markup, and `Element.prototype.getHTML` and
  `ShadowRoot.prototype.getHTML` serialize them.   `ElementInternals` and `attachInternals` exist, and `Node.isConnected` walks through shadow hosts.
- `focus()` on a host with `delegatesFocus`, open or closed, gives the focus to the
  first focusable element of its shadow tree in tree order (not slotted light
  children and not nested shadow trees, whose host is the candidate instead),
  and does nothing when none is focusable. `blur()` on the host removes the
  focus from the active element inside its shadow tree, not from a slotted light
  child. `:focus` and `:focus-visible` match the active element and every shadow
  host whose shadow tree holds it. `ShadowRoot.activeElement` returns the active
  element itself when it is in the root's tree, else the nearest host in the
  root, and `null` for a slotted light element.
- Sequential focus navigation (`windowState.sequentialFocusNavigation`) builds
  a scope per document, shadow root and slot. Within a scope, positive
  `tabindex` values come first, then zero values in tree order; a nested scope
  expands at the place of its host or slot. A slot opens its own scope even
  when it has no assigned nodes, and its fallback children live in that scope.
  A host or slot with a negative `tabindex` removes its scope from the order;
  when the focus starts inside a removed scope, Tab walks that scope's own
  order, then each enclosing removed scope, before it returns to the main
  order. Only one radio button per group is in the order (the checked one, else
  the first in tree order), with one group scope per shadow root. A `slot`
  element outside a shadow tree still opens a scope over its children.
