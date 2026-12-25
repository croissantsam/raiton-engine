use super::helpers::{
    call_global, call_global_node, enter_parser_document, flush_metas, flush_pending,
    hide_parser_nonces, leave_parser_document, parser_script_text, report_script_error,
    script_started, sync_parser_forms,
};
use super::script::{process_pending_removals, run_html_script};
use super::sink::LiveHtmlSink;
use super::writes::PendingMutation;
use crate::ScriptError;
use html5lib_parser::ParseOptions;
use v8::PinScope;
use zip_dom::xml::XmlParseHooks;
use zip_dom::{Document, NodeId};

/// Parses `input` as HTML and runs its scripts in the open realm.
///
/// The final tree replaces the document of the session. A script that throws
/// reports its error through the harness hook and the parse continues.
pub(crate) fn parse_html_live(scope: &mut PinScope<'_, '_>, input: &str) {
    crate::realm::reset_document_wrappers(scope);
    let _ = crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { if (typeof zipHost.__zipBeginParse === 'function') zipHost.__zipBeginParse(); })",
    );
    let mut runner = |sink: &mut LiveHtmlSink, source: &str| -> Option<String> {
        run_html_script(scope, sink, source)
    };
    let mut sink = html5lib_parser::parse_into_with_scripts(
        LiveHtmlSink::new(),
        input,
        ParseOptions::default(),
        &mut runner,
    );
    if let Some(previous) = enter_parser_document(&mut sink.document, Document::new()) {
        process_pending_removals(scope, &mut sink);
        leave_parser_document(&mut sink.document, previous);
    }
    let root = sink.document.root();
    crate::with_session_mut(|session| {
        session.document = std::mem::replace(&mut sink.document, Document::new());
        session.page = root;
    });
    sync_parser_forms(scope, &mut sink);
    flush_pending(scope, &mut sink.pending);
    flush_metas(scope, &mut sink.pending_metas);
    hide_parser_nonces(scope, &mut sink);
    let patched = std::mem::take(&mut sink.patched_elements);
    crate::custom_elements::upgrade_nodes(scope, &patched);
    if sink.has_declarative_shadow {
        let document = crate::bindings::document_object(scope);
        crate::shadow::attach_initial_roots(scope, document);
        sink.has_declarative_shadow = false;
    }
    // The parser creates custom elements without the creator hook. Elements
    // under a select that already have a definition upgrade when the tree is
    // ready, because selectedcontent clones the contents of their options.
    let _ = crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { if (typeof zipHost.__zipCustomElementUpgrade === 'function') { var selects = document.querySelectorAll('select'); if (selects.length > 0) zipHost.__zipCustomElementUpgrade(Array.from(selects)); } })",
    );
    let _ = crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { if (typeof zipHost.__zipCSPCheckDocumentHandlers === 'function') zipHost.__zipCSPCheckDocumentHandlers(document); })",
    );
    let _ = crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { if (typeof zipHost.__zipDocumentConnected === 'function') zipHost.__zipDocumentConnected(document); })",
    );
    let _ = crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { if (typeof zipHost.__zipEndParse === 'function') zipHost.__zipEndParse(); })",
    );
    scope.perform_microtask_checkpoint();
    crate::connection::mark_subtree(root);
}

/// The XML parser hooks of a live parse.
struct LiveXmlHooks<'a, 's, 'i> {
    scope: &'a mut PinScope<'s, 'i>,
    pending: Vec<PendingMutation>,
    record: bool,
}

