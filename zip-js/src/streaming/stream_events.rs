use super::*;
use crate::bindings::{node_object, string};
use v8::{Array, Local, PinScope};
use zip_dom::NodeId;

// ------------------------------------------------------------------- state --

pub(super) fn report_script_error(scope: &mut PinScope<'_, '_>, message: &str) {
    let Some(message_value) = string(scope, message) else {
        return;
    };
    let global = scope.get_current_context().global(scope);
    if let Some(value) = crate::js_modules::lookup(scope, "__zipStreamReportError")
        && value.is_function()
    {
        let function = value.cast::<v8::Function>();
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let _ = function.call(&try_catch, global.into(), &[message_value.into()]);
        return;
    }
    let Some(key) = string(scope, "__zipHarness") else {
        return;
    };
    let Some(harness) = global.get(scope, key.into()) else {
        return;
    };
    let Some(object) = harness.to_object(scope) else {
        return;
    };
    let Some(key) = string(scope, "scriptError") else {
        return;
    };
    let Some(value) = object.get(scope, key.into()) else {
        return;
    };
    if !value.is_function() {
        return;
    }
    let function = value.cast::<v8::Function>();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, harness, &[message_value.into()]);
}

pub(super) fn parser_script_text(
    scope: &mut PinScope<'_, '_>,
    node: NodeId,
    fallback: &str,
) -> Option<String> {
    let global = scope.get_current_context().global(scope);
    let function = crate::js_modules::lookup(scope, "__zipParserScriptText")
        .filter(|value| value.is_function());
    let Some(function) = function else {
        return Some(fallback.to_owned());
    };
    let wrapper = node_object(scope, node);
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
    // The parser script helper returns `{ text, isModule }` for a module or
    // classic script. Read the source text out of that object.
    if result.is_object() {
        let object = result.to_object(&try_catch)?;
        let key = string(&try_catch, "text")?;
        let value = object.get(&try_catch, key.into())?;
        if value.is_null() || value.is_undefined() {
            return None;
        }
        return Some(value.to_rust_string_lossy(&try_catch));
    }
    Some(result.to_rust_string_lossy(&try_catch))
}

pub(super) fn call_nodes_hook(scope: &mut PinScope<'_, '_>, name: &str, nodes: &[NodeId]) {
    if nodes.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(value) = crate::js_modules::lookup(scope, name) else {
        return;
    };
    let Some(function) = Local::<v8::Function>::try_from(value).ok() else {
        return;
    };
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[array.into()]);
}

pub(super) fn call_nodes_hook_flag(
    scope: &mut PinScope<'_, '_>,
    name: &str,
    nodes: &[NodeId],
    flag: bool,
) {
    if nodes.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(value) = crate::js_modules::lookup(scope, name) else {
        return;
    };
    let Some(function) = Local::<v8::Function>::try_from(value).ok() else {
        return;
    };
    let array = Array::new(scope, nodes.len() as i32);
    for (index, node) in nodes.iter().enumerate() {
        let object = node_object(scope, *node);
        array.set_index(scope, index as u32, object.into());
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(
        &try_catch,
        global.into(),
        &[array.into(), v8::Boolean::new(&try_catch, flag).into()],
    );
}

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

pub(super) fn update_style_pending(
    scope: &mut PinScope<'_, '_>,
    state: &StreamState,
    clear_all: bool,
) {
    let styles = state.parser.sink().styles.clone();
    if styles.is_empty() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let Some(value) = crate::js_modules::lookup(scope, "__zipSetStylePending") else {
        return;
    };
    let Some(hook) = Local::<v8::Function>::try_from(value).ok() else {
        return;
    };
    let open: HashSet<NodeId> = if clear_all {
        HashSet::new()
    } else {
        state.parser.open_nodes().into_iter().collect()
    };
    for node in styles {
        let pending = open.contains(&node);
        let object = node_object(scope, node);
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        let _ = hook.call(
            &try_catch,
            global.into(),
            &[object.into(), v8::Boolean::new(&try_catch, pending).into()],
        );
    }
}

pub(super) fn drain_events(
    scope: &mut PinScope<'_, '_>,
    events: Vec<SinkEvent>,
    deferred: &[NodeId],
) {
    if events.is_empty() {
        return;
    }
    let has_mutation = events.iter().any(|event| {
        matches!(
            event,
            SinkEvent::ChildList { .. } | SinkEvent::CharData { .. }
        )
    });
    if has_mutation {
        call_global(scope, "__zipBeginMutationBatch");
    }
    for event in events {
        match event {
            SinkEvent::ChildList {
                parent,
                added,
                removed,
                previous,
                next,
            } => {
                crate::mutation::announce_child_list_exact(
                    scope, parent, &added, &removed, previous, next,
                );
            }
            SinkEvent::CharData { node, old } => {
                crate::mutation::announce_character_data(scope, node, Some(&old));
            }
            SinkEvent::Inserted { node, connected } => {
                call_nodes_hook(scope, "__zipStreamNoteInserted", &[node]);
                if deferred.contains(&node) {
                    if connected {
                        call_nodes_hook(scope, "__zipImageConnected", &[node]);
                    }
                    continue;
                }
                call_nodes_hook(scope, "__zipCustomElementUpgrade", &[node]);
                call_nodes_hook_flag(scope, "__zipCustomElementConnected", &[node], connected);
                if connected {
                    call_nodes_hook(scope, "__zipImageConnected", &[node]);
                }
            }
            SinkEvent::Removed {
                node,
                was_connected,
            } => {
                if was_connected {
                    call_nodes_hook(scope, "__zipCustomElementDisconnectForced", &[node]);
                }
            }
        }
    }
    if has_mutation {
        call_global(scope, "__zipEndMutationBatch");
    }
}
