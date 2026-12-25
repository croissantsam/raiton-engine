use super::super::thread::{InboxEvent, current_threaded};
use super::messages::fallback_url;
use super::*;

pub(super) fn clear_worker_timers(scope: &mut PinScope<'_, '_>, worker: u64) {
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.timers.retain(|_, timer| timer.worker != worker);
        state
            .worker_timer_tokens
            .retain(|(owner, _), _| *owner != worker);
    });
    page_clear_all_timers(scope, worker);
}

/// Runs `__zipWorkerSetTimer` of a worker: stores the callback and arms a page timer.
pub(crate) fn worker_set_timer(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(callback) = Local::<Function>::try_from(arguments.get(0)).ok() else {
        return;
    };
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    let unavailable = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_none_or(|entry| entry.closed || entry.terminated)
    });
    if unavailable {
        return;
    }
    let delay = arguments
        .get(1)
        .number_value(scope)
        .unwrap_or(0.0)
        .clamp(0.0, 4_294_967_295.0);
    let repeat = arguments.get(2).boolean_value(scope);
    let token = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_token += 1;
        state.next_token
    });
    let threaded = current_threaded();
    STATE.with(|cell| {
        cell.borrow_mut().timers.insert(
            token,
            Timer {
                worker,
                callback: Some(Global::new(scope, callback)),
                repeat,
                threaded: threaded.is_some(),
                worker_token: token,
            },
        );
    });
    if let Some(thread) = threaded {
        thread.creator_inbox.push(InboxEvent::ArmTimer {
            worker: thread.local_id,
            token,
            delay,
            repeat,
        });
        return_value.set(v8::Number::new(scope, token as f64).into());
        return;
    }
    if !page_set_timer(scope, worker, token, delay, repeat) {
        STATE.with(|cell| {
            cell.borrow_mut().timers.remove(&token);
        });
        return;
    }
    return_value.set(v8::Number::new(scope, token as f64).into());
}

/// Runs `__zipWorkerClearTimer` of a worker: drops one timer.
pub(crate) fn worker_clear_timer(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let token = raw as u64;
    if let Some(thread) = current_threaded() {
        let removed = STATE.with(|cell| cell.borrow_mut().timers.remove(&token));
        if removed.is_some() {
            thread.creator_inbox.push(InboxEvent::ClearTimer {
                worker: thread.local_id,
                token,
            });
        }
        return;
    }
    let timer = STATE.with(|cell| cell.borrow_mut().timers.remove(&token));
    let Some(timer) = timer else {
        return;
    };
    page_clear_timer(scope, timer.worker, token);
}

/// Runs `__zipWorkerTimerFire` on the creator: calls one timer in its worker.
pub(crate) fn worker_timer_fire(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let token = raw as u64;
    let threaded = STATE.with(|cell| {
        let state = cell.borrow();
        state.timers.get(&token).and_then(|timer| {
            timer.threaded.then(|| {
                let worker = timer.worker;
                let worker_token = timer.worker_token;
                let repeat = timer.repeat;
                let target = state
                    .workers
                    .get(&worker)
                    .and_then(|entry| entry.thread.clone());
                (worker, worker_token, repeat, target)
            })
        })
    });
    if let Some((worker, worker_token, repeat, target)) = threaded {
        if !repeat {
            STATE.with(|cell| {
                let mut state = cell.borrow_mut();
                state.timers.remove(&token);
                state.worker_timer_tokens.remove(&(worker, worker_token));
            });
        }
        if let Some(thread) = target {
            thread.inbox.push(InboxEvent::TimerFire {
                token: worker_token,
            });
        }
        return;
    }
    let entry = match STATE.with(|cell| {
        let state = cell.borrow();
        state
            .timers
            .get(&token)
            .map(|timer| (timer.worker, timer.repeat))
    }) {
        Some((_, true)) => STATE.with(|cell| {
            let state = cell.borrow();
            state.timers.get(&token).and_then(|timer| {
                let callback = timer.callback.as_ref()?;
                Some((timer.worker, Local::new(scope, callback)))
            })
        }),
        Some((_, false)) => STATE.with(|cell| {
            cell.borrow_mut().timers.remove(&token).and_then(|timer| {
                let worker = timer.worker;
                let callback = timer.callback?;
                Some((worker, Local::new(scope, callback)))
            })
        }),
        None => None,
    };
    let Some((worker, callback)) = entry else {
        return;
    };
    call_worker_callback(scope, worker, callback);
}

