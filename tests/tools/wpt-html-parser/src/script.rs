//! JavaScript for the parse-time scripts of the parser cases.
//!
//! WPT runs the html5lib cases in a browser, where a `script` element of the
//! input runs while the parser builds the tree. The runner has no browser, so
//! this module gives `html5lib-parser` the hook it needs, backed by V8 and by the
//! small DOM surface that `html/syntax/parsing/resources/scripted_*.dat` uses.
//!
//! `document.write` during parsing writes into the token stream, not into the
//! built tree. The hook therefore collects that text and returns it, and never
//! parses it itself.

use std::cell::RefCell;
use std::sync::Once;

use html5lib_parser::ScriptRunner;
use v8::PinScope;
use zip_dom::Document;

mod callbacks;
mod dom;
mod helpers;
mod selector;

thread_local! {
    static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
}

static V8_INIT: Once = Once::new();

/// One script execution: the document under construction and its written text.
struct Session {
    document: Document,
    writes: String,
}

/// The script runner that the parser cases use.
#[derive(Debug, Default)]
pub struct PageScripts;

impl ScriptRunner<Document> for PageScripts {
    fn run_script(&mut self, document: &mut Document, source: &str) -> Option<String> {
        let owned = std::mem::replace(document, Document::new());
        SESSION.with(|cell| {
            *cell.borrow_mut() = Some(Session {
                document: owned,
                writes: String::new(),
            });
        });

        let outcome = run(source);

        // The document always comes back, even when the script threw.
        let session = SESSION.with(|cell| cell.borrow_mut().take())?;
        *document = session.document;
        match outcome {
            Ok(()) if !session.writes.is_empty() => Some(session.writes),
            _ => None,
        }
    }
}

/// Runs `source` in a fresh V8 context with the case DOM installed.
fn run(source: &str) -> Result<(), String> {
    initialize_v8();

    let isolate = &mut v8::Isolate::new(Default::default());
    let handle_scope = std::pin::pin!(v8::HandleScope::new(isolate));
    let scope = &mut handle_scope.init();
    let context = v8::Context::new(scope, Default::default());
    let scope = &mut v8::ContextScope::new(scope, context);
    helpers::install(scope, context);

    evaluate(scope, PRELUDE)?;
    evaluate(scope, source)
}

/// Starts V8 once for the process.
fn initialize_v8() {
    V8_INIT.call_once(|| {
        let platform = v8::new_default_platform(0, false).make_shared();
        v8::V8::initialize_platform(platform);
        v8::V8::initialize();
    });
}

/// Evaluates `source` and reports a thrown value as an error message.
fn evaluate(scope: &mut PinScope<'_, '_>, source: &str) -> Result<(), String> {
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let outcome = (|| -> Option<()> {
        let source = v8::String::new(&try_catch, source)?;
        let script = v8::Script::compile(&try_catch, source, None)?;
        script.run(&try_catch)?;
        Some(())
    })();
    if outcome.is_none() || try_catch.has_caught() {
        let message = try_catch
            .exception()
            .map(|exception| exception.to_rust_string_lossy(&try_catch))
            .unwrap_or_else(|| "script failed".to_owned());
        return Err(message);
    }
    Ok(())
}

/// The JavaScript that builds `document` on top of the native helpers.
///
/// An element wrapper keeps its node number in `__node`. A number below one
/// means that no element was found, so the wrapper is `null` there.
const PRELUDE: &str = r#"
(function () {
  'use strict';
  function Element(id) { this.__node = id; }
  Element.prototype.setAttribute = function (name, value) {
    __setAttribute(this.__node, String(name), String(value));
  };
  Element.prototype.getAttribute = function (name) {
    return __getAttribute(this.__node, String(name));
  };
  Element.prototype.remove = function () { __remove(this.__node); };
  Element.prototype.appendChild = function (child) {
    __appendChild(this.__node, child.__node);
    return child;
  };
  Object.defineProperty(Element.prototype, 'id', {
    get: function () {
      var value = __getAttribute(this.__node, 'id');
      return value === null ? '' : value;
    },
    set: function (value) { __setAttribute(this.__node, 'id', String(value)); }
  });
  function wrap(node) { return node > 0 ? new Element(node) : null; }
  function wrapped(nodes) { return Array.prototype.map.call(nodes, wrap); }
  var document = {
    write: function () { __write(Array.prototype.join.call(arguments, '')); },
    getElementById: function (id) { return wrap(__byId(String(id))); },
    getElementsByTagName: function (name) { return wrapped(__byTag(String(name))); },
    querySelector: function (selector) {
      return wrap(__querySelector(String(selector)));
    },
    appendChild: function (child) {
      __appendToDocument(child.__node);
      return child;
    }
  };
  Object.defineProperty(document, 'documentElement', {
    get: function () { return wrap(__documentElement()); }
  });
  globalThis.document = document;
  globalThis.Element = Element;
})();
"#;
