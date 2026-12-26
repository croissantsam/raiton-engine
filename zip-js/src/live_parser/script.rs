use super::helpers::{
    call_global, call_global_node, enter_parser_document, flush_metas, flush_pending,
    hide_parser_nonces, in_template_contents, in_template_contents_in, leave_parser_document,
    parser_script_text, report_script_error, script_started, sync_parser_forms,
};
use super::sink::LiveHtmlSink;
use super::writes::{
    PendingMutation, begin_parser_writes, parser_write_script, restore_parser_write_script,
    set_parser_write_script, take_parser_writes,
};
use crate::ScriptError;
use std::cell::Cell;
use v8::PinScope;
use zip_dom::{Document, NodeId};

thread_local! {
    /// Count of written inline parser scripts already run synchronously. The
    /// parser sees their markup again and must not run them twice.
    static SKIP_WRITTEN_SCRIPTS: Cell<usize> = const { Cell::new(0) };
}

/// Runs one inline script element that a parser write inserted.
pub(crate) fn run_written_inline_script(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let previous = parser_write_script();
    crate::live_parser::push_script_write_offset(node);
    run_script_node(scope, node, "");
    crate::live_parser::pop_script_write_offset();
    restore_parser_write_script(previous);
}

/// Runs one parser script node in the open realm.
pub(super) fn run_script_node(scope: &mut PinScope<'_, '_>, node: NodeId, source: &str) {
    let script_info = parser_script_text(scope, node, source);
    if script_info.is_some() && script_started(node) {
        crate::connection::mark_script_started(node);
    }
    let Some(info) = script_info else {
        return;
    };
    if info.text.is_empty() {
        return;
    }
    call_global_node(scope, "__zipPushCurrentScript", node);
    set_parser_write_script(node);
    let result = if info.is_module {
        // Call __zipEvalModuleScript(node, text, base, page, policy)
        // The JavaScript implementation reads baseURI, URL, and __zipReferrerPolicy from the document
        let node_obj = crate::bindings::node_object(scope, node);
        let text_val = crate::bindings::string(scope, &info.text);
        let global = scope.get_current_context().global(scope);
        let func = crate::js_modules::lookup(scope, "__zipEvalModuleScript");
        match (text_val, func) {
            (Some(text_val), Some(func)) => {
                if func.is_function() {
                    let func = func.cast::<v8::Function>();
                    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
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
        crate::eval_in_scope(scope, &info.text).map(|_| ())
    };
    call_global(scope, "__zipPopCurrentScript");
    call_global(scope, "__zipClearCurrentScriptPosition");
    if let Err(error) = result {
        report_script_error(scope, &error.message);
    }
}

/// Removes the nodes that a template patch replaced, after the frames they
/// hold have run their `pagehide` listeners.
pub(super) fn process_pending_removals(scope: &mut PinScope<'_, '_>, sink: &mut LiveHtmlSink) {
    let removals = std::mem::take(&mut sink.pending_removals);
    if removals.is_empty() {
        return;
    }
    crate::custom_elements::disconnect_before(scope, &removals);
    crate::frame::disconnect_before(scope, &removals);
    let mut events = Vec::new();
    crate::with_session_mut(|session| {
        for node in removals {
            let Some(parent) = session.document.node(node).and_then(|node| node.parent()) else {
                continue;
            };
            let children = session
                .document
                .node(parent)
                .map(|node| node.children().to_vec())
                .unwrap_or_default();
            let index = children.iter().position(|item| *item == node);
            let previous = index
                .and_then(|index| index.checked_sub(1))
                .and_then(|index| children.get(index).copied());
            let next = index.and_then(|index| children.get(index + 1).copied());
            if session.document.remove_child(parent, node).is_ok() {
                events.push(PendingMutation {
                    parent,
                    added: None,
                    removed: Some(node),
                    previous,
                    next,
                });
            }
        }
    });
    crate::frame::disconnect_after(scope);
    if sink.record {
        sink.pending.extend(events);
    }
}

/// Runs the parser script of an HTML sink.
///
/// Returns the text the script wrote with `document.write`, which the parser
/// tokenizes at the point where the script ended.
pub(super) fn run_html_script(
    scope: &mut PinScope<'_, '_>,
    sink: &mut LiveHtmlSink,
    source: &str,
) -> Option<String> {
    let script = sink.last_script.take();
    let previous = enter_parser_document(&mut sink.document, Document::new())?;
    sync_parser_forms(scope, sink);
    begin_parser_writes(None);
    // A script inside a template is inert until a patch moves it into the
    // document. A patch that already moved a script runs it before the next
    // parser script and in source order.
    loop {
        process_pending_removals(scope, sink);
        flush_pending(scope, &mut sink.pending);
        flush_metas(scope, &mut sink.pending_metas);
        hide_parser_nonces(scope, sink);
        let patched = std::mem::take(&mut sink.patched_elements);
        crate::custom_elements::upgrade_nodes(scope, &patched);
        let created = std::mem::take(&mut sink.pending_elements);
        let created: Vec<_> = created
            .into_iter()
            .filter(|node| !in_template_contents_in(&sink.document, *node))
            .collect();
        crate::custom_elements::connect_parser_nodes(scope, &created);
        if sink.has_declarative_shadow {
            let document = crate::bindings::document_object(scope);
            crate::shadow::attach_initial_roots(scope, document);
            sink.has_declarative_shadow = false;
        }
        scope.perform_microtask_checkpoint();
        if let Some(node) = sink.patched_scripts.pop_front() {
            if in_template_contents(&sink.document, node) {
                continue;
            }
            run_script_node(scope, node, "");
            scope.perform_microtask_checkpoint();
            sink.record = crate::mutation::observing(scope);
            continue;
        }
        if let Some(node) = script {
            let skip = SKIP_WRITTEN_SCRIPTS.with(|cell| {
                let count = cell.get();
                if count > 0 {
                    cell.set(count - 1);
                }
                count > 0
            });
            if !skip {
                let connected =
                    crate::with_session(|session| session.document.document_of(node).is_some())
                        .unwrap_or(true);
                if connected && !in_template_contents(&sink.document, node) {
                    run_script_node(scope, node, source);
                }
            }
            scope.perform_microtask_checkpoint();
        }
        sink.record = crate::mutation::observing(scope);
        sink.patch_index.clear();
        break;
    }
    crate::with_session_mut(|session| {
        crate::live_parser::discard_parser_writes(&mut session.document, true);
    });
    let (written, executed) = take_parser_writes();
    if executed > 0 {
        SKIP_WRITTEN_SCRIPTS.with(|cell| cell.set(cell.get() + executed));
    }
    leave_parser_document(&mut sink.document, previous);
    written
}