fn call_worker_callback(scope: &mut PinScope<'_, '_>, worker: u64, callback: Local<'_, Function>) {
    let context = STATE.with(|cell| {
        let state = cell.borrow();
        let entry = state.workers.get(&worker)?;
        if entry.closed || entry.terminated {
            return None;
        }
        entry
            .context
            .as_ref()
            .or(Some(&entry.page_context))
            .map(|context| Local::new(scope, context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let fallback = fallback_url(scope);
    run_catching(scope, &fallback, |scope| {
        callback.call(scope, global.into(), &[]).is_some()
    });
}

/// Fires one timer of the worker thread that owns the current context.
pub(crate) fn fire_local_timer(scope: &mut PinScope<'_, '_>, token: u64) {
    let repeat = STATE.with(|cell| cell.borrow().timers.get(&token).map(|timer| timer.repeat));
    match repeat {
        Some(true) => {
            let entry = STATE.with(|cell| {
                let state = cell.borrow();
                let timer = state.timers.get(&token)?;
                let callback = timer.callback.as_ref()?;
                Some((timer.worker, Local::new(scope, callback)))
            });
            if let Some((worker, callback)) = entry {
                call_worker_callback(scope, worker, callback);
            }
        }
        Some(false) => {
            let entry = STATE.with(|cell| {
                cell.borrow_mut().timers.remove(&token).and_then(|timer| {
                    let callback = timer.callback?;
                    Some((timer.worker, Local::new(scope, callback)))
                })
            });
            if let Some((worker, callback)) = entry {
                call_worker_callback(scope, worker, callback);
            }
        }
        None => {}
    }
}

/// Arms one timer that a worker thread asked its creator to schedule.
pub(crate) fn arm_worker_timer(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    worker_token: u64,
    delay: f64,
    repeat: bool,
) {
    let parent_token = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_token += 1;
        let parent = state.next_token;
        state.timers.insert(
            parent,
            Timer {
                worker,
                callback: None,
                repeat,
                threaded: true,
                worker_token,
            },
        );
        state
            .worker_timer_tokens
            .insert((worker, worker_token), parent);
        parent
    });
    if !page_set_timer(scope, worker, parent_token, delay, repeat) {
        STATE.with(|cell| {
            let mut state = cell.borrow_mut();
            state.timers.remove(&parent_token);
            state.worker_timer_tokens.remove(&(worker, worker_token));
        });
    }
}

/// Clears one timer that a worker thread asked its creator to drop.
pub(crate) fn clear_worker_timer_token(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    worker_token: u64,
) {
    let parent = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        let parent = state.worker_timer_tokens.remove(&(worker, worker_token));
        if let Some(parent) = parent {
            state.timers.remove(&parent);
        }
        parent
    });
    if let Some(parent) = parent {
        page_clear_timer(scope, worker, parent);
    }
}

/// Clears every timer that a worker thread asked its creator to drop.
pub(crate) fn clear_all_worker_timers(scope: &mut PinScope<'_, '_>, worker: u64) {
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.timers.retain(|_, timer| timer.worker != worker);
        state
            .worker_timer_tokens
            .retain(|(owner, _), _| *owner != worker);
    });
    page_clear_all_timers(scope, worker);
}

fn page_set_timer(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    token: u64,
    delay: f64,
    repeat: bool,
) -> bool {
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.page_context))
    });
    let Some(context) = context else {
        return false;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipWorkerPageSetTimer") else {
        return false;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return false;
    };
    let Ok(function) = Local::<Function>::try_from(value) else {
        return false;
    };
    let arguments = [
        Integer::new(scope, worker as i32).into(),
        Integer::new(scope, token as i32).into(),
        v8::Number::new(scope, delay).into(),
        v8::Boolean::new(scope, repeat).into(),
    ];
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function
        .call(&try_catch, global.into(), &arguments)
        .is_some()
}

fn call_page_timer(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    name: &str,
    token: Option<u64>,
) -> bool {
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.page_context))
    });
    let Some(context) = context else {
        return false;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return false;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return false;
    };
    let Ok(function) = Local::<Function>::try_from(value) else {
        return false;
    };
    let argument = Integer::new(scope, token.unwrap_or(worker) as i32).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function
        .call(&try_catch, global.into(), &[argument])
        .is_some()
}

fn page_clear_timer(scope: &mut PinScope<'_, '_>, worker: u64, token: u64) -> bool {
    call_page_timer(scope, worker, "__zipWorkerPageClearTimer", Some(token))
}

fn page_clear_all_timers(scope: &mut PinScope<'_, '_>, worker: u64) -> bool {
    call_page_timer(scope, worker, "__zipWorkerClearTimers", None)
}
