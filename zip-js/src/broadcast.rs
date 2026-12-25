//! `BroadcastChannel`, `window.status` and `navigator.userActivation`.
//!
//! The feature-module contract is in [`super`]. A channel belongs to the realm,
//! so a page and each of its frames get their own set, and a message reaches
//! the other channels of the same name in that realm. A page that a host
//! reloads starts with no channel, which is the documented limit of this
//! module.
//!
//! `window.status` is a string the page reads and writes; nothing paints it.
//! `navigator.userActivation` answers false for both of its flags, because the
//! engine has no user activation of its own yet.

use crate::ScriptError;
use v8::PinScope;

/// The `BroadcastChannel` class, `window.status` and `navigator.userActivation`.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  if (zipHost.__zipBroadcastClasses === true) {
    return;
  }
  zipHost.__zipBroadcastClasses = true;

  // Channels are registered in the host, so one page and its workers share them.
  var CHANNELS = new Map();
  function BroadcastChannel(name) {
    if (new.target === undefined) {
      throw new TypeError(
        "Failed to construct 'BroadcastChannel': Please use the 'new' operator");
    }
    var key = name === undefined ? '' : String(name);
    Object.defineProperty(this, '__zipChannelName', {
      value: key, writable: false, enumerable: false, configurable: false
    });
    Object.defineProperty(this, '__zipChannelClosed', {
      value: false, writable: true, enumerable: false, configurable: false
    });
    var id = Number(zipHost.__zipBroadcastOpen(key));
    Object.defineProperty(this, '__zipChannelId', {
      value: id, writable: false, enumerable: false, configurable: false
    });
    CHANNELS.set(id, this);
  }
  Object.setPrototypeOf(BroadcastChannel.prototype, EventTarget.prototype);
  Object.defineProperty(BroadcastChannel.prototype, 'constructor', {
    value: BroadcastChannel, writable: true, configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, Symbol.toStringTag, {
    value: 'BroadcastChannel', configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, 'name', {
    get: function () { return this.__zipChannelName; },
    configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, 'onmessage', {
    get: function () {
      var handler = this.__zipChannelHandler;
      return handler === undefined ? null : handler;
    },
    set: function (value) {
      var previous = this.__zipChannelHandler;
      if (previous !== undefined && previous !== null) {
        this.removeEventListener('message', previous);
      }
      var next = typeof value === 'function' ? value : null;
      Object.defineProperty(this, '__zipChannelHandler', {
        value: next === null ? undefined : next,
        writable: true, enumerable: false, configurable: true
      });
      if (next !== null) {
        this.addEventListener('message', next);
      }
    },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, 'onmessageerror', {
    get: function () { return null; },
    set: function (value) { void value; },
    enumerable: true,
    configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, 'postMessage', {
    value: function postMessage(data) {
      if (this.__zipChannelClosed === true) {
        throw new DOMException('The channel is closed', 'InvalidStateError');
      }
      try {
        zipHost.__zipBroadcastPost(this.__zipChannelId, data);
      } catch (error) {
        throw new DOMException('The object could not be cloned.', 'DataCloneError');
      }
    },
    writable: true, configurable: true
  });
  Object.defineProperty(BroadcastChannel.prototype, 'close', {
    value: function close() {
      if (this.__zipChannelClosed === true) {
        return;
      }
      this.__zipChannelClosed = true;
      CHANNELS.delete(this.__zipChannelId);
      zipHost.__zipBroadcastClose(this.__zipChannelId);
    },
    writable: true, configurable: true
  });
  globalThis['__zipBroadcastDeliverEvent'] = function (id, data) {
    var channel = CHANNELS.get(Number(id));
    if (channel === undefined || channel.__zipChannelClosed === true) {
      return;
    }
    var event = new MessageEvent('message', { data: data });
    channel.dispatchEvent(event);
  };
  globalThis.BroadcastChannel = BroadcastChannel;

  // `window.status` is a string the page reads and writes; nothing paints it.
  if (typeof globalThis.window === 'object' && globalThis.window === globalThis) {
    var statusText = '';
    Object.defineProperty(globalThis, 'status', {
      get: function () { return statusText; },
      set: function (value) { statusText = String(value); },
      enumerable: true,
      configurable: true
    });
  }

  // User activation belongs to one fenced tree: the page and its ordinary
  // frames share one tree, and each fenced frame starts a new one.
  function zipWindowState() {
    var key = Symbol.for('zip.window.state');
    var state = globalThis[key];
    if (state === undefined || state === null || typeof state !== 'object') {
      state = {};
      try {
        Object.defineProperty(globalThis, key, {
          value: state, writable: true, configurable: true
        });
      } catch (error) {}
    }
    return state;
  }
  function activationTree() {
    var state = zipWindowState();
    var tree = state.activationTree;
    if (tree === undefined || tree === null || typeof tree !== 'object') {
      tree = { isActive: false, hasBeenActive: false };
      state.activationTree = tree;
    }
    return tree;
  }
  activationTree();
  if (globalThis.navigator !== undefined && globalThis.navigator !== null) {
    var activationObject = {
      get isActive() {
        return activationTree().isActive === true;
      },
      get hasBeenActive() {
        return activationTree().hasBeenActive === true;
      }
    };
    Object.defineProperty(globalThis.navigator, 'userActivation', {
      get: function () {
        return activationObject;
      },
      enumerable: true,
      configurable: true
    });
  }
})
"#;

/// Runs `__zipBroadcastOpen`: registers one channel and returns its id.
fn broadcast_open(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    mut return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let name = arguments.get(0).to_rust_string_lossy(scope);
    let id = crate::worker::broadcast_register(scope, &name);
    return_value.set(v8::Number::new(scope, id as f64).into());
}

/// Runs `__zipBroadcastPost`: queues one message for the other channels.
fn broadcast_post(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    _return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let id = arguments.get(0).number_value(scope).unwrap_or(0.0).max(0.0) as u64;
    if !crate::worker::broadcast_send(scope, id, arguments.get(1)) {
        crate::bindings::throw_dom_exception(
            scope,
            "DataCloneError",
            "The object could not be cloned.",
        );
    }
}

/// Runs `__zipBroadcastClose`: marks one channel closed.
fn broadcast_close(
    scope: &mut PinScope<'_, '_>,
    arguments: v8::FunctionCallbackArguments<'_>,
    _return_value: v8::ReturnValue<'_, v8::Value>,
) {
    let id = arguments.get(0).number_value(scope).unwrap_or(0.0).max(0.0) as u64;
    crate::worker::broadcast_close(id);
}

/// Installs the broadcast channel, `window.status` and `navigator.userActivation`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipBroadcastOpen", broadcast_open);
    crate::js_modules::set_function(scope, "__zipBroadcastPost", broadcast_post);
    crate::js_modules::set_function(scope, "__zipBroadcastClose", broadcast_close);
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the broadcast channel".to_owned(),
    };
    crate::js_modules::run_with_host(scope, CLASSES).ok_or_else(error)
}
