use super::*;
use html5lib_parser::{StreamEvent, TreeSink};

// ------------------------------------------------------------------- state --

pub(super) enum DriveStatus {
    NeedMore,
    Paused,
    Finished,
    Aborted,
}

pub(super) struct AsyncRunGuard(Option<u32>);

impl Drop for AsyncRunGuard {
    fn drop(&mut self) {
        if let Some(handle) = self.0 {
            ASYNC_RUN_HANDLE.with(|cell| {
                if *cell.borrow() == Some(handle) {
                    *cell.borrow_mut() = None;
                }
            });
        }
    }
}

pub(super) fn halted_result(
    state: &StreamState,
    async_run: bool,
) -> Result<DriveStatus, StreamError> {
    if async_run && ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
        Ok(DriveStatus::Aborted)
    } else {
        Err(StreamError::dom(
            "HierarchyRequestError",
            "the stream insertion point is no longer valid",
        ))
    }
}

pub(super) fn drive_stream(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    mut event: StreamEvent<HtmlStreamSink>,
    async_run: bool,
) -> Result<DriveStatus, StreamError> {
    let _guard = if async_run {
        ASYNC_RUN_HANDLE.with(|cell| *cell.borrow_mut() = Some(state.handle));
        Some(AsyncRunGuard(Some(state.handle)))
    } else {
        None
    };
    loop {
        if state.abort_requested {
            return Ok(DriveStatus::Aborted);
        }
        match event {
            StreamEvent::Script {
                node,
                source,
                at_eof,
            } => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                let live = state.parser.sink().live.contains(&node);
                let same_document = state
                    .intended_document
                    .is_some_and(|document| crate::realm::node_document_of(node) == Some(document));
                if !live
                    || !same_document
                    || !state.parser.sink().run_scripts
                    || !state.run_scripts
                    || state.safe
                    || state.template_target
                    || at_eof
                {
                    crate::connection::mark_script_started(node);
                    event = state.parser.resume(None);
                    continue;
                }
                let info = script_info(scope, node);
                let external = info.as_ref().is_some_and(|info| info.external);
                let classic = info.as_ref().is_some_and(|info| info.classic);
                let module = info.as_ref().is_some_and(|info| info.module);
                let defer = info.as_ref().is_some_and(|info| info.defer);
                let async_attr = info.as_ref().is_some_and(|info| info.async_attr);
                if !classic && !module {
                    crate::connection::mark_script_started(node);
                    event = state.parser.resume(None);
                    continue;
                }
                let connected = node_is_connected(scope, node);
                if !external {
                    if !connected {
                        event = state.parser.resume(None);
                        continue;
                    }
                    if module {
                        // An inline module script runs after the parse; treat it
                        // as a deferred script with its own text.
                        crate::connection::mark_script_started(node);
                        state.deferred.push((node, String::new()));
                        event = state.parser.resume(None);
                        continue;
                    }
                    if async_run {
                        let token = state.next_task;
                        state.next_task = state.next_task.wrapping_add(1).max(1);
                        state.tasks.insert(
                            token,
                            ScriptTask {
                                node,
                                blocking: false,
                            },
                        );
                        state.blocked = Some(token);
                        schedule_inline_ready(scope, state.handle, token);
                        return Ok(DriveStatus::Paused);
                    }
                    eval_inline_script(scope, state, node, &source, false);
                    if state.abort_requested {
                        return Ok(DriveStatus::Aborted);
                    }
                    event = state.parser.resume(None);
                    continue;
                }
                let url = info
                    .as_ref()
                    .map(|info| info.url.clone())
                    .unwrap_or_default();
                if !connected {
                    event = state.parser.resume(None);
                    continue;
                }
                if module || defer {
                    crate::connection::mark_script_started(node);
                    state.deferred.push((node, url));
                    event = state.parser.resume(None);
                    continue;
                }
                if async_attr {
                    crate::connection::mark_script_started(node);
                    let token = state.next_task;
                    state.next_task = state.next_task.wrapping_add(1).max(1);
                    state.tasks.insert(
                        token,
                        ScriptTask {
                            node,
                            blocking: false,
                        },
                    );
                    start_script_fetch(scope, state.handle, token, &url);
                    event = state.parser.resume(None);
                    continue;
                }
                crate::connection::mark_script_started(node);
                let token = state.next_task;
                state.next_task = state.next_task.wrapping_add(1).max(1);
                state.tasks.insert(
                    token,
                    ScriptTask {
                        node,
                        blocking: true,
                    },
                );
                state.blocked = Some(token);
                start_script_fetch(scope, state.handle, token, &url);
                return Ok(DriveStatus::Paused);
            }
            StreamEvent::Checkpoint => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                scope.perform_microtask_checkpoint();
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                event = state.parser.resume(None);
            }
            StreamEvent::NeedMore => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                run_deferred_upgrades(scope, state);
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                if let Some(chunk) = state.queued_input.pop_front() {
                    event = state.parser.feed(&chunk);
                    continue;
                }
                return Ok(DriveStatus::NeedMore);
            }
            StreamEvent::Finished => {
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                run_deferred_upgrades(scope, state);
                if ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                state.parser.sink_mut().finish_open_templates();
                flush_sink(scope, state);
                if state.parser.sink().stream_halted() {
                    return halted_result(state, async_run);
                }
                state.finished = true;
                return Ok(DriveStatus::Finished);
            }
            StreamEvent::Halted => {
                flush_sink(scope, state);
                if async_run && ABORT_FLAGS.with(|cell| cell.borrow().contains(&state.handle)) {
                    return Ok(DriveStatus::Aborted);
                }
                return Err(StreamError::dom(
                    "HierarchyRequestError",
                    "the stream insertion point is no longer valid",
                ));
            }
        }
    }
}

pub(super) fn finish_parser_and_drive(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    async_run: bool,
) -> Result<DriveStatus, StreamError> {
    let event = state.parser.finish();
    drive_stream(scope, state, event, async_run)
}

pub(super) fn finalize_stream_tail(
    scope: &mut PinScope<'_, '_>,
    state: &mut StreamState,
    settle_js: Option<Result<(), StreamError>>,
) {
    flush_sink(scope, state);
    update_style_pending(scope, state, true);
    let deferred = std::mem::take(&mut state.deferred);
    let failed = settle_js.as_ref().is_some_and(|result| result.is_err());
    if !failed {
        schedule_deferred(scope, deferred);
    }
    if let Some(result) = settle_js {
        settle_pending_close(scope, state.handle, result.err());
    }
}
