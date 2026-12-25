use super::*;
use crate::bindings::{node_from_object, node_object, string};
use crate::with_session_mut;
use v8::{Array, Local, Object, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

// ------------------------------------------------------------------- state --

pub(super) fn attach_declarative_roots(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    templates: &[NodeId],
) {
    if templates.is_empty() {
        return;
    }
    call_nodes_hook(scope, "__zipAttachDeclarativeShadowRoots", templates);
    let Some(root_key) = string(scope, "__zipDeclarativeRoot") else {
        return;
    };
    let Some(host_key) = string(scope, "__zipDeclarativeHost") else {
        return;
    };
    let mut entries = Vec::new();
    for &template in templates {
        let object = node_object(scope, template);
        let root = object
            .get(scope, root_key.into())
            .and_then(|value| value.to_object(scope))
            .and_then(|root| node_from_object(scope, root));
        let host = object
            .get(scope, host_key.into())
            .and_then(|value| value.to_object(scope))
            .and_then(|host| node_from_object(scope, host));
        let (Some(root), Some(host)) = (root, host) else {
            continue;
        };
        let contents =
            with_session_mut(|session| template_content(&session.document, template)).flatten();
        if let Some(contents) = contents {
            entries.push((contents, root, host));
        }
    }
    state.parser.sink_mut().add_declarative_redirects(entries);
}

pub(super) fn run_deferred_upgrades(scope: &mut PinScope<'_, '_>, state: &mut StreamState) {
    let nodes = state.parser.sink_mut().take_deferred_upgrades();
    if !nodes.is_empty() {
        call_nodes_hook(scope, "__zipCustomElementUpgrade", &nodes);
    }
}

pub(super) fn flush_sink(scope: &mut PinScope<'_, '_>, state: &mut StreamState) {
    state.parser.sink_mut().flush_pending_text();
    let dsd = state.parser.sink_mut().take_declarative_templates();
    attach_declarative_roots(scope, state, &dsd);
    let deferred = state.parser.sink().deferred_upgrades();
    let events = state.parser.sink_mut().take_events();
    drain_events(scope, events, &deferred);
}

#[derive(Clone)]
pub(super) struct ScriptInfo {
    pub(super) external: bool,
    pub(super) url: String,
    pub(super) classic: bool,
    pub(super) module: bool,
    pub(super) defer: bool,
    pub(super) async_attr: bool,
}

pub(super) fn script_info(scope: &mut PinScope<'_, '_>, node: NodeId) -> Option<ScriptInfo> {
    let global = scope.get_current_context().global(scope);
    let value = crate::js_modules::lookup(scope, "__zipStreamScriptInfo")?;
    if !value.is_function() {
        return None;
    }
    let function = value.cast::<v8::Function>();
    let object = node_object(scope, node);
    let result = {
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let value = function.call(&try_catch, global.into(), &[object.into()])?;
        value.to_object(&try_catch)?
    };
    let flag = |scope: &mut PinScope<'_, '_>, name: &str| -> bool {
        let Some(key) = string(scope, name) else {
            return false;
        };
        let Some(value) = result.get(scope, key.into()) else {
            return false;
        };
        value.boolean_value(scope)
    };
    let string_field = |scope: &mut PinScope<'_, '_>, name: &str| -> String {
        let Some(key) = string(scope, name) else {
            return String::new();
        };
        result
            .get(scope, key.into())
            .map(|value| value.to_rust_string_lossy(scope))
            .unwrap_or_default()
    };
    Some(ScriptInfo {
        external: flag(scope, "external"),
        url: string_field(scope, "url"),
        classic: flag(scope, "classic"),
        module: flag(scope, "module"),
        defer: flag(scope, "defer"),
        async_attr: flag(scope, "async"),
    })
}

pub(super) fn call_global_with_values(
    scope: &mut PinScope<'_, '_>,
    name: &str,
    args: &[Local<'_, Value>],
) {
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
    let _ = function.call(&try_catch, global.into(), args);
}

pub(super) fn start_script_fetch(scope: &mut PinScope<'_, '_>, handle: u32, token: u32, url: &str) {
    let handle_value = v8::Integer::new(scope, handle as i32);
    let token_value = v8::Integer::new(scope, token as i32);
    let Some(url_value) = string(scope, url) else {
        return;
    };
    call_global_with_values(
        scope,
        "__zipStreamFetchScript",
        &[handle_value.into(), token_value.into(), url_value.into()],
    );
}

pub(super) fn fire_script_event(scope: &mut PinScope<'_, '_>, node: NodeId, kind: &str) {
    let object = node_object(scope, node);
    let Some(kind_value) = string(scope, kind) else {
        return;
    };
    call_global_with_values(
        scope,
        "__zipStreamFireScriptEvent",
        &[object.into(), kind_value.into()],
    );
}

pub(super) fn return_pending<'s>(
    scope: &mut PinScope<'s, '_>,
    mut return_value: ReturnValue<'s, Value>,
) {
    let object = Object::new(scope);
    if let Some(key) = string(scope, "__zipPending") {
        object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
    }
    return_value.set(object.into());
}

pub(super) fn settle_pending_close(
    scope: &mut PinScope<'_, '_>,
    handle: u32,
    error: Option<StreamError>,
) {
    let handle_value = v8::Integer::new(scope, handle as i32);
    match error {
        None => {
            let null = v8::null(scope);
            call_global_with_values(
                scope,
                "__zipStreamFinishClose",
                &[handle_value.into(), null.into()],
            );
        }
        Some(error) => {
            let object = Object::new(scope);
            if let Some(key) = string(scope, "__zipStreamError") {
                object.set(scope, key.into(), v8::Boolean::new(scope, true).into());
            }
            if let Some(key) = string(scope, "__zipErrorKind") {
                if let Some(text) = string(scope, error.kind) {
                    object.set(scope, key.into(), text.into());
                }
            }
            if let Some(key) = string(scope, "__zipErrorName") {
                if let Some(text) = string(scope, &error.name) {
                    object.set(scope, key.into(), text.into());
                }
            }
            if let Some(key) = string(scope, "__zipErrorMessage") {
                if let Some(text) = string(scope, &error.message) {
                    object.set(scope, key.into(), text.into());
                }
            }
            call_global_with_values(
                scope,
                "__zipStreamFinishClose",
                &[handle_value.into(), object.into()],
            );
        }
    }
}

pub(super) fn schedule_inline_ready(scope: &mut PinScope<'_, '_>, handle: u32, token: u32) {
    call_global_with_values(
        scope,
        "__zipStreamInlineReady",
        &[
            v8::Integer::new(scope, handle as i32).into(),
            v8::Integer::new(scope, token as i32).into(),
        ],
    );
}

pub(super) fn schedule_deferred(scope: &mut PinScope<'_, '_>, items: Vec<(NodeId, String)>) {
    if items.is_empty() {
        return;
    }
    let array = Array::new(scope, items.len() as i32);
    for (index, (node, url)) in items.iter().enumerate() {
        let object = Object::new(scope);
        let node_value = node_object(scope, *node);
        if let Some(key) = string(scope, "node") {
            object.set(scope, key.into(), node_value.into());
        }
        if let Some(key) = string(scope, "url") {
            if let Some(text) = string(scope, url) {
                object.set(scope, key.into(), text.into());
            }
        }
        array.set_index(scope, index as u32, object.into());
    }
    call_global_with_values(scope, "__zipStreamRunDeferred", &[array.into()]);
}

pub(super) fn drain_nested_ops(state: &mut StreamState, handle: u32) {
    let ops = NESTED_OPS.with(|cell| cell.borrow_mut().remove(&handle));
    if let Some(ops) = ops {
        for op in ops {
            match op {
                NestedOp::Write(text) => state.queued_input.push_back(text),
                NestedOp::Close => state.close_requested = true,
                NestedOp::Abort => state.abort_requested = true,
            }
        }
    }
}

pub(super) fn mark_live_scripts_started(state: &StreamState) {
    let scripts: Vec<NodeId> = state.parser.sink().live.iter().copied().collect();
    for node in scripts {
        let is_script =
            with_session_mut(|session| is_script_element(&session.document, node)).unwrap_or(false);
        if is_script {
            crate::connection::mark_script_started(node);
        }
    }
}

pub(super) fn abort_state(scope: &mut PinScope<'_, '_>, state: StreamState) {
    mark_live_scripts_started(&state);
    ABORT_FLAGS.with(|cell| {
        cell.borrow_mut().remove(&state.handle);
    });
    update_style_pending(scope, &state, true);
}

pub(super) fn script_node_runnable(
    scope: &mut PinScope<'_, '_>,
    state: &StreamState,
    node: NodeId,
) -> bool {
    if !state.run_scripts || state.safe || !state.parser.sink().run_scripts {
        return false;
    }
    if state.template_target {
        return false;
    }
    if !state.parser.sink().live.contains(&node) {
        return false;
    }
    let same_document = state
        .intended_document
        .is_some_and(|document| crate::realm::node_document_of(node) == Some(document));
    if !same_document {
        return false;
    }
    node_is_connected(scope, node)
}

pub(super) fn eval_script_via_js(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    text: &str,
    ignore_writes: bool,
) -> Option<String> {
    let object = node_object(scope, node);
    let text_value = string(scope, text)?;
    let global = scope.get_current_context().global(scope);
    let value = crate::js_modules::lookup(scope, "__zipStreamEvalScript")?;
    if !value.is_function() {
        return None;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let result = function.call(
        &try_catch,
        global.into(),
        &[
            object.into(),
            text_value.into(),
            v8::Boolean::new(&try_catch, ignore_writes).into(),
        ],
    )?;
    if result.is_null_or_undefined() {
        return None;
    }
    Some(result.to_rust_string_lossy(&try_catch))
}

pub(super) fn eval_stream_script_resuming(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    node: NodeId,
    text: &str,
    external: bool,
) {
    if text.is_empty() {
        return;
    }
    crate::connection::mark_script_started(node);
    let handle = state.handle;
    RESUMING.with(|cell| {
        cell.borrow_mut().insert(handle);
    });
    let result = eval_script_via_js(scope, node, text, external);
    RESUMING.with(|cell| {
        cell.borrow_mut().remove(&handle);
    });
    drain_nested_ops(state, handle);
    if let Some(message) = result {
        report_script_error(scope, &message);
    }
}

pub(super) fn eval_inline_script(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    node: NodeId,
    source: &str,
    async_run: bool,
) {
    if !async_run {
        let text = parser_script_text(scope, node, source);
        let Some(text) = text else {
            crate::connection::mark_script_started(node);
            return;
        };
        if text.is_empty() {
            crate::connection::mark_script_started(node);
            return;
        }
        crate::connection::mark_script_started(node);
        if let Some(message) = eval_script_via_js(scope, node, &text, false) {
            report_script_error(scope, &message);
        }
        return;
    }
    eval_stream_script_resuming(scope, state, node, source, false);
}
