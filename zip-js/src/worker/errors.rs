//! Turns exceptions of worker tasks into worker error events.

use crate::bindings::string;
use std::pin::pin;
use v8::{Function, Global, Local, PinScope, TryCatch, Value};

/// One exception caught in a worker realm.
pub(super) struct CaughtError {
    message: String,
    filename: String,
    lineno: u32,
    colno: u32,
    exception: Option<Global<Value>>,
}

/// Runs `run` inside a `TryCatch` and reports a caught exception to the worker.
///
/// The worker error event handler runs in the V8 context that is current, so
/// the caller must be inside the worker context. The return value is true when
/// the callback completed without an exception.
pub(super) fn run_catching(
    scope: &mut PinScope<'_, '_>,
    fallback: &str,
    run: impl FnOnce(&mut PinScope<'_, '_>) -> bool,
) -> bool {
    let caught = {
        let try_catch = pin!(TryCatch::new(scope));
        let mut tc = try_catch.init();
        let ok = run(&mut tc);
        if ok && !tc.has_caught() {
            None
        } else {
            let message = tc
                .message()
                .map(|message| message.get(&tc).to_rust_string_lossy(&tc))
                .unwrap_or_else(|| "Uncaught exception".to_owned());
            let mut filename = tc
                .message()
                .and_then(|message| message.get_script_resource_name(&tc))
                .map(|value| value.to_rust_string_lossy(&tc))
                .filter(|name| !name.is_empty())
                .unwrap_or_else(|| fallback.to_owned());
            if let Some(exception) = tc.exception()
                && let Ok(object) = Local::<v8::Object>::try_from(exception)
                && let Some(key) = string(&tc, "__zipImportUrl")
                && let Some(value) = object.get(&tc, key.into())
                && !value.is_undefined()
            {
                let name = value.to_rust_string_lossy(&tc);
                if !name.is_empty() {
                    filename = name;
                }
            }
            let lineno = tc
                .message()
                .and_then(|message| message.get_line_number(&tc))
                .unwrap_or(0) as u32;
            let colno = tc
                .message()
                .map(|message| message.get_start_column() as u32 + 1)
                .unwrap_or(0);
            let exception = tc.exception().map(|value| Global::new(&tc, value));
            Some(CaughtError {
                message,
                filename,
                lineno,
                colno,
                exception,
            })
        }
    };
    if let Some(error) = caught {
        if !crate::worker::current_thread_terminated() {
            report_worker_error(scope, error);
        }
        false
    } else {
        true
    }
}

/// How one worker script start ended.
pub(super) enum StartOutcome {
    /// The script compiled and ran (a runtime exception was reported).
    Ran,
    /// The script did not compile; this is a plain worker error event.
    ParseFailed,
}

/// Compiles `source` with the resource name `url` and runs it in the current
/// worker realm.
///
/// A parse failure is a plain worker error event and not a
/// `WorkerGlobalScope` error event, so the caller reports it differently.
pub(super) fn start_script(scope: &mut PinScope<'_, '_>, source: &str, url: &str) -> StartOutcome {
    let compiled = {
        let try_catch = pin!(TryCatch::new(scope));
        let tc = try_catch.init();
        let outcome = (|| -> Option<Local<'_, v8::Script>> {
            let text = string(&tc, source)?;
            let name = string(&tc, url)?;
            let origin = v8::ScriptOrigin::new(
                &tc,
                name.into(),
                0,
                0,
                false,
                0,
                None,
                false,
                false,
                false,
                None,
            );
            v8::Script::compile(&tc, text, Some(&origin))
        })();
        if tc.has_caught() { None } else { outcome }
    };
    let Some(script) = compiled else {
        return StartOutcome::ParseFailed;
    };
    run_catching(scope, url, |scope| script.run(scope).is_some());
    StartOutcome::Ran
}

/// Compiles and runs a classic script and reports whether it succeeded.
///
/// Unlike [`start_script`], an exception is not turned into a worker error
/// event: a service worker start fails its registration instead.
pub(super) fn start_script_checked(scope: &mut PinScope<'_, '_>, source: &str, url: &str) -> bool {
    let compiled = {
        let try_catch = pin!(TryCatch::new(scope));
        let tc = try_catch.init();
        let outcome = (|| -> Option<Local<'_, v8::Script>> {
            let text = string(&tc, source)?;
            let name = string(&tc, url)?;
            let origin = v8::ScriptOrigin::new(
                &tc,
                name.into(),
                0,
                0,
                false,
                0,
                None,
                false,
                false,
                false,
                None,
            );
            v8::Script::compile(&tc, text, Some(&origin))
        })();
        if tc.has_caught() { None } else { outcome }
    };
    let Some(script) = compiled else {
        return false;
    };
    let try_catch = pin!(TryCatch::new(scope));
    let tc = try_catch.init();
    script.run(&tc).is_some() && !tc.has_caught()
}

