use super::*;
use crate::bindings::node_from_object;
use crate::with_session_mut;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};

// ------------------------------------------------------------------- state --

pub(super) fn stream_script_ready<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    let token = arguments.get(1).uint32_value(scope).unwrap_or(0);
    let text_value = arguments.get(2);
    let text = if text_value.is_null_or_undefined() {
        None
    } else {
        Some(text_value.to_rust_string_lossy(scope))
    };
    let Some(mut state) = stream_state_take(handle) else {
        return;
    };
    let Some(task) = state.tasks.remove(&token) else {
        stream_state_put(state);
        return;
    };
    let was_blocked = state.blocked == Some(token);
    if was_blocked {
        state.blocked = None;
    }
    let runnable = script_node_runnable(scope, &state, task.node);
    if runnable {
        match text {
            Some(text) if !text.is_empty() => {
                eval_stream_script_resuming(scope, &mut state, task.node, &text, true);
            }
            _ => {
                if task.blocking {
                    fire_script_event(scope, task.node, "error");
                }
            }
        }
    }
    if state.abort_requested {
        abort_state(scope, state);
        return;
    }
    if !was_blocked {
        if state.tasks.is_empty() && state.close_requested {
            finalize_stream_tail(scope, &mut state, Some(Ok(())));
        } else {
            stream_state_put(state);
        }
        return;
    }
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = Some(state.handle));
    let event = state.parser.resume(None);
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = None);
    match drive_stream(scope, &mut state, event, true) {
        Ok(DriveStatus::Paused) => {
            stream_state_put(state);
        }
        Ok(DriveStatus::Aborted) => {
            let pending = state.close_requested;
            abort_state(scope, state);
            let _ = pending;
        }
        Ok(DriveStatus::Finished) => {
            let pending = state.close_requested;
            finalize_stream_tail(scope, &mut state, if pending { Some(Ok(())) } else { None });
        }
        Ok(DriveStatus::NeedMore) => {
            if state.close_requested {
                match finish_parser_and_drive(scope, &mut state, true) {
                    Ok(DriveStatus::Finished) => {
                        finalize_stream_tail(scope, &mut state, Some(Ok(())));
                    }
                    Ok(DriveStatus::Paused) => {
                        stream_state_put(state);
                    }
                    Ok(_) => {
                        stream_state_put(state);
                    }
                    Err(error) => {
                        finalize_stream_tail(scope, &mut state, Some(Err(error)));
                    }
                }
            } else {
                stream_state_put(state);
            }
        }
        Err(error) => {
            finalize_stream_tail(scope, &mut state, Some(Err(error)));
        }
    }
}

pub(super) fn stream_inline_ready<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    let token = arguments.get(1).uint32_value(scope).unwrap_or(0);
    let Some(mut state) = stream_state_take(handle) else {
        return;
    };
    let Some(task) = state.tasks.remove(&token) else {
        stream_state_put(state);
        return;
    };
    if state.blocked == Some(token) {
        state.blocked = None;
    }
    let text = parser_script_text(scope, task.node, "").unwrap_or_default();
    eval_stream_script_resuming(scope, &mut state, task.node, &text, false);
    if state.abort_requested {
        abort_state(scope, state);
        return;
    }
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = Some(state.handle));
    let event = state.parser.resume(None);
    ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = None);
    match drive_stream(scope, &mut state, event, true) {
        Ok(DriveStatus::Paused) => {
            stream_state_put(state);
        }
        Ok(DriveStatus::Aborted) => {
            abort_state(scope, state);
        }
        Ok(DriveStatus::Finished) => {
            let pending = state.close_requested;
            finalize_stream_tail(scope, &mut state, if pending { Some(Ok(())) } else { None });
        }
        Ok(DriveStatus::NeedMore) => {
            if state.close_requested {
                match finish_parser_and_drive(scope, &mut state, true) {
                    Ok(DriveStatus::Finished) => {
                        finalize_stream_tail(scope, &mut state, Some(Ok(())));
                    }
                    Ok(DriveStatus::Paused) => {
                        stream_state_put(state);
                    }
                    Ok(_) => {
                        stream_state_put(state);
                    }
                    Err(error) => {
                        finalize_stream_tail(scope, &mut state, Some(Err(error)));
                    }
                }
            } else {
                stream_state_put(state);
            }
        }
        Err(error) => {
            finalize_stream_tail(scope, &mut state, Some(Err(error)));
        }
    }
}

