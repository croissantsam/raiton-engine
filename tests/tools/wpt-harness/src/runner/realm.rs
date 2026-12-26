//! Creates the script realm and runs one page in it.

use super::*;
use crate::runner::classify::js_string;
use crate::runner::classify::one_line;
use crate::runner::document::LiveInput;
use crate::runner::keyboard::drive_keyboard_page;
use crate::runner::report::Report;
use crate::runner::report::parse_report;
use crate::runner::support::file_time_limit;

/// Runs one test file in an open realm and returns its report.
pub(super) fn run_realm(
    realm: &mut ScriptRealm<'_>,
    job: RealmJob<'_>,
) -> Result<(Report, Option<String>), String> {
    let RealmJob {
        path,
        origin,
        harness,
        drivers,
        input,
        network,
        images,
        deadline,
        after_load,
        crashtest,
        keyboard,
        mut capture,
    } = job;
    evaluate(realm, include_str!("../harness.js"))?;
    evaluate(
        realm,
        &format!(
            "globalThis[Symbol.for('zip.window.state')].harness.start({}, {});",
            js_string(path),
            js_string(origin)
        ),
    )?;
    evaluate(realm, harness)?;
    if crashtest {
        evaluate(
            realm,
            "globalThis[Symbol.for('zip.window.state')].harness.crashtest();",
        )?;
    }
    // The driver scripts run first, then the harness fills their commands, and
    // only then does `collect()` call `setup()`, which starts the tests. A
    // driver that asks for a query feature (`testdriver.js?feature=bidi`) reads
    // it from `document.currentScript.src`, so the harness gives it a script
    // URL during its evaluation, as the parser does for a page script.
    for (script, url) in drivers {
        evaluate(
            realm,
            &format!(
                "globalThis[Symbol.for('zip.window.state')].harness.beginDriver({});",
                js_string(url)
            ),
        )?;
        realm.eval(script).map_err(|error| error.to_string())?;
        evaluate(
            realm,
            "globalThis[Symbol.for('zip.window.state')].harness.endDriver();",
        )?;
    }
    evaluate(
        realm,
        "globalThis[Symbol.for('zip.window.state')].harness.driver();",
    )?;
    evaluate(
        realm,
        "globalThis[Symbol.for('zip.window.state')].harness.collect();",
    )?;
    if let Some(driver) = capture.as_ref() {
        driver.install(realm)?;
    }
    match input {
        LiveInput::Html(html) => realm.parse_html(html),
        LiveInput::Xml(xml) => {
            if !realm.parse_xml(xml) {
                evaluate(
                    realm,
                    "globalThis[Symbol.for('zip.window.state')].harness.scriptError(\"the test document is not well-formed XML\");",
                )?;
            }
        }
    }
    if !images.is_empty() {
        let mut script = String::from(
            "globalThis[Symbol.for('zip.window.state')].preloadedImages = Object.create(null);",
        );
        for (source, bytes) in images {
            match bytes {
                Some(bytes) => {
                    let list: Vec<String> = bytes.iter().map(u8::to_string).collect();
                    script.push_str(&format!(
                        "globalThis[Symbol.for('zip.window.state')].preloadedImages[{}] = new Uint8Array([{}]);",
                        js_string(source),
                        list.join(",")
                    ));
                }
                None => script.push_str(&format!(
                    "globalThis[Symbol.for('zip.window.state')].preloadedImages[{}] = null;",
                    js_string(source)
                )),
            }
        }
        evaluate(realm, &script)?;
    }
    evaluate(
        realm,
        "globalThis[Symbol.for('zip.window.state')].harness.load();",
    )?;
    if let Some(script) = after_load {
        evaluate(realm, script)?;
    }
    if let Some(driver) = keyboard {
        drive_keyboard_page(realm, &driver, deadline)?;
    }

    const MAX_STEPS: usize = 50_000;
    // Turns with no timer, no response and no change in the test counts. A
    // promise chain that never settles costs this many turns and then the file
    // ends with its pending tests counted as timeouts.
    const STALL_TURNS: usize = 400;
    // Turns to wait before a delayed timer runs. A queue whose only entry is the
    // 10 second global timeout of testharness must not stop a promise that can
    // still finish the test, so a delay costs a few turns of real work first.
    const DELAYED_AFTER: usize = 5;
    // A dedicated worker starts its isolate on another OS thread. While one is
    // active, wait longer before a compressed delayed timer (such as the
    // ten-second test timeout) runs, so the thread has real time to start.
    const WORKER_DELAYED_AFTER: usize = 400;
    // Once a worker thread has delivered an event, its isolate is running, but
    // it can still wait on a module load or a network response while the page
    // has no work; keep compressed timers behind that work too.
    const WORKER_ACTIVE_DELAYED_AFTER: usize = 400;
    // A test can chain more zero-delay timers than the stall budget while a
    // ten second timeout waits in the queue. Those timers are progress, so the
    // timeout must not run first. Only a busy zero-delay timer that never
    // yields is capped, so a delayed timer still gets its turn.
    const BUSY_ZERO_STEPS: usize = 1_000;
    let debug = std::env::var_os("ZIP_HARNESS_DEBUG").is_some();
    let mut stall = 0;
    let mut worker_started = false;
    let mut zero_steps = 0;
    let mut last = String::new();
    // Steps spent with no test declared, waiting for a queued zero-delay
    // callback to declare one. A loop that declares nothing ends here.
    const IDLE_STEPS: usize = 2_000;
    let mut idle = 0usize;
    // Tests left when the loop gave up on a promise that never settles.
    let mut stalled = 0;
    let mut exhausted = true;
    for _ in 0..MAX_STEPS {
        // The watchdog terminates a script that runs long; the loop also stops
        // here at the deadline, so a file that only waits ends near its limit.
        if Instant::now() >= deadline {
            return Err(format!(
                "the file ran longer than {} seconds",
                file_time_limit().as_secs()
            ));
        }
        // A crashtest is done when its `test-wait` class has cleared, which
        // its animation-frame callbacks do after the load event.
        if crashtest
            && evaluate(
                realm,
                "globalThis[Symbol.for('zip.window.state')].harness.crashDone();",
            )?
            .as_deref()
                == Some("1")
        {
            exhausted = false;
            break;
        }
        // Network work of the page runs on its own thread; this step takes the
        // responses that arrived and settles their promises, so a `fetch` test
        // sees them between timer steps.
        let settled = realm.pump();
        // Ensure microtasks run so promise state changes (e.g., AudioContext
        // statechange events) are processed even without a platform task.
        realm.run_microtasks();
        if let Some(driver) = capture.as_mut() {
            driver.step(realm)?;
        }
        // Only a timer with no delay runs now; a delayed one waits, because a
        // browser would wait too. Every turn still evaluates, so V8 runs the
        // microtask queue of a promise chain that can finish the test. One
        // `turn` call gives the poll result and the state on a quiet turn.
        let turn = evaluate(
            realm,
            "globalThis[Symbol.for('zip.window.state')].harness.turn();",
        )?
        .unwrap_or_default();
        let (head, rest) = match turn.split_once('|') {
            Some(pair) => pair,
            None => (turn.as_str(), ""),
        };
        let mut poll_fields = head.splitn(2, ',');
        let delay = poll_fields
            .next()
            .and_then(|value| value.parse::<i64>().ok())
            .unwrap_or(-1);
        let stepped = poll_fields.next().map(str::to_owned);
        // A timer ran: run the microtasks, then read the state again, because
        // promise jobs can finish tests or declare new ones.
        let mut status = rest.to_owned();
        if delay == 0 {
            realm.run_microtasks();
            status = evaluate(
                realm,
                "globalThis[Symbol.for('zip.window.state')].harness.status();",
            )?
            .unwrap_or_default();
        }
        let mut status_fields = status.splitn(6, '|');
        let state = status_fields.next().unwrap_or("0,0,0,0,-1").to_owned();
        let parse_count = |value: Option<&str>| {
            value
                .and_then(|text| text.parse::<usize>().ok())
                .unwrap_or(0)
        };
        let pending = parse_count(status_fields.next());
        let waiting = parse_count(status_fields.next());
        let declared = parse_count(status_fields.next());
        let due_now = status_fields.next() == Some("1");
        let logs = status_fields.next().unwrap_or("");
        if !logs.is_empty() {
            eprintln!("[CONSOLE] {logs}");
        }
        if debug && (stall == 0 || stall % 100 == 0) {
            eprintln!(
                "debug {path}: settled={settled} step={stepped:?} state={state} pending={pending}"
            );
        }
        // The file is done when no test is left to finish. An empty timer queue
        // does not say that: a test can wait on a promise. A page that declared
        // no test yet may still declare one from a queued zero-delay callback,
        // as a test that awaits an animation frame before `promise_test` does.
        if pending == 0 {
            // A file that has declared no test yet may still get its first test
            // from the answer of a pending request.
            let waiting_for_first_test = declared == 0 && network.pending();
            if (waiting == 0 && !waiting_for_first_test) || idle >= IDLE_STEPS {
                exhausted = false;
                break;
            }
            idle += 1;
        } else {
            idle = 0;
        }
        // A request on the wire, a timer that ran, or a change in the counts is
        // progress: the next test can start, so the stall budget resets.
        let ran_timer = stepped.as_deref() == Some("1");
        // Network replies only count as progress when they move the test
        // counts. A page that polls a remote endpoint forever must not keep a
        // compressed delayed timer from running.
        let moved = (ran_timer && delay > 0) || state != last;
        last = state;
        if network.pending() {
            // A delayed timer whose compressed delay has passed still runs,
            // so an `XMLHttpRequest` timeout fires before a slow response.
            if due_now {
                let _ = evaluate(
                    realm,
                    "globalThis[Symbol.for('zip.window.state')].harness.stepDue();",
                )?;
                realm.run_microtasks();
                drain_console(realm);
            } else {
                std::thread::sleep(Duration::from_millis(1));
            }
            stall = 0;
            continue;
        }
        if moved {
            stall = 0;
            zero_steps = 0;
            continue;
        }
        if ran_timer && delay == 0 {
            // A zero-delay timer ran without changing the test counts: still
            // progress for a test that chains steps, but capped so a busy
            // timer cannot starve a delayed one forever.
            stall = 0;
            zero_steps += 1;
            if zero_steps < BUSY_ZERO_STEPS {
                continue;
            }
        }
        // Nothing else can progress, so the earliest delayed timer runs. Its
        // delay is compressed, because a test file must not cost its wall-clock
        // time; the order between timers stays the order of their delays.
        let workers = realm.has_active_workers();
        if workers && settled > 0 {
            worker_started = true;
        }
        let delayed_after = if workers {
            if worker_started {
                WORKER_ACTIVE_DELAYED_AFTER
            } else {
                WORKER_DELAYED_AFTER
            }
        } else {
            DELAYED_AFTER
        };
        if stall >= delayed_after || zero_steps >= BUSY_ZERO_STEPS {
            let stepped_delayed = evaluate(
                realm,
                "globalThis[Symbol.for('zip.window.state')].harness.stepDelayed();",
            )?;
            if stepped_delayed.as_deref() == Some("1") {
                realm.run_microtasks();
                drain_console(realm);
                stall = 0;
                zero_steps = 0;
                continue;
            }
            zero_steps = 0;
        }
        if stall < STALL_TURNS || (workers && stall < STALL_TURNS * 10) {
            stall += 1;
            // A turn is a few evaluations, so 400 of them can pass in less
            // wall-clock time than a V8 background task (a WebAssembly
            // compilation, for one) needs to finish and post its task.
            // Sleep briefly so quiet turns still give real time to pass. One
            // millisecond every fourth turn gives the same hundred milliseconds
            // over a full stall budget, with a quarter of the waits. A worker
            // thread starting its isolate gets a longer budget, still bounded.
            if workers || stall % 4 == 0 {
                std::thread::sleep(Duration::from_millis(1));
            }
            continue;
        }
        // A test that never settles ends the file. Its pending tests stay
        // pending, and the report counts them as timeouts.
        stalled = pending;
        exhausted = false;
        break;
    }
    if exhausted {
        return Err(format!(
            "the test scripts used more than {MAX_STEPS} timer steps"
        ));
    }
    let report = evaluate(
        realm,
        "globalThis[Symbol.for('zip.window.state')].harness.report();",
    )?
    .as_deref()
    .and_then(parse_report)
    .ok_or_else(|| "the test scripts returned no report".to_owned())?;
    if std::env::var_os("ZIP_HARNESS_ALL_FAILURES").is_some() {
        if let Some(text) = evaluate(
            realm,
            "globalThis[Symbol.for('zip.window.state')].harness.failures();",
        )? {
            for line in text.lines() {
                eprintln!("failure {path}: {line}");
            }
        }
    }
    let mut first_failure = evaluate(
        realm,
        "globalThis[Symbol.for('zip.window.state')].harness.error();",
    )?
    .filter(|text| !text.trim().is_empty())
    .map(|text| one_line(&text));
    if stalled > 0 {
        let note = format!("{stalled} tests never finished");
        first_failure = Some(match first_failure {
            Some(message) => format!("{note}; {message}"),
            None => note,
        });
    }
    Ok((report, first_failure))
}

/// Prints the console lines a page script wrote since the last call.
///
/// An empty log prints nothing, because the event loop calls this on every
/// turn and the line would flood the log of a full run.
pub(super) fn drain_console(realm: &mut ScriptRealm<'_>) {
    if let Ok(Some(logs)) = evaluate(realm, "globalThis[Symbol.for('zip.window.state')].getLog()")
        && !logs.is_empty()
    {
        eprintln!("[CONSOLE] {logs}");
    }
}

/// Evaluates one source in the realm and returns its completion text.
pub(super) fn evaluate(
    realm: &mut ScriptRealm<'_>,
    source: &str,
) -> Result<Option<String>, String> {
    realm
        .eval(source)
        .map(|evaluation| evaluation.completion)
        .map_err(|error| format!("the test scripts failed: {error}"))
}
