//! V8 bindings for the small DOM surface exposed to page scripts.
//!
//! The bindings are split by responsibility: `support` holds the shared
//! helpers, `wrapper` the node objects, `document`, `node`, `tree`, `query`
//! and `element` the callbacks the realm installs, and `classes/` the
//! JavaScript classes behind the wrappers. `install` is the only entry point.

use crate::ScriptError;
use v8::{Local, Object, PinScope, Value};
use zip_dom::NodeId;

mod document;
mod element;
mod node;
mod query;
mod support;
mod tree;
mod wrapper;

pub(crate) use document::{document_object, document_object_for};
pub(crate) use support::{dom_string, error, hidden_attribute, set_function, set_getter, string};
pub(crate) use support::{throw_dom_error, throw_dom_exception, throw_type_error};
pub(crate) use wrapper::{cached_node, clear_templates, node_from_object, node_object};

thread_local! {
    static REALM_IDS: std::cell::RefCell<i32> = const { std::cell::RefCell::new(0) };
}

/// Returns the global object of the realm that owns `value`.
///
/// A node takes the realm of its node document, which can differ from the
/// context in which its wrapper was first made. Other objects take the context
/// in which they were made.
pub(crate) fn realm_global_of_value<'s>(
    scope: &mut PinScope<'s, '_>,
    value: Local<'_, Value>,
) -> Option<Local<'s, Value>> {
    let object = Local::<Object>::try_from(value).ok()?;
    let context = wrapper::realm_of_object(scope, object)?;
    Some(context.global(scope).into())
}

/// Installs the JavaScript classes behind the node wrappers.
fn install_classes(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/bindings/classes/core.js")
}

/// Installs the receiver guards of the DOM prototypes and node wrappers.
pub(crate) fn install_receivers(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run(scope, "src/bindings/dom-receivers.js")
}

/// Runs the receiver guard of a new node wrapper or document object, when the
/// realm already installed its guards.
pub(crate) fn guard_dom_object(scope: &mut PinScope<'_, '_>, object: Local<'_, Object>) {
    let Some(host) = crate::js_modules::host(scope) else {
        return;
    };
    let Some(key) = string(scope, "__zipGuardDomObject") else {
        return;
    };
    let Some(hook) = host.get(scope, key.into()) else {
        return;
    };
    if !hook.is_function() {
        return;
    }
    let global = scope.get_current_context().global(scope);
    let _suspended = wrapper::NamedHooksSuspended::new();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = hook
        .cast::<v8::Function>()
        .call(&try_catch, global.into(), &[object.into()]);
}
/// Installs the realm globals: the classes, the feature modules and the `document` object.
pub(crate) fn install(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, v8::Context>,
) -> Result<(), ScriptError> {
    install_with_root(scope, context, None)
}

/// Installs the realm globals against the document root `root`.
///
/// A frame runs its own realm over its own document, so it passes its root. A
/// realm without a root is the page realm, and the session names its document.
pub(crate) fn install_with_root(
    scope: &mut PinScope<'_, '_>,
    context: Local<'_, v8::Context>,
    root: Option<NodeId>,
) -> Result<(), ScriptError> {
    install_classes(scope)?;
    super::data_transfer::install(scope)?;
    super::form_data::install(scope)?;
    super::traversal::install(scope)?;
    super::range::install(scope)?;
    super::selection::install(scope)?;
    super::mutation::install(scope)?;
    super::collections::install(scope)?;
    super::iterator::install(scope)?;
    super::move_before::install(scope)?;
    super::tokens::install(scope)?;
    super::attrs::install(scope)?;
    super::namespaces::install(scope)?;
    super::frame::install(scope)?;
    super::implementation::install(scope)?;
    super::processing::install(scope)?;
    super::interfaces::install(scope)?;
    super::svg::install(scope)?;
    super::origin::install(scope)?;
    super::dataset::install(scope)?;
    super::order::install(scope)?;
    super::shadow::install(scope)?;
    super::csp::install(scope)?;
    super::connection::install(scope)?;
    super::style::install(scope)?;
    super::animations::install(scope)?;
    super::smil::install_lazy(scope)?;
    crate::js_modules::run_with_host(
        scope,
        r#"(function (zipHost) {
  Object.defineProperty(zipHost, '__zipSvgInterpolatePathData', {
    configurable: true,
    get: function () {
      try { delete zipHost.__zipSvgInterpolatePathData; } catch (error) {}
      if (typeof zipHost.__zipInstallSmilLazy === 'function') zipHost.__zipInstallSmilLazy();
      return zipHost.__zipSvgInterpolatePathData;
    },
    set: function (value) {
      Object.defineProperty(zipHost, '__zipSvgInterpolatePathData', {
        value: value, writable: true, configurable: true, enumerable: true,
      });
    },
  });
})"#,
    );
    super::parser::install(scope)?;
    node::install_node_methods(scope)?;
    let page_realm = root.is_none();
    let document = match root {
        Some(root) => document::document_object_for(scope, root),
        None => document::document_object(scope),
    };
    let global = context.global(scope);
    let realm_id = REALM_IDS.with(|cell| {
        let mut next = cell.borrow_mut();
        *next += 1;
        *next
    });
    if let Some(host) = crate::js_modules::host(scope)
        && let Some(key) = string(scope, "__zipRealmId")
    {
        host.set(scope, key.into(), v8::Integer::new(scope, realm_id).into());
    }
    install_global(scope, global, "document", document.into())?;
    // Both the page and every frame attach the declarative shadow roots of
    // the document their parser built.
    let _ = page_realm;
    super::shadow::attach_initial_roots(scope, document);
    install_global(scope, global, "window", global.into())?;
    install_global(scope, global, "self", global.into())?;
    // A page is its own parent and its own top. A frame replaces both when its
    // realm opens, so a script that walks up from a frame stops at the page.
    install_global(scope, global, "parent", global.into())?;
    install_global(scope, global, "top", global.into())
}

