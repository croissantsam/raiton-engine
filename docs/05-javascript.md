# 11. JavaScript Architecture and ECMAScript Compliance

Use V8 through `rusty_v8` as the ECMAScript execution engine.

Do not reimplement ECMAScript features already provided by V8.

V8 is responsible for JavaScript parsing and execution, ECMAScript semantics, compilation, JIT optimization, JavaScript garbage collection and ECMAScript built-ins.

Zip provides the browser host environment around V8.

### Browser host environment

Implement Window, Document, DOM interfaces, HTMLElement, Event, EventTarget, Fetch, XMLHttpRequest, Web IDL bindings, timers, MutationObserver, IntersectionObserver, URL, Web Storage, Canvas and other browser APIs.

### ECMA-402

Validate `Intl`, locale-sensitive formatting, date and number formatting, collation, locale data and V8 internationalization configuration.

