use super::sink::LiveHtmlSink;
use super::writes::PendingMutation;
use v8::PinScope;
use zip_dom::{Document, NodeData, NodeId};

/// Reports whether a node is inside the contents fragment of a template.
pub(super) fn in_template_contents(document: &Document, node: NodeId) -> bool {
    if let Some(inside) =
        crate::with_session(|session| in_template_contents_in(&session.document, node))
    {
        return inside;
    }
    in_template_contents_in(document, node)
}

pub(super) fn in_template_contents_in(document: &Document, node: NodeId) -> bool {
    let mut current = node;
    while let Some(current_node) = document.node(current) {
        if matches!(current_node.data(), NodeData::TemplateContents) {
            return true;
        }
        let Some(parent) = current_node.parent() else {
            return false;
        };
        current = parent;
    }
    false
}

/// Information about a parser script.
pub(super) struct ParserScriptInfo {
    pub(super) text: String,
    pub(super) is_module: bool,
}

/// Reads the source of a parser script through the connection rules.
///
/// Returns `None` when the script does not run: a missing source, a blocked
/// type, or an empty body.
pub(super) fn parser_script_text(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    fallback: &str,
) -> Option<ParserScriptInfo> {
    let global = scope.get_current_context().global(scope);
    let function = crate::js_modules::lookup(scope, "__zipParserScriptText")
        .filter(|value| value.is_function());
    let Some(function) = function else {
        return Some(ParserScriptInfo {
            text: fallback.to_owned(),
            is_module: false,
        });
    };
    let wrapper = crate::bindings::node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let result = function
        .cast::<v8::Function>()
        .call(&try_catch, global.into(), &[wrapper.into()]);
    if try_catch.has_caught() {
        return None;
    }
    let result = result?;
    if result.is_null() || result.is_undefined() {
        return None;
    }
    // Check if the result is an object with isModule property
    if let Some(obj) = result.to_object(&try_catch) {
        let is_module_key = crate::bindings::string(&try_catch, "isModule");
        if let Some(is_module_key) = is_module_key {
            if let Some(is_module_val) = obj.get(&try_catch, is_module_key.into()) {
                let is_module = is_module_val.boolean_value(&try_catch);
                let text_key = crate::bindings::string(&try_catch, "text");
                if let Some(text_key) = text_key {
                    if let Some(text_val) = obj.get(&try_catch, text_key.into()) {
                        if text_val.is_null_or_undefined() {
                            return None;
                        }
                        let text = text_val.to_rust_string_lossy(&try_catch);
                        return Some(ParserScriptInfo { text, is_module });
                    }
                }
            }
        }
    }
    // Fallback: classic script returns just the text string
    Some(ParserScriptInfo {
        text: result.to_rust_string_lossy(&try_catch),
        is_module: false,
    })
}

/// Reports a parser script failure through the harness hook when it exists.
pub(super) fn report_script_error(scope: &mut PinScope<'_, '_>, message: &str) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = crate::bindings::string(scope, "__zipHarness") else {
        return;
    };
    let Some(harness) = global.get(scope, key.into()) else {
        return;
    };
    let Some(object) = harness.to_object(scope) else {
        return;
    };
    let Some(key) = crate::bindings::string(scope, "scriptError") else {
        return;
    };
    let Some(value) = object.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let Some(message) = crate::bindings::string(scope, message) else {
        return;
    };
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, harness, &[message.into()]);
}

/// Queues the parser mutations to the observers of the realm.
///
/// The parser writes reach the queue in document order, both for HTML and XML,
/// and each record keeps the siblings captured when the parser wrote it.
pub(super) fn flush_pending(scope: &mut PinScope<'_, '_>, pending: &mut Vec<PendingMutation>) {
    if pending.is_empty() {
        return;
    }
    let operations = std::mem::take(pending);
    call_global(scope, "__zipBeginMutationBatch");
    for operation in operations {
        match (operation.added, operation.removed) {
            (Some(added), _) => crate::mutation::announce_child_list_exact(
                scope,
                operation.parent,
                &[added],
                &[],
                operation.previous,
                operation.next,
            ),
            (None, Some(removed)) => crate::mutation::announce_child_list_exact(
                scope,
                operation.parent,
                &[],
                &[removed],
                operation.previous,
                operation.next,
            ),
            _ => {}
        }
    }
    call_global(scope, "__zipEndMutationBatch");
}

