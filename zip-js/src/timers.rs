//! Page timers (`setTimeout`, `setInterval`, `requestAnimationFrame`).
//!
//! A realm that no WPT harness drives has no timer functions of its own, so
//! the engine installs them here. A timer belongs to one realm through a
//! [`RealmLocal`], and the host calls [`run_due`] on its tick to run the
//! callbacks whose delay passed. The queue is bounded so a page cannot hold
//! the host loop forever, and each tick runs at most the budget it passes.
//!
//! A timer callback runs with the realm entered as the active realm. A clear
//! call inside a callback drops an interval before it is queued again.

use crate::ScriptError;
use crate::realm_local::RealmLocal;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::time::Instant;
use v8::{
    Context, Function, FunctionCallbackArguments, Global, Local, PinScope, ReturnValue, Value,
};

/// Most timers one realm holds at once. A page that asks for more gets `0`.
const MAX_TIMERS: usize = 4_096;

/// The longest delay a timer accepts, as browsers clamp it.
const MAX_DELAY_MS: u64 = 2_147_483_647;

/// One pending timer of a realm.
struct TimerEntry {
    callback: Global<Function>,
    /// The V8 context in which the callback was scheduled: the page or one of
    /// its frame realms.
    context: Global<Context>,
    args: Vec<Global<Value>>,
    due_ms: u64,
    interval: Option<u64>,
    sequence: u64,
    animation_frame: bool,
}

/// Pending timers and the clock of one realm.
struct TimerState {
    start: Instant,
    next_id: u64,
    next_sequence: u64,
    timers: HashMap<u64, TimerEntry>,
    firing: Option<u64>,
    cancelled_firing: bool,
}

impl TimerState {
    fn new() -> Self {
        Self {
            start: Instant::now(),
            next_id: 1,
            next_sequence: 0,
            timers: HashMap::new(),
            firing: None,
            cancelled_firing: false,
        }
    }

    /// Returns milliseconds since the timer clock started.
    fn now(&self) -> u64 {
        u64::try_from(self.start.elapsed().as_millis()).unwrap_or(u64::MAX)
    }
}

/// The timers of the active realm.
static TIMERS: RealmLocal<RefCell<TimerState>> = RealmLocal::new(new_timer_state);

/// Marks a realm as a persistent page realm driven by the host tick.
///
/// Frame realms open under such a page install these timers too. A realm that
/// the WPT harness drives keeps its own compressed timer queue.
static PERSISTENT: RealmLocal<Cell<bool>> = RealmLocal::new(|| Cell::new(false));

/// Marks the active page realm as persistent and tick-driven.
pub(crate) fn mark_persistent() {
    PERSISTENT.with(|flag| flag.set(true));
}

/// Installs timers in the current realm only when its page is persistent.
pub(crate) fn install_persistent(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    if PERSISTENT.with(|flag| flag.get()) {
        install(scope)?;
    }
    Ok(())
}

/// Builds the empty timer state of a realm.
fn new_timer_state() -> RefCell<TimerState> {
    RefCell::new(TimerState::new())
}

/// Drops the timers of the realm that closes.
pub(crate) fn clear() {
    TIMERS.clear_active();
}

/// Installs the timer functions on the global object of the current realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    crate::bindings::set_function(scope, global, "setTimeout", set_timeout);
    crate::bindings::set_function(scope, global, "setInterval", set_interval);
    crate::bindings::set_function(scope, global, "clearTimeout", clear_timer);
    crate::bindings::set_function(scope, global, "clearInterval", clear_timer);
    crate::bindings::set_function(
        scope,
        global,
        "requestAnimationFrame",
        request_animation_frame,
    );
    crate::bindings::set_function(scope, global, "cancelAnimationFrame", clear_timer);
    Ok(())
}

/// Reads the delay argument of a timer call, clamped to the timer range.
fn delay_of(scope: &mut PinScope<'_, '_>, arguments: &FunctionCallbackArguments<'_>) -> u64 {
    let raw = arguments.get(1).number_value(scope).unwrap_or(0.0);
    if !raw.is_finite() || raw <= 0.0 {
        return 0;
    }
    (raw as u64).min(MAX_DELAY_MS)
}

/// Sets `setTimeout`: runs `callback` once after its delay.
fn set_timeout(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    schedule(scope, arguments, false, false, &mut return_value);
}

/// Sets `setInterval`: runs `callback` again after each delay.
fn set_interval(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    schedule(scope, arguments, true, false, &mut return_value);
}