pub(super) fn stream_deferred_ready<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'s, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let text_value = arguments.get(1);
    if text_value.is_null_or_undefined() {
        return;
    }
    let text = text_value.to_rust_string_lossy(scope);
    if text.is_empty() {
        return;
    }
    if !node_is_connected(scope, node) {
        return;
    }
    crate::connection::mark_script_started(node);
    if let Some(message) = eval_script_via_js(scope, node, &text, true) {
        report_script_error(scope, &message);
    }
}

pub(super) fn stream_write<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    let text = arguments.get(1).to_rust_string_lossy(scope);
    let resuming = RESUMING.with(|cell| cell.borrow().contains(&handle));
    if resuming {
        NESTED_OPS.with(|cell| {
            cell.borrow_mut()
                .entry(handle)
                .or_default()
                .push(NestedOp::Write(text));
        });
        return_undefined(scope, return_value);
        return;
    }
    let Some(mut state) = stream_state_take(handle) else {
        return_undefined(scope, return_value);
        return;
    };
    if state.finished {
        stream_state_put(state);
        return_error(
            scope,
            return_value,
            StreamError::dom("InvalidStateError", "the stream has finished"),
        );
        return;
    }
    let invalid_reference = {
        let sink = state.parser.sink();
        sink.reference.is_some()
            && !with_session_mut(|session| sink.reference_valid(&session.document)).unwrap_or(true)
    };
    if invalid_reference {
        abort_state(scope, state);
        return_error(
            scope,
            return_value,
            StreamError::dom(
                "HierarchyRequestError",
                "the stream insertion point is no longer valid",
            ),
        );
        return;
    }
    if state.blocked.is_some() {
        state.queued_input.push_back(text);
        stream_state_put(state);
        return_undefined(scope, return_value);
        return;
    }
    let event = state.parser.feed(&text);
    match drive_stream(scope, &mut state, event, false) {
        Ok(DriveStatus::Paused) => {
            update_style_pending(scope, &state, false);
            stream_state_put(state);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::NeedMore) => {
            let aborted = ABORT_FLAGS.with(|cell| cell.borrow_mut().remove(&handle));
            if aborted {
                abort_state(scope, state);
                return_undefined(scope, return_value);
                return;
            }
            update_style_pending(scope, &state, false);
            stream_state_put(state);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Finished) => {
            finalize_stream_tail(scope, &mut state, None);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Aborted) => {
            abort_state(scope, state);
            return_undefined(scope, return_value);
        }
        Err(error) => {
            abort_state(scope, state);
            return_error(scope, return_value, error);
        }
    }
}

pub(super) fn stream_close<'s>(
    scope: &mut PinScope<'s, '_>,
    arguments: FunctionCallbackArguments<'_>,
    return_value: ReturnValue<'s, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    if RESUMING.with(|cell| cell.borrow().contains(&handle)) {
        NESTED_OPS.with(|cell| {
            cell.borrow_mut()
                .entry(handle)
                .or_default()
                .push(NestedOp::Close);
        });
        return_pending(scope, return_value);
        return;
    }
    let Some(mut state) = stream_state_take(handle) else {
        return_undefined(scope, return_value);
        return;
    };
    if state.finished {
        return_undefined(scope, return_value);
        return;
    }
    if !state.tasks.is_empty() {
        state.close_requested = true;
        stream_state_put(state);
        return_pending(scope, return_value);
        return;
    }
    if state.blocked.is_some() {
        state.close_requested = true;
        stream_state_put(state);
        return_pending(scope, return_value);
        return;
    }
    match finish_parser_and_drive(scope, &mut state, false) {
        Ok(DriveStatus::Finished) => {
            finalize_stream_tail(scope, &mut state, None);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Paused) => {
            state.close_requested = true;
            stream_state_put(state);
            return_pending(scope, return_value);
        }
        Ok(DriveStatus::NeedMore) => {
            finalize_stream_tail(scope, &mut state, None);
            return_undefined(scope, return_value);
        }
        Ok(DriveStatus::Aborted) => {
            abort_state(scope, state);
            return_undefined(scope, return_value);
        }
        Err(error) => {
            abort_state(scope, state);
            return_error(scope, return_value, error);
        }
    }
}

pub(super) fn stream_abort(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let handle = arguments.get(0).uint32_value(scope).unwrap_or(0);
    if RESUMING.with(|cell| cell.borrow().contains(&handle)) {
        NESTED_OPS.with(|cell| {
            cell.borrow_mut()
                .entry(handle)
                .or_default()
                .push(NestedOp::Abort);
        });
        return;
    }
    let Some(state) = stream_state_take(handle) else {
        ABORT_FLAGS.with(|cell| {
            cell.borrow_mut().insert(handle);
        });
        return;
    };
    abort_state(scope, state);
}