impl XmlParseHooks for LiveXmlHooks<'_, '_, '_> {
    fn child_inserted(&mut self, parent: NodeId, child: NodeId, previous: Option<NodeId>) {
        if !self.record {
            return;
        }
        self.pending.push(PendingMutation {
            parent,
            added: Some(child),
            removed: None,
            previous,
            next: None,
        });
    }

    fn run_script(&mut self, document: &mut Document, element: NodeId, source: &str) {
        let Some(previous) = enter_parser_document(document, Document::new_xml()) else {
            return;
        };
        flush_pending(self.scope, &mut self.pending);
        self.scope.perform_microtask_checkpoint();
        if script_started(element) {
            crate::connection::mark_script_started(element);
        }
        if let Some(info) = parser_script_text(self.scope, element, source)
            && !info.text.is_empty()
        {
            call_global_node(self.scope, "__zipPushCurrentScript", element);
            let result = if info.is_module {
                // For XML parser, evaluate module scripts the same way
                let node_obj = crate::bindings::node_object(self.scope, element);
                let text_val = crate::bindings::string(self.scope, &info.text);
                let global = self.scope.get_current_context().global(self.scope);
                let func = crate::js_modules::lookup(self.scope, "__zipEvalModuleScript");
                match (text_val, func) {
                    (Some(text_val), Some(func)) => {
                        if func.is_function() {
                            let func = func.cast::<v8::Function>();
                            let try_catch = std::pin::pin!(v8::TryCatch::new(self.scope));
                            let try_catch = try_catch.init();
                            let result = func.call(
                                &try_catch,
                                global.into(),
                                &[node_obj.into(), text_val.into()],
                            );
                            if try_catch.has_caught() {
                                Err(ScriptError {
                                    name: "Error".to_owned(),
                                    message: "module evaluation failed".to_owned(),
                                })
                            } else if let Some(result) = result {
                                if !result.is_null_or_undefined() {
                                    Err(ScriptError {
                                        name: "Error".to_owned(),
                                        message: result.to_rust_string_lossy(&try_catch),
                                    })
                                } else {
                                    Ok(())
                                }
                            } else {
                                Ok(())
                            }
                        } else {
                            Err(ScriptError {
                                name: "Error".to_owned(),
                                message: "module evaluation not supported".to_owned(),
                            })
                        }
                    }
                    _ => Err(ScriptError {
                        name: "Error".to_owned(),
                        message: "failed to prepare module evaluation arguments".to_owned(),
                    }),
                }
            } else {
                crate::eval_in_scope(self.scope, &info.text).map(|_| ())
            };
            call_global(self.scope, "__zipPopCurrentScript");
            if let Err(error) = result {
                report_script_error(self.scope, &error.message);
            }
        }
        self.scope.perform_microtask_checkpoint();
        self.record = crate::mutation::observing(self.scope);
        leave_parser_document(document, previous);
    }
}

/// Parses `input` as XML and runs its XHTML scripts in the open realm.
///
/// Returns whether the XML was well formed.
pub(crate) fn parse_xml_live(scope: &mut PinScope<'_, '_>, input: &str) -> bool {
    crate::realm::reset_document_wrappers(scope);
    let _ = crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { if (typeof zipHost.__zipBeginParse === 'function') zipHost.__zipBeginParse(); })",
    );
    let mut document = Document::new_xml();
    let root = document.root();
    let mut hooks = LiveXmlHooks {
        scope,
        pending: Vec::new(),
        record: false,
    };
    let parsed =
        zip_dom::xml::parse_xml_into_with_hooks(&mut document, root, input, &mut hooks).is_some();
    let final_root = document.root();
    crate::with_session_mut(|session| {
        session.document = document;
    });
    let hooks_scope = hooks.scope;
    let mut pending = std::mem::take(&mut hooks.pending);
    let _ = crate::js_modules::run_with_host(
        hooks_scope,
        "(function (zipHost) { var state = globalThis[Symbol.for('zip.window.state')]; if (state && typeof state.processDocumentStylesheets === 'function') state.processDocumentStylesheets(document); })",
    );
    flush_pending(hooks_scope, &mut pending);
    hooks_scope.perform_microtask_checkpoint();
    let _ = crate::js_modules::run_with_host(
        scope,
        "(function (zipHost) { if (typeof zipHost.__zipEndParse === 'function') zipHost.__zipEndParse(); })",
    );
    crate::connection::mark_subtree(final_root);
    parsed
}
