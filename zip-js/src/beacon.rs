//! The Beacon API (`navigator.sendBeacon`).
//!
//! The interface mixin `NavigatorBeacon` adds the operation to
//! `Navigator.prototype`, which `sw::install` creates. This module runs after
//! `sw` and before `hide_interfaces`, in page and frame realms only, because
//! the Beacon API is not exposed to workers. The request itself is the
//! `__zipSendBeacon` bridge of the network module: the method checks the
//! receiver and the argument count, and the bridge owns the body rules, the
//! quota and the resource timing entry.

use crate::ScriptError;
use v8::PinScope;

/// Installs `Navigator.prototype.sendBeacon` in the current realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/beacon.js")
}
