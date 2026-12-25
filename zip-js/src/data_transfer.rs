//! `DataTransfer`, `DataTransferItem` and `DataTransferItemList`.
//!
//! The feature-module contract is in [`super`]. A transfer owns an ordered
//! store of string and file items; `types` is a frozen array that changes only
//! when the store changes, as the HTML standard says.

use crate::ScriptError;
use v8::PinScope;

/// Installs the drag data classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/data_transfer.js")
}