/// Makes the interface objects of the global non-enumerable.
///
/// WebIDL gives every interface object a non-enumerable property of the global,
/// so `for (var name in window)` does not list them. The modules install their
/// constructors by assignment, which makes them enumerable, so this pass runs
/// after every module and hides the names that exist.
///
/// The property stays writable and configurable, so `delete window.Node` still
/// works.
pub(crate) fn hide_interfaces(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    const NAMES: &[&str] = &[
        "Cache",
        "CacheStorage",
        "ServiceWorker",
        "ServiceWorkerRegistration",
        "ServiceWorkerContainer",
        "NavigationPreloadManager",
        "PushManager",
        "PushSubscription",
        "PushSubscriptionOptions",
        "PushMessageData",
        "PushEvent",
        "PushSubscriptionChangeEvent",
        "PermissionStatus",
        "Notification",
        "Navigator",
        "WorkerNavigator",
        "NetworkInformation",
        "AudioSession",
        "Accelerometer",
        "Sensor",
        "SensorErrorEvent",
        "ProximitySensor",
        "Bluetooth",
        "BluetoothAdvertisingEvent",
        "BluetoothCharacteristicProperties",
        "BluetoothDevice",
        "BluetoothManufacturerDataMap",
        "BluetoothPermissionResult",
        "BluetoothRemoteGATTCharacteristic",
        "BluetoothRemoteGATTDescriptor",
        "BluetoothRemoteGATTServer",
        "BluetoothRemoteGATTService",
        "BluetoothServiceDataMap",
        "BluetoothUUID",
        "ValueEvent",
        "HID",
        "HIDConnectionEvent",
        "HIDDevice",
        "HIDInputReportEvent",
        "ServiceWorkerGlobalScope",
        "ExtendableEvent",
        "InstallEvent",
        "Clients",
        "Event",
        "CustomEvent",
        "ToggleEvent",
        "CommandEvent",
        "SecurityPolicyViolationEvent",
        "Origin",
        "VirtualKeyboard",
        "VisualViewport",
        "Viewport",
        "EventTarget",
        "AbortController",
        "AbortSignal",
        "EyeDropper",
        "Ink",
        "DelegatedInkTrailPresenter",
        "Node",
        "Document",
        "HTMLDocument",
        "XMLDocument",
        "DOMImplementation",
        "DocumentFragment",
        "ProcessingInstruction",
        "DocumentType",
        "Element",
        "MathMLElement",
        "MathMLAnchorElement",
        "Attr",
        "CharacterData",
        "Text",
        "CDATASection",
        "Comment",
        "NodeIterator",
        "TreeWalker",
        "NodeFilter",
        "NodeList",
        "NamedNodeMap",
        "HTMLCollection",
        "HTMLAllCollection",
        "HTMLFormControlsCollection",
        "RadioNodeList",
        "DOMTokenList",
        "DOMStringMap",
        "DOMException",
        "MutationObserver",
        "MutationRecord",
        "Range",
        "StaticRange",
        "Selection",
        "ShadowRoot",
        "DOMParser",
        "XMLSerializer",
        "XPathEvaluator",
        "XPathExpression",
        "XPathResult",
        "Observable",
        "MessageEvent",
        "MessagePort",
        "MessageChannel",
        "ErrorEvent",
        "InputDeviceCapabilities",
        "UIEvent",
        "MouseEvent",
        "DragEvent",
        "FocusEvent",
        "WheelEvent",
        "KeyboardEvent",
        "InputEvent",
        "PointerEvent",
        "TouchEvent",
        "PopStateEvent",
        "HashChangeEvent",
        "StorageEvent",
        "SubmitEvent",
        "ProgressEvent",
        "CloseEvent",
        "XMLHttpRequest",
        "XMLHttpRequestEventTarget",
        "FileReader",
        "Storage",
        "CSSStyleDeclaration",
        "URL",
        "URLPattern",
        "URLSearchParams",
        "Blob",
        "File",
        "FileList",
        "FormData",
        "TextEncoder",
        "TextDecoder",
        "AudioBuffer",
        "AudioParam",
        "AudioNode",
        "AudioScheduledSourceNode",
        "AudioDestinationNode",
        "GainNode",
        "DelayNode",
        "ConstantSourceNode",
        "AudioBufferSourceNode",
        "OscillatorNode",
        "PeriodicWave",
        "ChannelMergerNode",
        "ChannelSplitterNode",
        "StereoPannerNode",
        "BiquadFilterNode",
        "IIRFilterNode",
        "WaveShaperNode",
        "AnalyserNode",
        "ConvolverNode",
        "DynamicsCompressorNode",
        "PannerNode",
        "ScriptProcessorNode",
        "MediaElementAudioSourceNode",
        "MediaStreamAudioSourceNode",
        "MediaStreamAudioDestinationNode",
        "AudioWorkletNode",
        "AudioListener",
        "AudioProcessingEvent",
        "OfflineAudioCompletionEvent",
        "AudioPlaybackStats",
        "BaseAudioContext",
        "OfflineAudioContext",
        "AudioContext",
        "AudioWorklet",
        "MediaStream",
    ];
    let mut source = String::from("(function () {\n  var names = [");
    for (index, name) in NAMES.iter().enumerate() {
        if index > 0 {
            source.push(',');
        }
        source.push('\'');
        source.push_str(name);
        source.push('\'');
    }
    source.push_str(
            "];\n  function hide(name) {\n    var d = Object.getOwnPropertyDescriptor(globalThis, name);\n    if (d !== undefined && d.enumerable === true && d.configurable === true && 'value' in d) {\n      var value = d.value;\n      Object.defineProperty(globalThis, name, {\n        value: value, writable: true, enumerable: false, configurable: true\n      });\n    }\n  }\n  for (var i = 0; i < names.length; i++) hide(names[i]);\n  // Every other interface object installed by assignment has the same\n  // non-enumerable global property; its prototype names the constructor.\n  var all = Object.getOwnPropertyNames(globalThis);\n  for (i = 0; i < all.length; i++) {\n    var key = all[i];\n    var d = Object.getOwnPropertyDescriptor(globalThis, key);\n    if (d === undefined || d.enumerable !== true || d.configurable !== true || !('value' in d)) continue;\n    var value = d.value;\n    if (typeof value !== 'function' || value.name !== key) continue;\n    var proto = Object.getOwnPropertyDescriptor(value, 'prototype');\n    if (proto === undefined || proto.value === null || typeof proto.value !== 'object') continue;\n    if (proto.value.constructor === value) hide(key);\n  }\n})();\n",
    );
    let text =
        v8::String::new(scope, &source).ok_or_else(|| error("cannot allocate interfaces"))?;
    let script = v8::Script::compile(scope, text, None)
        .ok_or_else(|| error("cannot compile the interface hiding"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot hide the interfaces"))?;
    Ok(())
}

/// Sets one property of the global object.
///
/// `window` and `self` point back to the global object, as the HTML standard
/// says, so a script reaches `window.document` and `window` identity from the
/// same object.
fn install_global(
    scope: &mut PinScope<'_, '_>,
    global: Local<'_, v8::Object>,
    name: &str,
    value: Local<'_, v8::Value>,
) -> Result<(), ScriptError> {
    let key = string(scope, name).ok_or_else(|| error("cannot allocate a global name"))?;
    global
        .set(scope, key.into(), value)
        .map(|_| ())
        .ok_or_else(|| error("cannot install a global"))
}
