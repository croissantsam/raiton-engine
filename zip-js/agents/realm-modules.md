# Realm, document roots and ES modules — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- The session holds one `zip_dom::Document` arena and several document roots in
  it, so a `NodeId` stays unique for the whole realm and a wrapper still carries
  only its identifier. `Document::create_document(html)` adds a root;
  `ownerDocument` walks to the root of the tree. `new Document()`,
  `document.implementation.createHTMLDocument`, `createDocument` and
  `createCDATASection` use it, and the `document` methods live on
  `Document.prototype`, which inherits `Node.prototype`.
- A script runs in a V8 realm over a thread-local session that holds the page
  document. `open` keeps the realm open, so globals and promise
  jobs persist. V8 runs pending promise jobs after each evaluation. Only one
  realm can be open on a thread. The session comes back when the realm drops,
  also after an error. V8 starts once per process.
- A script result carries only the completion text and counts. A thrown or
  unparsable script returns `ScriptError`.
- `ScriptRealm::run_document_scripts` runs the `script` elements of the page
  document once, in tree order, through the `__zipRunDocumentScripts` host
  hook of `parser-scripts.ts`. It reuses the parser script path: an inline or
  synchronous external script runs, a `defer` or `async` external script keeps
  its parser task, and CSP checks still apply. The engine calls it at the end
  of navigation over a document that has a `script` element, in a
  `PersistentRealm` that stays open for timers, listeners and later calls.
- A `PersistentRealm` keeps its V8 context and its `RealmLocal` state, but not
  the document: each call lends the host document to the session and takes it
  back, so the page can render and navigate between calls. `tick` runs network
  settles, due page timers from `src/timers.rs` and microtasks in one bounded
  turn. Page timers are installed only in the page realm; frame realms keep
  their existing frame timer wrapper.

- ES modules are evaluated by `src/es_modules.rs`: a module script goes through
  V8's `compile_module`, `instantiate_module` and `evaluate`, and a worker with
  `{type: 'module'}` uses the same path. `import()` is a host callback on the
  isolate; the realm reads `[pageUrl, policy]` from `__zipModuleImportContext`
  and `__zipScriptImportPolicy` carries the `referrerpolicy` of an external
  script while it runs.
