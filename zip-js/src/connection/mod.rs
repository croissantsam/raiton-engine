//! The post-connection steps of DOM insertion.
//!
//! When a tree write puts a script element into a connected tree, the script
//! runs at once, after the DOM insertion is complete. A write into a connected
//! script element is the standard's "children changed steps": the script runs
//! when it has text and has not started yet. The script runs in the realm of
//! its document, so a script of a frame runs in the frame.
//!
//! The host calls [`post_connection`] after a successful tree write, with the
//! parent and the nodes that landed. The JavaScript of this module walks the
//! shadow-including subtree, so a script in a shadow tree runs when its host
//! becomes connected.
//!
//! This module also carries `innerText`, which the insertion cases set on a
//! script element: the write replaces the text of the element.

use crate::ScriptError;
use std::cell::RefCell;
use std::collections::HashSet;
use v8::PinScope;

/// The script elements that already started, by node id. A script of a
/// parsed document started when its host ran it, so a later tree write
/// must not run it again.
static STARTED_SCRIPTS: crate::realm_local::RealmLocal<RefCell<HashSet<u32>>> =
    crate::realm_local::RealmLocal::new(Default::default);
/// The script elements whose force async flag is set, by node id. A
/// script that a fragment parser made keeps it, so an external script
/// without the async attribute still runs asynchronously.
static FORCE_ASYNC_SCRIPTS: crate::realm_local::RealmLocal<RefCell<HashSet<u32>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// The JavaScript side: the hook the host calls and the `innerText` accessor.
/// Installs the post-connection hook into the realm.
///
/// The `innerText` and `outerText` accessors belong to the `interfaces`
/// module, which installs them before this one.
///
/// Compiles the JavaScript of the module. Called once per realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/connection/js/current-script.js")?;
    crate::js_modules::run(scope, "src/connection/image_source/00-intro.js")?;
    crate::js_modules::set_function(scope, "__zipScriptHasStarted", script_has_started);
    crate::js_modules::set_function(scope, "__zipScriptMarkStarted", script_mark_started);
    crate::js_modules::set_function(scope, "__zipScriptForceAsync", script_force_async);
    crate::js_modules::set_function(scope, "__zipScriptSetForceAsync", script_set_force_async);
    crate::js_modules::set_function(scope, "__zipLoadScriptSource", load_script_source);
    crate::js_modules::set_function(scope, "__zipEvalModuleScript", eval_module_script);
    Ok(())
}

mod hooks;
mod script_state;

pub(crate) use hooks::*;
pub(crate) use script_state::*;
