//! The JavaScript prelude installed before the page document is parsed.

/// The prelude installed before the page document is parsed.
///
/// It mirrors the window surface that a browser gives a reftest: a timer queue
/// on a virtual clock, frame callbacks, the load hooks of the engine, and the
/// two helpers `__zipReftest.load` and `__zipReftest.tick` that the runner
/// calls. Errors in page callbacks are swallowed, as a browser reports them
/// without stopping the page.
pub(super) const PRELUDE: &str = include_str!("prelude.js");