/// Runs `setTimeout` or `setInterval` with the callback arguments.
fn schedule(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    repeat: bool,
    animation_frame: bool,
    return_value: &mut ReturnValue<'_, Value>,
) {
    let Some(callback) = Local::<Function>::try_from(arguments.get(0)).ok() else {
        let message = "the timer callback must be a function";
        crate::bindings::throw_type_error(scope, message);
        return;
    };
    let delay = if animation_frame {
        16
    } else {
        delay_of(scope, &arguments)
    };
    let mut args = Vec::new();
    for index in 2..arguments.length() {
        args.push(Global::new(scope, arguments.get(index)));
    }
    let id = TIMERS.with(|cell| {
        let mut state = cell.borrow_mut();
        if state.timers.len() >= MAX_TIMERS {
            return 0;
        }
        let id = state.next_id;
        state.next_id = state.next_id.wrapping_add(1).max(1);
        let sequence = state.next_sequence;
        state.next_sequence = state.next_sequence.wrapping_add(1);
        let due_ms = state.now().saturating_add(delay);
        state.timers.insert(
            id,
            TimerEntry {
                callback: Global::new(scope, callback),
                context: Global::new(scope, scope.get_current_context()),
                args,
                due_ms,
                interval: repeat.then_some(delay.max(1)),
                sequence,
                animation_frame,
            },
        );
        id
    });
    return_value.set(v8::Number::new(scope, id as f64).into());
}

/// Sets `requestAnimationFrame` as a timer that reports the page time.
fn request_animation_frame(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    schedule(scope, arguments, false, true, &mut return_value);
}

/// Runs `clearTimeout`, `clearInterval` or `cancelAnimationFrame`.
fn clear_timer(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let raw = arguments.get(0).number_value(scope).unwrap_or(0.0);
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let id = raw as u64;
    TIMERS.with(|cell| {
        let mut state = cell.borrow_mut();
        if state.firing == Some(id) {
            state.cancelled_firing = true;
        } else {
            state.timers.remove(&id);
        }
    });
}

/// Runs the timers whose delay passed, at most `budget` of them.
///
/// Each callback runs with the realm active. The function returns the number
/// of callbacks it ran. An exception of a callback is reported to V8's
/// message listener and does not stop the other timers.
pub(crate) fn run_due(scope: &mut PinScope<'_, '_>, budget: usize) -> usize {
    let mut ran = 0;
    while ran < budget {
        let now = TIMERS.with(|cell| cell.borrow().now());
        let next = TIMERS.with(|cell| {
            let state = cell.borrow();
            state
                .timers
                .iter()
                .filter(|(_, timer)| timer.due_ms <= now)
                .min_by_key(|(id, timer)| (timer.due_ms, timer.sequence, **id))
                .map(|(id, _)| *id)
        });
        let Some(id) = next else {
            break;
        };
        let entry = TIMERS.with(|cell| {
            let mut state = cell.borrow_mut();
            let entry = state.timers.remove(&id);
            state.firing = Some(id);
            state.cancelled_firing = false;
            entry
        });
        let Some(entry) = entry else {
            continue;
        };
        let context = Local::new(scope, &entry.context);
        {
            let mut context_scope = v8::ContextScope::new(scope, context);
            let scope = &mut context_scope;
            let callback = Local::new(scope, &entry.callback);
            let args: Vec<Local<Value>> = entry
                .args
                .iter()
                .map(|argument| Local::new(scope, argument))
                .collect();
            let mut call_args = args;
            if entry.animation_frame {
                let now_ms = TIMERS.with(|cell| cell.borrow().now());
                call_args = vec![v8::Number::new(scope, now_ms as f64).into()];
            }
            let receiver = scope.get_current_context().global(scope);
            {
                let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
                let try_catch = try_catch.init();
                let _ = callback.call(&try_catch, receiver.into(), &call_args);
            }
            scope.perform_microtask_checkpoint();
        }
        ran += 1;
        let keep = TIMERS.with(|cell| {
            let mut state = cell.borrow_mut();
            let cancelled = state.cancelled_firing;
            state.firing = None;
            state.cancelled_firing = false;
            entry.interval.is_some() && !cancelled
        });
        if keep {
            let delay = entry.interval.unwrap_or(1);
            TIMERS.with(|cell| {
                let mut state = cell.borrow_mut();
                let due_ms = state.now().saturating_add(delay);
                state.timers.insert(
                    id,
                    TimerEntry {
                        due_ms,
                        interval: entry.interval,
                        ..entry
                    },
                );
            });
        }
    }
    ran
}