/// Compiles, instantiates and evaluates a module worker script.
///
/// A failure is reported as a worker error event, like a runtime error of a
/// classic script.
pub(super) fn start_module(
    scope: &mut PinScope<'_, '_>,
    source: &str,
    base: &str,
    page: &str,
    policy: &str,
    credentials: &str,
) -> StartOutcome {
    let caught = {
        let try_catch = pin!(TryCatch::new(scope));
        let mut tc = try_catch.init();
        let outcome = crate::es_modules::evaluate_module_status(
            &mut tc,
            source,
            base,
            page,
            policy,
            credentials,
        );
        match outcome {
            Err(crate::es_modules::ModuleFailure::Parse)
            | Err(crate::es_modules::ModuleFailure::Link) => return StartOutcome::ParseFailed,
            Err(crate::es_modules::ModuleFailure::Runtime { exception }) => {
                if tc.has_caught() {
                    let message = tc
                        .message()
                        .map(|message| message.get(&tc).to_rust_string_lossy(&tc))
                        .unwrap_or_else(|| "module evaluation failed".to_owned());
                    let filename = tc
                        .message()
                        .and_then(|message| message.get_script_resource_name(&tc))
                        .map(|value| value.to_rust_string_lossy(&tc))
                        .filter(|name| !name.is_empty())
                        .unwrap_or_else(|| base.to_owned());
                    let lineno = tc
                        .message()
                        .and_then(|message| message.get_line_number(&tc))
                        .unwrap_or(0) as u32;
                    let colno = tc
                        .message()
                        .map(|message| message.get_start_column() as u32 + 1)
                        .unwrap_or(0);
                    let exception = tc.exception().map(|value| Global::new(&tc, value));
                    Some(CaughtError {
                        message,
                        filename,
                        lineno,
                        colno,
                        exception,
                    })
                } else {
                    let (name, message) = match &exception {
                        Some(exception) => {
                            let value = Local::new(&tc, exception);
                            crate::eval::describe_exception(&tc, value)
                        }
                        None => ("Error".to_owned(), "module evaluation failed".to_owned()),
                    };
                    let text = if message.is_empty() || name.is_empty() {
                        message
                    } else {
                        format!("{name}: {message}")
                    };
                    Some(CaughtError {
                        message: text,
                        filename: base.to_owned(),
                        lineno: 0,
                        colno: 0,
                        exception,
                    })
                }
            }
            Ok(()) if tc.has_caught() => {
                let message = tc
                    .message()
                    .map(|message| message.get(&tc).to_rust_string_lossy(&tc))
                    .unwrap_or_else(|| "module evaluation failed".to_owned());
                let filename = tc
                    .message()
                    .and_then(|message| message.get_script_resource_name(&tc))
                    .map(|value| value.to_rust_string_lossy(&tc))
                    .filter(|name| !name.is_empty())
                    .unwrap_or_else(|| base.to_owned());
                let lineno = tc
                    .message()
                    .and_then(|message| message.get_line_number(&tc))
                    .unwrap_or(0) as u32;
                let colno = tc
                    .message()
                    .map(|message| message.get_start_column() as u32 + 1)
                    .unwrap_or(0);
                let exception = tc.exception().map(|value| Global::new(&tc, value));
                Some(CaughtError {
                    message,
                    filename,
                    lineno,
                    colno,
                    exception,
                })
            }
            Ok(()) => None,
        }
    };
    if let Some(error) = caught
        && !crate::worker::current_thread_terminated()
    {
        report_worker_error(scope, error);
    }
    StartOutcome::Ran
}

/// Calls the worker error event hook of the current worker realm.
fn report_worker_error(scope: &mut PinScope<'_, '_>, error: CaughtError) {
    if std::env::var_os("ZIP_WORKER_DEBUG").is_some() {
        eprintln!(
            "worker error: {} at {}:{}",
            error.message, error.filename, error.lineno
        );
    }
    let Some(function) = crate::js_modules::lookup(scope, "__zipWorkerReportError") else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let Some(message) = string(scope, &error.message) else {
        return;
    };
    let Some(filename) = string(scope, &error.filename) else {
        return;
    };
    let lineno = v8::Integer::new(scope, error.lineno as i32);
    let colno = v8::Integer::new(scope, error.colno as i32);
    let exception = error
        .exception
        .as_ref()
        .map(|value| Local::new(scope, value))
        .unwrap_or_else(|| v8::undefined(scope).into());
    let global = scope.get_current_context().global(scope);
    let arguments = [
        message.into(),
        filename.into(),
        lineno.into(),
        colno.into(),
        exception,
    ];
    let try_catch = pin!(TryCatch::new(scope));
    let tc = try_catch.init();
    function.call(&tc, global.into(), &arguments);
}
