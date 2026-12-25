//! The Generic Sensor base interfaces, `ProximitySensor` and `Accelerometer`.
//!
//! The engine has no sensor source, no permission prompt and no virtual sensor
//! backend, so the reading attributes stay `null` and no event fires. The
//! JavaScript surface lives in `src/sensors.ts`. All four interfaces are
//! `[SecureContext]`, so the module installs nothing outside a secure context.

use crate::ScriptError;
use v8::PinScope;

/// Installs `Sensor`, `SensorErrorEvent` and `ProximitySensor` in the current
/// page or frame realm when the document is a secure context.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/sensors.js")
}