/// Runs the referrer-meta hook of each meta element the parser connected, in
/// document order.
pub(super) fn flush_metas(scope: &mut PinScope<'_, '_>, metas: &mut Vec<NodeId>) {
    for node in std::mem::take(metas) {
        crate::connection::parser_element_connected(scope, node);
    }
}

/// Calls one argument-less global function when it exists.
pub(super) fn call_global(scope: &mut PinScope<'_, '_>, name: &str) {
    let global = scope.get_current_context().global(scope);
    let Some(value) = crate::js_modules::lookup(scope, name) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[]);
}

/// Exchanges the document of a parser with the document of the open session.
///
/// Returns the session document that was there before, to put back after the
/// script. The parser and the page use the same root id, so node wrappers
/// stay valid across the exchange.
pub(super) fn enter_parser_document(document: &mut Document, fresh: Document) -> Option<Document> {
    let parser_document = std::mem::replace(document, fresh);
    crate::with_session_mut(|session| {
        Some(std::mem::replace(&mut session.document, parser_document))
    })
    .flatten()
}

/// Puts back the document that was in the session before a script.
pub(super) fn leave_parser_document(document: &mut Document, previous: Document) {
    let mutated =
        crate::with_session_mut(|session| Some(std::mem::replace(&mut session.document, previous)))
            .flatten();
    if let Some(mutated) = mutated {
        *document = mutated;
    }
}

/// Reports whether a script element started: it has a source or its own text.
pub(super) fn script_started(node: NodeId) -> bool {
    crate::with_session(|session| {
        let Some(element) = session
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
        else {
            return false;
        };
        let has_source = element
            .attributes()
            .iter()
            .any(|attribute| attribute.name() == "src");
        let has_text = !session
            .document
            .text_content(node)
            .unwrap_or_default()
            .is_empty();
        has_source || has_text
    })
    .unwrap_or(false)
}

/// Hides the nonce attributes of the elements the parser created so far.
pub(super) fn hide_parser_nonces(scope: &mut PinScope<'_, '_>, sink: &mut LiveHtmlSink) {
    let nodes = std::mem::take(&mut sink.pending_nonces);
    for node in nodes {
        call_global_node(scope, "__zipHideNonceElement", node);
    }
}

/// Calls one global function with the wrapper of a node, when it exists.
pub(super) fn call_global_node(scope: &mut PinScope<'_, '_>, name: &str, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(value) = crate::js_modules::lookup(scope, name) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let wrapper = crate::bindings::node_object(scope, node);
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[wrapper.into()]);
}

/// Installs the parser associations created since the last sync into the
/// JavaScript form-owner state.
pub(super) fn sync_parser_forms(scope: &mut PinScope<'_, '_>, sink: &mut LiveHtmlSink) {
    if sink.synced_forms >= sink.parser_forms.len() {
        return;
    }
    let pending: Vec<(NodeId, NodeId)> = sink.parser_forms[sink.synced_forms..].to_vec();
    sink.synced_forms = sink.parser_forms.len();
    let global = scope.get_current_context().global(scope);
    let Some(value) = crate::js_modules::lookup(scope, "__zipParserAssociate") else {
        return;
    };
    let Ok(function) = v8::Local::<v8::Function>::try_from(value) else {
        return;
    };
    for (control, form) in pending {
        let control_object = crate::bindings::node_object(scope, control);
        let form_object = crate::bindings::node_object(scope, form);
        let result = {
            let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
            let try_catch = try_catch.init();
            function.call(
                &try_catch,
                global.into(),
                &[control_object.into(), form_object.into()],
            )
        };
        let _ = result;
    }
}
